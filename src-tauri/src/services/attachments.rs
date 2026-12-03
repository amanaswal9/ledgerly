//! Receipts attached to transactions.
//!
//! Files are stored inside the database rather than beside it. That keeps
//! them encrypted with the rest of the data and means a backup is complete on
//! its own. The price is size, so there is a limit per file.

use rusqlite::{params, Connection, OptionalExtension};
use serde::Serialize;
use tauri::ipc::Response;
use tauri::{AppHandle, State};
use tauri_plugin_fs::FilePath;

use super::files;
use crate::error::{AppError, AppResult};
use crate::state::AppState;

/// Largest file that may be attached: 5 MB.
const MAX_BYTES: u64 = 5 * 1024 * 1024;

/// Most receipts one transaction may carry.
const MAX_PER_TRANSACTION: i64 = 5;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Attachment {
    id: i64,
    file_name: String,
    mime_type: String,
    size_bytes: i64,
    added_at: String,
}

/// The type of a receipt and its usual extension, decided by the first bytes
/// of the file. Names are not trusted, and Android does not supply one.
fn detect_type(content: &[u8]) -> AppResult<(&'static str, &'static str)> {
    if content.starts_with(&[0xFF, 0xD8, 0xFF]) {
        Ok(("image/jpeg", "jpg"))
    } else if content.starts_with(b"\x89PNG\r\n\x1a\n") {
        Ok(("image/png", "png"))
    } else if content.starts_with(b"RIFF") && content.get(8..12) == Some(b"WEBP") {
        Ok(("image/webp", "webp"))
    } else if content.starts_with(b"%PDF-") {
        Ok(("application/pdf", "pdf"))
    } else {
        Err(AppError::invalid(
            "Receipts can be JPEG, PNG or WebP images, or PDF files.",
        ))
    }
}

pub fn list(conn: &Connection, transaction_id: i64) -> AppResult<Vec<Attachment>> {
    let mut stmt = conn.prepare(
        "SELECT id, file_name, mime_type, size_bytes, added_at FROM attachments
         WHERE transaction_id = ?1 ORDER BY id",
    )?;
    let rows = stmt.query_map([transaction_id], |row| {
        Ok(Attachment {
            id: row.get(0)?,
            file_name: row.get(1)?,
            mime_type: row.get(2)?,
            size_bytes: row.get(3)?,
            added_at: row.get(4)?,
        })
    })?;
    Ok(rows.collect::<Result<_, _>>()?)
}

/// Stores a receipt. Without a name it is called "Receipt", with the
/// extension that matches its type.
pub fn add(
    conn: &Connection,
    transaction_id: i64,
    file_name: Option<&str>,
    content: &[u8],
) -> AppResult<i64> {
    if content.is_empty() {
        return Err(AppError::invalid("That file is empty."));
    }
    if content.len() as u64 > MAX_BYTES {
        return Err(AppError::invalid(
            "That file is larger than 5 MB. Attach a smaller photo or scan.",
        ));
    }
    let (mime_type, extension) = detect_type(content)?;
    let file_name = match file_name {
        Some(name) => name.to_owned(),
        None => format!("Receipt.{extension}"),
    };

    let existing: Option<i64> = conn
        .query_row(
            "SELECT (SELECT count(*) FROM attachments WHERE transaction_id = t.id)
             FROM transactions t WHERE t.id = ?1",
            [transaction_id],
            |row| row.get(0),
        )
        .optional()?;
    match existing {
        None => return Err(AppError::NotFound("That transaction")),
        Some(count) if count >= MAX_PER_TRANSACTION => {
            return Err(AppError::invalid(format!(
                "A transaction can hold up to {MAX_PER_TRANSACTION} receipts."
            )));
        }
        Some(_) => {}
    }

    conn.execute(
        "INSERT INTO attachments (transaction_id, file_name, mime_type, size_bytes, content)
         VALUES (?1, ?2, ?3, ?4, ?5)",
        params![
            transaction_id,
            file_name,
            mime_type,
            content.len() as i64,
            content
        ],
    )?;
    Ok(conn.last_insert_rowid())
}

/// The stored bytes of one attachment.
pub fn content(conn: &Connection, id: i64) -> AppResult<Vec<u8>> {
    conn.query_row(
        "SELECT content FROM attachments WHERE id = ?1",
        [id],
        |row| row.get(0),
    )
    .optional()?
    .ok_or(AppError::NotFound("That receipt"))
}

pub fn delete(conn: &Connection, id: i64) -> AppResult<()> {
    conn.execute("DELETE FROM attachments WHERE id = ?1", [id])?;
    Ok(())
}

#[tauri::command]
pub fn attachments_list(
    state: State<'_, AppState>,
    transaction_id: i64,
) -> AppResult<Vec<Attachment>> {
    state.read(|conn| list(conn, transaction_id))
}

#[tauri::command(async)]
pub fn attachment_add(
    app: AppHandle,
    state: State<'_, AppState>,
    transaction_id: i64,
    path: FilePath,
) -> AppResult<i64> {
    let content = files::read_up_to(&app, &path, MAX_BYTES + 1)?;
    let name = path
        .as_path()
        .and_then(|path| path.file_name())
        .and_then(|name| name.to_str());
    state.write(|tx| add(tx, transaction_id, name, &content))
}

/// Sends the raw bytes to the interface for an on-screen preview.
#[tauri::command]
pub fn attachment_content(state: State<'_, AppState>, id: i64) -> AppResult<Response> {
    state.read(|conn| content(conn, id)).map(Response::new)
}

/// Writes a copy of the attachment to a place the user picked.
#[tauri::command(async)]
pub fn attachment_save_copy(
    app: AppHandle,
    state: State<'_, AppState>,
    id: i64,
    path: FilePath,
) -> AppResult<()> {
    let bytes = state.read(|conn| content(conn, id))?;
    files::write(&app, &path, &bytes)
}

#[tauri::command]
pub fn attachment_delete(state: State<'_, AppState>, id: i64) -> AppResult<()> {
    state.write(|tx| delete(tx, id))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::test_connection;
    use crate::services::accounts::tests::account;
    use crate::services::transactions::{self, tests::entry};

    fn expense(conn: &Connection) -> i64 {
        let bank = account(conn, "Bank", "INR", 0);
        transactions::save(conn, entry("expense", 500, bank, "2026-03-01")).unwrap()
    }

    const PNG: &[u8] = b"\x89PNG\r\n\x1a\n and some pixels";

    #[test]
    fn a_receipt_round_trips_and_goes_with_its_transaction() {
        let conn = test_connection();
        let id = expense(&conn);

        let attachment = add(&conn, id, Some("Bill.PNG"), PNG).unwrap();
        let listed = list(&conn, id).unwrap();
        assert_eq!(listed[0].file_name, "Bill.PNG");
        assert_eq!(listed[0].mime_type, "image/png");
        assert_eq!(content(&conn, attachment).unwrap(), PNG);

        transactions::delete(&conn, &[id]).unwrap();
        assert!(content(&conn, attachment).is_err());
    }

    #[test]
    fn a_receipt_without_a_name_gets_one_that_fits_its_type() {
        let conn = test_connection();
        let id = expense(&conn);
        add(&conn, id, None, b"%PDF-1.7 bill").unwrap();
        assert_eq!(list(&conn, id).unwrap()[0].file_name, "Receipt.pdf");
    }

    #[test]
    fn other_file_types_empty_files_and_large_files_are_refused() {
        let conn = test_connection();
        let id = expense(&conn);

        // A program renamed to look like a photo is still refused.
        assert!(add(&conn, id, Some("photo.png"), b"MZ program").is_err());
        assert!(add(&conn, id, Some("empty.pdf"), b"").is_err());

        let mut large = b"%PDF-".to_vec();
        large.resize(MAX_BYTES as usize + 1, 0);
        assert!(add(&conn, id, Some("large.pdf"), &large).is_err());
    }

    #[test]
    fn the_number_of_receipts_per_transaction_is_capped() {
        let conn = test_connection();
        let id = expense(&conn);
        for _ in 0..MAX_PER_TRANSACTION {
            add(&conn, id, None, PNG).unwrap();
        }
        assert!(add(&conn, id, None, PNG).is_err());
    }
}
