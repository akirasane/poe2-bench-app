//! Price watch: average of the cheapest listings per search, a rolling baseline over past rounds,
//! per-item dedupe of alerts, and "is anything new since last round" (used to close idle tabs).
use crate::{price::Price, rates::Rates};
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
    /// Currency and Divine value of the first listing at the previous round (to split price vs rate changes).
    pub last_rate: Option<(String, f64)>,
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
    /// Prices of different currencies were converted through Divine with this round's rates.
    pub converted: bool,
    /// Divine value of the first listing's currency at the previous round (same currency only).
    pub prev_rate: Option<f64>,
}

fn same(a: &str, b: &str) -> bool { a.trim().eq_ignore_ascii_case(b.trim()) }
fn round2(n: f64) -> f64 { (n * 100.0).round() / 100.0 }

/// One round without rates: only listings in the first listing's currency are compared.
pub fn evaluate(st: &mut State, listings: &[Listing], now_ms: u64, cfg: &Cfg) -> Outcome {
    evaluate_with(st, listings, now_ms, cfg, None)
}

/// One round for one search. `listings` are in page order (cheapest first). With `rates`, when every one of the
/// cheapest listings has a known rate, prices are averaged and compared in Divine using this round's rates
/// (the sample keeps that Divine value, so later rate moves do not shift old samples). Otherwise as `evaluate`.
pub fn evaluate_with(st: &mut State, listings: &[Listing], now_ms: u64, cfg: &Cfg, rates: Option<&Rates>) -> Outcome {
    let top5: Vec<&Listing> = listings.iter().take(KEEP_N).collect();
    let Some(first) = top5.first() else { return Outcome::default() };
    let first_cur = first.currency.clone();
    let divine: Option<Vec<f64>> = rates.and_then(|r| top5.iter().map(|l| r.to_divine(l.amount, &l.currency)).collect());
    let converted = divine.is_some() && top5.iter().any(|l| !same(&l.currency, &first_cur));
    // value of each listing in the unit the round works in, and that unit's name
    let (vals, cur): (Vec<Option<f64>>, String) = match &divine {
        Some(d) => (d.iter().map(|v| Some(*v)).collect(), "Divine Orb".to_string()),
        None => (top5.iter().map(|l| same(&l.currency, &first_cur).then_some(l.amount)).collect(), first_cur.clone()),
    };

    let cheap: Vec<f64> = vals.iter().take(AVG_N).flatten().copied().collect();
    let page_avg = if divine.is_some() { cheap.iter().sum::<f64>() / cheap.len() as f64 } else { round2(cheap.iter().sum::<f64>() / cheap.len() as f64) };

    let window = (cfg.days.max(0.0) * DAY_MS) as u64;
    let past: Vec<f64> = st.history.iter()
        .filter(|s| same(&s.currency, &cur) && s.t.saturating_add(window) >= now_ms)
        .map(|s| s.avg).collect();
    let mean = |v: &[f64]| v.iter().sum::<f64>() / v.len() as f64;
    let baseline = (!past.is_empty()).then(|| if divine.is_some() { mean(&past) } else { round2(mean(&past)) });

    let mut alerts = Vec::new();
    if let (Some(b), true) = (baseline, cfg.drop_pct > 0.0) {
        let limit = b * (1.0 - cfg.drop_pct / 100.0) * (1.0 + 1e-9);
        for (l, v) in top5.iter().zip(&vals) {
            if v.is_some_and(|v| v <= limit) && !st.alerted.contains(&l.id) {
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
    let pv_first = rates.and_then(|r| r.pv(&first_cur));
    let prev_rate = st.last_rate.as_ref().filter(|(c, _)| same(c, &first_cur)).map(|(_, v)| *v);
    if let Some(p) = pv_first {
        st.last_rate = Some((first_cur.clone(), p));
    }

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
        converted,
        prev_rate,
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

    fn rates() -> Rates {
        use crate::rates::Rate;
        let r = |id: &str, name: &str, pv: f64| Rate { id: id.into(), name: name.into(), pv, volume: 100.0, ..Rate::default() };
        Rates { items: vec![r("divine", "Divine Orb", 1.0), r("exalted", "Exalted Orb", 0.01)], ..Rates::default() }
    }
    fn dv(id: &str, a: f64) -> Listing { Listing { id: id.into(), amount: a, currency: "Divine Orb".into() } }

    #[test]
    fn mixed_currencies_average_in_divine_and_baseline_survives_a_currency_switch() {
        let mut st = State::default();
        // round 1: all Exalted (1 Divine = 100 Ex). Page avg = 0.10 Divine
        let o = evaluate_with(&mut st, &[l("a", 10.0), l("b", 10.0)], 1000, &cfg(), Some(&rates()));
        assert_eq!(o.page_avg.as_ref().unwrap().currency, "Divine Orb");
        assert!(!o.converted, "one currency only: nothing was converted");
        // round 2: cheapest is now priced in Divine, the rest in Exalted
        let o = evaluate_with(&mut st, &[dv("c", 0.05), l("d", 10.0), l("e", 10.0)], 2000, &cfg(), Some(&rates()));
        assert!(o.converted);
        assert!((o.baseline.unwrap().amount - 0.10).abs() < 1e-9, "round 1 sample still counts");
        assert_eq!(o.alerts.len(), 1, "0.05 Divine is 50% under 0.10");
        assert_eq!(o.alerts[0].currency, "Divine Orb", "alert keeps the listing's own price");
    }

    #[test]
    fn old_samples_keep_their_rate_when_rates_move() {
        let mut st = State::default();
        evaluate_with(&mut st, &[l("a", 10.0)], 1000, &cfg(), Some(&rates())); // 0.10 Divine stored
        let mut moved = rates();
        moved.items[1].pv = 0.02; // Exalted doubled in value
        let o = evaluate_with(&mut st, &[l("b", 10.0)], 2000, &cfg(), Some(&moved));
        assert!((o.baseline.unwrap().amount - 0.10).abs() < 1e-9);
        assert!((o.page_avg.unwrap().amount - 0.20).abs() < 1e-9);
        assert_eq!(o.prev_rate, Some(0.01));
    }

    #[test]
    fn unknown_currency_falls_back_to_single_currency_mode() {
        let mut st = State::default();
        let mystery = Listing { id: "m".into(), amount: 1.0, currency: "Mystery Orb".into() };
        let o = evaluate_with(&mut st, &[l("a", 4.0), mystery, l("b", 6.0)], 1000, &cfg(), Some(&rates()));
        assert_eq!(o.page_avg.unwrap(), Price { amount: 5.0, currency: "Exalted Orb".into() });
        assert!(!o.converted);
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
