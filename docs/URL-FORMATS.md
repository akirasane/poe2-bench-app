# Trade URL formats (PoE2)

1. **Long**: `/trade2/search/<League>?q=<urlencoded JSON>`. League is only a path segment, so swapping it re-runs the same search. A league with a space must be `%20`.
   JSON shape: `{"query":{"status":{"option":"securable"},"stats":[{"type":"and","filters":[{"id":"explicit.stat_…","value":{"min":39}}]}],"filters":{…}},"sort":{"price":"asc"}}`.
2. **Compressed**: `/trade2/search/poe2/<League>/H4sI…` = base64url(gzip(JSON of the `query` object only, no wrapper, no sort)). League also swappable. The site rewrites a `?q=` URL to this form after it loads.
3. **Short saved ID** (`/…/<10 chars>`): server-side and opaque, bound to one league. **Not supported**: skipped on import (`is_short_id` in `codec.rs`), purged from `library.json` on load.

Kinds in the app: `gz`, `q`, `other` (non-trade links).

## Rules
- **Dedupe key = league + id (or the full q-URL)**, never the last path segment: the same token in two leagues is two different links, and users scan across leagues on purpose.
- `?q=` URLs over ~2000 characters may be truncated by browsers/servers; keep the compressed form available.
- Stat ids (`explicit.stat_…`) need `https://www.pathofexile.com/api/trade2/data/stats` for names (the Builder fetches and caches it as `stats.json`).
- The Builder keeps `weight` groups, disabled filters and unknown extras when importing a link.
- Bulk scale floors integer mins (it relaxes the search). Undo is single-level.
- Real-world examples and edge cases: `URL-SAMPLES.md`.
