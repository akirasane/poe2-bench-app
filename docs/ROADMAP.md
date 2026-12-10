# Roadmap / unverified

## Not verified in real use
- Install from the setup.exe on a clean machine.
- Full real run into Opera GX / Firefox (so far a sink script stood in for the browser in tests).
- Extension in Firefox (connection problem reported; diagnostics added in 0.1.4: popup status, `last_reject` in the bridge panel).
- Price watch end to end: alert, dedupe and auto-close against a live run.
- Auto-update from an older installed version.

## Open work
- Builder presets (not ported from the legacy tool).
- Tab matching by URL can confuse a hand-opened identical link; improve if it happens.
- MSI target (needs WiX download); only NSIS now.
- Optional: sign the Firefox extension so it survives restarts.
- Short-ID recovery was a spike (unauthenticated trade API returned 404); dropped together with short-ID support.
- Price watch ideas: convert currencies, per-link thresholds, history chart.

## Housekeeping
- Add a LICENSE (the repo is public; none chosen yet).
