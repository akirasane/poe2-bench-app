# Price saving and watch

Runs for tabs the app opened, when the extension is connected. Each tab load is one **round** for that library link.

## Saved price (`Link.price`)
First 3 listing prices, overwritten every round: `6 Exalted Orb · 7 Exalted Orb · 9 Exalted Orb`. An empty read never wipes the saved price. The first price is compared with the previous saved one (up / down / same / different currency / no previous) and shown in Runner → last tab.

## Watch (`poe2-core::watch`, state in `watch.json`)
- **Page price** = average of the cheapest 4 listings (page order = cheapest first; same currency as the cheapest one only).
- **Baseline** = mean of page prices from earlier rounds in the last N days (default 3, same currency). No earlier round = no baseline = no alert.
- **Alert**: a listing among the cheapest 5 priced at least P% below the baseline (default 20, 0 = off) and **not alerted before** (listing id kept per search, capped at 300). Sound plays on a fresh round only.
- **Auto-close**: the cheapest 5 listing ids are remembered. If none is new compared with the previous round, the app asks the extension to close that tab. The first round never closes; an empty read never closes. Setting can be turned off.
- Opening the same link twice in a row makes the second round "nothing new", so that tab closes.

## Assumptions
- The search is sorted by price ascending. If not, "cheapest" is not true.
- Without rates, amounts in different currencies are not converted and other currencies are ignored in the average. With rates (CURRENCY.md) prices are compared and averaged in Divine; unknown currencies make the round fall back to this single-currency rule.
- The page is read from the DOM: `.resultset > .row`, id from `data-id`, price from `.price` ("Exact Price: 1×Exalted Orb"). If the site changes this markup, reading stops silently. Check `extension/content.js` first.

## Settings
`watch_cfg_get` / `watch_cfg_set` (`drop_pct` 0–100, `days` 0–30, `auto_close`). A separate local setting in the last-tab card plays a sound when a fresh price is below the saved price by a set percent.
