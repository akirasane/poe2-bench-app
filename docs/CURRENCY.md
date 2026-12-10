# Currency rates

Exchange rates let the app show and compare prices across currencies (Divine, Exalted, Chaos, …). They are market mid prices, not the price of any listing.

## Source
poe.ninja exchange overview, one request per fetch:
`GET https://poe.ninja/poe2/api/economy/exchange/current/overview?league={league}&type=Currency`

- The page `https://poe.ninja/docs/api` describes it as the API that runs their website, not a product: it may change without notice and heavy use gets blocked. So the app fetches rarely (see Refresh), sends only the generic `User-Agent: poe2-bench/0.1` and no personal data, and never works around a block.
- The league is the name poe.ninja uses. Its own league list may lack a running season (seen: `/poe2/api/economy/leagues` listed only Standard and Hardcore while `Forbidden Rites` still answered), so the league is typed in the Currency tab, defaulting to the Master default league.
- Shape used (verified on a real response): `lines[]` with `id`, `primaryValue` (price of one unit in Divine), `volumePrimaryValue` (volume in Divine), `sparkline.data` (percent change points); `items[]` with `id`, `name`, `category`. `core.rates` (Exalted per Divine etc.) is not used; everything is derived from `primaryValue`.
- If the body does not have `lines`/`items`, or has no Divine line, the parse fails and the old rates stay.

## Where it lives
- `poe2-core::rates`: `parse`, `Rates::{find, pv, to_divine, convert, is_low}`, `split`, `due`, load/save.
- `src-tauri/src/rates_cmds.rs`: `rates_get`, `rates_cfg_set`, `rates_refresh` (manual), `rates_auto` (once at start, only if due).
- Cache: `rates.json` in the app data dir (league, fetched time, items). Settings in `master.json` under `rates` (`auto`, `hours` 1–168, `league`, `unit`, `warn_stale`, `stale_hours`).
- UI: Currency tab (converter, rate table, compare matrix), Runner → last tab, Library price line.

## Refresh
Manual button always fetches. Automatic: once per app start, only when the cache is older than `hours` (default 24), never more than once per 10 minutes. A failed fetch keeps the old rates and reports the reason; it never blocks the app.

## Matching a currency name
Price text from the trade page ("Exalted Orb") is matched to a poe.ninja item by id or name, case-insensitive, with a few short forms (`div`, `ex`, `c`). An unknown currency has no conversion; everything behaves as before for it.

## Use in prices
- **Comparison** (`price::compare_with`): when the new price and the saved price have different currencies and both are known, the change is computed through Divine; `diff` is in the saved price's currency, and the report has `converted = true`. Otherwise `CurrencyDiffers` as before.
- **Watch** (`watch::evaluate_with`): if every one of the cheapest 5 listings has a known rate, the page average, baseline and alert limit are in Divine, using **this round's** rates. The stored sample keeps its Divine value, so a later rate move does not shift old samples. If any listing is unknown, the round falls back to single-currency mode. Auto-close still uses listing ids only, never rates.
- **Split**: for a same-currency change, the report also gives the listing's own move, the currency's rate move since the previous round, and the net in Divine (`rates::split`). Needs the previous round's rate (`State.last_rate`).
- **Saved price text** (`Link.price`) is never converted; it stays as the page showed it.
- **Low volume**: a currency with volume under 1 Divine is flagged ("อัตราอาจไม่แม่น").
- **Stale**: the runner card warns when the rates are older than `stale_hours`.

## Not done
- No history of rates beyond poe.ninja's 7-point sparkline.
- Rates are for one league at a time.
