//! User preferences. These are stored inside the database, so they are
//! encrypted and backed up along with everything else.

use std::collections::HashMap;

use rusqlite::{params, Connection};
use tauri::State;

use crate::domain::currency;
use crate::error::{AppError, AppResult};
use crate::state::AppState;

/// The only keys the interface may write. Anything else is rejected.
const KEYS: &[&str] = &[
    "theme",
    "default_currency",
    "number_locale",
    "date_format",
    "financial_year_start_month",
    "landing_page",
    "dashboard_widgets",
    "auto_lock_minutes",
    "date_format",
    "notifications_enabled",
    "notify_days_before",
];

pub fn all(conn: &Connection) -> AppResult<HashMap<String, String>> {
    let mut stmt = conn.prepare("SELECT key, value FROM settings")?;
    let rows = stmt.query_map([], |row| Ok((row.get(0)?, row.get(1)?)))?;
    Ok(rows.collect::<Result<_, _>>()?)
}

pub fn set(conn: &Connection, key: &str, value: &str) -> AppResult<()> {
    if !KEYS.contains(&key) {
        return Err(AppError::invalid(format!("\"{key}\" is not a setting.")));
    }
    match key {
        "default_currency" => currency::ensure_known(value)?,
        "theme" if !["light", "dark", "amoled", "system"].contains(&value) => {
            return Err(AppError::invalid(
                "The theme is light, dark, AMOLED dark or system.",
            ));
        }
        "financial_year_start_month" if !matches!(value.parse::<u8>(), Ok(1..=12)) => {
            return Err(AppError::invalid(
                "The financial year starts in a month from 1 to 12.",
            ));
        }
        _ => {}
    }
    conn.execute(
        "INSERT INTO settings (key, value) VALUES (?1, ?2)
         ON CONFLICT (key) DO UPDATE SET value = excluded.value",
        params![key, value],
    )?;
    Ok(())
}

#[tauri::command]
pub fn settings_all(state: State<'_, AppState>) -> AppResult<HashMap<String, String>> {
    state.read(all)
}

#[tauri::command]
pub fn setting_set(state: State<'_, AppState>, key: String, value: String) -> AppResult<()> {
    state.write(|tx| set(tx, &key, &value))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::test_connection;

    #[test]
    fn settings_are_saved_and_overwritten() {
        let conn = test_connection();
        set(&conn, "theme", "dark").unwrap();
        set(&conn, "theme", "amoled").unwrap();
        set(&conn, "theme", "light").unwrap();
        assert_eq!(all(&conn).unwrap()["theme"], "light");
    }

    #[test]
    fn unknown_keys_and_bad_values_are_refused() {
        let conn = test_connection();
        assert!(set(&conn, "telemetry", "on").is_err());
        assert!(set(&conn, "theme", "neon").is_err());
        assert!(set(&conn, "default_currency", "ZZZ").is_err());
        assert!(set(&conn, "financial_year_start_month", "13").is_err());
    }
}
