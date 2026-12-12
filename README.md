# Ledgerly

A private money app for Windows, macOS, Linux and Android. Your records stay in
one file on your own device. There is no account to create, no server, and the
app never connects to the internet.

[![Build](https://github.com/amanaswal9/ledgerly/actions/workflows/build.yml/badge.svg?branch=main)](https://github.com/amanaswal9/ledgerly/actions/workflows/build.yml)
[![Licence: GPL v3 or later](https://img.shields.io/badge/licence-GPL--3.0--or--later-1c2552)](LICENSE)
[![Latest release](https://img.shields.io/github/v/release/amanaswal9/ledgerly?include_prereleases&color=e9b435)](https://github.com/amanaswal9/ledgerly/releases)

[![A short tour of the app: the dashboard, splitting a bill, budgets, goals and reports](docs/media/demo.gif)](docs/media/demo.mp4)

[Watch the full demo](docs/media/demo.mp4) (just over a minute, no sound)

## Download

Get the latest version from the
[releases page](https://github.com/amanaswal9/ledgerly/releases).

| Your device | File |
| --- | --- |
| Windows 10 or 11 | `-setup.exe` |
| Mac, Apple Silicon or Intel | `.dmg` |
| Ubuntu, Debian or Mint | `.deb` |
| Fedora | `.rpm` |
| Other Linux systems | `.AppImage` |
| Android 7 or newer | `.apk` |

Windows and macOS warn about an unknown publisher the first time. The release
notes explain what to click. Ledgerly is still a test version, so keep backups.

## Screenshots

Every picture shows the real app with made-up records.

### Windows

| Dashboard | Entries |
| --- | --- |
| ![Dashboard with budget rings and cash flow](docs/media/windows-dashboard.webp) | ![Entries as coloured cards](docs/media/windows-transactions.webp) |
| ![Budgets with what is left of each](docs/media/windows-budgets.webp) | ![Income and spending by month](docs/media/windows-analytics.webp) |

### Android

| Dashboard | Entries | New entry | AMOLED black |
| --- | --- | --- | --- |
| ![Dashboard on a phone](docs/media/android-dashboard.webp) | ![Entries on a phone](docs/media/android-transactions.webp) | ![The entry form on a phone](docs/media/android-entry.webp) | ![The black theme on a phone](docs/media/android-amoled.webp) |

### macOS and Linux

| macOS | Linux |
| --- | --- |
| ![Ledgerly on a Mac](docs/media/mac-dashboard.webp) | ![Ledgerly on Linux](docs/media/linux-transactions.webp) |

## What it will never do

- Ask you to create an account or sign in.
- Send your data, usage statistics or crash reports anywhere.
- Need an internet connection. The app makes no network requests at all.
- Convert between currencies or add amounts in different currencies together.
- Show adverts or lock features behind a payment.

There is no server. Nobody operates infrastructure for Ledgerly, so there is
nothing to shut down, breach or subpoena.

## Features

- Accounts and wallets with balances derived from one ledger
- Income, expenses and transfers, with categories, subcategories and tags
- Refunds, split bills, loan EMIs, money lent or borrowed, and balance
  corrections
- Receipts attached to entries, stored inside the encrypted database
- CSV import with column mapping and a preview, and CSV export
- Weekly, monthly and custom budgets with optional carry forward, a history of
  past periods and reusable templates
- Savings goals, treated as allocations and not as spending
- Investment holdings with manual valuations, average cost basis, portfolio
  history and CSV import and export of trades
- Recurring payments that you review and post, with a duplicate guard, and
  optional reminders while the app is open
- A financial calendar, analytics charts and printable reports
- A calculator centre, including an optional India tax estimate
- Light, dark and AMOLED dark themes, and a phone layout for Android
- Optional passphrase encryption of the whole database, with auto-lock
- Encrypted backups you can store anywhere

## Project layout

```
ledgerly/
  shared/         Data used by both halves, such as the currency catalogue
  src/            Interface: React and TypeScript
    app/          Startup, routing, preferences and the unlock screen
    components/   Reusable interface parts and the page frame
    features/     One folder per section of the app
    lib/          Money, dates, calculators and the bridge to the backend
    styles/       Design tokens and global styles
  src-tauri/      Backend: Rust
    migrations/   Database schema, applied in order
    src/db/       Opening, encrypting and saving the database
    src/domain/   Financial rules with no database or interface code
    src/security/ Key derivation and encryption
    src/services/ Commands the interface can call, one file per feature
  e2e/            End-to-end tests that drive the interface in a browser
  packaging/      Flatpak manifest and store metadata
  scripts/        Maintenance scripts, such as the licence inventory
  docs/           Architecture, security, build and licence notes, and pictures
```

## Building

You need Node.js 20 or newer, Rust 1.85 or newer and the Tauri 2 system
prerequisites for your platform. Then:

```
npm install
npm run tauri dev
```

To produce installers, run `npm run tauri build`. Platform details, Android
included, are in [docs/building.md](docs/building.md).

## Tests

```
npm test              # unit tests for the interface
npm run test:e2e      # end-to-end tests, using the installed Microsoft Edge
cd src-tauri && cargo test
```

## Documentation

- [Architecture](docs/architecture.md)
- [Security and privacy](docs/security.md)
- [Building and packaging](docs/building.md)
- [Financial rules](docs/financial-rules.md)
- [Third-party licences](docs/third-party-licences.md)

## Licence

Ledgerly is free software, released under the GNU General Public License,
version 3 or any later version. See [LICENSE](LICENSE).
