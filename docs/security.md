# Security and privacy

## What Ledgerly holds

Ledgerly has no API keys, tokens, client secrets or service passwords. It
talks to no service, so there is nothing of that kind to protect or leak.

The only secret in the system is the optional passphrase you choose. The data
worth protecting is your financial records.

## The passphrase

- It is never written to disk, in any form. There is no stored hash to steal.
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

## Backups

A backup is always encrypted with its own passphrase, including when the live
data is not. The format is the same as the vault file.

## What the interface is allowed to do

- The webview may call only the commands listed in `src-tauri/src/lib.rs`.
- The only plugin permissions granted are opening and saving file dialogs
  and showing local notifications. There is no shell access, no HTTP client
  and no general filesystem access.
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
- The remaining permissions belong to notifications: showing them, and the
  wake and start-up permissions their library declares.

## What this does not protect against

- Malware or another person using your unlocked session. While the app is
  open, the data is in memory by design.
- A weak passphrase. Argon2id slows guessing down; it cannot make a short or
  common passphrase strong.
- CSV exports and saved copies of receipts. These are plain files once they
  leave the app. Treat them like a bank statement.

## Reporting a problem

Please report security issues privately to the maintainers before opening a
public issue, so a fix can be released first.
