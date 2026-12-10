//! Plan (Bench → runner) and run log (runner → Bench) JSON contracts, `v:1`. Keep stable.
use crate::{codec::parse_url, model::{Kind, Link}, util::{Rng, shuffle}};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct PlanSettings {
    pub delay: f64,
    pub rand: f64,
    pub bs: u32,
    pub ps: f64,
    pub brk: u32,
    pub alert: f64,
    pub shuffle: u32,
}

impl Default for PlanSettings {
    fn default() -> Self {
        PlanSettings { delay: 10.0, rand: 5.0, bs: 20, ps: 60.0, brk: 100, alert: 40.0, shuffle: 0 }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct PlanLink {
    pub u: String,
    pub t: String,
    pub g: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Plan {
    pub v: u32,
    pub kind: String,
    #[serde(default)]
    pub created: String,
    pub settings: PlanSettings,
    pub links: Vec<PlanLink>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct RunOpen {
    pub u: String,
    #[serde(default)]
    pub t: u64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct RunLog {
    pub v: u32,
    pub kind: String,
    #[serde(default, rename = "runId")]
    pub run_id: String,
    pub opens: Vec<RunOpen>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Order {
    Library,
    Prio,
    Group,
    Oldest,
    Random,
}

#[derive(Debug, Clone)]
pub struct PlanOpts {
    pub order: Order,
    /// 0 = no limit.
    pub max: usize,
    /// Skip links opened within the last N hours (0 = off).
    pub skip_hours: f64,
    pub now_ms: u64,
    /// Only links in these groups (a path also covers its sub-groups). Empty = all.
    pub groups: Vec<String>,
}

/// Is `group` equal to `sel` or inside it (boundary is the ` / ` separator, so `Spell` does not match `Spellblade`)?
pub fn in_group(group: &str, sel: &str) -> bool {
    group == sel || group.strip_prefix(sel).is_some_and(|r| r.starts_with(" / "))
}

/// The empty-group pseudo selection.
pub const UNGROUPED: &str = "(ไม่มีกลุ่ม)";

fn selected(group: &str, groups: &[String]) -> bool {
    groups.is_empty() || groups.iter().any(|g| if g == UNGROUPED { group.is_empty() } else { in_group(group, g) })
}

/// Port of `buildPlan`: enabled, non-"other" links, optional recency skip, ordered, capped.
pub fn build_plan(links: &[Link], o: &PlanOpts, rng: &mut impl Rng) -> Vec<Link> {
    let mut list: Vec<(usize, &Link)> = links
        .iter()
        .enumerate()
        .filter(|(_, l)| l.on && parse_url(&l.url).kind != Kind::Other && selected(&l.group, &o.groups))
        .collect();
    if o.skip_hours > 0.0 {
        let cut = o.now_ms.saturating_sub((o.skip_hours * 3_600_000.0) as u64);
        list.retain(|(_, l)| l.last == 0 || l.last < cut);
    }
    match o.order {
        Order::Library => {}
        Order::Prio => list.sort_by_key(|(i, l)| (l.prio, *i)),
        // Empty group sorts last (JS used "~").
        Order::Group => list.sort_by(|(i, a), (j, b)| {
            let k = |l: &Link| if l.group.is_empty() { "~".to_string() } else { l.group.clone() };
            k(a).cmp(&k(b)).then(i.cmp(j))
        }),
        Order::Oldest => list.sort_by_key(|(i, l)| (l.last, *i)),
        Order::Random => shuffle(&mut list, rng),
    }
    let mut out: Vec<Link> = list.into_iter().map(|(_, l)| l.clone()).collect();
    if o.max > 0 {
        out.truncate(o.max);
    }
    out
}

#[derive(Debug, PartialEq)]
pub struct PlanStats {
    pub n: usize,
    pub batches: usize,
    pub secs: f64,
    /// Manual breaks expected.
    pub manual: usize,
}

pub fn plan_stats(n: usize, s: &PlanSettings) -> PlanStats {
    let bs = s.bs.max(1) as usize;
    let b = n.div_ceil(bs);
    let per = s.delay + s.rand / 2.0;
    PlanStats {
        n,
        batches: b,
        secs: n as f64 * per + b.saturating_sub(1) as f64 * s.ps,
        manual: n / s.brk.max(1) as usize,
    }
}

pub fn to_plan(created: &str, s: PlanSettings, list: &[Link]) -> Plan {
    Plan {
        v: 1,
        kind: "poe2-plan".into(),
        created: created.into(),
        settings: s,
        links: list.iter().map(|l| PlanLink { u: l.url.clone(), t: l.title.clone(), g: l.group.clone() }).collect(),
    }
}
