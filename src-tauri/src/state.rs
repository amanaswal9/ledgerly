//! Shared application state: where the data lives and whether it is open.

use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard};

use rusqlite::{Connection, Transaction};

use crate::db::{Store, PLAIN_FILE, VAULT_FILE};
use crate::error::{AppError, AppResult};

pub struct AppState {
    dir: PathBuf,
    /// `None` while the vault is locked or has not been created yet.
    store: Mutex<Option<Store>>,
}

impl AppState {
    /// Called once at startup. An unencrypted database opens straight away.
    /// An encrypted one stays closed until the passphrase arrives.
    pub fn new(dir: PathBuf) -> AppResult<Self> {
        let has_vault = dir.join(VAULT_FILE).exists();
        let has_plain = dir.join(PLAIN_FILE).exists();
        let store = if has_plain && !has_vault {
            Some(Store::open_plain(&dir)?)
        } else {
            None
        };
        Ok(Self {
            dir,
            store: Mutex::new(store),
        })
    }

    pub fn dir(&self) -> &Path {
        &self.dir
    }

    /// Direct access to the slot, for the commands that open and close it.
    pub fn slot(&self) -> MutexGuard<'_, Option<Store>> {
        // A poisoned lock only means another command panicked. The data
        // behind it is still consistent because every write is transactional.
        self.store
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
    }

    /// Runs a read-only query.
    pub fn read<T>(&self, work: impl FnOnce(&Connection) -> AppResult<T>) -> AppResult<T> {
        let slot = self.slot();
        let store = slot.as_ref().ok_or(AppError::Locked)?;
        work(store.conn())
    }

    /// Runs a change inside a transaction. Either all of it is saved, to disk
    /// as well, or none of it is.
    pub fn write<T>(&self, work: impl FnOnce(&Transaction) -> AppResult<T>) -> AppResult<T> {
        let mut slot = self.slot();
        let store = slot.as_mut().ok_or(AppError::Locked)?;

        let tx = store.conn_mut().transaction()?;
        let value = work(&tx)?;
        tx.commit()?;

        store.persist()?;
        Ok(value)
    }
}
