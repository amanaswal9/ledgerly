# Building and packaging

## Common requirements

- Node.js 20 or newer
- Rust 1.85 or newer, installed with rustup
- The Tauri 2 prerequisites for your platform: https://tauri.app/start/prerequisites/

```
npm install
npm run tauri dev      # run the app with live reload
npm run tauri build    # produce installers for the current platform
```

Installers are written to `src-tauri/target/release/bundle/`.

Each platform has to be built on that platform, or on a CI runner for it.
Cross-compiling desktop builds is not supported by the toolchain.

## Dependency versions

Versions were checked against the registries on 3 December 2026.

| Part | Version | Note |
| --- | --- | --- |
| Tauri | 2.x | Tauri 3 is still in alpha and is not used |
| React | 19 | |
| TypeScript | 7 | |
| Vite | 8 | |
| Tailwind CSS | 4 | Through the Vite plugin, no PostCSS config |
| Recharts | 3 | |
| rusqlite | 0.43 | Bundles its own SQLite, with the serialize feature |
| argon2 | 0.6 | |
| chacha20poly1305 | 0.11 | |

Exact versions are pinned in `package-lock.json` and `src-tauri/Cargo.lock`.
Commit both files.

## Windows

- Supported: Windows 10 version 1803 and later, and Windows 11. This is the
  floor set by the WebView2 runtime that Tauri uses.
- Build tools: Visual Studio Build Tools with the "Desktop development with
  C++" workload.
- Output: an NSIS `.exe` installer and an `.msi`.
- Data folder: `%APPDATA%\org.ledgerly.app`.
- If the project sits in a very deep folder, the linker can fail on the
  260-character path limit. Set `CARGO_TARGET_DIR` to a short path such as
  `C:\build\ledgerly`.
- Unsigned installers trigger a SmartScreen warning. Signing needs a code
  signing certificate, which is a cost the project does not require.

## macOS

- Supported: macOS 10.15 and later, on Apple Silicon and Intel.
- Build both with `npm run tauri build -- --target universal-apple-darwin`
  after adding both Rust targets with rustup.
- Output: a `.app` bundle and a `.dmg`.
- Builds are ad-hoc signed, which is free and stops Apple Silicon Macs from
  reporting the app as damaged. It does not identify the publisher, so users
  must allow the app under System Settings, Privacy & Security, on first launch.
- Avoiding that step needs a paid Apple Developer ID certificate and
  notarisation.
  Tauri reads the signing identity from environment variables at build time.
  Never commit certificates or passwords.

## Linux

- Needs WebKitGTK 4.1 and the usual GTK development packages.
- Output: `.deb`, `.rpm`, AppImage and an Arch package with its PKGBUILD.
- Flatpak is not produced by Tauri's bundler. A manifest that repackages the
  `.deb` is in `packaging/flatpak/`, with build instructions at the top of
  the file. It has not been built yet.
- Distributions ship different WebKitGTK versions. Build on the oldest one you
  support (Ubuntu 22.04 here) and test on newer ones before a release.

## Android

- Needs Android Studio or the command line tools, an SDK platform, the NDK
  and JDK 17 or newer. Set `ANDROID_HOME` and `NDK_HOME`.
- Minimum SDK: 24 (Android 7.0), the Tauri 2 default.

```
rustup target add aarch64-linux-android armv7-linux-androideabi x86_64-linux-android i686-linux-android
npm run tauri android dev
npm run tauri android build -- --apk
```

- To work in Android Studio, finish its first-run setup, then run
  `npm run tauri android build -- --debug --open`. Leave that command running:
  Android Studio calls back to it to compile the Rust code.
- Keep the project in a short path on Windows. `adb` cannot read an APK whose
  full path is longer than 260 characters.
- The Android project in `src-tauri/gen/android` is part of the repository. Do
  not delete it or run `android init` over it: the manifest has been edited to
  remove the network permissions and to turn off Android's cloud backup.
- `npm run tauri android dev` loads the interface over the network, so it needs
  the INTERNET permission put back temporarily. Never commit that change.
- Release APKs must be signed. Keep the keystore outside the repository. The
  `.gitignore` already refuses `.jks` and `.keystore` files.
- The database is stored in app-private storage, which other apps cannot
  read. Backups are written through the system file picker.

- To check the permissions of a finished APK, run
  `aapt2 dump badging app.apk` and look for `uses-permission`.

## Continuous integration

`.github/workflows/build.yml` runs the tests and builds Windows, macOS,
Linux and Android packages on GitHub's hosted runners, which are free for
public repositories. Packages are uploaded as workflow artifacts. They
carry no publisher signature until signing secrets are added, and the APK
cannot be installed until it is signed.

## Making a release

1. Set the new version in `package.json`, `src-tauri/Cargo.toml` and
   `src-tauri/tauri.conf.json`.
2. Write the notes in `docs/releases/`, in a file named after the tag, such as
   `v0.1.0.md`.
3. Commit, then push a tag with the same name.
4. The workflow builds everything, installs and opens the Windows and macOS
   packages, and creates a draft release with checksums.
5. Check the draft on GitHub and publish it by hand.

The Android package is left out until it is signed with a release key.

## End-to-end tests

`npm run test:e2e` drives the interface in the installed Microsoft Edge
against an in-memory stand-in for the backend (`e2e/fake-backend.ts`). It
checks the screens and what they send, not the Rust code, which has its own
tests.

## What has been verified so far

- Backend: formatter, linter and 83 tests pass on Windows 11.
- Interface: type-check, 73 unit tests and 38 end-to-end tests pass.
- A release build starts on Windows 11, and the `.msi` installer is produced.
- The end-to-end run opens every section. Analytics, investments, calendar and
  settings were also reviewed by eye from its screenshots.
- Android, on an API 37 emulator: creating an encrypted vault, adding an account
  and an expense, attaching a receipt, exporting CSV, making and restoring a
  backup, unlocking after the app was killed, and opening every section. The
  release APK was opened, but the steps above were run on a debug build.
- The Android app has no network permission, and a connection attempted as the
  app's user is refused by the system.
- Linux: a fresh clone builds in an Ubuntu 22.04 container, with the linter and
  all unit tests passing. The `.deb` was installed on a clean Ubuntu 24.04
  container, where the app opened and created an encrypted vault. The `.rpm`
  does the same on Fedora 45.
- The CI workflow passes its tests and builds Windows, macOS, Linux and Android
  packages.

Not yet verified:

- Installing from the `.msi` on a clean machine, and the NSIS `.exe` installer.
- A full manual pass through every screen in the packaged app with real data.
- Android on a physical phone, and reminders on Android. The APK is signed with
  a development key, not a release key.
- macOS beyond building: the CI workflow produces it, but nobody has opened it
  on a Mac.
- Linux on a real desktop, including file dialogs, printing and notifications.
  The AppImage, the Arch package and Flatpak have not been run.
