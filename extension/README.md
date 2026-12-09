# PoE2 Bench Bridge (extension)

Lets the desktop app confirm that each opened link became a tab, and close them all.
It connects only to `ws://127.0.0.1:47219` and needs the secret token shown in the app.

## Install
Easiest: in the app, Runner → "ติดตั้ง extension" copies these files to the app data folder, opens your browser's extensions page and lists the steps.

## Install by hand (unpacked)
- Chrome / Edge / Opera / Opera GX: open `chrome://extensions` (Opera: `opera://extensions`), enable Developer mode, **Load unpacked**, pick this `extension/` folder.
- Firefox: `about:debugging#/runtime/this-firefox` → **Load Temporary Add-on** → pick `manifest.json` (temporary until signed).

Then click the extension icon, paste the token from the app (Runner → Browser bridge), Save. The popup shows the connection status. In Firefox, if it says it cannot connect, open `about:debugging` → Inspect on this extension → Console for the exact error.

## Prices
On trade search pages opened by the app, the extension reads the first 3 listing prices from the loaded page (no extra requests) and sends them to the app, which saves them on the link and shows them in Runner → last tab. It needs permission to read `pathofexile.com/trade2/search` pages; after updating, reload the extension.

## Price watch
The first 5 listings (cheapest first) are sent with their listing ids. The app averages the cheapest 4, compares with the average of the last few days, alerts on listings far below it (once per listing), and asks the extension to close a tab when no listing is new compared with the previous round. Only tabs the app opened are ever closed.

## Limits
- Matches tabs by URL (same path if the site rewrites the query), so a link you opened by hand at the same time can be mistaken for an app tab.
- "Close all" only closes tabs the app opened in the connected browser.
