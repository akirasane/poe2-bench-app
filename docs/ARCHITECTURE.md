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
| `library` | in-memory library, load/save, `apply_prices`, run-log import, `mark_checked`, `rename_group` (sub-groups follow, merge onto an existing name), `export_text` (every URL grouped as importable text) |
| `facets` | `breakdown(url)`: stats of a q/gz link with role (`req`/`wt`/`cnt`/`not`/`off`), weights, group min, category, base type, equipment ranges |
| `statsync` | `diff` of two stat lists, `Diff::merge_previous`, `due` (when an automatic re-check is allowed) |
| `master` | `Master` (leagues, categories, tags, stat aliases): seed from library, normalize, atomic load/save |
| `plan` | plan / run-log `v:1` JSON contracts, run statistics |
| `runner` | batch / pause / break / delay / shuffle state machine (clock and rng injected) |
| `opener` | browser profiles, detection, shell-free launch (http/https only) |
| `bulkedit` | scale mins, drop disabled filters, league, format; single-level undo |
| `builder` | trade query state ⇄ JSON (weight groups, extras kept), round-trips the sample set |
| `price` | `Price`, text format/parse of saved price, comparison (`Delta`) |
| `autogroup` | Slot / Build / Feature suggestion from a decoded link and stat names; plan, apply, undo; see GROUPS.md |
| `rates` | poe.ninja rate list: `parse`, currency lookup and conversion through Divine, `split`, `due`; see CURRENCY.md |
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
| `master.json` | master data (see MASTER-DATA.md) |
| `stats_diff.json` | unacknowledged stat list changes (see below) |
| `settings.json` | Runner form (opaque JSON from the UI) |
| `watch.json` | price-watch settings, per-search history, remembered listings, alerted listings |
| `stats.json` | cached trade stats list for the Builder |
| `rates.json` | cached poe.ninja currency rates (CURRENCY.md) |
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
Tabs: Library, Runner, Tracker, Bulk, Builder, Master (Alt+1–6). `ui.tsx` = shared kit (Panel, Field, Stats, Pager, Empty, Status, class constants). Tokens and component classes in `App.css` (`@theme`, `.btn`, `.ctl`, `.panel`). Kinetic look: ink `#0b0b0b`, bone `#ede9e1`, accent `#ff5b1f`, square corners, hairlines, no shadows. Destructive buttons use a two-click arm, never `confirm()`. UI text is Thai/English mixed.

## Tests
- `npm test` (Vitest + Testing Library), `npx tsc --noEmit`.
- `cargo test --workspace` in `src-tauri`: unit tests, `tests/synthetic.rs` (always run), `tests/samples.rs` (golden, needs private `samples/links.txt` or `POE2_SAMPLE`, skipped otherwise).
- Driver tests spawn real processes with real timers (~8 s). They must not depend on file write order or fixed sleeps (see RELEASING.md).

## Library page
- `library_get` returns each link with `bd` (the `facets::breakdown`), so the UI filters and shows stats without parsing URLs.
- `filter.ts`: pure filter/group/facet logic (`filterLinks`, `statCounts`, `groupLinks`). Stat filter = include (all or any), exclude, optional "count disabled stats". Facet counts follow every other filter but not the stat ones.
- Grouping is a view over `Link.group`, a path string with ` / ` as separator (`CoC / Helmet`). Group by: Group, Variant (first segment), Category, League, none. Empty group shows as `(ไม่มีกลุ่ม)` and has no manage button.
- Group modal (`GroupModal.tsx`): rename (sub-groups follow), merge, add by paste (`library_add_to_group`) or by the embedded Builder, copy, move, remove from group (sets group to empty), change league of selected, disable all, delete group (two-click).
- Stat names: full text from `stats.json` (`stats_load`), short name from master aliases, else the text with its `+#%` prefix stripped.
- Stat list freshness (`builder_cmds.rs`, `statsync`): `stats.json` age = its mtime. `stats_auto` runs once at app start and downloads only if `auto` is on and the file is older than `days` (default 7, 1–90, kept in `master.json` as `stats`). At most one attempt per 10 minutes. A failed download keeps the old cache. `stats_refresh` (Master > Stat alias > "รีเฟรช stat list ตอนนี้") always downloads. Both, and the Builder refresh, go through `refresh_cache`, which diffs old and new and merges changed texts into `stats_diff.json` until `stats_ack`.
- A link is flagged "stat เปลี่ยน" when one of its stat ids is gone from the loaded list or its text is in the unacknowledged diff. Nothing is flagged while the list is empty or not loaded. The State filter has a matching "stat เปลี่ยน" option.
- Each group shows 50 rows, then "แสดงเพิ่ม". Plan for about 1000 links.
