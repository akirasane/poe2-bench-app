# CLAUDE.md — PoE2 Bench (app only)

Tauri v2 + React + TypeScript + Vite + Tailwind v4. See README.md for commands and release flow.
- `src-tauri/core` = crate `poe2-core`: pure Rust logic (codec, import, library, plan, bulk edit, builder). Single source of truth; UI never parses URLs.
- `src/` UI. Shared UI kit in `src/ui.tsx`; tokens and component classes in `src/App.css` (`@theme`, `.btn`, `.ctl`, `.panel`). Kinetic style: ink/bone/accent, square corners, hairlines, no shadows. Destructive buttons use two-click arm, not `confirm()`.
- UI text is Thai/English mixed. Keep it.
- Tests: `npm test`, `cargo test --workspace` (in `src-tauri`). Golden tests need private `samples/links.txt`; absent = skipped.
- Library data lives in the app data dir (`library.json`), never in the repo. Never commit `samples/` or `*.key`.

## Gotchas
- Dedupe key = league + id (or full q-URL), never last path segment.
- League is a path segment for `q`/`gz` links (swappable); `%20` for spaces. Short-ID links (`is_short_id` in `codec.rs`) are unsupported: skipped on import, purged on library load.
- `gz` = base64url(gzip(JSON of `query` object only)). `?q=` URLs over 2000 chars may be truncated.
- Bulk scale floors integer mins; undo is single-level.
- Versions in `package.json`, `Cargo.toml`, `tauri.conf.json` must match; push to `main` with a new version triggers the release workflow.
- Updater key: private key never in repo (secret `TAURI_SIGNING_PRIVATE_KEY`); public key in `tauri.conf.json`.

## Docs
Reference in `docs/` (index: `docs/README.md`): ARCHITECTURE, URL-FORMATS, URL-SAMPLES, MASTER-DATA, GROUPS, CURRENCY, BRIDGE, PRICE-WATCH, RUNNER, DECISIONS, RELEASING, ROADMAP. Update the matching doc when behaviour changes.
- Extension changes: bump `extension/manifest.json` version; users must reload the extension.
- Driver/process tests: poll, never assert write order or fixed sleeps; one output file per writer.
