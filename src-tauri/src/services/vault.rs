//! Creating, locking and unlocking the data file.
//!
//! Passphrases arrive wrapped in `Zeroizing` so the bytes are wiped as soon
//! as the command returns. They are never logged, stored or echoed back.
//!
//! These commands run on a background thread, because deriving a key is slow
//! on purpose and would otherwise freeze the window.

use serde::Serialize;
use tauri::State;
use zeroize::Zeroizing;

use crate::db::{Store, PLAIN_FILE, VAULT_FILE};
use crate::error::{AppError, AppResult};
use crate::state::AppState;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VaultStatus {
    /// `new` on first run, `locked` when a passphrase is needed, else `open`.
    state: &'static str,
    encrypted: bool,
}

fn status(state: &AppState) -> VaultStatus {
    let slot = state.slot();
    let vault_exists = state.dir().join(VAULT_FILE).exists();
    match slot.as_ref() {
        Some(store) => VaultStatus {
            state: "open",
            encrypted: store.is_encrypted(),
        },
        None if vault_exists => VaultStatus {
            state: "locked",
            encrypted: true,
        },
        None => VaultStatus {
            state: "new",
            encrypted: false,
        },
    }
}

#[tauri::command]
pub fn vault_status(state: State<'_, AppState>) -> VaultStatus {
    status(&state)
}

/// First run. With a passphrase the data is encrypted from the start.
#[tauri::command(async)]
pub fn vault_create(
    state: State<'_, AppState>,
    passphrase: Option<Zeroizing<String>>,
) -> AppResult<VaultStatus> {
    {
        let mut slot = state.slot();
        let dir = state.dir();
        if slot.is_some() || dir.join(VAULT_FILE).exists() || dir.join(PLAIN_FILE).exists() {
            return Err(AppError::invalid(
                "Ledgerly has already been set up on this device.",
            ));
        }
        *slot = Some(match passphrase.as_deref() {
            Some(passphrase) => Store::create_encrypted(dir, passphrase)?,
            None => Store::open_plain(dir)?,
        });
    }
    Ok(status(&state))
}

#[tauri::command(async)]
pub fn vault_unlock(
    state: State<'_, AppState>,
    passphrase: Zeroizing<String>,
) -> AppResult<VaultStatus> {
    {
        let mut slot = state.slot();
        if slot.is_none() {
            *slot = Some(Store::open_encrypted(state.dir(), &passphrase)?);
        }
    }
    Ok(status(&state))
}

/// Drops the decrypted database and the key from memory.
#[tauri::command(async)]
pub fn vault_lock(state: State<'_, AppState>) -> AppResult<VaultStatus> {
    {
        let mut slot = state.slot();
        match slot.as_mut() {
            Some(store) if store.is_encrypted() => {
                store.persist()?;
                *slot = None;
            }
            Some(_) => {
                return Err(AppError::invalid(
                    "Set a passphrase before locking Ledgerly.",
                ));
            }
            None => {}
        }
    }
    Ok(status(&state))
}

/// Sets, changes or removes the passphrase. The current passphrase must be
/// supplied whenever one is already in place.
#[tauri::command(async)]
pub fn vault_set_passphrase(
    state: State<'_, AppState>,
    current: Option<Zeroizing<String>>,
    next: Option<Zeroizing<String>>,
) -> AppResult<VaultStatus> {
    {
        let mut slot = state.slot();
        let store = slot.take().ok_or(AppError::Locked)?;

        if store.is_encrypted() {
            let check = match current.as_deref() {
                Some(current) => store.verify_passphrase(state.dir(), current),
                None => Err(AppError::WrongPassphrase),
            };
            if let Err(error) = check {
                *slot = Some(store);
                return Err(error);
            }
        }
        if let Some(next) = next.as_deref() {
            if let Err(error) = crate::security::check_strength(next) {
                *slot = Some(store);
                return Err(error);
            }
        }

        *slot = Some(store.convert(state.dir(), next.as_deref().map(String::as_str))?);
    }
    Ok(status(&state))
}
