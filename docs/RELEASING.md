# Releasing

1. Bump the version in `package.json`, `src-tauri/Cargo.toml` and `src-tauri/tauri.conf.json` (they must match) and refresh `package-lock.json` and `src-tauri/Cargo.lock` (`cargo test` does it).
2. Open a PR. CI (`ci.yml`: `tsc`, Vitest, `cargo test --workspace` on Windows) must pass.
3. Merge into `main`. `release.yml` checks whether tag `v<version>` exists; if not it tests, builds the NSIS installer, signs the update files and publishes the release with `latest.json`. Same version again = nothing happens.
4. Installed apps find `latest.json` and offer the update (sidebar "ตรวจสอบอัปเดต").
5. After an app update, users must **reload the browser extension** if `extension/manifest.json` changed.

A docs-only change does not release (no version bump).

## Secrets and keys
- Repo secret `TAURI_SIGNING_PRIVATE_KEY` = full contents of the updater private key. Public key is in `tauri.conf.json`.
- Setting it: `Get-Content -Raw <key file> | gh secret set TAURI_SIGNING_PRIVATE_KEY -R <owner>/<repo>`.
- Error "failed to decode secret key": the secret is missing or incomplete.
- Never commit `*.key`.

## Known CI traps
- Tests that spawn processes run slower on the runner. Never assert write order or use fixed sleeps; poll with a timeout. Concurrent appends to one file lose lines on Windows: use one file per writer.
- A stacked PR merged into its base branch does not reach `main`; check where it landed before waiting for a release.
- `tauri-action` input is `includeUpdaterJson` (default true); `uploadUpdaterJson` does not exist.
