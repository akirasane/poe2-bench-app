# Decisions

| Decision | Why |
|---|---|
| Tauri v2 + Rust core + React/TS | small installer (~4 MB), Rust owns logic, UI stays thin |
| Logic only in `poe2-core`, UI never parses URLs | two parsers drift; core is unit-tested with golden samples |
| Short-ID links removed from the whole system | opaque and league-bound, cannot be decoded or edited without the trade API; they never belonged in this app |
| Extension over loopback WebSocket, not native messaging | no per-browser registry manifests; one MV3 extension for Chrome family and Firefox |
| Chrome DevTools Protocol rejected | Chrome blocks remote debugging on the default profile |
| Extension install is guided, not silent | browsers do not allow it |
| Rune scripts are synchronous | Rune's VM future is not `Send`; a dedicated thread keeps it simple |
| Rune behind `script.rs` | pre-1.0, must be swappable |
| `identifier` fixed (`com.poe2bench.app`) | it sets the app data dir where users' `library.json` lives |
| Updater via signed `latest.json` on GitHub Releases | installs update in place; the private key is a repo secret, losing it strands existing installs |
| Release = version bump pushed to `main` | one trigger, no manual tags; CI skips if the tag exists |
| Library data never in the repo | personal search list; `samples/` is git-ignored |
| Fonts bundled with `@fontsource` | the app works offline |
| Do not bypass the trade site's bot protection | the site sits behind Cloudflare; the app only reads pages the user's own browser loaded |
| Group is a path string (`CoC / Helmet`), not master data | groups are how the user sorts links and change often; no migration, old exports import. Master = league, category, tag, stat alias only (MASTER-DATA.md) |
| Currency rates are a fetched cache, not master data | they change daily and come from poe.ninja; only the settings are in master. Fetched rarely (default 24 h) with the app name only, because the endpoint serves their website and may block heavy use |
| Convert only to show and compare; never rewrite saved prices | a rate is a market mid price, not what a listing costs. Watch samples keep the Divine value of their own round so a rate move does not rewrite history; auto-close ignores rates |
| Groups are slot-first, three levels at most (`Slot / Build / Feature`) | slot comes from the URL category and is always right; build and feature are guesses shown in a preview first. Deeper levels are a job for the stat filter. See GROUPS.md |
| Runner scope stores group path prefixes, not link ids | a chosen parent keeps covering links added later; renamed or deleted groups show a warning instead of silently running less |
