# PoE2 Bench

Windows desktop app (Tauri v2 + React + TypeScript + Tailwind v4, Rust core) for managing and opening
Path of Exile 2 trade search links: Library, Runner (batched tab opening, schedule, Rune scripts),
Tracker, Bulk edit, Builder. Supports `?q=` and `H4sI…` (compressed) links. Short-ID links are not supported.

## Install
Download the latest installer from [Releases](../../releases/latest). The app checks for updates on start
and from the sidebar ("ตรวจสอบอัปเดต"); updates are signed and install in place.

## Develop
Needs Node 22+ and Rust (`rustup`, `~/.cargo/bin` on PATH).
```
npm ci
npm run tauri dev          # run the app
npm test                   # Vitest
cargo test --workspace     # run in src-tauri
```
Your link library lives in the app data dir as `library.json`, never in this repo.
Optional golden tests read a private list of URLs from `samples/links.txt` (or `POE2_SAMPLE`); without it they are skipped.

## Browser bridge
`extension/` is an optional browser extension that confirms opened tabs and can close them. It ships inside the installer; in the app use Runner → "ติดตั้ง extension" (guided: prepares the files, opens the extensions page). Browsers do not allow silent installs, so the last click ("Load unpacked") is yours. See `extension/README.md`.

## Release
1. Bump the version in `package.json`, `src-tauri/Cargo.toml` and `src-tauri/tauri.conf.json` (must match).
2. Push to `main`. CI tests, builds the NSIS installer, signs the update files and publishes release `v<version>`.
3. Installed apps see it through `latest.json` and offer the update.

One-time setup: repo secret `TAURI_SIGNING_PRIVATE_KEY` = contents of the updater private key
(public key is in `tauri.conf.json`). Losing the key means existing installs can no longer be updated.

## Docs
See [docs/](docs/README.md): architecture, URL formats, browser bridge, price watch, runner behaviour, decisions, releasing, roadmap.
