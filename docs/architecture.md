# Architecture

Ledgerly is one Tauri 2 application: a React interface in a system webview,
and a Rust backend that owns the database. The same code builds for Windows,
macOS, Linux and Android.

## Layers

```
Interface (src/)                 React, TypeScript, Tailwind CSS
  features/  one folder per section
  lib/api.ts the only file that calls the backend
        |
        |  Tauri commands (in-process, no network)
        v
Backend (src-tauri/src/)         Rust
  services/  validation and SQL for each feature
  domain/    schedules, cost basis, currency rules
  db/        open, migrate, encrypt, save
  security/  Argon2id and XChaCha20-Poly1305
        |
        v
SQLite                           one file in the app data folder
```

Rules that keep the layers apart:

- Financial logic lives in Rust `domain/` and `services/`, or in pure
  functions under `src/lib/`. Components do not do arithmetic on money beyond
  adding figures already in the same currency.
- Every screen reaches the backend through `src/lib/api.ts`.
- The backend validates everything again. The interface is treated as
  untrusted input.

## Data model

The schema is in `src-tauri/migrations/0001_initial.sql`, with comments on
each table. The points that matter most:

- Money is an integer number of minor units with a currency code beside it.
  There is no floating point anywhere in stored data.
- A transaction's currency is copied from its account by the backend. The
  interface cannot supply a different one.
- Income and spending come from one view, `money_lines`, which lists every
  amount against the category it counts in: split parts, refunds as negative
  spending, and EMI interest. Reports and budgets all read from it.
- Account balances come from a single view, `account_balances`, which adds the
  opening balance to the account's entries. No balance is stored, so none can
  drift out of step.
- A transfer is one row with a source and a destination. It moves a balance
  and is excluded from every income and spending total.
- Goal contributions are a separate table. They earmark money and are not
  transactions.
- A transaction created from a recurring rule stores the rule id and due date.
  A unique index on that pair makes posting the same occurrence twice
  impossible.

## Storage modes

`db/mod.rs` supports two ways of keeping the same database:

- Plain: a normal SQLite file.
- Encrypted: an in-memory SQLite database, serialised and sealed to disk after
  every write transaction.

The encrypted mode rewrites the whole file on each save. For a personal ledger
this is a few megabytes at most. If that ever becomes a problem, the place to
change is `Store::persist`.

## Schema changes

Add a new numbered file to `src-tauri/migrations/` and append it to the
`MIGRATIONS` list in `db/mod.rs`. Never edit a migration that has shipped.
Migrations run inside a transaction and record progress in SQLite's
`user_version`. A database from a newer version of the app is refused rather
than opened and damaged.

## Platform notes

- Desktop uses a sidebar. Below 768 px the app switches to a bottom bar and
  list layouts, which is what Android phones get.
- The app data folder is chosen by the operating system through Tauri:
  `%APPDATA%\org.ledgerly.app` on Windows, `~/Library/Application Support/`
  on macOS, `~/.local/share/` on Linux and app-private storage on Android.
- On Android the process can be killed at any time. Because every change is
  committed and saved before a command returns, there is no unsaved state to
  lose.

## Decisions and deviations from the original brief

- shadcn/ui was not used. The app needs about ten small components, and
  writing them directly avoids a dependency tree and keeps the look specific
  to Ledgerly. They live in `src/components/ui/`.
- Encryption uses a sealed whole-file image instead of SQLCipher. SQLCipher
  needs OpenSSL at build time on every platform, Android included. The chosen
  approach is pure Rust and builds everywhere with no system libraries.
- Transfers between accounts in different currencies are refused, because
  recording one would need an exchange rate.
- Recurring payments are never posted automatically. They queue for review.
- Reminders appear only while the app is open, or when it is opened. A
  background service would be needed for anything more, and on Android that
  means platform-specific code that is not written yet.
- Receipts live in the database. In encrypted mode the whole file is
  rewritten on each save, so a large number of receipts will slow saving
  down. The 5 MB limit per file and five files per entry keep this in check.
- Zod validates rows coming from CSV files, where the data is least
  trustworthy. Forms use typed inputs and the backend validates everything
  again.
