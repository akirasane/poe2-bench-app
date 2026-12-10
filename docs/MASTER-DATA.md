# Master data

Shared reference lists in `master.json` (app data dir, never in the repo). Edited in the **Master** tab. Core: `poe2-core` module `master`.

| List | Key | Fields | Used by |
|---|---|---|---|
| League | name | `kind` (season / permanent), `archived`; plus `default_league` | Library league filter and chips, Group modal league change, new-season move |
| Category | id (`armour.helmet`) | `label`, `archived` | Library labels, filter, group-by |
| Tag | name | `color`, `archived` | suggestions in the Library tag box |
| Stat alias | stat id | `short` | chips and stat filter names |

Group is **not** master data. It stays a path string on each link (`CoC / Helmet`) and is managed from the Library and its group modal.

## Rules
- Links keep their own league, category and tags. Master only adds labels, defaults and the archive flag. It never changes the dedupe key (league + id, see URL-FORMATS.md).
- `master_get` first adds whatever the library uses and master lacks (`seed_from`), then saves if it changed. Seeding never removes or edits entries. League `Standard`, `Hardcore` and their SSF forms seed as `permanent`, the rest as `season`.
- Names are unique case-insensitively. `normalize` trims, drops empty names and duplicates, and replaces an archived or missing default league with the first live season league.
- An entry used by any link cannot be deleted in the UI: archive it (hidden from choices, links untouched) or move the links first. Archived entries still show on links that use them.
- A corrupt `master.json` stops startup, like `library.json`. A missing one is empty and gets seeded.
- Category id cannot be edited (it is the trade API id). Delete and add instead.

## New season
Master > League > "ขึ้นซีซันใหม่": pick from and to. It calls `library_change_league` for the trade links (q/gz) of the old league. "Keep a copy" passes `[to, from]` with `expand`, so each link moves to the new league and a copy stays in the old one. Non-trade links are skipped. Duplicates (same query already in the target league) are skipped.

## Stat list freshness
The cached trade stat list (`stats.json`, from `https://www.pathofexile.com/api/trade2/data/stats`) is not master data but is managed on the Stat alias tab: fetch time and count, a manual refresh button, the auto-check switch and day limit (`master.json` > `stats`), and the unacknowledged changes (added / removed / reworded) with an acknowledge button. Rules: auto-check at app start only, never more than one attempt per 10 minutes, default every 7 days, failures keep the old cache. Aliases whose stat id is no longer in the list show "ไม่พบใน stat list" and are not deleted. Details in ARCHITECTURE.md.

## Not in master yet
Browser profiles. Currency rates are not master data: they are a fetched cache with their own tab (CURRENCY.md); only their settings live in `master.json` (`rates`).
