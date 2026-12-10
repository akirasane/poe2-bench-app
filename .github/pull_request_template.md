## What / why

## Checks
- [ ] `npx tsc --noEmit`, `npm test`, `cargo test --workspace` pass
- [ ] If this should release: version bumped in `package.json`, `src-tauri/Cargo.toml`, `src-tauri/tauri.conf.json` (+ lockfiles)
- [ ] If `extension/` changed: extension version bumped, note "reload the extension"
- [ ] No private data (`library.json`, `samples/`, keys) in the diff
