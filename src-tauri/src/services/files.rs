//! Reading and writing files the user picked in a system dialog.
//!
//! On a computer the dialog returns an ordinary path. On Android it returns a
//! `content://` address that only the system can open. The file plugin
//! handles both, so every command that touches a chosen file goes through
//! here. The plugin is used from Rust only: the interface is not granted any
//! of its permissions.

use std::io::{Read, Write};

use tauri::AppHandle;
use tauri_plugin_fs::{FilePath, FsExt, OpenOptions};

use crate::error::AppResult;

/// Reads at most `limit` bytes. Callers that must reject large files ask for
/// one byte more than they accept and check the length.
pub fn read_up_to(app: &AppHandle, file: &FilePath, limit: u64) -> AppResult<Vec<u8>> {
    let mut options = OpenOptions::new();
    options.read(true);
    let opened = app.fs().open(file.clone(), options)?;

    let mut bytes = Vec::new();
    opened.take(limit).read_to_end(&mut bytes)?;
    Ok(bytes)
}

/// Replaces the contents of the file, creating it when needed.
pub fn write(app: &AppHandle, file: &FilePath, bytes: &[u8]) -> AppResult<()> {
    let mut options = OpenOptions::new();
    options.write(true).create(true).truncate(true);
    let mut opened = app.fs().open(file.clone(), options)?;

    opened.write_all(bytes)?;
    opened.flush()?;
    Ok(())
}
