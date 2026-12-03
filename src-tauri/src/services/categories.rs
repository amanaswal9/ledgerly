//! Income and expense categories, one level of subcategories deep.

use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use tauri::State;

use super::required;
use crate::error::{AppError, AppResult};
use crate::state::AppState;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Category {
    id: i64,
    name: String,
    kind: String,
    parent_id: Option<i64>,
    archived: bool,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CategoryInput {
    pub id: Option<i64>,
    pub name: String,
    pub kind: String,
    pub parent_id: Option<i64>,
}

pub fn list(conn: &Connection) -> AppResult<Vec<Category>> {
    let mut stmt = conn.prepare(
        "SELECT id, name, kind, parent_id, archived
         FROM categories
         ORDER BY kind, ifnull(parent_id, id), parent_id IS NOT NULL, name COLLATE NOCASE",
    )?;
    let rows = stmt.query_map([], |row| {
        Ok(Category {
            id: row.get(0)?,
            name: row.get(1)?,
            kind: row.get(2)?,
            parent_id: row.get(3)?,
            archived: row.get(4)?,
        })
    })?;
    Ok(rows.collect::<Result<_, _>>()?)
}

/// Returns the kind of a category, or an error if it does not exist.
pub fn kind_of(conn: &Connection, id: i64) -> AppResult<String> {
    conn.query_row("SELECT kind FROM categories WHERE id = ?1", [id], |row| {
        row.get(0)
    })
    .optional()?
    .ok_or(AppError::NotFound("That category"))
}

pub fn save(conn: &Connection, input: CategoryInput) -> AppResult<i64> {
    let name = required(&input.name, "The category name")?;
    if input.kind != "income" && input.kind != "expense" {
        return Err(AppError::invalid("A category is either income or expense."));
    }

    if let Some(parent_id) = input.parent_id {
        let (parent_kind, grandparent): (String, Option<i64>) = conn
            .query_row(
                "SELECT kind, parent_id FROM categories WHERE id = ?1",
                [parent_id],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .optional()?
            .ok_or(AppError::NotFound("The parent category"))?;

        if parent_kind != input.kind {
            return Err(AppError::invalid(
                "A subcategory must be the same type as its parent.",
            ));
        }
        if grandparent.is_some() || input.id == Some(parent_id) {
            return Err(AppError::invalid(
                "Subcategories can only be one level deep.",
            ));
        }
    }

    let result = match input.id {
        None => conn.execute(
            "INSERT INTO categories (name, kind, parent_id) VALUES (?1, ?2, ?3)",
            params![name, input.kind, input.parent_id],
        ),
        Some(id) => conn.execute(
            "UPDATE categories SET name = ?1, parent_id = ?2 WHERE id = ?3 AND kind = ?4",
            params![name, input.parent_id, id, input.kind],
        ),
    };

    match result {
        Ok(0) => Err(AppError::NotFound("That category")),
        Ok(_) => Ok(input.id.unwrap_or_else(|| conn.last_insert_rowid())),
        Err(error) if is_unique_violation(&error) => Err(AppError::invalid(format!(
            "You already have a category called \"{name}\"."
        ))),
        Err(error) => Err(error.into()),
    }
}

/// True when SQLite rejected a row for breaking a unique index.
pub(crate) fn is_unique_violation(error: &rusqlite::Error) -> bool {
    matches!(
        error,
        rusqlite::Error::SqliteFailure(inner, _)
            if inner.code == rusqlite::ErrorCode::ConstraintViolation
    )
}

/// Archiving hides a category from pickers. Past transactions keep it.
pub fn set_archived(conn: &Connection, id: i64, archived: bool) -> AppResult<()> {
    conn.execute(
        "UPDATE categories SET archived = ?1 WHERE id = ?2 OR parent_id = ?2",
        params![archived, id],
    )?;
    Ok(())
}

#[tauri::command]
pub fn categories_list(state: State<'_, AppState>) -> AppResult<Vec<Category>> {
    state.read(list)
}

#[tauri::command]
pub fn category_save(state: State<'_, AppState>, input: CategoryInput) -> AppResult<i64> {
    state.write(|tx| save(tx, input))
}

#[tauri::command]
pub fn category_set_archived(state: State<'_, AppState>, id: i64, archived: bool) -> AppResult<()> {
    state.write(|tx| set_archived(tx, id, archived))
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;
    use crate::db::test_connection;

    /// Looks up one of the starter categories by name.
    pub(crate) fn category(conn: &Connection, name: &str) -> i64 {
        conn.query_row("SELECT id FROM categories WHERE name = ?1", [name], |row| {
            row.get(0)
        })
        .unwrap()
    }

    fn input(name: &str, kind: &str, parent_id: Option<i64>) -> CategoryInput {
        CategoryInput {
            id: None,
            name: name.into(),
            kind: kind.into(),
            parent_id,
        }
    }

    #[test]
    fn starter_categories_are_present() {
        let conn = test_connection();
        assert!(list(&conn).unwrap().len() >= 25);
    }

    #[test]
    fn duplicate_names_get_a_readable_error() {
        let conn = test_connection();
        let error = save(&conn, input("groceries", "expense", None)).unwrap_err();
        assert!(error.to_string().contains("already have a category"));
    }

    #[test]
    fn subcategories_stop_at_one_level() {
        let conn = test_connection();
        let parent = category(&conn, "Groceries");
        let child = save(&conn, input("Vegetables", "expense", Some(parent))).unwrap();
        assert!(save(&conn, input("Leafy", "expense", Some(child))).is_err());
        assert!(save(&conn, input("Stipend", "income", Some(parent))).is_err());
    }
}
