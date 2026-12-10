# Groups

A group is a path string in `Link.group`, up to three levels separated by ` / `: `Slot / Build / Feature`.

| Level | Meaning | Example | How the auto tool decides |
|---|---|---|---|
| 1 Slot | Item slot | `Helmet`, `Body Armour`, `Weapon` | Item category in the URL. Always right. |
| 2 Build | What the item is for | `Spell`, `Minion`, `Projectile`, `Melee`, `Attack`, `Any` | Weapon type fixes it (wand and staff = Spell, sceptre = Minion, spear/bow/quiver = Projectile, quarterstaff/talisman = Melee). Other slots score the enabled stats; each stat counts once for the first matching rule in the order Minion, Spell, Projectile, Melee, Attack; ties go to that order; no signal = `Any`. A guess. |
| 3 Feature | What sets the link apart | `ES · Minion Lv`, `Eva + ES · Deflect`, `Wand` | Weapons: the weapon type. Armour: defence from the equipment minimums (ES, Evasion, Armour, Ward, combinations) plus the highest-priority notable stat. Others: that stat, or `Normal`. A guess. |

Deeper than three levels is not generated: use the stat filter instead. Disabled (`off`) and excluded (`not`) stats never count.

## Library

Groups show as a tree, collapsed by default. The open folders are remembered in `localStorage` (`poe2bench.libOpen`). While a filter or search is active every folder holding a match opens by itself. Buttons "แสดงถึงระดับ 1/2/3", "กางทั้งหมด" and "ยุบทั้งหมด" set the open state. Rows appear only in the folder that holds them, 50 at a time.

## Runner scope

`RunArgs.groups` is a list of group paths. A path covers its sub-groups, including links added later (match is equal or prefix plus ` / `, so `Spell` does not match `Spellblade`). The pseudo group `(ไม่มีกลุ่ม)` selects links without a group. Empty list = every enabled link, as before. A selection that matches nothing runs nothing, and the UI warns about selected paths that no longer exist. Build chips select every group whose second segment is that build, across slots. Presets (named selections) are stored in the Runner settings. The schedule keeps the selection, because it stores the same `RunArgs`.

## Auto sub-grouping (Bulk edit → จัดกลุ่มอัตโนมัติ)

Scope is the Bulk edit filter. Options: depth (1–3), build source (guess from stats, or keep the first segment of the current group, which preserves variant names such as `CoC` / `CoEA`), only ungrouped links. Preview lists current group → new group with the reason; single links can be unticked. Apply changes groups only, never URLs, and undo is single-level. Links without an item category or that are not trade search links are skipped with a reason. It needs the cached stat list (Master → refresh) to read stat names.

Logic: `poe2-core::autogroup`. Commands: `autogroup_preview`, `autogroup_apply`, `autogroup_undo`.
