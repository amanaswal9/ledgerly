//! Savings goals.
//!
//! Putting money towards a goal is an allocation: it earmarks money you
//! already have. It is not an expense and it does not change any account
//! balance, so contributions live in their own table.

use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use tauri::State;

use super::{optional, positive, required};
use crate::domain::{currency, dates};
use crate::error::{AppError, AppResult};
use crate::state::AppState;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Goal {
    id: i64,
    name: String,
    target_amount: i64,
    currency: String,
    target_date: Option<String>,
    account_id: Option<i64>,
    account_name: Option<String>,
    description: Option<String>,
    archived: bool,
    /// Sum of all contributions and withdrawals.
    saved: i64,
    /// Net amount set aside over the last 90 days, used to estimate when the
    /// goal will be reached at the current pace.
    saved_last_90_days: i64,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GoalInput {
    pub id: Option<i64>,
    pub name: String,
    pub target_amount: i64,
    pub currency: String,
    pub target_date: Option<String>,
    pub account_id: Option<i64>,
    pub description: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Contribution {
    id: i64,
    amount: i64,
    occurred_on: String,
    note: Option<String>,
}

pub fn list(conn: &Connection, include_archived: bool) -> AppResult<Vec<Goal>> {
    let since = dates::format(dates::today() - chrono::Days::new(90));
    let mut stmt = conn.prepare(
        "SELECT g.id, g.name, g.target_amount, g.currency, g.target_date, g.account_id, a.name,
                g.description, g.archived,
                ifnull((SELECT sum(amount) FROM goal_contributions WHERE goal_id = g.id), 0),
                ifnull((SELECT sum(amount) FROM goal_contributions
                        WHERE goal_id = g.id AND occurred_on >= ?2), 0)
         FROM goals g
         LEFT JOIN accounts a ON a.id = g.account_id
         WHERE g.archived = 0 OR ?1
         ORDER BY g.archived, g.target_date IS NULL, g.target_date, g.name COLLATE NOCASE",
    )?;
    let rows = stmt.query_map(params![include_archived, since], |row| {
        Ok(Goal {
            id: row.get(0)?,
            name: row.get(1)?,
            target_amount: row.get(2)?,
            currency: row.get(3)?,
            target_date: row.get(4)?,
            account_id: row.get(5)?,
            account_name: row.get(6)?,
            description: row.get(7)?,
            archived: row.get(8)?,
            saved: row.get(9)?,
            saved_last_90_days: row.get(10)?,
        })
    })?;
    Ok(rows.collect::<Result<_, _>>()?)
}

pub fn save(conn: &Connection, input: GoalInput) -> AppResult<i64> {
    let name = required(&input.name, "The goal name")?;
    positive(input.target_amount, "The target amount")?;
    currency::ensure_known(&input.currency)?;
    if let Some(date) = &input.target_date {
        dates::parse(date)?;
    }
    if let Some(account_id) = input.account_id {
        if super::accounts::currency_of(conn, account_id)? != input.currency {
            return Err(AppError::invalid(
                "The linked account uses a different currency from the goal.",
            ));
        }
    }

    match input.id {
        None => {
            conn.execute(
                "INSERT INTO goals (name, target_amount, currency, target_date, account_id, description)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
                params![
                    name,
                    input.target_amount,
                    input.currency,
                    input.target_date,
                    input.account_id,
                    optional(input.description),
                ],
            )?;
            Ok(conn.last_insert_rowid())
        }
        Some(id) => {
            // The currency is fixed once money has been set aside in it.
            let existing: String = conn
                .query_row("SELECT currency FROM goals WHERE id = ?1", [id], |row| {
                    row.get(0)
                })
                .optional()?
                .ok_or(AppError::NotFound("That goal"))?;
            if existing != input.currency && !contributions(conn, id)?.is_empty() {
                return Err(AppError::invalid(
                    "This goal already has contributions, so its currency cannot be changed.",
                ));
            }
            conn.execute(
                "UPDATE goals
                 SET name = ?1, target_amount = ?2, currency = ?3, target_date = ?4,
                     account_id = ?5, description = ?6
                 WHERE id = ?7",
                params![
                    name,
                    input.target_amount,
                    input.currency,
                    input.target_date,
                    input.account_id,
                    optional(input.description),
                    id,
                ],
            )?;
            Ok(id)
        }
    }
}

/// Adds to a goal, or takes money back out when `amount` is negative.
pub fn contribute(
    conn: &Connection,
    goal_id: i64,
    amount: i64,
    occurred_on: &str,
    note: Option<String>,
) -> AppResult<i64> {
    dates::parse(occurred_on)?;
    if amount == 0 {
        return Err(AppError::invalid("Enter an amount other than zero."));
    }

    let saved: i64 = conn
        .query_row(
            "SELECT ifnull((SELECT sum(amount) FROM goal_contributions WHERE goal_id = g.id), 0)
             FROM goals g WHERE g.id = ?1",
            [goal_id],
            |row| row.get(0),
        )
        .optional()?
        .ok_or(AppError::NotFound("That goal"))?;
    if saved + amount < 0 {
        return Err(AppError::invalid(
            "You cannot withdraw more than the goal holds.",
        ));
    }

    conn.execute(
        "INSERT INTO goal_contributions (goal_id, amount, occurred_on, note) VALUES (?1, ?2, ?3, ?4)",
        params![goal_id, amount, occurred_on, optional(note)],
    )?;
    Ok(conn.last_insert_rowid())
}

pub fn contributions(conn: &Connection, goal_id: i64) -> AppResult<Vec<Contribution>> {
    let mut stmt = conn.prepare(
        "SELECT id, amount, occurred_on, note FROM goal_contributions
         WHERE goal_id = ?1 ORDER BY occurred_on DESC, id DESC",
    )?;
    let rows = stmt.query_map([goal_id], |row| {
        Ok(Contribution {
            id: row.get(0)?,
            amount: row.get(1)?,
            occurred_on: row.get(2)?,
            note: row.get(3)?,
        })
    })?;
    Ok(rows.collect::<Result<_, _>>()?)
}

#[tauri::command]
pub fn goals_list(state: State<'_, AppState>, include_archived: bool) -> AppResult<Vec<Goal>> {
    state.read(|conn| list(conn, include_archived))
}

#[tauri::command]
pub fn goal_save(state: State<'_, AppState>, input: GoalInput) -> AppResult<i64> {
    state.write(|tx| save(tx, input))
}

#[tauri::command]
pub fn goal_contribute(
    state: State<'_, AppState>,
    goal_id: i64,
    amount: i64,
    occurred_on: String,
    note: Option<String>,
) -> AppResult<i64> {
    state.write(|tx| contribute(tx, goal_id, amount, &occurred_on, note))
}

#[tauri::command]
pub fn goal_contributions(
    state: State<'_, AppState>,
    goal_id: i64,
) -> AppResult<Vec<Contribution>> {
    state.read(|conn| contributions(conn, goal_id))
}

#[tauri::command]
pub fn goal_contribution_delete(state: State<'_, AppState>, id: i64) -> AppResult<()> {
    state.write(|tx| {
        Ok(tx
            .execute("DELETE FROM goal_contributions WHERE id = ?1", [id])
            .map(|_| ())?)
    })
}

#[tauri::command]
pub fn goal_set_archived(state: State<'_, AppState>, id: i64, archived: bool) -> AppResult<()> {
    state.write(|tx| {
        tx.execute(
            "UPDATE goals SET archived = ?1 WHERE id = ?2",
            params![archived, id],
        )?;
        Ok(())
    })
}

#[tauri::command]
pub fn goal_delete(state: State<'_, AppState>, id: i64) -> AppResult<()> {
    state.write(|tx| {
        Ok(tx
            .execute("DELETE FROM goals WHERE id = ?1", [id])
            .map(|_| ())?)
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::test_connection;

    fn goal(conn: &Connection) -> i64 {
        save(
            conn,
            GoalInput {
                id: None,
                name: "Emergency fund".into(),
                target_amount: 30_000_000,
                currency: "INR".into(),
                target_date: Some("2027-12-31".into()),
                account_id: None,
                description: None,
            },
        )
        .unwrap()
    }

    #[test]
    fn contributions_add_up_and_never_become_expenses() {
        let conn = test_connection();
        let id = goal(&conn);
        let today = dates::format(dates::today());
        contribute(&conn, id, 500_000, &today, None).unwrap();
        contribute(&conn, id, 250_000, &today, Some("bonus".into())).unwrap();
        contribute(&conn, id, -100_000, &today, None).unwrap();

        let goals = list(&conn, false).unwrap();
        assert_eq!(goals[0].saved, 650_000);
        assert_eq!(goals[0].saved_last_90_days, 650_000);

        let entries: i64 = conn
            .query_row("SELECT count(*) FROM transactions", [], |row| row.get(0))
            .unwrap();
        assert_eq!(entries, 0);
    }

    #[test]
    fn a_goal_cannot_be_overdrawn() {
        let conn = test_connection();
        let id = goal(&conn);
        contribute(&conn, id, 1_000, "2026-03-01", None).unwrap();
        assert!(contribute(&conn, id, -1_001, "2026-03-02", None).is_err());
        assert!(contribute(&conn, id, 0, "2026-03-02", None).is_err());
    }
}
