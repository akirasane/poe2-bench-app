# Roadmap / unverified

## Not verified in real use
- Install from the setup.exe on a clean machine.
- Full real run into Opera GX / Firefox (so far a sink script stood in for the browser in tests).
- Extension in Firefox (connection problem reported; diagnostics added in 0.1.4: popup status, `last_reject` in the bridge panel).
- Price watch end to end: alert, dedupe and auto-close against a live run.
- Auto-update from an older installed version.

## Open work
- Currency rates are built (CURRENCY.md) but the poe.ninja request and the Currency tab have not been exercised against the live endpoint or compared with the design in the real app.
- Master tab: rename entries in place (only add, archive, delete, set default today). Alias editing is add/delete.
- Group tree, Runner scope and auto sub-grouping (GROUPS.md) are tested but not yet checked by eye in the real app; the auto rules (build, feature) are heuristics tuned on one real link set.
- Library redesign was built from the design mock; a side-by-side visual check in the real app is still pending.
- Stat list: the game may keep a removed stat id under a new id; matching those up automatically is not done (only flagged).
- Saved Library views (filter + group-by under a name); drag to reorder groups.
- Builder presets (not ported from the legacy tool).
- Tab matching by URL can confuse a hand-opened identical link; improve if it happens.
- MSI target (needs WiX download); only NSIS now.
- Optional: sign the Firefox extension so it survives restarts.
- Short-ID recovery was a spike (unauthenticated trade API returned 404); dropped together with short-ID support.
- Price watch ideas: per-link thresholds, history chart.

## Housekeeping
- Add a LICENSE (the repo is public; none chosen yet).
