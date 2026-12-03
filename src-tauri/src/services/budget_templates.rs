//! Budget templates: a saved set of budgets that can be applied again.

use rusqlite::{params, Connection};
use serde::Serialize;
use tauri::State;

use super::{categories, required};
use crate::domain::dates;
use crate::error::{AppError, AppResult};
use crate::state::AppState;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Template {
    id: i64,
    name: String,
    lines: Vec<TemplateLine>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TemplateLine {
    name: String,
    period: String,
    currency: String,
    category_id: Option<i64>,
    category_name: Option<String>,
    amount: i64,
    carry_forward: bool,
}

pub fn list(conn: &Connection) -> AppResult<Vec<Template>> {
    let mut templates: Vec<Template> = conn
        .prepare("SELECT id, name FROM budget_templates ORDER BY name COLLATE NOCASE")?
        .query_map([], |row| {
            Ok(Template {
                id: row.get(0)?,
                name: row.get(1)?,
                lines: Vec::new(),
            })
        })?
        .collect::<Result<_, _>>()?;

    let mut lines = conn.prepare(
        "SELECT l.name, l.period, l.currency, l.category_id, c.name, l.amount, l.carry_forward
         FROM budget_template_lines l
         LEFT JOIN categories c ON c.id = l.category_id
         WHERE l.template_id = ?1
         ORDER BY l.currency, l.category_id IS NOT NULL, l.name COLLATE NOCASE",
    )?;
    for template in &mut templates {
        template.lines = lines
            .query_map([template.id], |row| {
                Ok(TemplateLine {
                    name: row.get(0)?,
                    period: row.get(1)?,
                    currency: row.get(2)?,
                    category_id: row.get(3)?,
                    category_name: row.get(4)?,
                    amount: row.get(5)?,
                    carry_forward: row.get(6)?,
                })
            })?
            .collect::<Result<_, _>>()?;
    }
    Ok(templates)
}

/// Saves the current weekly and monthly budgets as a template.
pub fn save_from_budgets(conn: &Connection, name: &str) -> AppResult<i64> {
    let name = required(name, "The template name")?;

    let inserted = conn.execute("INSERT INTO budget_templates (name) VALUES (?1)", [&name]);
    match inserted {
        Ok(_) => {}
        Err(error) if categories::is_unique_violation(&error) => {
            return Err(AppError::invalid(format!(
                "You already have a template called \"{name}\"."
            )));
        }
        Err(error) => return Err(error.into()),
    }
    let template_id = conn.last_insert_rowid();

    let copied = conn.execute(
        "INSERT INTO budget_template_lines
             (template_id, name, period, currency, category_id, amount, carry_forward)
         SELECT ?1, name, period, currency, category_id, amount, carry_forward
         FROM budgets
         WHERE archived = 0 AND period IN ('weekly', 'monthly')",
        [template_id],
    )?;
    if copied == 0 {
        return Err(AppError::invalid(
            "There are no weekly or monthly budgets to save as a template yet.",
        ));
    }
    Ok(template_id)
}

/// Creates budgets from a template, starting on `start_on`. A line is skipped
/// when a matching budget is already in place, so applying a template twice
/// does not double anything up. Returns how many budgets were created.
pub fn apply(conn: &Connection, template_id: i64, start_on: &str) -> AppResult<usize> {
    dates::parse(start_on)?;
    let created = conn.execute(
        "INSERT INTO budgets (name, period, start_on, currency, category_id, amount, carry_forward)
         SELECT l.name, l.period, ?2, l.currency, l.category_id, l.amount, l.carry_forward
         FROM budget_template_lines l
         WHERE l.template_id = ?1
           AND NOT EXISTS (
               SELECT 1 FROM budgets b
               WHERE b.archived = 0 AND b.period = l.period AND b.currency = l.currency
                 AND b.category_id IS l.category_id)",
        params![template_id, start_on],
    )?;
    Ok(created)
}

pub fn delete(conn: &Connection, template_id: i64) -> AppResult<()> {
    conn.execute("DELETE FROM budget_templates WHERE id = ?1", [template_id])?;
    Ok(())
}

#[tauri::command]
pub fn budget_templates_list(state: State<'_, AppState>) -> AppResult<Vec<Template>> {
    state.read(list)
}

#[tauri::command]
pub fn budget_template_save(state: State<'_, AppState>, name: String) -> AppResult<i64> {
    state.write(|tx| save_from_budgets(tx, &name))
}

#[tauri::command]
pub fn budget_template_apply(
    state: State<'_, AppState>,
    template_id: i64,
    start_on: String,
) -> AppResult<usize> {
    state.write(|tx| apply(tx, template_id, &start_on))
}

#[tauri::command]
pub fn budget_template_delete(state: State<'_, AppState>, template_id: i64) -> AppResult<()> {
    state.write(|tx| delete(tx, template_id))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::test_connection;
    use crate::services::budgets::{self, BudgetInput};
    use crate::services::categories::tests::category;

    fn budget(conn: &Connection, name: &str, category_id: Option<i64>, period: &str) {
        budgets::save(
            conn,
            BudgetInput {
                id: None,
                name: name.into(),
                period: period.into(),
                start_on: "2026-01-01".into(),
                end_on: (period == "custom").then(|| "2026-01-31".to_owned()),
                currency: "INR".into(),
                category_id,
                amount: 1_000_000,
                carry_forward: false,
            },
        )
        .unwrap();
    }

    fn budget_count(conn: &Connection) -> i64 {
        conn.query_row("SELECT count(*) FROM budgets", [], |row| row.get(0))
            .unwrap()
    }

    #[test]
    fn a_template_keeps_repeating_budgets_only() {
        let conn = test_connection();
        budget(&conn, "Food", Some(category(&conn, "Groceries")), "monthly");
        budget(&conn, "Everything", None, "weekly");
        budget(&conn, "Trip", Some(category(&conn, "Travel")), "custom");

        save_from_budgets(&conn, "Normal month").unwrap();
        let templates = list(&conn).unwrap();
        assert_eq!(templates[0].lines.len(), 2);
    }

    #[test]
    fn applying_fills_gaps_without_duplicating() {
        let conn = test_connection();
        let groceries = category(&conn, "Groceries");
        budget(&conn, "Food", Some(groceries), "monthly");
        budget(&conn, "Everything", None, "monthly");
        let template = save_from_budgets(&conn, "Normal month").unwrap();

        // Nothing is missing yet, so nothing is created.
        assert_eq!(apply(&conn, template, "2026-06-01").unwrap(), 0);

        conn.execute("DELETE FROM budgets", []).unwrap();
        assert_eq!(apply(&conn, template, "2026-06-01").unwrap(), 2);
        assert_eq!(apply(&conn, template, "2026-06-01").unwrap(), 0);
        assert_eq!(budget_count(&conn), 2);
    }

    #[test]
    fn empty_and_duplicate_templates_are_refused() {
        let mut conn = test_connection();

        // Run in a transaction, as the command does, so the failed attempt
        // leaves no empty template behind.
        let tx = conn.transaction().unwrap();
        assert!(save_from_budgets(&tx, "Empty").is_err());
        drop(tx);
        assert!(list(&conn).unwrap().is_empty());

        budget(&conn, "Everything", None, "monthly");
        save_from_budgets(&conn, "Normal month").unwrap();
        let error = save_from_budgets(&conn, "normal MONTH").unwrap_err();
        assert!(error.to_string().contains("already have a template"));
    }
}
