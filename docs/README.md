# Docs

| File | What it answers |
|---|---|
| [ARCHITECTURE.md](ARCHITECTURE.md) | Modules, data flow, events, files in the app data dir |
| [URL-FORMATS.md](URL-FORMATS.md) | Trade URL formats, dedupe key, what is not supported |
| [URL-SAMPLES.md](URL-SAMPLES.md) | Real links in use: file layouts, query features seen, edge cases (raw-space league, long URLs) |
| [MASTER-DATA.md](MASTER-DATA.md) | Master data: what is master, rules, seeding, new-season flow |
| [GROUPS.md](GROUPS.md) | Group scheme (Slot / Build / Feature), Library tree, Runner scope, auto sub-grouping |
| [CURRENCY.md](CURRENCY.md) | Currency rates from poe.ninja: source, cache, refresh, how they feed price comparison and watch |
| [BRIDGE.md](BRIDGE.md) | Browser extension ↔ app protocol, security model, install |
| [PRICE-WATCH.md](PRICE-WATCH.md) | Price saving, baseline, alerts, auto-close rules |
| [RUNNER.md](RUNNER.md) | Opener behaviour that must be preserved (batches, breaks, schedule, scripts) |
| [DECISIONS.md](DECISIONS.md) | Why things are the way they are |
| [RELEASING.md](RELEASING.md) | Version bump, CI, signing, auto-update, known CI traps |
| [ROADMAP.md](ROADMAP.md) | Unverified items and open work |

`README.md` (root) = install/develop. `CLAUDE.md` (root) = short rules for AI sessions.
Private data (`samples/`, `library.json`, `*.key`) never goes in the repo or in these docs.
