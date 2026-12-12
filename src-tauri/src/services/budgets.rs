//! Budgets: an allocated amount compared with what was actually spent.

use chrono::{Days, Months, NaiveDate};
use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use tauri::State;

use super::{categories, positive, required};
use crate::domain::{currency, dates};
use crate::error::{AppError, AppResult};
use crate::state::AppState;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BudgetProgress {
    id: i64,
    name: String,
    period: String,
    start_on: String,
    end_on: Option<String>,
    currency: String,
    category_id: Option<i64>,
    category_name: Option<String>,
    carry_forward: bool,
    /// The amount set for one period.
    amount: i64,
    /// Unspent (positive) or overspent (negative) money from the last period.
    carried: i64,
    /// `amount + carried`: what is available this period.
    allocated: i64,
    /// Actual expenses in the period. Transfers are never counted.
    spent: i64,
    remaining: i64,
    period_start: String,
    period_end: String,
}

#[derive(Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BudgetInput {
    pub id: Option<i64>,
    pub name: String,
    pub period: String,
    pub start_on: String,
    pub end_on: Option<String>,
    pub currency: String,
    pub category_id: Option<i64>,
    pub amount: i64,
    pub carry_forward: bool,
}

/// The stored part of a budget, before any sums are worked out.
struct Budget {
    id: i64,
    name: String,
    period: String,
    start_on: NaiveDate,
    end_on: Option<NaiveDate>,
    currency: String,
    category_id: Option<i64>,
    category_name: Option<String>,
    amount: i64,
    carry_forward: bool,
}

/// The period of `budget` that contains `on`, or `None` if it does not apply.
fn period_containing(budget: &Budget, on: NaiveDate) -> Option<(NaiveDate, NaiveDate)> {
    if on < budget.start_on {
        return None;
    }
    match budget.period.as_str() {
        "weekly" => Some(dates::week_bounds(on)),
        "monthly" => Some(dates::month_bounds(on)),
        _ => budget
            .end_on
            .filter(|end| on <= *end)
            .map(|end| (budget.start_on, end)),
    }
}

/// The period just before the one starting at `start`.
fn previous_period(budget: &Budget, start: NaiveDate) -> Option<(NaiveDate, NaiveDate)> {
    let previous = match budget.period.as_str() {
        "weekly" => dates::week_bounds(start - Days::new(7)),
        "monthly" => dates::month_bounds(start - Months::new(1)),
        _ => return None,
    };
    // A budget cannot carry anything over from before it existed.
    (previous.1 >= budget.start_on).then_some(previous)
}

/// Expenses in one currency between two dates, optionally for one category
/// and its subcategories.
fn spent_between(
    conn: &Connection,
    budget: &Budget,
    from: NaiveDate,
    to: NaiveDate,
) -> AppResult<i64> {
    Ok(conn.query_row(
        "SELECT ifnull(sum(t.amount), 0)
         FROM money_lines t
         LEFT JOIN categories c ON c.id = t.category_id
         WHERE t.flow = 'expense' AND t.currency = ?1
           AND t.occurred_on BETWEEN ?2 AND ?3
           AND (?4 IS NULL OR t.category_id = ?4 OR c.parent_id = ?4)",
        params![
            budget.currency,
            dates::format(from),
            dates::format(to),
            budget.category_id
        ],
        |row| row.get(0),
    )?)
}

/// Reads the active budgets, or only the one with `id`.
fn stored(conn: &Connection, id: Option<i64>) -> AppResult<Vec<Budget>> {
    let mut stmt = conn.prepare(
        "SELECT b.id, b.name, b.period, b.start_on, b.end_on, b.currency, b.category_id,
                c.name, b.amount, b.carry_forward
         FROM budgets b
         LEFT JOIN categories c ON c.id = b.category_id
         WHERE b.archived = 0 AND (?1 IS NULL OR b.id = ?1)
         ORDER BY b.currency, b.category_id IS NOT NULL, b.name COLLATE NOCASE",
    )?;
    let mut rows = stmt.query([id])?;
    let mut budgets = Vec::new();
    while let Some(row) = rows.next()? {
        let end_on: Option<String> = row.get(4)?;
        budgets.push(Budget {
            id: row.get(0)?,
            name: row.get(1)?,
            period: row.get(2)?,
            start_on: dates::parse(&row.get::<_, String>(3)?)?,
            end_on: end_on.as_deref().map(dates::parse).transpose()?,
            currency: row.get(5)?,
            category_id: row.get(6)?,
            category_name: row.get(7)?,
            amount: row.get(8)?,
            carry_forward: row.get(9)?,
        });
    }
    Ok(budgets)
}

/// Compares a budget with what was spent in the period from `from` to `to`.
fn progress(
    conn: &Connection,
    budget: &Budget,
    from: NaiveDate,
    to: NaiveDate,
) -> AppResult<BudgetProgress> {
    let spent = spent_between(conn, budget, from, to)?;
    let carried = match previous_period(budget, from).filter(|_| budget.carry_forward) {
        Some((prev_from, prev_to)) => {
            budget.amount - spent_between(conn, budget, prev_from, prev_to)?
        }
        None => 0,
    };
    let allocated = budget.amount + carried;

    Ok(BudgetProgress {
        id: budget.id,
        name: budget.name.clone(),
        period: budget.period.clone(),
        start_on: dates::format(budget.start_on),
        end_on: budget.end_on.map(dates::format),
        currency: budget.currency.clone(),
        category_id: budget.category_id,
        category_name: budget.category_name.clone(),
        carry_forward: budget.carry_forward,
        amount: budget.amount,
        carried,
        allocated,
        spent,
        remaining: allocated - spent,
        period_start: dates::format(from),
        period_end: dates::format(to),
    })
}

/// Every active budget with its progress for the period containing `on`.
pub fn list(conn: &Connection, on: NaiveDate) -> AppResult<Vec<BudgetProgress>> {
    let mut result = Vec::new();
    for budget in stored(conn, None)? {
        if let Some((from, to)) = period_containing(&budget, on) {
            result.push(progress(conn, &budget, from, to)?);
        }
    }
    Ok(result)
}

/// How many periods the history goes back, including the one it starts from.
const HISTORY_PERIODS: usize = 12;

/// One budget's progress in the period containing `on` and the ones before it,
/// newest first. Stops at the period the budget started in.
pub fn history(conn: &Connection, id: i64, on: NaiveDate) -> AppResult<Vec<BudgetProgress>> {
    let budget = stored(conn, Some(id))?
        .into_iter()
        .next()
        .ok_or_else(|| AppError::invalid("This budget no longer exists."))?;

    let mut result = Vec::new();
    let mut period = period_containing(&budget, on);
    while let Some((from, to)) = period.filter(|_| result.len() < HISTORY_PERIODS) {
        result.push(progress(conn, &budget, from, to)?);
        period = previous_period(&budget, from);
    }
    Ok(result)
}

pub fn save(conn: &Connection, input: BudgetInput) -> AppResult<i64> {
    let name = required(&input.name, "The budget name")?;
    positive(input.amount, "The budget amount")?;
    currency::ensure_known(&input.currency)?;
    let start = dates::parse(&input.start_on)?;

    let end_on = match input.period.as_str() {
        "weekly" | "monthly" => None,
        "custom" => {
            let text = input
                .end_on
                .as_deref()
                .ok_or_else(|| AppError::invalid("A custom budget needs an end date."))?;
            if dates::parse(text)? < start {
                return Err(AppError::invalid("The end date is before the start date."));
            }
            Some(text.to_owned())
        }
        _ => return Err(AppError::invalid("A budget is weekly, monthly or custom.")),
    };

    if let Some(category_id) = input.category_id {
        if categories::kind_of(conn, category_id)? != "expense" {
            return Err(AppError::invalid("Budgets apply to expense categories."));
        }
    }

    match input.id {
        None => {
            conn.execute(
                "INSERT INTO budgets (name, period, start_on, end_on, currency, category_id,
                                      amount, carry_forward)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
                params![
                    name,
                    input.period,
                    input.start_on,
                    end_on,
                    input.currency,
                    input.category_id,
                    input.amount,
                    input.carry_forward,
                ],
            )?;
            Ok(conn.last_insert_rowid())
        }
        Some(id) => {
            conn.execute(
                "UPDATE budgets
                 SET name = ?1, period = ?2, start_on = ?3, end_on = ?4, currency = ?5,
                     category_id = ?6, amount = ?7, carry_forward = ?8
                 WHERE id = ?9",
                params![
                    name,
                    input.period,
                    input.start_on,
                    end_on,
                    input.currency,
                    input.category_id,
                    input.amount,
                    input.carry_forward,
                    id,
                ],
            )?;
            Ok(id)
        }
    }
}

pub fn delete(conn: &Connection, id: i64) -> AppResult<()> {
    conn.execute("DELETE FROM budgets WHERE id = ?1", [id])?;
    Ok(())
}

#[tauri::command]
pub fn budgets_list(state: State<'_, AppState>, on: String) -> AppResult<Vec<BudgetProgress>> {
    let on = dates::parse(&on)?;
    state.read(|conn| list(conn, on))
}

#[tauri::command]
pub fn budget_history(
    state: State<'_, AppState>,
    id: i64,
    on: String,
) -> AppResult<Vec<BudgetProgress>> {
    let on = dates::parse(&on)?;
    state.read(|conn| history(conn, id, on))
}

#[tauri::command]
pub fn budget_save(state: State<'_, AppState>, input: BudgetInput) -> AppResult<i64> {
    state.write(|tx| save(tx, input))
}

#[tauri::command]
pub fn budget_delete(state: State<'_, AppState>, id: i64) -> AppResult<()> {
    state.write(|tx| delete(tx, id))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::test_connection;
    use crate::services::accounts::tests::account;
    use crate::services::categories::tests::category;
    use crate::services::transactions::{self, tests::entry};

    fn monthly(category_id: Option<i64>, amount: i64, carry_forward: bool) -> BudgetInput {
        BudgetInput {
            id: None,
            name: "Food".into(),
            period: "monthly".into(),
            start_on: "2026-01-01".into(),
            end_on: None,
            currency: "INR".into(),
            category_id,
            amount,
            carry_forward,
        }
    }

    fn spend(conn: &Connection, account_id: i64, category_id: i64, amount: i64, date: &str) {
        let mut expense = entry("expense", amount, account_id, date);
        expense.category_id = Some(category_id);
        transactions::save(conn, expense).unwrap();
    }

    #[test]
    fn progress_counts_only_matching_expenses_in_the_period() {
        let conn = test_connection();
        let bank = account(&conn, "Bank", "INR", 0);
        let dollars = account(&conn, "Card", "USD", 0);
        let groceries = category(&conn, "Groceries");
        let fuel = category(&conn, "Fuel");
        save(&conn, monthly(Some(groceries), 1_000_000, false)).unwrap();

        spend(&conn, bank, groceries, 250_000, "2026-03-04");
        spend(&conn, bank, groceries, 100_000, "2026-02-27"); // last month
        spend(&conn, bank, fuel, 300_000, "2026-03-05"); // other category
        spend(&conn, dollars, groceries, 5_000, "2026-03-06"); // other currency
        transactions::save(&conn, entry("income", 900_000, bank, "2026-03-01")).unwrap();

        let progress = &list(&conn, dates::parse("2026-03-15").unwrap()).unwrap()[0];
        assert_eq!(progress.spent, 250_000);
        assert_eq!(progress.remaining, 750_000);
        assert_eq!(progress.period_end, "2026-03-31");
    }

    #[test]
    fn carry_forward_brings_last_period_across() {
        let conn = test_connection();
        let bank = account(&conn, "Bank", "INR", 0);
        let groceries = category(&conn, "Groceries");
        save(&conn, monthly(Some(groceries), 1_000_000, true)).unwrap();

        spend(&conn, bank, groceries, 1_200_000, "2026-02-10"); // 2,000.00 over
        spend(&conn, bank, groceries, 300_000, "2026-03-10");

        let progress = &list(&conn, dates::parse("2026-03-15").unwrap()).unwrap()[0];
        assert_eq!(progress.carried, -200_000);
        assert_eq!(progress.allocated, 800_000);
        assert_eq!(progress.remaining, 500_000);
    }

    #[test]
    fn nothing_is_carried_into_the_first_period() {
        let conn = test_connection();
        save(&conn, monthly(None, 500_000, true)).unwrap();
        let progress = &list(&conn, dates::parse("2026-01-20").unwrap()).unwrap()[0];
        assert_eq!(progress.carried, 0);
    }

    #[test]
    fn subcategory_spending_counts_towards_the_parent_budget() {
        let conn = test_connection();
        let bank = account(&conn, "Bank", "INR", 0);
        let groceries = category(&conn, "Groceries");
        let vegetables = categories::save(
            &conn,
            categories::CategoryInput {
                id: None,
                name: "Vegetables".into(),
                kind: "expense".into(),
                parent_id: Some(groceries),
            },
        )
        .unwrap();
        save(&conn, monthly(Some(groceries), 1_000_000, false)).unwrap();
        spend(&conn, bank, vegetables, 40_000, "2026-03-03");

        let progress = &list(&conn, dates::parse("2026-03-15").unwrap()).unwrap()[0];
        assert_eq!(progress.spent, 40_000);
    }

    #[test]
    fn history_goes_back_to_the_first_period() {
        let conn = test_connection();
        let bank = account(&conn, "Bank", "INR", 0);
        let groceries = category(&conn, "Groceries");
        let id = save(&conn, monthly(Some(groceries), 1_000_000, true)).unwrap();
        spend(&conn, bank, groceries, 400_000, "2025-12-20"); // before the budget
        spend(&conn, bank, groceries, 900_000, "2026-01-31");
        spend(&conn, bank, groceries, 1_300_000, "2026-02-28");
        spend(&conn, bank, groceries, 100_000, "2026-03-01");

        let months = history(&conn, id, dates::parse("2026-03-31").unwrap()).unwrap();
        let figures: Vec<_> = months
            .iter()
            .map(|m| (m.period_start.as_str(), m.allocated, m.spent))
            .collect();
        assert_eq!(
            figures,
            [
                ("2026-03-01", 700_000, 100_000),
                ("2026-02-01", 1_100_000, 1_300_000),
                ("2026-01-01", 1_000_000, 900_000),
            ]
        );
    }

    #[test]
    fn history_is_limited_and_needs_a_real_budget() {
        let conn = test_connection();
        let id = save(&conn, monthly(None, 500_000, false)).unwrap();
        let later = dates::parse("2029-06-10").unwrap();
        assert_eq!(history(&conn, id, later).unwrap().len(), HISTORY_PERIODS);
        assert!(history(&conn, id + 1, later).is_err());
    }

    #[test]
    fn custom_budgets_need_a_sensible_end_date() {
        let conn = test_connection();
        let trip = BudgetInput {
            period: "custom".into(),
            ..monthly(None, 5_000_000, false)
        };

        let ending = |end_on: Option<&str>| BudgetInput {
            end_on: end_on.map(str::to_owned),
            ..trip.clone()
        };
        assert!(save(&conn, ending(None)).is_err());
        assert!(save(&conn, ending(Some("2025-12-31"))).is_err());
        assert!(save(&conn, ending(Some("2026-01-15"))).is_ok());
    }
}
