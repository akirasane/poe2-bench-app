//! Automatic sub-groups for trade links: `Slot / Build / Feature` from what the link's query says.
//! Slot comes from the item category (always right). Build and Feature are guesses from the enabled stats,
//! so the caller shows a preview first and never rewrites URLs. Pure logic: stat names are passed in.
use crate::{
    facets::{Breakdown, Role, breakdown},
    library::Library,
};
use regex::Regex;
use serde::{Deserialize, Serialize};
use std::{collections::HashMap, sync::OnceLock};

pub const SEP: &str = " / ";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "snake_case")]
pub enum BuildSource {
    /// Guess the build from the stats.
    #[default]
    Guess,
    /// Keep the first part of the link's current group as the build (e.g. `CoC` from `CoC / Helmet`); guess when it has none.
    KeepGroup,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize)]
#[serde(default)]
pub struct Opts {
    /// 1 = Slot, 2 = Slot / Build, 3 = Slot / Build / Feature.
    pub levels: u8,
    pub build: BuildSource,
    /// Leave links that already have a group alone.
    pub only_ungrouped: bool,
}

impl Default for Opts {
    fn default() -> Self {
        Opts { levels: 3, build: BuildSource::Guess, only_ungrouped: false }
    }
}

#[derive(Debug, Clone, PartialEq)]
pub struct Parts {
    pub slot: String,
    pub build: String,
    pub feature: String,
    pub why: String,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Proposal {
    pub id: String,
    pub title: String,
    pub old: String,
    pub new: String,
    pub why: String,
    /// Empty = will be moved. Otherwise the reason it is left alone.
    pub skip: String,
}

fn slot_of(cat: &str) -> Option<String> {
    let last = cat.rsplit('.').next().unwrap_or(cat);
    Some(match cat {
        c if c.starts_with("weapon.") => "Weapon".into(),
        "armour.chest" => "Body Armour".into(),
        "accessory.amulet" => "Amulet".into(),
        "" => return None,
        _ => {
            let mut c = last.chars();
            c.next().map(|f| f.to_uppercase().collect::<String>() + c.as_str())?
        }
    })
}

fn weapon_name(cat: &str) -> String {
    match cat.rsplit('.').next().unwrap_or(cat) {
        "warstaff" => "Quarterstaff".into(),
        other => {
            let mut c = other.chars();
            c.next().map(|f| f.to_uppercase().collect::<String>() + c.as_str()).unwrap_or_default()
        }
    }
}

fn build_prior(cat: &str) -> Option<&'static str> {
    Some(match cat {
        "weapon.wand" | "weapon.staff" => "Spell",
        "weapon.sceptre" => "Minion",
        "weapon.spear" | "weapon.bow" | "armour.quiver" => "Projectile",
        "weapon.warstaff" | "weapon.talisman" => "Melee",
        _ => return None,
    })
}

struct Rules {
    build: Vec<(&'static str, Regex)>,
    tags: Vec<(&'static str, Regex)>,
}

fn rules() -> &'static Rules {
    static R: OnceLock<Rules> = OnceLock::new();
    R.get_or_init(|| {
        let re = |s: &str| Regex::new(&format!("(?i){s}")).unwrap();
        Rules {
            // First match per stat wins; ties between builds go to the earlier entry.
            build: vec![
                ("Minion", re("minion|allies in your presence")),
                ("Spell", re("spell|cast speed")),
                ("Projectile", re("projectile|arrow|\\bbow\\b")),
                ("Melee", re("melee|onslaught|strike")),
                ("Attack", re("attack")),
            ],
            // Highest priority first: the notable stat that tells links of one slot apart.
            tags: vec![
                ("Minion Lv", re("level of all minion")),
                ("Crit", re("critical")),
                ("Cast Speed", re("cast speed")),
                ("Attack Speed", re("attack speed")),
                ("Adds Damage", re("^adds # to #")),
                ("Max Mana", re("maximum mana")),
                ("Spirit", re("# to spirit|increased spirit|spirit reservation")),
                ("Deflect", re("deflection")),
                ("Mana Shield", re("taken from mana before life")),
                ("Rarity", re("rarity")),
            ],
        }
    })
}

fn defence(b: &Breakdown) -> String {
    let on = |k: &str| b.eq.iter().any(|e| e.key == k && e.min.is_some_and(|m| m > 0.0));
    let parts: Vec<(&str, &str, &str)> = vec![("ar", "Armour", "AR"), ("ev", "Evasion", "Eva"), ("es", "ES", "ES"), ("ward", "Ward", "Ward")];
    let hit: Vec<_> = parts.into_iter().filter(|(k, _, _)| on(k)).collect();
    match hit.len() {
        0 => String::new(),
        1 => hit[0].1.to_string(),
        _ => hit.iter().map(|h| h.2).collect::<Vec<_>>().join(" + "),
    }
}

/// Slot / build / feature for one decoded link. `names` maps stat id to its text. `None` when the link has no item category.
pub fn suggest(b: &Breakdown, names: &HashMap<String, String>) -> Option<Parts> {
    let slot = slot_of(&b.category)?;
    let r = rules();
    let texts: Vec<&str> = b
        .stats
        .iter()
        .filter(|s| matches!(s.role, Role::Req | Role::Wt | Role::Cnt))
        .filter_map(|s| names.get(&s.id).map(String::as_str))
        .collect();

    let (build, mut why) = match build_prior(&b.category) {
        Some(p) => (p.to_string(), format!("build {p}: ชนิดอาวุธ")),
        None => {
            let mut score = vec![0usize; r.build.len()];
            for t in &texts {
                if let Some(i) = r.build.iter().position(|(_, re)| re.is_match(t)) {
                    score[i] += 1;
                }
            }
            let mut best: Option<usize> = None;
            for (i, s) in score.iter().enumerate() {
                if *s > 0 && best.is_none_or(|j| *s > score[j]) {
                    best = Some(i);
                }
            }
            match best {
                Some(i) => (r.build[i].0.to_string(), format!("build {}: stat ที่เกี่ยวข้อง {}", r.build[i].0, score[i])),
                None => ("Any".to_string(), "build Any: ไม่มี stat เด่น".to_string()),
            }
        }
    };

    let feature = if b.category.starts_with("weapon.") {
        why.push_str(" · ชนิด ");
        why.push_str(&weapon_name(&b.category));
        weapon_name(&b.category)
    } else {
        let def = defence(b);
        let tag = r.tags.iter().find(|(_, re)| texts.iter().any(|t| re.is_match(t))).map(|(n, _)| *n);
        if !def.is_empty() {
            why.push_str(&format!(" · defence {def}"));
        }
        if let Some(t) = tag {
            why.push_str(&format!(" · stat {t}"));
        }
        match (def.is_empty(), tag) {
            (false, Some(t)) => format!("{def} · {t}"),
            (false, None) => def,
            (true, Some(t)) => t.to_string(),
            (true, None) => "Normal".to_string(),
        }
    };
    Some(Parts { slot, build, feature, why })
}

/// Group path for `parts` at `levels` depth (1..=3).
pub fn path(p: &Parts, levels: u8, build: &str) -> String {
    let mut v = vec![p.slot.as_str()];
    if levels >= 2 {
        v.push(build);
    }
    if levels >= 3 {
        v.push(&p.feature);
    }
    v.join(SEP)
}

/// Proposals for `ids` (all links when empty). Needs stat names: without them the build and feature are blind.
pub fn plan(lib: &Library, ids: &[String], names: &HashMap<String, String>, o: &Opts) -> Vec<Proposal> {
    let want: Option<std::collections::HashSet<&str>> = (!ids.is_empty()).then(|| ids.iter().map(String::as_str).collect());
    let levels = o.levels.clamp(1, 3);
    lib.links
        .iter()
        .filter(|l| want.as_ref().is_none_or(|w| w.contains(l.id.as_str())))
        .map(|l| {
            let mut p = Proposal { id: l.id.clone(), title: l.title.clone(), old: l.group.clone(), new: String::new(), why: String::new(), skip: String::new() };
            if o.only_ungrouped && !l.group.is_empty() {
                p.skip = "มีกลุ่มที่ตั้งเองแล้ว".into();
                return p;
            }
            let Some(bd) = breakdown(&l.url) else {
                p.skip = "ไม่ใช่ลิงก์ค้นหา trade".into();
                return p;
            };
            let Some(parts) = suggest(&bd, names) else {
                p.skip = "ไม่มีหมวดของไอเทมใน URL".into();
                return p;
            };
            let build = match o.build {
                BuildSource::KeepGroup if l.group.contains(SEP) || (!l.group.is_empty() && levels >= 2) => {
                    l.group.split(SEP).next().unwrap_or("").to_string()
                }
                _ => parts.build.clone(),
            };
            p.new = path(&parts, levels, &build);
            p.why = parts.why;
            if p.new == l.group {
                p.skip = "ตรงกับกลุ่มปัจจุบันแล้ว".into();
            }
            p
        })
        .collect()
}

/// Move links to their proposed groups. Returns `(id, previous group)` for undo.
pub fn apply(lib: &mut Library, changes: &[(String, String)]) -> Vec<(String, String)> {
    let map: HashMap<&str, &str> = changes.iter().map(|(i, g)| (i.as_str(), g.as_str())).collect();
    let mut undo = Vec::new();
    for l in lib.links.iter_mut() {
        if let Some(g) = map.get(l.id.as_str()) {
            if l.group != *g {
                undo.push((l.id.clone(), std::mem::replace(&mut l.group, (*g).to_string())));
            }
        }
    }
    undo
}

pub fn undo(lib: &mut Library, undo: &[(String, String)]) -> usize {
    let map: HashMap<&str, &str> = undo.iter().map(|(i, g)| (i.as_str(), g.as_str())).collect();
    let mut n = 0;
    for l in lib.links.iter_mut() {
        if let Some(g) = map.get(l.id.as_str()) {
            l.group = (*g).to_string();
            n += 1;
        }
    }
    n
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::facets::{EqRange, StatRef};

    fn st(id: &str, role: Role) -> StatRef {
        StatRef { id: id.into(), role, weight: None, min: None, max: None, group_min: None }
    }
    fn names(v: &[(&str, &str)]) -> HashMap<String, String> {
        v.iter().map(|(a, b)| (a.to_string(), b.to_string())).collect()
    }
    fn bd(cat: &str, stats: Vec<StatRef>, eq: &[(&str, f64)]) -> Breakdown {
        Breakdown { stats, category: cat.into(), base_type: String::new(), eq: eq.iter().map(|(k, m)| EqRange { key: (*k).into(), min: Some(*m), max: None }).collect() }
    }

    #[test]
    fn slot_build_and_feature_from_stats() {
        let n = names(&[("a", "# to Level of all Minion Skills"), ("b", "#% to Fire Resistance"), ("c", "# to maximum Mana")]);
        let p = suggest(&bd("armour.helmet", vec![st("a", Role::Req), st("b", Role::Req), st("c", Role::Wt)], &[("es", 100.0), ("ar", 0.0)]), &n).unwrap();
        assert_eq!((p.slot.as_str(), p.build.as_str(), p.feature.as_str()), ("Helmet", "Minion", "ES · Minion Lv"));
        let p = suggest(&bd("armour.chest", vec![st("b", Role::Req)], &[("ev", 2000.0), ("es", 500.0)]), &n).unwrap();
        assert_eq!((p.slot.as_str(), p.build.as_str(), p.feature.as_str()), ("Body Armour", "Any", "Eva + ES"));
        let p = suggest(&bd("accessory.ring", vec![], &[]), &n).unwrap();
        assert_eq!((p.slot.as_str(), p.feature.as_str()), ("Ring", "Normal"));
    }

    #[test]
    fn disabled_and_excluded_stats_do_not_count_and_weapons_use_their_type() {
        let n = names(&[("m", "Minions have #% increased Attack and Cast Speed"), ("x", "#% increased Cast Speed")]);
        let p = suggest(&bd("armour.gloves", vec![st("m", Role::Off), st("x", Role::Not)], &[]), &n).unwrap();
        assert_eq!(p.build, "Any");
        let p = suggest(&bd("weapon.warstaff", vec![st("x", Role::Req)], &[]), &n).unwrap();
        assert_eq!((p.slot.as_str(), p.build.as_str(), p.feature.as_str()), ("Weapon", "Melee", "Quarterstaff"), "weapon type decides, not stats");
        assert!(suggest(&bd("", vec![], &[]), &n).is_none());
    }

    #[test]
    fn ties_prefer_minion_then_spell_and_paths_follow_levels() {
        let n = names(&[("a", "# to Level of all Minion Skills"), ("b", "#% increased Spell Damage")]);
        let p = suggest(&bd("armour.focus", vec![st("a", Role::Req), st("b", Role::Req)], &[("es", 10.0)]), &n).unwrap();
        assert_eq!(p.build, "Minion");
        assert_eq!(path(&p, 1, &p.build), "Focus");
        assert_eq!(path(&p, 2, &p.build), "Focus / Minion");
        assert_eq!(path(&p, 3, "CoC"), "Focus / CoC / ES · Minion Lv");
    }

    #[test]
    fn apply_and_undo_restore_groups() {
        use crate::{import::Imported, library::Library};
        let mut lib = Library::default();
        let u = |i: u32| format!("https://www.pathofexile.com/trade2/search/Standard?q=%7B%22query%22%3A%7B%22n%22%3A{i}%7D%7D");
        lib.add_links(&[Imported { url: u(1), group: "Old".into(), link: None }, Imported { url: u(2), group: String::new(), link: None }]);
        let ids: Vec<String> = lib.links.iter().map(|l| l.id.clone()).collect();
        let undo_list = apply(&mut lib, &[(ids[0].clone(), "Helmet / Any / ES".into()), (ids[1].clone(), "".into())]);
        assert_eq!(undo_list, vec![(ids[0].clone(), "Old".to_string())], "unchanged link is not recorded");
        assert_eq!(lib.links[0].group, "Helmet / Any / ES");
        assert_eq!(undo(&mut lib, &undo_list), 1);
        assert_eq!(lib.links[0].group, "Old");
    }
}
