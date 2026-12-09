//! Price watch: average of the cheapest listings per search, a rolling baseline over past rounds,
//! per-item dedupe of alerts, and "is anything new since last round" (used to close idle tabs).
use crate::price::Price;
use serde::{Deserialize, Serialize};
use std::{collections::HashMap, fs, io, path::Path};

/// Listings averaged for the page price (the site sorts cheapest first).
pub const AVG_N: usize = 4;
/// Cheapest listings remembered between rounds.
pub const KEEP_N: usize = 5;
const DAY_MS: f64 = 86_400_000.0;
const ALERTED_CAP: usize = 300;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Listing {
    pub id: String,
    pub amount: f64,
    pub currency: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Cfg {
    /// Alert when a listing is at least this many percent below the baseline (0 = off).
    pub drop_pct: f64,
    /// Baseline = mean of the page prices from the last `days` days.
    pub days: f64,
    /// Close a tab when no listing is new compared with the previous round.
    pub auto_close: bool,
}
impl Default for Cfg {
    fn default() -> Self { Cfg { drop_pct: 20.0, days: 3.0, auto_close: true } }
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct Sample { pub t: u64, pub avg: f64, pub currency: String }

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct State {
    pub history: Vec<Sample>,
    /// Ids of the cheapest listings seen in the previous round.
    pub top: Vec<String>,
    /// Listings already alerted about (never alerted twice).
    pub alerted: Vec<String>,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize)]
pub struct Outcome {
    /// Average price of the cheapest 4 listings this round.
    pub page_avg: Option<Price>,
    /// Mean of earlier page prices inside the window (same currency).
    pub baseline: Option<Price>,
    /// How many earlier rounds the baseline used.
    pub samples: usize,
    /// Listings at least `drop_pct` below the baseline that were not alerted before.
    pub alerts: Vec<Listing>,
    /// Listings in the cheapest 5 that were not there last round.
    pub new_items: usize,
    pub first_round: bool,
    /// Nothing new since last round and auto-close is on: the tab can be closed.
    pub close: bool,
}

fn same(a: &str, b: &str) -> bool { a.trim().eq_ignore_ascii_case(b.trim()) }
fn round2(n: f64) -> f64 { (n * 100.0).round() / 100.0 }

/// One round for one search. `listings` are in page order (cheapest first).
pub fn evaluate(st: &mut State, listings: &[Listing], now_ms: u64, cfg: &Cfg) -> Outcome {
    let top5: Vec<&Listing> = listings.iter().take(KEEP_N).collect();
    let Some(first) = top5.first() else { return Outcome::default() };
    let cur = first.currency.clone();

    let cheap: Vec<f64> = top5.iter().take(AVG_N).filter(|l| same(&l.currency, &cur)).map(|l| l.amount).collect();
    let page_avg = round2(cheap.iter().sum::<f64>() / cheap.len() as f64);

    let window = (cfg.days.max(0.0) * DAY_MS) as u64;
    let past: Vec<f64> = st.history.iter()
        .filter(|s| same(&s.currency, &cur) && s.t.saturating_add(window) >= now_ms)
        .map(|s| s.avg).collect();
    let baseline = (!past.is_empty()).then(|| round2(past.iter().sum::<f64>() / past.len() as f64));

    let mut alerts = Vec::new();
    if let (Some(b), true) = (baseline, cfg.drop_pct > 0.0) {
        let limit = b * (1.0 - cfg.drop_pct / 100.0) + 1e-9;
        for l in &top5 {
            if same(&l.currency, &cur) && l.amount <= limit && !st.alerted.contains(&l.id) {
                alerts.push((*l).clone());
            }
        }
    }
    st.alerted.extend(alerts.iter().map(|l| l.id.clone()));
    if st.alerted.len() > ALERTED_CAP {
        let cut = st.alerted.len() - ALERTED_CAP;
        st.alerted.drain(..cut);
    }

    let ids: Vec<String> = top5.iter().map(|l| l.id.clone()).collect();
    let first_round = st.top.is_empty();
    let new_items = ids.iter().filter(|i| !st.top.contains(i)).count();
    let close = cfg.auto_close && !first_round && new_items == 0;
    st.top = ids;

    st.history.push(Sample { t: now_ms, avg: page_avg, currency: cur.clone() });
    let keep_from = now_ms.saturating_sub(window.max(7 * DAY_MS as u64) * 2);
    st.history.retain(|s| s.t >= keep_from);

    Outcome {
        page_avg: Some(Price { amount: page_avg, currency: cur.clone() }),
        baseline: baseline.map(|b| Price { amount: b, currency: cur }),
        samples: past.len(),
        alerts,
        new_items,
        first_round,
        close,
    }
}

/// Per-search state plus settings, saved as `watch.json`.
#[derive(Debug, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct Store {
    pub cfg: Cfg,
    pub states: HashMap<String, State>,
}

impl Store {
    /// A missing file is an empty store; a corrupt one is also reset (this is a cache of history, not user data).
    pub fn load(path: &Path) -> Store {
        fs::read_to_string(path).ok().and_then(|s| serde_json::from_str(&s).ok()).unwrap_or_default()
    }
    pub fn save(&self, path: &Path) -> io::Result<()> {
        let tmp = path.with_extension("json.tmp");
        fs::write(&tmp, serde_json::to_vec(self).map_err(io::Error::other)?)?;
        fs::rename(tmp, path)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn l(id: &str, a: f64) -> Listing { Listing { id: id.into(), amount: a, currency: "Exalted Orb".into() } }
    fn cfg() -> Cfg { Cfg::default() }
    const H: u64 = 3_600_000;

    #[test]
    fn page_avg_uses_cheapest_four_and_first_round_never_closes() {
        let mut st = State::default();
        let o = evaluate(&mut st, &[l("a", 1.0), l("b", 2.0), l("c", 3.0), l("d", 4.0), l("e", 100.0)], 1000, &cfg());
        assert_eq!(o.page_avg.unwrap().amount, 2.5);
        assert!(o.first_round && !o.close && o.baseline.is_none() && o.alerts.is_empty());
        assert_eq!(o.new_items, 5);
        assert_eq!(st.top.len(), 5);
    }

    #[test]
    fn baseline_is_the_mean_of_rounds_in_the_window() {
        let mut st = State::default();
        let now = 10 * 24 * H;
        for (age_h, avg) in [(100u64, 50.0), (40, 10.0), (10, 20.0)] {
            st.history.push(Sample { t: now - age_h * H, avg, currency: "Exalted Orb".into() });
        }
        let o = evaluate(&mut st, &[l("a", 15.0)], now, &cfg()); // 100 h old sample is outside 3 days
        assert_eq!(o.baseline.unwrap().amount, 15.0);
        assert_eq!(o.samples, 2);
    }

    #[test]
    fn alerts_at_20_percent_below_and_only_once_per_item() {
        let mut st = State::default();
        st.history.push(Sample { t: 1000, avg: 10.0, currency: "Exalted Orb".into() });
        let items = [l("cheap", 8.0), l("ok", 8.5), l("x", 9.0)];
        let o = evaluate(&mut st, &items, 2000, &cfg());
        assert_eq!(o.alerts.iter().map(|a| a.id.as_str()).collect::<Vec<_>>(), ["cheap"], "8.0 is exactly -20%, 8.5 is not");
        // same item next round: no repeat alert, even though it is still below the baseline
        st.history.clear();
        st.history.push(Sample { t: 2500, avg: 10.0, currency: "Exalted Orb".into() });
        let o = evaluate(&mut st, &items, 3000, &cfg());
        assert!(o.alerts.is_empty(), "already alerted");
        // a different cheap item still alerts
        let o = evaluate(&mut st, &[l("cheap2", 5.0)], 3500, &cfg());
        assert_eq!(o.alerts.len(), 1);
    }

    #[test]
    fn alert_off_when_threshold_is_zero_or_no_baseline() {
        let mut st = State::default();
        assert!(evaluate(&mut st, &[l("a", 1.0)], 1000, &cfg()).alerts.is_empty());
        st.history.push(Sample { t: 1000, avg: 10.0, currency: "Exalted Orb".into() });
        let off = Cfg { drop_pct: 0.0, ..cfg() };
        assert!(evaluate(&mut st, &[l("z", 1.0)], 2000, &off).alerts.is_empty());
    }

    #[test]
    fn closes_only_when_nothing_new_since_last_round() {
        let mut st = State::default();
        let items = [l("a", 1.0), l("b", 2.0)];
        evaluate(&mut st, &items, 1000, &cfg());
        let o = evaluate(&mut st, &items, 2000, &cfg());
        assert!(o.close && o.new_items == 0);
        let o = evaluate(&mut st, &[l("a", 1.0), l("n", 1.5), l("b", 2.0)], 3000, &cfg());
        assert!(!o.close && o.new_items == 1, "a new listing keeps the tab");
        let no_close = Cfg { auto_close: false, ..cfg() };
        assert!(!evaluate(&mut st, &[l("a", 1.0), l("n", 1.5), l("b", 2.0)], 4000, &no_close).close);
    }

    #[test]
    fn other_currencies_are_ignored_and_empty_page_changes_nothing() {
        let mut st = State::default();
        let mixed = [l("a", 4.0), Listing { id: "d".into(), amount: 1.0, currency: "Divine Orb".into() }, l("b", 6.0)];
        assert_eq!(evaluate(&mut st, &mixed, 1000, &cfg()).page_avg.unwrap().amount, 5.0);
        let before = st.top.clone();
        let o = evaluate(&mut st, &[], 2000, &cfg());
        assert!(o.page_avg.is_none() && !o.close);
        assert_eq!(st.top, before, "empty read keeps last round");
    }

    #[test]
    fn store_roundtrip_and_corrupt_file() {
        let dir = std::env::temp_dir().join("poe2bench-watch-test");
        std::fs::create_dir_all(&dir).unwrap();
        let p = dir.join("watch.json");
        let mut s = Store::default();
        s.cfg.drop_pct = 30.0;
        s.states.entry("k".into()).or_default().top = vec!["a".into()];
        s.save(&p).unwrap();
        let back = Store::load(&p);
        assert_eq!(back.cfg.drop_pct, 30.0);
        assert_eq!(back.states["k"].top, ["a"]);
        std::fs::write(&p, "{not json").unwrap();
        assert_eq!(Store::load(&p).cfg, Cfg::default());
    }
}
