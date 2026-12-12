//! Accounts and wallets.

use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use tauri::State;

use super::{optional, required};
use crate::domain::{currency, dates};
use crate::error::{AppError, AppResult};
use crate::state::AppState;

const KINDS: &[&str] = &[
    "savings",
    "current",
    "cash",
    "wallet",
    "credit_card",
    "fixed_deposit",
    "investment",
    // Money owed on a loan. EMIs bring its negative balance back to zero.
    "loan",
    // Money between you and one person: positive means they owe you.
    "person",
    "custom",
];

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Account {
    id: i64,
    name: String,
    kind: String,
    currency: String,
    opening_balance: i64,
    opening_date: String,
    institution: Option<String>,
    description: Option<String>,
    archived: bool,
    /// Opening balance plus everything that has happened since.
    balance: i64,
}

#[derive(Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AccountInput {
    /// Missing for a new account.
    pub id: Option<i64>,
    pub name: String,
    pub kind: String,
    pub currency: String,
    pub opening_balance: i64,
    pub opening_date: String,
    pub institution: Option<String>,
    pub description: Option<String>,
}

pub fn list(conn: &Connection, include_archived: bool) -> AppResult<Vec<Account>> {
    let mut stmt = conn.prepare(
        "SELECT a.id, a.name, a.kind, a.currency, a.opening_balance, a.opening_date,
                a.institution, a.description, a.archived, b.balance
         FROM accounts a
         JOIN account_balances b ON b.account_id = a.id
         WHERE a.archived = 0 OR ?1
         ORDER BY a.archived, a.name COLLATE NOCASE",
    )?;
    let rows = stmt.query_map([include_archived], |row| {
        Ok(Account {
            id: row.get(0)?,
            name: row.get(1)?,
            kind: row.get(2)?,
            currency: row.get(3)?,
            opening_balance: row.get(4)?,
            opening_date: row.get(5)?,
            institution: row.get(6)?,
            description: row.get(7)?,
            archived: row.get(8)?,
            balance: row.get(9)?,
        })
    })?;
    Ok(rows.collect::<Result<_, _>>()?)
}

/// The kind of an account, such as "loan" or "person".
pub fn kind_of(conn: &Connection, id: i64) -> AppResult<String> {
    conn.query_row("SELECT kind FROM accounts WHERE id = ?1", [id], |row| {
        row.get(0)
    })
    .optional()?
    .ok_or(AppError::NotFound("That account"))
}

/// The currency an account is held in.
pub fn currency_of(conn: &Connection, id: i64) -> AppResult<String> {
    conn.query_row("SELECT currency FROM accounts WHERE id = ?1", [id], |row| {
        row.get(0)
    })
    .optional()?
    .ok_or(AppError::NotFound("That account"))
}

pub fn save(conn: &Connection, input: AccountInput) -> AppResult<i64> {
    let name = required(&input.name, "The account name")?;
    if !KINDS.contains(&input.kind.as_str()) {
        return Err(AppError::invalid("Choose an account type from the list."));
    }
    currency::ensure_known(&input.currency)?;
    dates::parse(&input.opening_date)?;

    let Some(id) = input.id else {
        conn.execute(
            "INSERT INTO accounts (name, kind, currency, opening_balance, opening_date,
                                   institution, description)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
            params![
                name,
                input.kind,
                input.currency,
                input.opening_balance,
                input.opening_date,
                optional(input.institution),
                optional(input.description),
            ],
        )?;
        return Ok(conn.last_insert_rowid());
    };

    // Changing the currency would silently relabel every amount already
    // recorded against the account, so it is only allowed while it is empty.
    if currency_of(conn, id)? != input.currency && has_activity(conn, id)? {
        return Err(AppError::invalid(
            "This account already has transactions, so its currency cannot be changed. \
             Create a new account in the other currency instead.",
        ));
    }

    conn.execute(
        "UPDATE accounts
         SET name = ?1, kind = ?2, currency = ?3, opening_balance = ?4, opening_date = ?5,
             institution = ?6, description = ?7
         WHERE id = ?8",
        params![
            name,
            input.kind,
            input.currency,
            input.opening_balance,
            input.opening_date,
            optional(input.institution),
            optional(input.description),
            id,
        ],
    )?;
    Ok(id)
}

fn has_activity(conn: &Connection, id: i64) -> AppResult<bool> {
    Ok(conn.query_row(
        "SELECT EXISTS (SELECT 1 FROM transactions WHERE account_id = ?1 OR to_account_id = ?1)
             OR EXISTS (SELECT 1 FROM recurring_rules WHERE account_id = ?1)",
        [id],
        |row| row.get(0),
    )?)
}

pub fn set_archived(conn: &Connection, id: i64, archived: bool) -> AppResult<()> {
    let changed = conn.execute(
        "UPDATE accounts SET archived = ?1 WHERE id = ?2",
        params![archived, id],
    )?;
    if changed == 0 {
        return Err(AppError::NotFound("That account"));
    }
    Ok(())
}

/// Accounts with history can only be archived, so past records stay intact.
pub fn delete(conn: &Connection, id: i64) -> AppResult<()> {
    if has_activity(conn, id)? {
        return Err(AppError::invalid(
            "This account has transactions or recurring payments. Archive it instead, \
             or delete those first.",
        ));
    }
    conn.execute("DELETE FROM accounts WHERE id = ?1", [id])?;
    Ok(())
}

#[tauri::command]
pub fn accounts_list(
    state: State<'_, AppState>,
    include_archived: bool,
) -> AppResult<Vec<Account>> {
    state.read(|conn| list(conn, include_archived))
}

#[tauri::command]
pub fn account_save(state: State<'_, AppState>, input: AccountInput) -> AppResult<i64> {
    state.write(|tx| save(tx, input))
}

#[tauri::command]
pub fn account_set_archived(state: State<'_, AppState>, id: i64, archived: bool) -> AppResult<()> {
    state.write(|tx| set_archived(tx, id, archived))
}

#[tauri::command]
pub fn account_delete(state: State<'_, AppState>, id: i64) -> AppResult<()> {
    state.write(|tx| delete(tx, id))
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;
    use crate::db::test_connection;

    /// Adds an account and returns its id. Shared with other test modules.
    pub(crate) fn account(conn: &Connection, name: &str, currency: &str, opening: i64) -> i64 {
        save(
            conn,
            AccountInput {
                id: None,
                name: name.into(),
                kind: "savings".into(),
                currency: currency.into(),
                opening_balance: opening,
                opening_date: "2026-01-01".into(),
                institution: None,
                description: None,
            },
        )
        .unwrap()
    }

    #[test]
    fn a_new_account_starts_at_its_opening_balance() {
        let conn = test_connection();
        account(&conn, "Savings", "INR", 250_000);
        let accounts = list(&conn, false).unwrap();
        assert_eq!(accounts[0].balance, 250_000);
    }

    #[test]
    fn unknown_currencies_and_blank_names_are_refused() {
        let conn = test_connection();
        let valid = AccountInput {
            id: None,
            name: "Cash".into(),
            kind: "cash".into(),
            currency: "INR".into(),
            opening_balance: 0,
            opening_date: "2026-01-01".into(),
            institution: None,
            description: None,
        };
        assert!(save(
            &conn,
            AccountInput {
                name: "  ".into(),
                ..valid.clone()
            }
        )
        .is_err());
        assert!(save(
            &conn,
            AccountInput {
                currency: "ABC".into(),
                ..valid.clone()
            }
        )
        .is_err());
        assert!(save(&conn, valid).is_ok());
    }

    #[test]
    fn archived_accounts_are_hidden_unless_asked_for() {
        let conn = test_connection();
        let id = account(&conn, "Old wallet", "INR", 0);
        set_archived(&conn, id, true).unwrap();
        assert!(list(&conn, false).unwrap().is_empty());
        assert_eq!(list(&conn, true).unwrap().len(), 1);
    }
}
