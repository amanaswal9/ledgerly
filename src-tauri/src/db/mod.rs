//! Storage. One SQLite database, kept in one of two ways:
//!
//! * Plain: an ordinary SQLite file in the app data folder.
//! * Encrypted: the database lives in memory while the app is unlocked and is
//!   written to disk only as an encrypted blob. Unencrypted pages never reach
//!   the disk.
//!
//! The encrypted mode rewrites the whole file after each change. A personal
//! ledger is a few megabytes at most, so this stays well under a frame.

use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};

use rusqlite::{Connection, MAIN_DB};

use crate::error::{AppError, AppResult};
use crate::security::VaultKey;

pub const PLAIN_FILE: &str = "ledgerly.sqlite";
pub const VAULT_FILE: &str = "ledgerly.vault";

/// Migrations in order. The position in this list, plus one, is the schema
/// version recorded in SQLite's `user_version`.
const MIGRATIONS: &[&str] = &[
    include_str!("../../migrations/0001_initial.sql"),
    include_str!("../../migrations/0002_receipts_and_templates.sql"),
];

enum Target {
    /// SQLite writes the file itself.
    Plain,
    /// We write an encrypted snapshot after every change.
    Encrypted { path: PathBuf, key: VaultKey },
}

pub struct Store {
    conn: Connection,
    target: Target,
}

impl Store {
    /// Opens, or creates, the unencrypted database file.
    pub fn open_plain(dir: &Path) -> AppResult<Self> {
        let mut conn = Connection::open(dir.join(PLAIN_FILE))?;
        prepare(&mut conn)?;
        Ok(Self {
            conn,
            target: Target::Plain,
        })
    }

    /// Creates a new, empty encrypted vault.
    pub fn create_encrypted(dir: &Path, passphrase: &str) -> AppResult<Self> {
        let mut conn = Connection::open_in_memory()?;
        prepare(&mut conn)?;
        let key = VaultKey::create(passphrase)?;
        let mut store = Self {
            conn,
            target: Target::Encrypted {
                path: dir.join(VAULT_FILE),
                key,
            },
        };
        store.persist()?;
        Ok(store)
    }

    /// Decrypts an existing vault into memory.
    pub fn open_encrypted(dir: &Path, passphrase: &str) -> AppResult<Self> {
        let path = dir.join(VAULT_FILE);
        let blob = fs::read(&path)?;
        let key = VaultKey::for_blob(passphrase, &blob)?;
        let image = key.open(&blob)?;

        let mut conn = load_image(&image)?;
        prepare(&mut conn)?;
        Ok(Self {
            conn,
            target: Target::Encrypted { path, key },
        })
    }

    pub fn conn(&self) -> &Connection {
        &self.conn
    }

    pub fn conn_mut(&mut self) -> &mut Connection {
        &mut self.conn
    }

    pub fn is_encrypted(&self) -> bool {
        matches!(self.target, Target::Encrypted { .. })
    }

    /// Checks a passphrase against the open vault without touching the disk.
    pub fn verify_passphrase(&self, dir: &Path, passphrase: &str) -> AppResult<()> {
        if !self.is_encrypted() {
            return Ok(());
        }
        let blob = fs::read(dir.join(VAULT_FILE))?;
        VaultKey::for_blob(passphrase, &blob)?
            .open(&blob)
            .map(|_| ())
    }

    /// A byte-for-byte image of the database, as SQLite would write it.
    pub fn image(&mut self) -> AppResult<Vec<u8>> {
        Ok(self.conn.serialize(MAIN_DB)?.to_vec())
    }

    /// Makes changes durable. A no-op for plain files, where SQLite has
    /// already done the work.
    pub fn persist(&mut self) -> AppResult<()> {
        if !self.is_encrypted() {
            return Ok(());
        }
        let image = zeroize::Zeroizing::new(self.image()?);
        if let Target::Encrypted { path, key } = &self.target {
            write_atomically(path, &key.seal(&image)?)?;
        }
        Ok(())
    }

    /// Replaces everything in this store with another database image, keeping
    /// the current storage mode and key. Used when restoring a backup.
    pub fn replace_contents(&mut self, dir: &Path, image: &[u8]) -> AppResult<()> {
        // Load and migrate a copy first so a bad backup cannot hurt live data.
        let mut incoming = load_image(image)?;
        prepare(&mut incoming)?;

        match &self.target {
            Target::Encrypted { .. } => {
                self.conn = incoming;
                self.persist()
            }
            Target::Plain => {
                let migrated = incoming.serialize(MAIN_DB)?.to_vec();
                drop(incoming);
                // Swap the connection out so the file is closed before it is replaced.
                self.conn = Connection::open_in_memory()?;
                write_atomically(&dir.join(PLAIN_FILE), &migrated)?;
                self.conn = Connection::open(dir.join(PLAIN_FILE))?;
                prepare(&mut self.conn)
            }
        }
    }

    /// Re-homes the data: plain to encrypted, encrypted to plain, or the same
    /// vault under a new passphrase. The old file is removed only once the new
    /// one is safely written.
    pub fn convert(mut self, dir: &Path, new_passphrase: Option<&str>) -> AppResult<Self> {
        let image = zeroize::Zeroizing::new(self.image()?);
        let was_encrypted = self.is_encrypted();
        drop(self);

        match new_passphrase {
            Some(passphrase) => {
                let key = VaultKey::create(passphrase)?;
                let path = dir.join(VAULT_FILE);
                write_atomically(&path, &key.seal(&image)?)?;
                if !was_encrypted {
                    remove_plain_files(dir)?;
                }
                let mut conn = load_image(&image)?;
                prepare(&mut conn)?;
                Ok(Self {
                    conn,
                    target: Target::Encrypted { path, key },
                })
            }
            None => {
                write_atomically(&dir.join(PLAIN_FILE), &image)?;
                let store = Self::open_plain(dir)?;
                let _ = fs::remove_file(dir.join(VAULT_FILE));
                Ok(store)
            }
        }
    }
}

/// Applies connection settings and brings the schema up to date.
fn prepare(conn: &mut Connection) -> AppResult<()> {
    conn.pragma_update(None, "foreign_keys", "ON")?;
    migrate(conn)
}

fn migrate(conn: &mut Connection) -> AppResult<()> {
    let current: i64 = conn.query_row("PRAGMA user_version", [], |row| row.get(0))?;
    let current = current as usize;
    if current > MIGRATIONS.len() {
        return Err(AppError::invalid(
            "This data was created by a newer version of Ledgerly. Update the app to open it.",
        ));
    }
    for (index, sql) in MIGRATIONS.iter().enumerate().skip(current) {
        let tx = conn.transaction()?;
        tx.execute_batch(sql)?;
        tx.pragma_update(None, "user_version", (index + 1) as i64)?;
        tx.commit()?;
    }
    Ok(())
}

/// The schema version this build expects.
pub fn schema_version() -> usize {
    MIGRATIONS.len()
}

/// Turns a database image back into a live in-memory connection.
fn load_image(image: &[u8]) -> AppResult<Connection> {
    if !image.starts_with(b"SQLite format 3\0") {
        return Err(AppError::Corrupt);
    }
    let mut conn = Connection::open_in_memory()?;
    conn.deserialize_read_exact(MAIN_DB, image, image.len(), false)
        .map_err(|_| AppError::Corrupt)?;
    Ok(conn)
}

/// Writes to a temporary file, flushes it, then renames it over the target.
/// A crash part way through leaves the previous file intact.
fn write_atomically(path: &Path, bytes: &[u8]) -> AppResult<()> {
    let temporary = path.with_extension("tmp");
    {
        let mut file = fs::File::create(&temporary)?;
        file.write_all(bytes)?;
        file.sync_all()?;
    }
    fs::rename(&temporary, path)?;
    Ok(())
}

/// Removes the unencrypted database after it has been moved into a vault.
/// The file is overwritten first, which helps on drives that write in place.
fn remove_plain_files(dir: &Path) -> AppResult<()> {
    let path = dir.join(PLAIN_FILE);
    if let Ok(metadata) = fs::metadata(&path) {
        let zeros = vec![0u8; metadata.len() as usize];
        let _ = fs::write(&path, zeros);
        fs::remove_file(&path)?;
    }
    for suffix in ["sqlite-journal", "sqlite-wal", "sqlite-shm"] {
        let _ = fs::remove_file(path.with_extension(suffix));
    }
    Ok(())
}

/// A migrated in-memory database for tests.
#[cfg(test)]
pub fn test_connection() -> Connection {
    let mut conn = Connection::open_in_memory().unwrap();
    prepare(&mut conn).unwrap();
    conn
}

#[cfg(test)]
mod tests {
    use super::*;

    fn add_account(store: &mut Store, name: &str) {
        store
            .conn()
            .execute(
                "INSERT INTO accounts (name, kind, currency, opening_date)
                 VALUES (?1, 'cash', 'INR', '2026-01-01')",
                [name],
            )
            .unwrap();
        store.persist().unwrap();
    }

    fn account_names(store: &Store) -> Vec<String> {
        let mut stmt = store
            .conn()
            .prepare("SELECT name FROM accounts ORDER BY id")
            .unwrap();
        let names = stmt.query_map([], |row| row.get(0)).unwrap();
        names.map(Result::unwrap).collect()
    }

    #[test]
    fn encrypted_vault_survives_a_restart() {
        let dir = tempfile::tempdir().unwrap();
        let mut store = Store::create_encrypted(dir.path(), "a long passphrase").unwrap();
        add_account(&mut store, "Wallet");
        drop(store);

        let reopened = Store::open_encrypted(dir.path(), "a long passphrase").unwrap();
        assert_eq!(account_names(&reopened), ["Wallet"]);
    }

    #[test]
    fn vault_file_is_not_readable_as_sqlite() {
        let dir = tempfile::tempdir().unwrap();
        let mut store = Store::create_encrypted(dir.path(), "a long passphrase").unwrap();
        add_account(&mut store, "Hidden account name");

        let raw = fs::read(dir.path().join(VAULT_FILE)).unwrap();
        assert!(!raw.starts_with(b"SQLite format 3"));
        assert!(!raw.windows(6).any(|w| w == b"Hidden"));
        assert!(!dir.path().join(PLAIN_FILE).exists());
    }

    #[test]
    fn wrong_passphrase_does_not_open_the_vault() {
        let dir = tempfile::tempdir().unwrap();
        drop(Store::create_encrypted(dir.path(), "a long passphrase").unwrap());
        let result = Store::open_encrypted(dir.path(), "another passphrase");
        assert!(matches!(result, Err(AppError::WrongPassphrase)));
    }

    #[test]
    fn converting_to_encrypted_removes_the_plain_file() {
        let dir = tempfile::tempdir().unwrap();
        let mut plain = Store::open_plain(dir.path()).unwrap();
        add_account(&mut plain, "Savings");

        let vault = plain
            .convert(dir.path(), Some("a long passphrase"))
            .unwrap();
        assert!(vault.is_encrypted());
        assert!(!dir.path().join(PLAIN_FILE).exists());
        assert_eq!(account_names(&vault), ["Savings"]);
    }

    #[test]
    fn converting_back_to_plain_keeps_the_data() {
        let dir = tempfile::tempdir().unwrap();
        let mut vault = Store::create_encrypted(dir.path(), "a long passphrase").unwrap();
        add_account(&mut vault, "Savings");

        let plain = vault.convert(dir.path(), None).unwrap();
        assert!(!plain.is_encrypted());
        assert!(!dir.path().join(VAULT_FILE).exists());
        assert_eq!(account_names(&plain), ["Savings"]);
    }

    #[test]
    fn migrations_are_not_applied_twice() {
        let mut conn = test_connection();
        migrate(&mut conn).unwrap();
        let version: i64 = conn
            .query_row("PRAGMA user_version", [], |r| r.get(0))
            .unwrap();
        assert_eq!(version as usize, schema_version());
    }
}
