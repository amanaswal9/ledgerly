//! Commands the interface can call, grouped by feature.
//!
//! Each file keeps its database logic in plain functions that take a
//! connection, with thin `#[tauri::command]` wrappers on top. The plain
//! functions are what the tests exercise.

pub mod accounts;
pub mod attachments;
pub mod backup;
pub mod budget_templates;
pub mod budgets;
pub mod categories;
pub mod files;
pub mod goals;
pub mod investments;
pub mod portfolio;
pub mod recurring;
pub mod reports;
pub mod settings;
pub mod spreadsheet;
pub mod transactions;
pub mod vault;

use crate::error::{AppError, AppResult};

/// Trims optional text and turns blank strings into `None`.
pub(crate) fn optional(text: Option<String>) -> Option<String> {
    text.map(|value| value.trim().to_owned())
        .filter(|value| !value.is_empty())
}

/// Trims required text and rejects blank values.
pub(crate) fn required(text: &str, label: &str) -> AppResult<String> {
    let trimmed = text.trim();
    if trimmed.is_empty() {
        return Err(AppError::invalid(format!("{label} cannot be empty.")));
    }
    Ok(trimmed.to_owned())
}

/// Rejects zero and negative amounts.
pub(crate) fn positive(amount: i64, label: &str) -> AppResult<i64> {
    if amount <= 0 {
        return Err(AppError::invalid(format!(
            "{label} must be greater than zero."
        )));
    }
    Ok(amount)
}
