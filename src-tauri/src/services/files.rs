//! Reading and writing files the user picked in a system dialog.
//!
//! On a computer the dialog returns an ordinary path. On Android it returns a
//! `content://` address that only the system can open. The file plugin
//! handles both, so every command that touches a chosen file goes through
//! here. The plugin is used from Rust only: the interface is not granted any
//! of its permissions.
//!
//! The interface sends the path back to us, so we do not take its word for
//! it. When the dialog returns a path it also records it as allowed, and a
//! path is only opened if it is on that list. Android addresses need no list:
//! the system itself only opens the ones the user picked.

use std::io::{Read, Write};

use tauri::{AppHandle, Runtime};
use tauri_plugin_fs::{FilePath, FsExt, OpenOptions};

use crate::error::{AppError, AppResult};

/// Reads at most `limit` bytes. Callers that must reject large files ask for
/// one byte more than they accept and check the length.
pub fn read_up_to(app: &AppHandle, file: &FilePath, limit: u64) -> AppResult<Vec<u8>> {
    check_picked(app, file)?;
    let mut options = OpenOptions::new();
    options.read(true);
    let opened = app.fs().open(file.clone(), options)?;

    let mut bytes = Vec::new();
    opened.take(limit).read_to_end(&mut bytes)?;
    Ok(bytes)
}

/// Replaces the contents of the file, creating it when needed.
pub fn write(app: &AppHandle, file: &FilePath, bytes: &[u8]) -> AppResult<()> {
    check_picked(app, file)?;
    let mut options = OpenOptions::new();
    options.write(true).create(true).truncate(true);
    let mut opened = app.fs().open(file.clone(), options)?;

    opened.write_all(bytes)?;
    opened.flush()?;
    Ok(())
}

/// Refuses a file the user did not choose in a dialog since the app started.
fn check_picked<R: Runtime>(app: &AppHandle<R>, file: &FilePath) -> AppResult<()> {
    let picked = match file.clone().into_path() {
        // Ordinary paths, including ones written as a file:// address.
        Ok(path) => app
            .try_fs_scope()
            .is_some_and(|scope| scope.is_allowed(path)),
        Err(_) => cfg!(target_os = "android") && is_outside_document(app, file),
    };
    if picked {
        Ok(())
    } else {
        Err(AppError::invalid(
            "That file was not chosen in a file dialog.",
        ))
    }
}

/// True for an Android `content://` address that belongs to another app. The
/// system refuses those unless the user picked them. Ledgerly's own provider
/// would always say yes, so it is ruled out here.
fn is_outside_document<R: Runtime>(app: &AppHandle<R>, file: &FilePath) -> bool {
    let FilePath::Url(address) = file else {
        return false;
    };
    let own_provider = format!("{}.fileprovider", app.config().identifier);
    address.scheme() == "content"
        && address
            .host_str()
            .is_some_and(|host| !host.eq_ignore_ascii_case(&own_provider))
}

#[cfg(test)]
mod tests {
    use std::str::FromStr;

    use tauri::test::{mock_builder, mock_context, noop_assets};

    use super::*;

    fn app() -> tauri::App<tauri::test::MockRuntime> {
        mock_builder()
            .plugin(tauri_plugin_fs::init())
            .build(mock_context(noop_assets()))
            .unwrap()
    }

    #[test]
    fn only_files_picked_in_a_dialog_are_opened() {
        let dir = tempfile::tempdir().unwrap();
        let picked = dir.path().join("picked.csv");
        let other = dir.path().join("other.csv");
        std::fs::write(&other, "private").unwrap();

        let app = app();
        let handle = app.handle();
        // What the dialog does with the user's choice. The file does not exist
        // yet, as when saving an export.
        handle.fs_scope().allow_file(&picked).unwrap();

        assert!(check_picked(handle, &picked.clone().into()).is_ok());
        std::fs::write(&picked, "chosen").unwrap();
        assert!(check_picked(handle, &picked.into()).is_ok());
        assert!(check_picked(handle, &other.into()).is_err());
    }

    #[test]
    fn addresses_do_not_get_around_the_check() {
        let dir = tempfile::tempdir().unwrap();
        let other = dir.path().join("other.csv");
        std::fs::write(&other, "private").unwrap();
        let slashes = other.display().to_string().replace('\\', "/");
        let address = format!("file:///{}", slashes.trim_start_matches('/'));

        let app = app();
        for text in [address.as_str(), "https://example.com/a", "content://x/1"] {
            let file = FilePath::from_str(text).unwrap();
            assert!(check_picked(app.handle(), &file).is_err(), "opened {text}");
        }
    }

    #[test]
    fn our_own_android_provider_is_not_an_outside_document() {
        let app = app();
        let own = format!("content://{}.fileprovider/a", app.config().identifier);
        let own = FilePath::from_str(&own).unwrap();
        let other = FilePath::from_str("content://com.android.providers.media/1").unwrap();
        assert!(!is_outside_document(app.handle(), &own));
        assert!(is_outside_document(app.handle(), &other));
    }
}
