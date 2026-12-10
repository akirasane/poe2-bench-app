# Architecture

```
 React UI (src/)  ──invoke / events──▶  Tauri glue (src-tauri/src)  ──▶  poe2-core (src-tauri/core)
  Library Runner Tracker                 lib.rs commands                  pure logic, unit tested
  Bulk Builder                           run.rs  driver + timers          codec import library plan
                                         script.rs Rune host API          runner opener bulkedit
                                         bridge.rs WebSocket 127.0.0.1    builder price watch
                                         extension.rs install helper
```
Rule: **the UI never parses URLs**. All URL/link logic is in `poe2-core` so there is one source of truth.

## poe2-core modules (`src-tauri/core/src`)
| Module | Job |
|---|---|
| `model` | `Link {id,url,title,group,cat,tags,prio,on,notes,price,last,opens,added}`, `Kind` (gz / q / other) |
| `codec` | parse URL, league swap, `%20` normalising, `H4sI…` ↔ `?q=`, `is_short_id`, dedupe key |
| `import` | text lists (heading lines = groups), Opener HTML (`var L` / `let links`), library JSON |
| `library` | in-memory library, load/save, `apply_prices`, run-log import, `mark_checked` |
| `plan` | plan / run-log `v:1` JSON contracts, run statistics |
| `runner` | batch / pause / break / delay / shuffle state machine (clock and rng injected) |
| `opener` | browser profiles, detection, shell-free launch (http/https only) |
| `bulkedit` | scale mins, drop disabled filters, league, format; single-level undo |
| `builder` | trade query state ⇄ JSON (weight groups, extras kept), round-trips the sample set |
| `price` | `Price`, text format/parse of saved price, comparison (`Delta`) |
| `watch` | baseline average, per-listing alert dedupe, "anything new" check; see PRICE-WATCH.md |

## Tauri side (`src-tauri/src`)
- `lib.rs`: `Store` (library + undo), `WatchState`, all commands, startup (loads `library.json`; a corrupt file aborts startup instead of being overwritten), bridge sink wiring.
- `run.rs`: async driver using real timers, spawns browsers, emits run events, scheduler, writes `last/opens` into the library.
- `script.rs`: Rune 0.14 VM on a dedicated thread. Host API only (see RUNNER.md).
- `bridge.rs`: loopback WebSocket server (see BRIDGE.md).
- `extension.rs`: copies the bundled `extension/` to the app data dir, opens the browser's extensions page.

## Files in the app data dir (`%APPDATA%\com.poe2bench.app`)
| File | Content |
|---|---|
| `library.json` | the user's links (never in the repo) |
| `settings.json` | Runner form (opaque JSON from the UI) |
| `watch.json` | price-watch settings, per-search history, remembered listings, alerted listings |
| `stats.json` | cached trade stats list for the Builder |
| `bridge_token` | secret for the extension connection |
| `extension/` | copy of the extension for "Load unpacked" |

`identifier` in `tauri.conf.json` (`com.poe2bench.app`) decides this folder. **Do not change it.**

## Tauri events (backend → UI)
| Event | Payload | Used by |
|---|---|---|
| `runner` | `RunEvent` (started, opened, wait, break, alert, finish, stopped, error, log, schedule) | Runner |
| `price` | `PriceReport` after a tab's prices were read and saved | Last-tab card, Library reload |
| `active` | `PriceReport` replayed when the user switches to a tab the app opened | Last-tab card |

## UI (`src/`)
Tabs: Library, Runner, Tracker, Bulk, Builder. `ui.tsx` = shared kit (Panel, Field, Stats, Pager, Empty, Status, class constants). Tokens and component classes in `App.css` (`@theme`, `.btn`, `.ctl`, `.panel`). Kinetic look: ink `#0b0b0b`, bone `#ede9e1`, accent `#ff5b1f`, square corners, hairlines, no shadows. Destructive buttons use a two-click arm, never `confirm()`. UI text is Thai/English mixed.

## Tests
- `npm test` (Vitest + Testing Library), `npx tsc --noEmit`.
- `cargo test --workspace` in `src-tauri`: unit tests, `tests/synthetic.rs` (always run), `tests/samples.rs` (golden, needs private `samples/links.txt` or `POE2_SAMPLE`, skipped otherwise).
- Driver tests spawn real processes with real timers (~8 s). They must not depend on file write order or fixed sleeps (see RELEASING.md).
