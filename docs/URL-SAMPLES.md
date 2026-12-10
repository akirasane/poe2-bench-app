# URL samples in real use

Reference for the link files kept locally in `docs/URL ref and using right now/`. These are the links the author actually uses, so they show what the app must keep handling. Facts below come from parsing both files (all 509 and 526 `?q=` URLs decoded as JSON, 0 failures).

The files themselves are private data. They stay untracked (see `.gitignore`) and must never be committed.

## Files

| File | Content |
|---|---|
| `PoE2_Spark_1.0_adjusted_urls.txt` | 509 URLs for a Spark build, adjusted for patch 1.0 (generated 2026-12-10). Import-ready. |
| `poe2_trade_links_decoded.txt` | 868 URLs, the older source list. Raw dump, hand-labelled. |

### Adjusted file layout
- `#` lines at the top are comments. `########## <Group> ##########` starts a build variant, `== <Slot> (<n>) ==` starts a slot.
- Each link is a label line followed by the URL on the next line. Label format: `<name> | src:<origin> | 1.0 changes: <note>`.
- Variants: CoC (Cast on Critical), CoEA (Cast on Elemental Ailment, non-crit), Hybrid (crit min x0.8), Any (mana-stacker defence).
- Slots: Weapon, Focus, Amulet, Ring, Helmet, Body Armour, Boots, and more.
- Leagues are kept as in the source (`Forbidden Rites`, `Standard`). Move them to the new 1.0 league with Bulk edit.

### Decoded file layout
- Blocks of: name line, optional note line, blank line, URL.
- URLs contain a raw space in the league (`/search/Forbidden Rites?q=`), not `%20`. A parser that splits on whitespace reads the league as `Forbidden`. The app must normalise the space to `%20` on import. 342 of 868 links have this form.
- The adjusted file already uses `%20`.

## What the URLs contain

All links are the long form: `/trade2/search/<League>?q=<urlencoded JSON>`. None is `gz` or a short ID. Longest URL is 2883 chars (adjusted) and 3423 chars (decoded), so some pass the ~2000 char truncation risk noted in `URL-FORMATS.md`.

Every query has `status.option = "securable"` and `sort = {"price":"asc"}`.

### Stat groups (`query.stats[]`)
| `type` | Use | Notes |
|---|---|---|
| `and` | Required mods | Filters may carry `"disabled":true` to keep a mod listed but off. |
| `weight` | Weighted sum | Each filter has `value.weight`. The group has `value.min` as the minimum total score. |
| `count` | "At least N of these" | Group `value.min` = N. Filters have only `id`. |

Examples seen: a wand query with one `and` group, two `weight` groups (min 3 and min 150) and a `count` group (min 1).

### Filter ids
- Prefixes seen: `explicit.`, `implicit.`, `pseudo.`, `fractured.`, `skill.` (e.g. `skill.trinity`, `skill.wolf_pack`, `skill.cast_on_critical_strike`).
- Filter keys seen: `id`, `value` (`min`, `weight`), `disabled`.
- Many filters are disabled, not removed. The Builder must keep them (`disabled`, `weight`, unknown extras).

### Item filters (`query.filters`)
- `type_filters.filters.category.option`: `weapon.wand`, `weapon.staff`, `armour.helmet`, `armour.chest`, `armour.boots`, `armour.gloves`, `armour.focus`, `armour.quiver`, `accessory.amulet`, `accessory.ring`, `accessory.belt`.
- `equipment_filters.filters`: `es`, `ar`, `ev`, `ward` (min/max ranges).
- `query.type` is set on some links as a base type name (`Mnemonic Ring`, `Breach Ring`).

## Counts (adjusted file)
- Leagues: Forbidden Rites 207, Standard 302.
- Group types: `and` 677, `weight` 558, `count` 246.
- Filters: about 6700 `explicit`, 42 `implicit`, 30 `skill`.

## Use in tests and checks
- Good real-world fixtures for the codec: round trip q to gz to q, league swap, raw-space league, links over 2000 chars.
- Golden tests read private `samples/links.txt`. These files are a candidate source for it; copy, do not move.
- Related: `URL-FORMATS.md` (formats and rules), `ARCHITECTURE.md` (import flow).
