//! Recurring income and expenses.
//!
//! A rule never writes to the ledger on its own. It produces a list of due
//! occurrences, and the user posts or skips each one. Posting stores the rule
//! id and due date on the new transaction, and a unique index on that pair
//! makes a second post of the same occurrence impossible, however many times
//! the app is reopened.

use chrono::NaiveDate;
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use tauri::State;

use super::{accounts, categories, positive, required};
use crate::domain::dates::{self, Frequency};
use crate::error::{AppError, AppResult};
use crate::state::AppState;

/// Most occurrences one rule may contribute to a single listing.
const MAX_OCCURRENCES_PER_RULE: usize = 400;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Rule {
    id: i64,
    kind: String,
    title: String,
    amount: i64,
    currency: String,
    account_id: i64,
    account_name: String,
    category_id: Option<i64>,
    category_name: Option<String>,
    frequency: String,
    interval_count: u32,
    start_on: String,
    end_on: Option<String>,
    /// The earliest occurrence that has been neither posted nor skipped.
    next_due_on: Option<String>,
    status: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RuleInput {
    pub id: Option<i64>,
    pub kind: String,
    pub title: String,
    pub amount: i64,
    pub account_id: i64,
    pub category_id: Option<i64>,
    pub frequency: String,
    pub interval_count: u32,
    pub start_on: String,
    pub end_on: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Occurrence {
    rule_id: i64,
    kind: String,
    title: String,
    amount: i64,
    currency: String,
    account_name: String,
    category_name: Option<String>,
    due_on: String,
    overdue: bool,
}

impl Occurrence {
    pub fn due_on(&self) -> &str {
        &self.due_on
    }
}

const SELECT_RULES: &str = "
    SELECT r.id, r.kind, r.title, r.amount, r.currency, r.account_id, a.name, r.category_id,
           c.name, r.frequency, r.interval_count, r.start_on, r.end_on, r.status
    FROM recurring_rules r
    JOIN accounts a ON a.id = r.account_id
    LEFT JOIN categories c ON c.id = r.category_id";

fn read_rule(row: &rusqlite::Row<'_>) -> rusqlite::Result<Rule> {
    Ok(Rule {
        id: row.get(0)?,
        kind: row.get(1)?,
        title: row.get(2)?,
        amount: row.get(3)?,
        currency: row.get(4)?,
        account_id: row.get(5)?,
        account_name: row.get(6)?,
        category_id: row.get(7)?,
        category_name: row.get(8)?,
        frequency: row.get(9)?,
        interval_count: row.get(10)?,
        start_on: row.get(11)?,
        end_on: row.get(12)?,
        next_due_on: None,
        status: row.get(13)?,
    })
}

/// Occurrences of `rule` up to `until` that are still waiting for a decision.
fn pending(conn: &Connection, rule: &Rule, until: NaiveDate) -> AppResult<Vec<NaiveDate>> {
    if rule.status != "active" {
        return Ok(Vec::new());
    }
    let start = dates::parse(&rule.start_on)?;
    let last = match &rule.end_on {
        Some(end) => dates::parse(end)?.min(until),
        None => until,
    };
    let frequency = Frequency::from_code(&rule.frequency)?;

    let mut handled = conn.prepare_cached(
        "SELECT EXISTS (SELECT 1 FROM transactions WHERE recurring_id = ?1 AND recurring_due_on = ?2)
             OR EXISTS (SELECT 1 FROM recurring_skips WHERE recurring_id = ?1 AND due_on = ?2)",
    )?;

    let mut waiting = Vec::new();
    for date in dates::occurrences_between(
        start,
        frequency,
        rule.interval_count,
        start,
        last,
        MAX_OCCURRENCES_PER_RULE,
    ) {
        let done: bool =
            handled.query_row(params![rule.id, dates::format(date)], |row| row.get(0))?;
        if !done {
            waiting.push(date);
        }
    }
    Ok(waiting)
}

pub fn list(conn: &Connection) -> AppResult<Vec<Rule>> {
    let mut stmt = conn.prepare(&format!(
        "{SELECT_RULES} ORDER BY r.status, r.title COLLATE NOCASE"
    ))?;
    let mut rules: Vec<Rule> = stmt.query_map([], read_rule)?.collect::<Result<_, _>>()?;

    // Look far enough ahead to find the next date even for yearly rules.
    let horizon = dates::today() + chrono::Months::new(24);
    for rule in &mut rules {
        rule.next_due_on = pending(conn, rule, horizon)?
            .first()
            .copied()
            .map(dates::format);
    }
    Ok(rules)
}

/// Everything due on or before `until`, oldest first.
pub fn upcoming(conn: &Connection, until: NaiveDate) -> AppResult<Vec<Occurrence>> {
    let today = dates::today();
    let mut stmt = conn.prepare(&format!("{SELECT_RULES} WHERE r.status = 'active'"))?;
    let rules: Vec<Rule> = stmt.query_map([], read_rule)?.collect::<Result<_, _>>()?;

    let mut due = Vec::new();
    for rule in &rules {
        for date in pending(conn, rule, until)? {
            due.push(Occurrence {
                rule_id: rule.id,
                kind: rule.kind.clone(),
                title: rule.title.clone(),
                amount: rule.amount,
                currency: rule.currency.clone(),
                account_name: rule.account_name.clone(),
                category_name: rule.category_name.clone(),
                due_on: dates::format(date),
                overdue: date < today,
            });
        }
    }
    due.sort_by(|a, b| a.due_on.cmp(&b.due_on).then_with(|| a.title.cmp(&b.title)));
    Ok(due)
}

pub fn save(conn: &Connection, input: RuleInput) -> AppResult<i64> {
    let title = required(&input.title, "The title")?;
    positive(input.amount, "The amount")?;
    if input.kind != "income" && input.kind != "expense" {
        return Err(AppError::invalid(
            "A recurring payment is income or an expense.",
        ));
    }
    Frequency::from_code(&input.frequency)?;
    if input.interval_count == 0 {
        return Err(AppError::invalid("The interval must be at least 1."));
    }
    let start = dates::parse(&input.start_on)?;
    if let Some(end) = &input.end_on {
        if dates::parse(end)? < start {
            return Err(AppError::invalid("The end date is before the start date."));
        }
    }
    if let Some(category_id) = input.category_id {
        if categories::kind_of(conn, category_id)? != input.kind {
            return Err(AppError::invalid(
                "The category does not match the type of payment.",
            ));
        }
    }
    let currency = accounts::currency_of(conn, input.account_id)?;

    match input.id {
        None => {
            conn.execute(
                "INSERT INTO recurring_rules
                     (kind, title, amount, currency, account_id, category_id, frequency,
                      interval_count, start_on, end_on)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
                params![
                    input.kind,
                    title,
                    input.amount,
                    currency,
                    input.account_id,
                    input.category_id,
                    input.frequency,
                    input.interval_count,
                    input.start_on,
                    input.end_on,
                ],
            )?;
            Ok(conn.last_insert_rowid())
        }
        Some(id) => {
            let changed = conn.execute(
                "UPDATE recurring_rules
                 SET kind = ?1, title = ?2, amount = ?3, currency = ?4, account_id = ?5,
                     category_id = ?6, frequency = ?7, interval_count = ?8, start_on = ?9,
                     end_on = ?10
                 WHERE id = ?11",
                params![
                    input.kind,
                    title,
                    input.amount,
                    currency,
                    input.account_id,
                    input.category_id,
                    input.frequency,
                    input.interval_count,
                    input.start_on,
                    input.end_on,
                    id,
                ],
            )?;
            if changed == 0 {
                return Err(AppError::NotFound("That recurring payment"));
            }
            Ok(id)
        }
    }
}

fn find(conn: &Connection, rule_id: i64) -> AppResult<Rule> {
    conn.query_row(
        &format!("{SELECT_RULES} WHERE r.id = ?1"),
        [rule_id],
        read_rule,
    )
    .optional()?
    .ok_or(AppError::NotFound("That recurring payment"))
}

/// Confirms `due_on` really is an occurrence of the rule.
fn ensure_scheduled(rule: &Rule, due_on: NaiveDate) -> AppResult<()> {
    let start = dates::parse(&rule.start_on)?;
    let frequency = Frequency::from_code(&rule.frequency)?;
    let matches =
        dates::occurrences_between(start, frequency, rule.interval_count, due_on, due_on, 1);
    if matches.is_empty() {
        return Err(AppError::invalid(
            "That date is not on this payment's schedule.",
        ));
    }
    Ok(())
}

/// Records one occurrence as a real transaction. `amount` lets the user
/// correct the figure for bills that vary.
pub fn post(conn: &Connection, rule_id: i64, due_on: &str, amount: Option<i64>) -> AppResult<i64> {
    let rule = find(conn, rule_id)?;
    ensure_scheduled(&rule, dates::parse(due_on)?)?;
    let amount = positive(amount.unwrap_or(rule.amount), "The amount")?;

    let inserted = conn.execute(
        "INSERT INTO transactions
             (kind, title, amount, currency, account_id, category_id, occurred_on,
              recurring_id, recurring_due_on)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?7)",
        params![
            rule.kind,
            rule.title,
            amount,
            rule.currency,
            rule.account_id,
            rule.category_id,
            due_on,
            rule_id,
        ],
    );
    match inserted {
        Ok(_) => Ok(conn.last_insert_rowid()),
        Err(error) if categories::is_unique_violation(&error) => Err(AppError::invalid(
            "This payment has already been recorded for that date.",
        )),
        Err(error) => Err(error.into()),
    }
}

/// Marks one occurrence as deliberately not happening.
pub fn skip(conn: &Connection, rule_id: i64, due_on: &str) -> AppResult<()> {
    let rule = find(conn, rule_id)?;
    ensure_scheduled(&rule, dates::parse(due_on)?)?;
    conn.execute(
        "INSERT OR IGNORE INTO recurring_skips (recurring_id, due_on) VALUES (?1, ?2)",
        params![rule_id, due_on],
    )?;
    Ok(())
}

pub fn set_status(conn: &Connection, rule_id: i64, status: &str) -> AppResult<()> {
    if !["active", "paused", "ended"].contains(&status) {
        return Err(AppError::invalid("Unknown status."));
    }
    conn.execute(
        "UPDATE recurring_rules SET status = ?1 WHERE id = ?2",
        params![status, rule_id],
    )?;
    Ok(())
}

#[tauri::command]
pub fn recurring_list(state: State<'_, AppState>) -> AppResult<Vec<Rule>> {
    state.read(list)
}

#[tauri::command]
pub fn recurring_upcoming(state: State<'_, AppState>, until: String) -> AppResult<Vec<Occurrence>> {
    let until = dates::parse(&until)?;
    state.read(|conn| upcoming(conn, until))
}

#[tauri::command]
pub fn recurring_save(state: State<'_, AppState>, input: RuleInput) -> AppResult<i64> {
    state.write(|tx| save(tx, input))
}

#[tauri::command]
pub fn recurring_post(
    state: State<'_, AppState>,
    rule_id: i64,
    due_on: String,
    amount: Option<i64>,
) -> AppResult<i64> {
    state.write(|tx| post(tx, rule_id, &due_on, amount))
}

#[tauri::command]
pub fn recurring_skip(state: State<'_, AppState>, rule_id: i64, due_on: String) -> AppResult<()> {
    state.write(|tx| skip(tx, rule_id, &due_on))
}

#[tauri::command]
pub fn recurring_set_status(
    state: State<'_, AppState>,
    rule_id: i64,
    status: String,
) -> AppResult<()> {
    state.write(|tx| set_status(tx, rule_id, &status))
}

/// Deletes a rule. Transactions it already produced are kept.
#[tauri::command]
pub fn recurring_delete(state: State<'_, AppState>, rule_id: i64) -> AppResult<()> {
    state.write(|tx| {
        Ok(tx
            .execute("DELETE FROM recurring_rules WHERE id = ?1", [rule_id])
            .map(|_| ())?)
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::test_connection;
    use crate::services::accounts::tests::account;

    fn rent(conn: &Connection, account_id: i64) -> i64 {
        save(
            conn,
            RuleInput {
                id: None,
                kind: "expense".into(),
                title: "Rent".into(),
                amount: 2_500_000,
                account_id,
                category_id: None,
                frequency: "monthly".into(),
                interval_count: 1,
                start_on: "2026-01-05".into(),
                end_on: None,
            },
        )
        .unwrap()
    }

    fn due_dates(conn: &Connection, until: &str) -> Vec<String> {
        let list = upcoming(conn, dates::parse(until).unwrap()).unwrap();
        list.into_iter()
            .map(|occurrence| occurrence.due_on)
            .collect()
    }

    #[test]
    fn posting_twice_creates_one_transaction() {
        let conn = test_connection();
        let bank = account(&conn, "Bank", "INR", 0);
        let rule = rent(&conn, bank);

        post(&conn, rule, "2026-02-05", None).unwrap();
        let second = post(&conn, rule, "2026-02-05", None).unwrap_err();
        assert!(second.to_string().contains("already been recorded"));

        let count: i64 = conn
            .query_row("SELECT count(*) FROM transactions", [], |row| row.get(0))
            .unwrap();
        assert_eq!(count, 1);
    }

    #[test]
    fn listing_the_same_period_again_does_not_change_anything() {
        let conn = test_connection();
        let bank = account(&conn, "Bank", "INR", 0);
        rent(&conn, bank);

        let first = due_dates(&conn, "2026-03-31");
        let second = due_dates(&conn, "2026-03-31");
        assert_eq!(first, ["2026-01-05", "2026-02-05", "2026-03-05"]);
        assert_eq!(first, second);

        let count: i64 = conn
            .query_row("SELECT count(*) FROM transactions", [], |row| row.get(0))
            .unwrap();
        assert_eq!(count, 0);
    }

    #[test]
    fn posted_and_skipped_occurrences_leave_the_queue() {
        let conn = test_connection();
        let bank = account(&conn, "Bank", "INR", 0);
        let rule = rent(&conn, bank);

        post(&conn, rule, "2026-01-05", Some(2_600_000)).unwrap();
        skip(&conn, rule, "2026-02-05").unwrap();
        assert_eq!(due_dates(&conn, "2026-03-31"), ["2026-03-05"]);

        let amount: i64 = conn
            .query_row("SELECT amount FROM transactions", [], |row| row.get(0))
            .unwrap();
        assert_eq!(amount, 2_600_000);
    }

    #[test]
    fn dates_off_the_schedule_are_refused() {
        let conn = test_connection();
        let bank = account(&conn, "Bank", "INR", 0);
        let rule = rent(&conn, bank);
        assert!(post(&conn, rule, "2026-02-06", None).is_err());
        assert!(skip(&conn, rule, "2025-12-05").is_err());
    }

    #[test]
    fn paused_and_ended_rules_produce_nothing() {
        let conn = test_connection();
        let bank = account(&conn, "Bank", "INR", 0);
        let rule = rent(&conn, bank);
        set_status(&conn, rule, "paused").unwrap();
        assert!(due_dates(&conn, "2026-12-31").is_empty());
    }

    #[test]
    fn the_end_date_closes_the_schedule() {
        let conn = test_connection();
        let bank = account(&conn, "Bank", "INR", 0);
        let rule = rent(&conn, bank);
        conn.execute(
            "UPDATE recurring_rules SET end_on = '2026-02-28' WHERE id = ?1",
            [rule],
        )
        .unwrap();
        assert_eq!(due_dates(&conn, "2026-12-31"), ["2026-01-05", "2026-02-05"]);
    }
}
