//! Backup, restore and a few facts about the database.
//!
//! A backup is the whole database sealed with a passphrase of its own. It is
//! always encrypted, including when the live data is not, because backups are
//! the copies that end up on USB sticks and in other people's cloud folders.

use std::fs;

use serde::Serialize;
use tauri::{AppHandle, State};
use tauri_plugin_fs::FilePath;
use zeroize::Zeroizing;

use super::files;
use crate::db::{self, PLAIN_FILE, VAULT_FILE};
use crate::error::{AppError, AppResult};
use crate::security::VaultKey;
use crate::state::AppState;

/// The largest backup that can be made or restored. The whole file is held in
/// memory, so without a limit a huge file could bring the device to a halt.
/// This leaves room for a couple of hundred receipts at their full size.
const MAX_BACKUP_BYTES: u64 = 1024 * 1024 * 1024;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DatabaseInfo {
    schema_version: usize,
    encrypted: bool,
    size_bytes: u64,
    /// Folder holding the data file, shown so users know what to back up.
    location: String,
    accounts: i64,
    transactions: i64,
}

#[tauri::command(async)]
pub fn backup_export(
    app: AppHandle,
    state: State<'_, AppState>,
    path: FilePath,
    passphrase: Zeroizing<String>,
) -> AppResult<()> {
    let mut slot = state.slot();
    let store = slot.as_mut().ok_or(AppError::Locked)?;

    let image = Zeroizing::new(store.image()?);
    let sealed = VaultKey::create(&passphrase)?.seal(&image)?;
    // Never hand out a backup that could not be restored later.
    if sealed.len() as u64 > MAX_BACKUP_BYTES {
        return Err(AppError::invalid(
            "Backups can be up to 1 GB. Remove some large receipts and try again.",
        ));
    }
    files::write(&app, &path, &sealed)
}

/// Replaces all current data with the contents of a backup file.
#[tauri::command(async)]
pub fn backup_restore(
    app: AppHandle,
    state: State<'_, AppState>,
    path: FilePath,
    passphrase: Zeroizing<String>,
) -> AppResult<()> {
    let blob = files::read_up_to(&app, &path, MAX_BACKUP_BYTES + 1)?;
    if blob.len() as u64 > MAX_BACKUP_BYTES {
        return Err(AppError::invalid(
            "That file is larger than 1 GB, which is more than a Ledgerly backup can be.",
        ));
    }
    let image = VaultKey::for_blob(&passphrase, &blob)?.open(&blob)?;

    let mut slot = state.slot();
    let store = slot.as_mut().ok_or(AppError::Locked)?;
    store.replace_contents(state.dir(), &image)
}

#[tauri::command]
pub fn database_info(state: State<'_, AppState>) -> AppResult<DatabaseInfo> {
    let slot = state.slot();
    let store = slot.as_ref().ok_or(AppError::Locked)?;

    let file = if store.is_encrypted() {
        VAULT_FILE
    } else {
        PLAIN_FILE
    };
    let size_bytes = fs::metadata(state.dir().join(file))
        .map(|meta| meta.len())
        .unwrap_or(0);
    let count = |table: &str| -> AppResult<i64> {
        Ok(store
            .conn()
            .query_row(&format!("SELECT count(*) FROM {table}"), [], |row| {
                row.get(0)
            })?)
    };

    Ok(DatabaseInfo {
        schema_version: db::schema_version(),
        encrypted: store.is_encrypted(),
        size_bytes,
        location: state.dir().display().to_string(),
        accounts: count("accounts")?,
        transactions: count("transactions")?,
    })
}
