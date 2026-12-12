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
    include_str!("../../migrations/0003_more_entry_kinds.sql"),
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
        // Check and migrate a copy first so a bad backup cannot hurt live data.
        let mut incoming = load_image(image)?;
        check_image(&incoming)?;
        prepare(&mut incoming)?;

        match &self.target {
            Target::Encrypted { .. } => {
                let previous = std::mem::replace(&mut self.conn, incoming);
                let saved = self.persist();
                if saved.is_err() {
                    // The vault file still holds the old data, so keep showing it.
                    self.conn = previous;
                }
                saved
            }
            Target::Plain => {
                let migrated = incoming.serialize(MAIN_DB)?.to_vec();
                drop(incoming);
                // Swap the connection out so the file is closed before it is replaced.
                self.conn = Connection::open_in_memory()?;
                let written = write_atomically(&dir.join(PLAIN_FILE), &migrated);
                // Reopen even if the write failed: the old file is still there.
                self.conn = Connection::open(dir.join(PLAIN_FILE))?;
                prepare(&mut self.conn)?;
                written
            }
        }
    }

    /// Re-homes the data: plain to encrypted, encrypted to plain, or the same
    /// vault under a new passphrase. The old file is removed only once the new
    /// one is safely written, and the store stays open and usable if any step
    /// fails.
    pub fn convert(&mut self, dir: &Path, new_passphrase: Option<&str>) -> AppResult<()> {
        let image = zeroize::Zeroizing::new(self.image()?);
        let was_encrypted = self.is_encrypted();

        match new_passphrase {
            Some(passphrase) => {
                let mut conn = load_image(&image)?;
                prepare(&mut conn)?;
                let key = VaultKey::create(passphrase)?;
                let path = dir.join(VAULT_FILE);
                write_atomically(&path, &key.seal(&image)?)?;

                // Replacing the connection also closes the plain file.
                self.conn = conn;
                self.target = Target::Encrypted { path, key };
                if !was_encrypted {
                    remove_plain_files(dir)?;
                }
                Ok(())
            }
            None if !was_encrypted => Ok(()),
            None => {
                write_atomically(&dir.join(PLAIN_FILE), &image)?;
                let plain = Self::open_plain(dir)?;
                // A vault left behind would be opened instead of the new file
                // on the next start, so failing to remove it undoes the change.
                if let Err(error) = fs::remove_file(dir.join(VAULT_FILE)) {
                    drop(plain);
                    remove_plain_files(dir)?;
                    return Err(error.into());
                }
                *self = plain;
                Ok(())
            }
        }
    }
}

/// Applies connection settings and brings the schema up to date.
fn prepare(conn: &mut Connection) -> AppResult<()> {
    // Large sorts and indexes can spill into temporary files. For an encrypted
    // store those would hold decrypted rows on disk, so they stay in memory.
    // Deleted rows are also wiped rather than left in the free pages.
    conn.pragma_update(None, "temp_store", "MEMORY")?;
    conn.pragma_update(None, "secure_delete", "ON")?;

    // Some upgrades rebuild a table, which SQLite only allows with foreign key
    // checks off. They are switched off for the upgrade, every reference is
    // checked once it is done, and they stay on from then on.
    conn.pragma_update(None, "foreign_keys", "OFF")?;
    migrate(conn)?;
    let broken: i64 =
        conn.query_row("SELECT count(*) FROM pragma_foreign_key_check", [], |row| {
            row.get(0)
        })?;
    if broken > 0 {
        return Err(AppError::Corrupt);
    }
    conn.pragma_update(None, "foreign_keys", "ON")?;
    Ok(())
}

/// Checks a database from a backup before any of it is used.
///
/// Knowing the passphrase only proves who sealed the file, not that what is
/// inside is a ledger. A database can carry its own triggers and views, which
/// would run as soon as the app touched it. So the file must be undamaged, and
/// its structure must be exactly what Ledgerly creates for that version.
fn check_image(conn: &Connection) -> AppResult<()> {
    conn.pragma_update(None, "trusted_schema", "OFF")?;

    let version = version_of(conn)?;
    if version == 0 {
        return Err(AppError::Corrupt);
    }
    let mut expected = Connection::open_in_memory()?;
    migrate_to(&mut expected, version)?;
    if structure(conn)? != structure(&expected)? {
        return Err(AppError::Corrupt);
    }

    let health: String = conn.query_row("PRAGMA integrity_check(1)", [], |row| row.get(0))?;
    if health != "ok" {
        return Err(AppError::Corrupt);
    }
    Ok(())
}

/// Every table, index, view and trigger with the SQL that defines it. The
/// statistics tables SQLite may add by itself are left out.
///
/// SQLite keeps the wording of each definition, so a build whose migrations
/// had Windows line endings stores them that way. Those are ignored, because
/// a backup must restore on every platform. For the same reason a migration
/// must never be edited once it has been released, not even its comments.
fn structure(conn: &Connection) -> AppResult<Vec<[String; 4]>> {
    let mut stmt = conn.prepare(
        "SELECT type, name, tbl_name, replace(ifnull(sql, ''), char(13), '') FROM sqlite_schema
         WHERE NOT (type = 'table' AND name IN ('sqlite_stat1', 'sqlite_stat4'))
         ORDER BY type, name",
    )?;
    let rows = stmt.query_map([], |row| {
        Ok([row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?])
    })?;
    Ok(rows.collect::<Result<_, _>>()?)
}

/// The schema version a database was saved with. Refuses ones from the future.
fn version_of(conn: &Connection) -> AppResult<usize> {
    let version: i64 = conn.query_row("PRAGMA user_version", [], |row| row.get(0))?;
    let version = usize::try_from(version).map_err(|_| AppError::Corrupt)?;
    if version > MIGRATIONS.len() {
        return Err(AppError::invalid(
            "This data was created by a newer version of Ledgerly. Update the app to open it.",
        ));
    }
    Ok(version)
}

fn migrate(conn: &mut Connection) -> AppResult<()> {
    migrate_to(conn, MIGRATIONS.len())
}

fn migrate_to(conn: &mut Connection, version: usize) -> AppResult<()> {
    let current = version_of(conn)?;
    for (index, sql) in MIGRATIONS[..version].iter().enumerate().skip(current) {
        let tx = conn.transaction()?;
        tx.execute_batch(sql)?;
        // A rebuilt table must not leave any reference pointing nowhere.
        let broken: i64 =
            tx.query_row("SELECT count(*) FROM pragma_foreign_key_check", [], |row| {
                row.get(0)
            })?;
        if broken > 0 {
            return Err(AppError::Corrupt);
        }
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
        let mut store = Store::open_plain(dir.path()).unwrap();
        add_account(&mut store, "Savings");

        store
            .convert(dir.path(), Some("a long passphrase"))
            .unwrap();
        assert!(store.is_encrypted());
        assert!(!dir.path().join(PLAIN_FILE).exists());
        assert_eq!(account_names(&store), ["Savings"]);
    }

    #[test]
    fn converting_back_to_plain_keeps_the_data() {
        let dir = tempfile::tempdir().unwrap();
        let mut store = Store::create_encrypted(dir.path(), "a long passphrase").unwrap();
        add_account(&mut store, "Savings");

        store.convert(dir.path(), None).unwrap();
        assert!(!store.is_encrypted());
        assert!(!dir.path().join(VAULT_FILE).exists());
        assert_eq!(account_names(&store), ["Savings"]);
    }

    #[test]
    fn a_failed_passphrase_change_leaves_the_data_open() {
        let dir = tempfile::tempdir().unwrap();
        let mut store = Store::open_plain(dir.path()).unwrap();
        add_account(&mut store, "Savings");

        // A folder in the way of the temporary file makes the write fail.
        fs::create_dir(dir.path().join("ledgerly.tmp")).unwrap();
        assert!(store
            .convert(dir.path(), Some("a long passphrase"))
            .is_err());
        assert!(!store.is_encrypted());
        add_account(&mut store, "Wallet");
        assert_eq!(account_names(&store), ["Savings", "Wallet"]);
    }

    /// A ledger with one account, as the bytes a backup would hold.
    fn backup_image(tamper: &str) -> Vec<u8> {
        let mut conn = test_connection();
        conn.execute_batch(
            "INSERT INTO accounts (name, kind, currency, opening_date)
             VALUES ('From backup', 'cash', 'INR', '2026-01-01');",
        )
        .unwrap();
        conn.execute_batch(tamper).unwrap();
        let image = conn.serialize(MAIN_DB).unwrap().to_vec();
        image
    }

    #[test]
    fn restoring_a_backup_replaces_the_data() {
        for encrypted in [false, true] {
            let dir = tempfile::tempdir().unwrap();
            let mut store = if encrypted {
                Store::create_encrypted(dir.path(), "a long passphrase").unwrap()
            } else {
                Store::open_plain(dir.path()).unwrap()
            };
            add_account(&mut store, "Old");
            store
                .replace_contents(dir.path(), &backup_image(""))
                .unwrap();
            assert_eq!(account_names(&store), ["From backup"]);
        }
    }

    #[test]
    fn backups_from_every_older_version_still_restore() {
        for version in 1..=MIGRATIONS.len() {
            let dir = tempfile::tempdir().unwrap();
            let mut store = Store::open_plain(dir.path()).unwrap();
            let mut old = Connection::open_in_memory().unwrap();
            migrate_to(&mut old, version).unwrap();
            let image = old.serialize(MAIN_DB).unwrap().to_vec();
            store.replace_contents(dir.path(), &image).unwrap();
        }
    }

    #[test]
    fn line_endings_of_the_build_do_not_matter() {
        let dir = tempfile::tempdir().unwrap();
        let mut store = Store::open_plain(dir.path()).unwrap();
        for ending in ["\n", "\r\n"] {
            let mut other = Connection::open_in_memory().unwrap();
            for sql in MIGRATIONS {
                let sql = sql.replace("\r\n", "\n").replace('\n', ending);
                other.execute_batch(&sql).unwrap();
            }
            other
                .pragma_update(None, "user_version", MIGRATIONS.len() as i64)
                .unwrap();
            let image = other.serialize(MAIN_DB).unwrap().to_vec();
            store.replace_contents(dir.path(), &image).unwrap();
        }
    }

    #[test]
    fn backups_with_a_different_structure_are_refused() {
        let dir = tempfile::tempdir().unwrap();
        let mut store = Store::open_plain(dir.path()).unwrap();
        add_account(&mut store, "Old");

        for tamper in [
            "CREATE TRIGGER wipe AFTER INSERT ON accounts BEGIN DELETE FROM transactions; END;",
            "CREATE TABLE extra (id INTEGER);",
            "DROP VIEW money_lines;",
            "PRAGMA user_version = 0;",
            "PRAGMA user_version = 2;",
            "PRAGMA user_version = -1;",
            "PRAGMA user_version = 99;",
        ] {
            let result = store.replace_contents(dir.path(), &backup_image(tamper));
            assert!(result.is_err(), "accepted a backup changed by: {tamper}");
        }
        assert_eq!(account_names(&store), ["Old"]);
    }

    #[test]
    fn a_failed_restore_keeps_the_old_data() {
        for encrypted in [false, true] {
            let dir = tempfile::tempdir().unwrap();
            let mut store = if encrypted {
                Store::create_encrypted(dir.path(), "a long passphrase").unwrap()
            } else {
                Store::open_plain(dir.path()).unwrap()
            };
            add_account(&mut store, "Old");

            fs::create_dir(dir.path().join("ledgerly.tmp")).unwrap();
            assert!(store
                .replace_contents(dir.path(), &backup_image(""))
                .is_err());
            assert_eq!(account_names(&store), ["Old"]);
        }
    }

    #[test]
    fn temporary_data_stays_in_memory() {
        let conn = test_connection();
        let setting: i64 = conn
            .query_row("PRAGMA temp_store", [], |row| row.get(0))
            .unwrap();
        assert_eq!(setting, 2);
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

    #[test]
    fn upgrading_from_version_two_keeps_every_entry_and_balance() {
        let mut conn = Connection::open_in_memory().unwrap();
        conn.pragma_update(None, "foreign_keys", "ON").unwrap();
        for sql in &MIGRATIONS[..2] {
            conn.execute_batch(sql).unwrap();
        }
        conn.pragma_update(None, "user_version", 2i64).unwrap();
        conn.execute_batch(
            "INSERT INTO accounts (id, name, kind, currency, opening_balance, opening_date)
                 VALUES (1, 'Bank', 'savings', 'INR', 100000, '2026-01-01'),
                        (2, 'Cash', 'cash', 'INR', 0, '2026-01-01');
             INSERT INTO transactions (id, kind, title, amount, currency, account_id, to_account_id, occurred_on)
                 VALUES (1, 'expense', 'Rent', 25000, 'INR', 1, NULL, '2026-02-01'),
                        (2, 'transfer', 'Cash', 5000, 'INR', 1, 2, '2026-02-02'),
                        (3, 'income', 'Salary', 85000, 'INR', 1, NULL, '2026-02-03');
             INSERT INTO tags (id, name) VALUES (1, 'home');
             INSERT INTO transaction_tags (transaction_id, tag_id) VALUES (1, 1);
             INSERT INTO attachments (transaction_id, file_name, mime_type, size_bytes, content)
                 VALUES (1, 'r.png', 'image/png', 1, x'00');",
        )
        .unwrap();

        prepare(&mut conn).unwrap();

        let version: i64 = conn
            .query_row("PRAGMA user_version", [], |row| row.get(0))
            .unwrap();
        assert_eq!(version as usize, MIGRATIONS.len());
        let balances: Vec<i64> = conn
            .prepare("SELECT balance FROM account_balances ORDER BY account_id")
            .unwrap()
            .query_map([], |row| row.get(0))
            .unwrap()
            .map(Result::unwrap)
            .collect();
        assert_eq!(balances, [155_000, 5_000]);
        let kept: i64 = conn
            .query_row(
                "SELECT (SELECT count(*) FROM transactions) * 100
                      + (SELECT count(*) FROM transaction_tags) * 10
                      + (SELECT count(*) FROM attachments)",
                [],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(kept, 311);
        let checks_on: i64 = conn
            .query_row("PRAGMA foreign_keys", [], |row| row.get(0))
            .unwrap();
        assert_eq!(checks_on, 1);
    }
}
