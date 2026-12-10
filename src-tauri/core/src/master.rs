//! Master data: shared reference lists (leagues, categories, tags, stat aliases) kept in `master.json`.
//! Links keep their own league/cat/tags; master only adds labels, defaults and an archive flag.
use crate::{codec::parse_url, library::Library, model::Kind};
use serde::{Deserialize, Serialize};
use std::{fs, io, path::Path};

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct League {
    pub name: String,
    /// `season` or `permanent`.
    pub kind: String,
    pub archived: bool,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Category {
    /// Trade API id (`armour.helmet`). Never edited once links use it.
    pub id: String,
    pub label: String,
    pub archived: bool,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Tag {
    pub name: String,
    pub color: String,
    pub archived: bool,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Alias {
    /// Stat id (`explicit.stat_…`).
    pub id: String,
    pub short: String,
}

/// Re-check of the cached trade stat list. `days` is clamped to 1..=90.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct StatsCfg {
    pub auto: bool,
    pub days: u32,
}

impl Default for StatsCfg {
    fn default() -> Self {
        StatsCfg { auto: true, days: 7 }
    }
}

/// Currency rates (poe.ninja). `league` empty = use `default_league`; `unit` is the poe.ninja id shown as the base (divine/exalted/chaos).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct RatesCfg {
    pub auto: bool,
    /// Re-fetch when older than this many hours (clamped 1..=168).
    pub hours: u32,
    pub league: String,
    pub unit: String,
    /// Warn in the runner card when rates are older than `stale_hours`.
    pub warn_stale: bool,
    pub stale_hours: u32,
}

impl Default for RatesCfg {
    fn default() -> Self {
        RatesCfg { auto: true, hours: 24, league: String::new(), unit: "divine".into(), warn_stale: true, stale_hours: 24 }
    }
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Master {
    pub leagues: Vec<League>,
    pub default_league: String,
    pub categories: Vec<Category>,
    pub tags: Vec<Tag>,
    pub aliases: Vec<Alias>,
    pub stats: StatsCfg,
    pub rates: RatesCfg,
}

const PERMANENT: [&str; 4] = ["standard", "hardcore", "ssf standard", "hardcore ssf"];

/// Keep the first of each case-insensitive key; drop empty keys (after trimming `trim`).
fn dedupe<T>(v: &mut Vec<T>, key: impl Fn(&mut T) -> &mut String) {
    let mut seen = std::collections::HashSet::new();
    v.retain_mut(|x| {
        let k = key(x);
        *k = k.trim().to_string();
        !k.is_empty() && seen.insert(k.to_lowercase())
    });
}

impl Master {
    /// Trim, drop empty names, drop case-insensitive duplicates; keep `default_league` valid.
    pub fn normalize(&mut self) {
        dedupe(&mut self.leagues, |x| &mut x.name);
        dedupe(&mut self.categories, |x| &mut x.id);
        dedupe(&mut self.tags, |x| &mut x.name);
        dedupe(&mut self.aliases, |x| &mut x.id);
        self.stats.days = self.stats.days.clamp(1, 90);
        self.rates.hours = self.rates.hours.clamp(1, 168);
        self.rates.stale_hours = self.rates.stale_hours.clamp(1, 720);
        self.rates.league = self.rates.league.trim().to_string();
        if self.rates.unit.trim().is_empty() {
            self.rates.unit = "divine".into();
        }
        let ok = self.leagues.iter().any(|l| l.name == self.default_league && !l.archived);
        if !ok {
            self.default_league = self.leagues.iter().find(|l| !l.archived && l.kind != "permanent").map(|l| l.name.clone()).unwrap_or_default();
        }
    }

    /// Add whatever the library uses and master lacks. Never removes or changes existing entries.
    pub fn seed_from(&mut self, lib: &Library) {
        for l in &lib.links {
            let p = parse_url(&l.url);
            if p.kind != Kind::Other && !p.league.is_empty() && !self.leagues.iter().any(|x| x.name.eq_ignore_ascii_case(&p.league)) {
                let kind = if PERMANENT.contains(&p.league.to_lowercase().as_str()) { "permanent" } else { "season" };
                self.leagues.push(League { name: p.league, kind: kind.into(), archived: false });
            }
            if !l.cat.is_empty() && !self.categories.iter().any(|x| x.id == l.cat) {
                let label = l.cat.rsplit('.').next().unwrap_or(&l.cat).replace('_', " ");
                self.categories.push(Category { id: l.cat.clone(), label, archived: false });
            }
            for t in &l.tags {
                if !self.tags.iter().any(|x| x.name.eq_ignore_ascii_case(t)) {
                    self.tags.push(Tag { name: t.clone(), color: String::new(), archived: false });
                }
            }
        }
        self.normalize();
    }

    pub fn save(&self, path: &Path) -> io::Result<()> {
        let tmp = path.with_extension("tmp");
        fs::write(&tmp, serde_json::to_vec_pretty(self).map_err(io::Error::other)?)?;
        fs::rename(tmp, path)
    }

    /// Missing file = empty master. A corrupt file is an error, never overwritten.
    pub fn load(path: &Path) -> io::Result<Master> {
        match fs::read(path) {
            Ok(b) => serde_json::from_slice(&b).map_err(io::Error::other),
            Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(Master::default()),
            Err(e) => Err(e),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{import::Imported, model::Link};

    fn lib_with(url: &str, cat: &str, tags: &[&str]) -> Library {
        let mut lib = Library::default();
        lib.add_links(&[Imported { url: url.into(), group: String::new(), link: Some(Link { cat: cat.into(), tags: tags.iter().map(|s| s.to_string()).collect(), ..Link::default() }) }]);
        lib
    }

    #[test]
    fn seed_adds_missing_and_keeps_existing() {
        let url = "https://www.pathofexile.com/trade2/search/Standard?q=%7B%22query%22%3A%7B%7D%7D";
        let lib = lib_with(url, "armour.helmet", &["Crit"]);
        let mut m = Master { tags: vec![Tag { name: "crit".into(), color: "#f00".into(), archived: false }], ..Master::default() };
        m.seed_from(&lib);
        assert_eq!(m.leagues, [League { name: "Standard".into(), kind: "permanent".into(), archived: false }]);
        assert_eq!(m.categories[0].label, "helmet");
        assert_eq!(m.tags.len(), 1, "Crit matches existing crit case-insensitively");
        assert_eq!(m.tags[0].color, "#f00");
    }

    #[test]
    fn normalize_dedupes_and_fixes_default() {
        let lg = |n: &str, k: &str, a: bool| League { name: n.into(), kind: k.into(), archived: a };
        let mut m = Master { leagues: vec![lg(" Standard ", "permanent", false), lg("standard", "permanent", false), lg("Old", "season", true), lg("New", "season", false), lg("", "season", false)], default_league: "Old".into(), ..Master::default() };
        m.normalize();
        assert_eq!(m.leagues.len(), 3);
        assert_eq!(m.default_league, "New", "archived default is replaced by the first live season league");
    }

    #[test]
    fn stats_cfg_defaults_on_and_clamps() {
        let m: Master = serde_json::from_str("{}").unwrap();
        assert_eq!(m.stats, StatsCfg { auto: true, days: 7 }, "old master.json without the field");
        let mut m = Master { stats: StatsCfg { auto: true, days: 0 }, ..Master::default() };
        m.normalize();
        assert_eq!(m.stats.days, 1);
        m.stats.days = 999;
        m.normalize();
        assert_eq!(m.stats.days, 90);
    }

    #[test]
    fn save_load_roundtrip_and_missing_file() {
        let dir = std::env::temp_dir().join(format!("poe2master{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        let f = dir.join("master.json");
        assert_eq!(Master::load(&f).unwrap(), Master::default());
        let m = Master { default_league: "X".into(), ..Master::default() };
        m.save(&f).unwrap();
        assert_eq!(Master::load(&f).unwrap(), m);
        fs::write(&f, b"{ nope").unwrap();
        assert!(Master::load(&f).is_err());
        let _ = fs::remove_dir_all(dir);
    }
}
