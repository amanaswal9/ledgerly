//! Figures for the dashboard and the analytics screens.
//!
//! Every query groups by currency. Nothing here adds rupees to dollars, and
//! transfers between accounts are never counted as income or spending.

use rusqlite::{params, Connection};
use serde::Serialize;
use tauri::State;

use super::{investments, portfolio};
use crate::domain::dates;
use crate::error::AppResult;
use crate::state::AppState;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CashFlow {
    currency: String,
    income: i64,
    expense: i64,
    net: i64,
    /// Share of income left unspent, in hundredths of a percent, so 2,550
    /// means 25.50%. `None` when there was no income to measure against.
    savings_rate: Option<i64>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MonthTotal {
    /// `YYYY-MM`.
    month: String,
    income: i64,
    expense: i64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct YearTotal {
    /// `YYYY`.
    year: String,
    income: i64,
    expense: i64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NetWorthPoint {
    month: String,
    accounts: i64,
    investments: i64,
    net: i64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CategoryTotal {
    /// `None` gathers entries that have no category.
    category_id: Option<i64>,
    name: String,
    total: i64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NetWorth {
    currency: String,
    /// Accounts with money in them.
    assets: i64,
    /// Accounts that are overdrawn or owed, such as credit cards.
    liabilities: i64,
    /// Holdings at their last entered price, or at cost when never priced.
    investments: i64,
    net: i64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BalancePoint {
    month: String,
    /// Combined balance of every account in the currency at month end.
    balance: i64,
}

// Read access for tests in other modules.
#[cfg(test)]
impl CashFlow {
    pub(crate) fn income(&self) -> i64 {
        self.income
    }
    pub(crate) fn expense(&self) -> i64 {
        self.expense
    }
}

#[cfg(test)]
impl CategoryTotal {
    pub(crate) fn category_id(&self) -> Option<i64> {
        self.category_id
    }
    pub(crate) fn total(&self) -> i64 {
        self.total
    }
}

#[cfg(test)]
impl NetWorth {
    pub(crate) fn net(&self) -> i64 {
        self.net
    }
}

/// Income, spending and savings rate between two dates, one row per currency.
pub fn cash_flow(conn: &Connection, from: &str, to: &str) -> AppResult<Vec<CashFlow>> {
    let mut stmt = conn.prepare(
        "SELECT currency,
                ifnull(sum(CASE flow WHEN 'income' THEN amount END), 0),
                ifnull(sum(CASE flow WHEN 'expense' THEN amount END), 0)
         FROM money_lines
         WHERE occurred_on BETWEEN ?1 AND ?2
         GROUP BY currency
         ORDER BY currency",
    )?;
    let rows = stmt.query_map([from, to], |row| {
        let income: i64 = row.get(1)?;
        let expense: i64 = row.get(2)?;
        Ok(CashFlow {
            currency: row.get(0)?,
            income,
            expense,
            net: income - expense,
            savings_rate: savings_rate(income, expense),
        })
    })?;
    Ok(rows.collect::<Result<_, _>>()?)
}

/// `(income - expense) / income`, in hundredths of a percent.
fn savings_rate(income: i64, expense: i64) -> Option<i64> {
    if income <= 0 {
        return None;
    }
    // Widen first so very large totals cannot overflow while multiplying.
    let rate = i128::from(income - expense) * 10_000 / i128::from(income);
    i64::try_from(rate).ok()
}

/// Narrows a report to one account, one category, or both. A category
/// includes its subcategories.
#[derive(Clone, Copy, Default)]
pub struct Scope {
    pub account_id: Option<i64>,
    pub category_id: Option<i64>,
}

/// Income and spending per calendar month in one currency.
pub fn monthly(
    conn: &Connection,
    from: &str,
    to: &str,
    currency: &str,
    scope: Scope,
) -> AppResult<Vec<MonthTotal>> {
    let mut stmt = conn.prepare(
        "SELECT substr(t.occurred_on, 1, 7) AS month,
                ifnull(sum(CASE t.flow WHEN 'income' THEN t.amount END), 0),
                ifnull(sum(CASE t.flow WHEN 'expense' THEN t.amount END), 0)
         FROM money_lines t
         LEFT JOIN categories c ON c.id = t.category_id
         WHERE t.currency = ?3 AND t.occurred_on BETWEEN ?1 AND ?2
           AND (?4 IS NULL OR t.account_id = ?4)
           AND (?5 IS NULL OR t.category_id = ?5 OR c.parent_id = ?5)
         GROUP BY month
         ORDER BY month",
    )?;
    let rows = stmt.query_map(
        params![from, to, currency, scope.account_id, scope.category_id],
        |row| {
            Ok(MonthTotal {
                month: row.get(0)?,
                income: row.get(1)?,
                expense: row.get(2)?,
            })
        },
    )?;
    Ok(rows.collect::<Result<_, _>>()?)
}

/// Income and spending per calendar year in one currency, for every year
/// that has entries.
pub fn yearly(conn: &Connection, currency: &str, scope: Scope) -> AppResult<Vec<YearTotal>> {
    let mut stmt = conn.prepare(
        "SELECT substr(t.occurred_on, 1, 4) AS year,
                ifnull(sum(CASE t.flow WHEN 'income' THEN t.amount END), 0),
                ifnull(sum(CASE t.flow WHEN 'expense' THEN t.amount END), 0)
         FROM money_lines t
         LEFT JOIN categories c ON c.id = t.category_id
         WHERE t.currency = ?1
           AND (?2 IS NULL OR t.account_id = ?2)
           AND (?3 IS NULL OR t.category_id = ?3 OR c.parent_id = ?3)
         GROUP BY year
         ORDER BY year",
    )?;
    let rows = stmt.query_map(
        params![currency, scope.account_id, scope.category_id],
        |row| {
            Ok(YearTotal {
                year: row.get(0)?,
                income: row.get(1)?,
                expense: row.get(2)?,
            })
        },
    )?;
    Ok(rows.collect::<Result<_, _>>()?)
}

/// Totals per top-level category. Subcategories roll up into their parent.
pub fn by_category(
    conn: &Connection,
    from: &str,
    to: &str,
    currency: &str,
    kind: &str,
    account_id: Option<i64>,
) -> AppResult<Vec<CategoryTotal>> {
    let mut stmt = conn.prepare(
        "SELECT top.id, ifnull(top.name, 'Uncategorised'), sum(t.amount) AS total
         FROM money_lines t
         LEFT JOIN categories c ON c.id = t.category_id
         LEFT JOIN categories top ON top.id = ifnull(c.parent_id, c.id)
         WHERE t.flow = ?4 AND t.currency = ?3 AND t.occurred_on BETWEEN ?1 AND ?2
           AND (?5 IS NULL OR t.account_id = ?5)
         GROUP BY top.id
         HAVING total > 0
         ORDER BY total DESC",
    )?;
    let rows = stmt.query_map(params![from, to, currency, kind, account_id], |row| {
        Ok(CategoryTotal {
            category_id: row.get(0)?,
            name: row.get(1)?,
            total: row.get(2)?,
        })
    })?;
    Ok(rows.collect::<Result<_, _>>()?)
}

/// Account balances plus investments at the end of each of the last `months`
/// months, in one currency.
pub fn net_worth_history(
    conn: &Connection,
    currency: &str,
    months: u32,
) -> AppResult<Vec<NetWorthPoint>> {
    let balances = balance_history(conn, currency, months)?;
    let holdings = portfolio::history(conn, currency, months)?;

    Ok(balances
        .into_iter()
        .zip(holdings)
        .map(|(balance, holding)| NetWorthPoint {
            month: balance.month,
            accounts: balance.balance,
            investments: holding.value,
            net: balance.balance + holding.value,
        })
        .collect())
}

/// What is owned and owed today, one row per currency.
pub fn net_worth(conn: &Connection) -> AppResult<Vec<NetWorth>> {
    let mut stmt = conn.prepare(
        "SELECT a.currency,
                ifnull(sum(CASE WHEN b.balance > 0 THEN b.balance END), 0),
                ifnull(sum(CASE WHEN b.balance < 0 THEN -b.balance END), 0)
         FROM accounts a
         JOIN account_balances b ON b.account_id = a.id
         WHERE a.archived = 0
         GROUP BY a.currency",
    )?;
    let mut totals: Vec<NetWorth> = stmt
        .query_map([], |row| {
            Ok(NetWorth {
                currency: row.get(0)?,
                assets: row.get(1)?,
                liabilities: row.get(2)?,
                investments: 0,
                net: 0,
            })
        })?
        .collect::<Result<_, _>>()?;

    for holding in investments::list(conn, false)? {
        let value = holding.net_worth_value();
        match totals
            .iter_mut()
            .find(|total| total.currency == holding.currency())
        {
            Some(total) => total.investments += value,
            None => totals.push(NetWorth {
                currency: holding.currency().to_owned(),
                assets: 0,
                liabilities: 0,
                investments: value,
                net: 0,
            }),
        }
    }

    for total in &mut totals {
        total.net = total.assets + total.investments - total.liabilities;
    }
    totals.sort_by(|a, b| a.currency.cmp(&b.currency));
    Ok(totals)
}

/// Combined account balance at the end of each of the last `months` months.
pub fn balance_history(
    conn: &Connection,
    currency: &str,
    months: u32,
) -> AppResult<Vec<BalancePoint>> {
    let (this_month, _) = dates::month_bounds(dates::today());
    let mut stmt = conn.prepare_cached(
        "SELECT ifnull((SELECT sum(opening_balance) FROM accounts
                        WHERE currency = ?1 AND opening_date <= ?2), 0)
              + ifnull((SELECT sum(m.amount)
                        FROM account_moves m JOIN accounts a ON a.id = m.account_id
                        WHERE a.currency = ?1 AND m.occurred_on <= ?2), 0)",
    )?;

    let mut points = Vec::new();
    for back in (0..months.clamp(1, 120)).rev() {
        let (_, month_end) = dates::month_bounds(this_month - chrono::Months::new(back));
        let end = dates::format(month_end);
        let balance = stmt.query_row(params![currency, end], |row| row.get(0))?;
        points.push(BalancePoint {
            month: end[..7].to_owned(),
            balance,
        });
    }
    Ok(points)
}

#[tauri::command]
pub fn report_cash_flow(
    state: State<'_, AppState>,
    from: String,
    to: String,
) -> AppResult<Vec<CashFlow>> {
    state.read(|conn| cash_flow(conn, &from, &to))
}

#[tauri::command]
pub fn report_monthly(
    state: State<'_, AppState>,
    from: String,
    to: String,
    currency: String,
    account_id: Option<i64>,
    category_id: Option<i64>,
) -> AppResult<Vec<MonthTotal>> {
    let scope = Scope {
        account_id,
        category_id,
    };
    state.read(|conn| monthly(conn, &from, &to, &currency, scope))
}

#[tauri::command]
pub fn report_yearly(
    state: State<'_, AppState>,
    currency: String,
    account_id: Option<i64>,
    category_id: Option<i64>,
) -> AppResult<Vec<YearTotal>> {
    let scope = Scope {
        account_id,
        category_id,
    };
    state.read(|conn| yearly(conn, &currency, scope))
}

#[tauri::command]
pub fn report_by_category(
    state: State<'_, AppState>,
    from: String,
    to: String,
    currency: String,
    kind: String,
    account_id: Option<i64>,
) -> AppResult<Vec<CategoryTotal>> {
    state.read(|conn| by_category(conn, &from, &to, &currency, &kind, account_id))
}

#[tauri::command]
pub fn report_net_worth_history(
    state: State<'_, AppState>,
    currency: String,
    months: u32,
) -> AppResult<Vec<NetWorthPoint>> {
    state.read(|conn| net_worth_history(conn, &currency, months))
}

#[tauri::command]
pub fn report_net_worth(state: State<'_, AppState>) -> AppResult<Vec<NetWorth>> {
    state.read(net_worth)
}

#[tauri::command]
pub fn report_balance_history(
    state: State<'_, AppState>,
    currency: String,
    months: u32,
) -> AppResult<Vec<BalancePoint>> {
    state.read(|conn| balance_history(conn, &currency, months))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::test_connection;
    use crate::services::accounts::tests::account;
    use crate::services::categories::tests::category;
    use crate::services::transactions::{self, tests::entry};

    #[test]
    fn currencies_are_reported_side_by_side_never_summed() {
        let conn = test_connection();
        let rupees = account(&conn, "Bank", "INR", 0);
        let dollars = account(&conn, "Card", "USD", 0);
        transactions::save(&conn, entry("income", 8_000_000, rupees, "2026-03-01")).unwrap();
        transactions::save(&conn, entry("expense", 2_000_000, rupees, "2026-03-09")).unwrap();
        transactions::save(&conn, entry("expense", 4_500, dollars, "2026-03-10")).unwrap();

        let flow = cash_flow(&conn, "2026-03-01", "2026-03-31").unwrap();
        assert_eq!(flow.len(), 2);
        assert_eq!((flow[0].currency.as_str(), flow[0].net), ("INR", 6_000_000));
        assert_eq!(flow[0].savings_rate, Some(7_500));
        assert_eq!((flow[1].currency.as_str(), flow[1].expense), ("USD", 4_500));
        assert_eq!(flow[1].savings_rate, None);
    }

    #[test]
    fn transfers_do_not_count_as_income_or_spending() {
        let conn = test_connection();
        let bank = account(&conn, "Bank", "INR", 5_000_000);
        let wallet = account(&conn, "Wallet", "INR", 0);
        let mut transfer = entry("transfer", 1_000_000, bank, "2026-03-05");
        transfer.to_account_id = Some(wallet);
        transactions::save(&conn, transfer).unwrap();

        assert!(cash_flow(&conn, "2026-03-01", "2026-03-31")
            .unwrap()
            .is_empty());
        let worth = net_worth(&conn).unwrap();
        assert_eq!(worth[0].net, 5_000_000);
    }

    #[test]
    fn savings_rate_handles_overspending_and_no_income() {
        assert_eq!(savings_rate(100_000, 25_000), Some(7_500));
        assert_eq!(savings_rate(100_000, 150_000), Some(-5_000));
        assert_eq!(savings_rate(0, 500), None);
    }

    #[test]
    fn credit_card_debt_is_a_liability() {
        let conn = test_connection();
        account(&conn, "Bank", "INR", 1_000_000);
        account(&conn, "Credit card", "INR", -300_000);
        let worth = &net_worth(&conn).unwrap()[0];
        assert_eq!(
            (worth.assets, worth.liabilities, worth.net),
            (1_000_000, 300_000, 700_000)
        );
    }

    #[test]
    fn account_and_category_filters_narrow_the_totals() {
        let conn = test_connection();
        let bank = account(&conn, "Bank", "INR", 0);
        let card = account(&conn, "Card", "INR", 0);
        let groceries = category(&conn, "Groceries");

        let mut food = entry("expense", 70_000, bank, "2026-03-03");
        food.category_id = Some(groceries);
        transactions::save(&conn, food).unwrap();
        transactions::save(&conn, entry("expense", 30_000, card, "2026-03-04")).unwrap();
        transactions::save(&conn, entry("expense", 5_000, card, "2025-11-04")).unwrap();

        let all = monthly(&conn, "2026-03-01", "2026-03-31", "INR", Scope::default()).unwrap();
        assert_eq!(all[0].expense, 100_000);

        let card_only = Scope {
            account_id: Some(card),
            category_id: None,
        };
        let by_card = monthly(&conn, "2026-03-01", "2026-03-31", "INR", card_only).unwrap();
        assert_eq!(by_card[0].expense, 30_000);

        let food_only = Scope {
            account_id: None,
            category_id: Some(groceries),
        };
        let by_food = monthly(&conn, "2026-03-01", "2026-03-31", "INR", food_only).unwrap();
        assert_eq!(by_food[0].expense, 70_000);

        let years = yearly(&conn, "INR", card_only).unwrap();
        let totals: Vec<(&str, i64)> = years.iter().map(|y| (y.year.as_str(), y.expense)).collect();
        assert_eq!(totals, [("2025", 5_000), ("2026", 30_000)]);
    }

    #[test]
    fn category_totals_roll_up_and_keep_uncategorised_separate() {
        let conn = test_connection();
        let bank = account(&conn, "Bank", "INR", 0);
        let mut groceries = entry("expense", 70_000, bank, "2026-03-03");
        groceries.category_id = Some(category(&conn, "Groceries"));
        transactions::save(&conn, groceries).unwrap();
        transactions::save(&conn, entry("expense", 30_000, bank, "2026-03-04")).unwrap();

        let totals =
            by_category(&conn, "2026-03-01", "2026-03-31", "INR", "expense", None).unwrap();
        assert_eq!(totals[0].name, "Groceries");
        assert_eq!(totals[1].name, "Uncategorised");
        assert_eq!(totals[1].category_id, None);
    }
}
