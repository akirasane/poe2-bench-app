# Browser bridge

Optional MV3 extension (`extension/`, Chrome-family and Firefox). It confirms that opened links became tabs, closes tabs, reads listing prices and reports the active tab. It talks only to the app on `127.0.0.1`.

## Connection
`ws://127.0.0.1:47219/?token=<secret>`. The app accepts a connection only if **both**:
- `Origin` starts with `chrome-extension://` or `moz-extension://` (web pages are refused);
- `token` equals the secret in `bridge_token` (shown in Runner → Browser bridge, pasted once into the extension popup).

A refused attempt is remembered (`last_reject`) and shown in the bridge panel. The extension popup shows its own connection status.

## Messages
App → extension:
| Message | Meaning |
|---|---|
| `{cmd:"expect", url}` | the app just launched this library URL; match the next tab to it |
| `{cmd:"close_url", url}` | close the tabs opened for this URL (used by auto-close) |
| `{cmd:"close_all"}` | close every tab the app opened |

Extension → app:
| Message | Meaning |
|---|---|
| `{type:"hello", browser, version}` | on connect; no `version` = extension older than 0.2 |
| `{type:"tab", event:"opened"\|"closed", url?}` | tab matched / removed |
| `{type:"prices", url, prices, items}` | first listings read on a trade page; `items` = up to 5 `{id, amount, currency}` (ext ≥ 0.4), `prices` = first 3 without ids (older apps) |
| `{type:"active", url}` | the user switched to a tab the app opened |

`url` is always the library URL the app opened, not the page's rewritten URL.

## Security rules
- Only tabs the app opened are tracked, reported or closed. Nothing is sent about other tabs.
- The extension reads only `https://www.pathofexile.com/trade2/search/*`, no extra requests.
- Matching tabs is by URL (exact, then same path), so a link you open by hand at the same moment can be mistaken for an app tab.

## Install
Browsers do not allow silent installs. In the app: Runner → "ติดตั้ง extension" copies the files to the app data dir and opens the extensions page; the last click ("Load unpacked", Firefox: "Load Temporary Add-on" every restart) is the user's. After an app update, **reload the extension** (its version is in the popup); the app warns when the connected extension is too old.
Firefox note: its default MV3 CSP is overridden in `manifest.json` so `ws://127.0.0.1` is not upgraded.
