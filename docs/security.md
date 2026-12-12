# Security and privacy

## What Ledgerly holds

Ledgerly has no API keys, tokens, client secrets or service passwords. It
talks to no service, so there is nothing of that kind to protect or leak.

The only secret in the system is the optional passphrase you choose. The data
worth protecting is your financial records.

## The passphrase

- It is never written to disk, in any form. There is no stored hash to steal.
- A new one must have at least 12 characters, for the app and for backups.
  A few unrelated words are easy to remember and hard to guess.
- It is turned into an encryption key with Argon2id (64 MiB of memory, three
  passes), using a random 16-byte salt kept in the file header.
- Whether a passphrase is correct is decided by trying to decrypt the data.
  The cipher authenticates the contents, so a wrong passphrase simply fails.
- In memory, the passphrase and the derived key are held in buffers that are
  overwritten with zeros when they are no longer needed.
- It is never logged and never included in an error message.
- It cannot be recovered. If it is forgotten, the data cannot be opened.

## Data at rest

With a passphrase set:

- The database exists on disk only as `ledgerly.vault`, sealed with
  XChaCha20-Poly1305. Every save uses a fresh random 24-byte nonce.
- The decrypted database lives in memory while the app is unlocked. SQLite
  never writes unencrypted pages, journals or temporary files to disk.
  Large sorts are told to stay in memory too.
- Saves are atomic: the new file is written beside the old one, flushed, then
  renamed over it. A crash during a save leaves the previous file intact.
- Locking the app drops the decrypted database and the key from memory.
- Preferences are stored inside the database, so they are encrypted too.
  Two things are kept outside it: the theme choice, so the unlock screen can
  match, and a list of which reminders were already shown today. That list
  holds rule numbers and dates only, never names or amounts.
- Receipts are copied into the database, not left as loose files, so they
  are encrypted and backed up with everything else. Each is limited to
  5 MB and to image or PDF types, judged by the contents and not the name.
- With auto-lock set, the app locks itself after the chosen time without
  input.

Without a passphrase, the database is an ordinary SQLite file in the app data
folder, protected only by your operating system account. The first-run screen
says so plainly and recommends setting a passphrase.

When a passphrase is added later, the unencrypted file is overwritten and
deleted after the vault has been written. On solid-state drives an overwrite
does not guarantee the old blocks are gone, so for the strongest protection
set the passphrase before entering data.

On Linux and macOS the data folder is closed to other users of the computer.
Windows does this by itself.

## Backups

A backup is always encrypted with its own passphrase, including when the live
data is not. The format is the same as the vault file.

Knowing the passphrase of a backup does not make its contents safe, so a
restore checks the file before using any of it:

- Files over 1 GB are refused.
- The database must be undamaged, and its tables, views and triggers must be
  exactly the ones Ledgerly creates for that version. Anything added, removed
  or changed is refused.
- Your current data is only replaced once the backup has passed. If saving the
  restored data fails, the old data stays in place.

## What the interface is allowed to do

- The webview may call only the commands listed in `src-tauri/src/lib.rs`.
- The only plugin permissions granted are opening and saving file dialogs
  and showing local notifications. There is no shell access, no HTTP client
  and no general filesystem access.
- The app opens a file only if you picked it in a file dialog since the app
  started. The interface cannot name any other file to read or overwrite.
- Reminders are raised by the app itself on the device. No push service is
  involved. A reminder names the payment and its due date and never shows
  the amount, because notifications can appear on a lock screen.
- The content security policy allows scripts, styles, fonts and images from
  the app bundle only, and connections to the local command bridge only.
- Fonts and the currency catalogue ship with the app. Nothing is downloaded.
- All SQL uses bound parameters. Text from the user is never spliced into a
  query.

## Android

- The app does not request network access. The permissions that Tauri adds are
  removed in the manifest, so the system refuses any connection.
- Android's automatic cloud backup is turned off. Otherwise the system could
  copy the database to the user's Google account.
- Copying to a new phone during setup is turned off as well, because Android
  12 and later treat it separately. Move your data with an encrypted backup.
- The remaining permissions belong to notifications: showing them, and the
  wake and start-up permissions their library declares.

## What this does not protect against

- Malware or another person using your unlocked session. While the app is
  open, the data is in memory by design.
- A weak passphrase. Argon2id slows guessing down; it cannot make a short or
  common passphrase strong.
- CSV exports and saved copies of receipts. These are plain files once they
  leave the app. Treat them like a bank statement. Text that a spreadsheet
  would run as a formula is exported with an apostrophe in front, so opening
  an export cannot trigger one.

## Reporting a problem

Please report security issues privately to the maintainers before opening a
public issue, so a fix can be released first.
