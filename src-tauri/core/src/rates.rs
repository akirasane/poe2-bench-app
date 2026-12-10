//! Currency exchange rates from the poe.ninja exchange overview, cached as `rates.json`.
//! Rates are market mid prices used to show and compare prices across currencies, never stored on links.
use crate::statsync::MIN_RETRY_MS;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::{fs, io, path::Path};

/// Daily trade volume (in Divine) below which a rate is flagged as unreliable.
pub const LOW_VOLUME: f64 = 1.0;

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Rate {
    pub id: String,
    pub name: String,
    pub category: String,
    /// Price of one unit, in Divine Orbs.
    pub pv: f64,
    /// Traded volume, in Divine Orbs.
    pub volume: f64,
    /// Percent change per point (oldest first); a missing point is `None`.
    pub spark: Vec<Option<f64>>,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Rates {
    /// League name as poe.ninja knows it.
    pub league: String,
    /// Unix ms when this list was downloaded.
    pub fetched_at: u64,
    pub items: Vec<Rate>,
}

fn norm(s: &str) -> String {
    s.replace(['\u{2019}', '\u{2018}'], "'").trim().to_lowercase()
}

/// Short forms people type, mapped to the poe.ninja id.
fn alias(k: &str) -> &str {
    match k {
        "div" | "divs" | "divine" => "divine",
        "ex" | "exa" | "exalt" | "exalts" => "exalted",
        "c" | "chaos" => "chaos",
        other => other,
    }
}

/// Parse the exchange overview body. Fails (so the old cache stays) when the shape is not what we expect.
pub fn parse(raw: &Value, league: &str, at: u64) -> Result<Rates, String> {
    let lines = raw["lines"].as_array().ok_or("ไม่พบ lines ในข้อมูลอัตรา (รูปแบบเปลี่ยน?)")?;
    let items = raw["items"].as_array().ok_or("ไม่พบ items ในข้อมูลอัตรา (รูปแบบเปลี่ยน?)")?;
    let mut out = Vec::new();
    for l in lines {
        let (Some(id), Some(pv)) = (l["id"].as_str(), l["primaryValue"].as_f64()) else { continue };
        if !pv.is_finite() || pv <= 0.0 {
            continue;
        }
        let info = items.iter().find(|i| i["id"].as_str() == Some(id));
        let name = info.and_then(|i| i["name"].as_str()).unwrap_or(id).to_string();
        let category = info.and_then(|i| i["category"].as_str()).unwrap_or("").to_string();
        let spark = l["sparkline"]["data"].as_array().map(|a| a.iter().map(|x| x.as_f64()).collect()).unwrap_or_default();
        out.push(Rate { id: id.to_string(), name, category, pv, volume: l["volumePrimaryValue"].as_f64().unwrap_or(0.0), spark });
    }
    if out.len() < 3 || !out.iter().any(|r| r.id == "divine") {
        return Err("ข้อมูลอัตราว่างหรือไม่มี Divine Orb (รูปแบบเปลี่ยน?)".into());
    }
    Ok(Rates { league: league.to_string(), fetched_at: at, items: out })
}

impl Rates {
    pub fn is_empty(&self) -> bool {
        self.items.is_empty()
    }

    /// Find a currency by id or name ("Exalted Orb", "exalted", "ex").
    pub fn find(&self, currency: &str) -> Option<&Rate> {
        let k = norm(currency);
        let k = alias(&k);
        self.items.iter().find(|r| r.id == k || norm(&r.name) == k)
    }

    /// Price of one unit in Divine.
    pub fn pv(&self, currency: &str) -> Option<f64> {
        self.find(currency).map(|r| r.pv)
    }

    pub fn to_divine(&self, amount: f64, currency: &str) -> Option<f64> {
        self.pv(currency).map(|p| amount * p)
    }

    pub fn convert(&self, amount: f64, from: &str, to: &str) -> Option<f64> {
        let (a, b) = (self.pv(from)?, self.pv(to)?);
        Some(amount * a / b)
    }

    /// True when the currency is known but trades too little for a trustworthy rate.
    pub fn is_low(&self, currency: &str) -> bool {
        self.find(currency).is_some_and(|r| r.volume < LOW_VOLUME)
    }
}

/// How a price change splits into the item's own move and the currency's move.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Split {
    pub own_pct: f64,
    pub rate_pct: f64,
    pub net_pct: f64,
}

fn r1(n: f64) -> f64 {
    (n * 10.0).round() / 10.0
}

/// `own_pct`: change of the listing price in its own currency (signed). `pv_then`/`pv_now`: Divine value of
/// one unit of that currency at the previous and current round.
pub fn split(own_pct: f64, pv_then: f64, pv_now: f64) -> Option<Split> {
    if pv_then <= 0.0 || pv_now <= 0.0 {
        return None;
    }
    let rate = pv_now / pv_then - 1.0;
    let net = (1.0 + own_pct / 100.0) * (1.0 + rate) - 1.0;
    Some(Split { own_pct: r1(own_pct), rate_pct: r1(rate * 100.0), net_pct: r1(net * 100.0) })
}

/// Is an automatic fetch due? `fetched_at` 0 = never fetched. Never within `MIN_RETRY_MS` of the last attempt.
pub fn due(auto: bool, hours: u32, fetched_at: u64, last_attempt: u64, now: u64) -> bool {
    if !auto || now < last_attempt.saturating_add(MIN_RETRY_MS) {
        return false;
    }
    fetched_at == 0 || now >= fetched_at.saturating_add(u64::from(hours.clamp(1, 168)) * 3_600_000)
}

impl Rates {
    pub fn save(&self, path: &Path) -> io::Result<()> {
        let tmp = path.with_extension("tmp");
        fs::write(&tmp, serde_json::to_vec(self).map_err(io::Error::other)?)?;
        fs::rename(tmp, path)
    }

    /// Missing or unreadable file = no rates (this is a cache).
    pub fn load(path: &Path) -> Rates {
        fs::read(path).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn sample() -> Value {
        json!({
            "lines": [
                {"id":"divine","primaryValue":1,"volumePrimaryValue":5408,"sparkline":{"data":[1.0,null,-2.5]}},
                {"id":"exalted","primaryValue":0.002847,"volumePrimaryValue":193},
                {"id":"chaos","primaryValue":0.09724,"volumePrimaryValue":5408},
                {"id":"aug","primaryValue":0.0003053,"volumePrimaryValue":0.167},
                {"id":"bad","primaryValue":0}
            ],
            "items": [
                {"id":"divine","name":"Divine Orb","category":"Currency"},
                {"id":"exalted","name":"Exalted Orb","category":"Currency"},
                {"id":"chaos","name":"Chaos Orb","category":"Currency"},
                {"id":"aug","name":"Orb of Augmentation","category":"Currency"}
            ]
        })
    }

    #[test]
    fn parses_and_skips_bad_lines() {
        let r = parse(&sample(), "Forbidden Rites", 7).unwrap();
        assert_eq!((r.items.len(), r.fetched_at), (4, 7));
        assert_eq!(r.find("divine").unwrap().spark, vec![Some(1.0), None, Some(-2.5)]);
    }

    #[test]
    fn rejects_unexpected_shapes() {
        assert!(parse(&json!({"x":1}), "L", 0).is_err());
        assert!(parse(&json!({"lines":[],"items":[]}), "L", 0).is_err());
        let no_div = json!({"lines":[{"id":"a","primaryValue":1},{"id":"b","primaryValue":1},{"id":"c","primaryValue":1}],"items":[]});
        assert!(parse(&no_div, "L", 0).is_err(), "no Divine = cannot anchor");
    }

    #[test]
    fn matches_names_ids_aliases_and_converts() {
        let r = parse(&sample(), "L", 0).unwrap();
        assert_eq!(r.pv("Exalted Orb"), Some(0.002847));
        assert_eq!(r.pv("exalted orb"), r.pv("ex"));
        assert_eq!(r.pv("Div"), Some(1.0));
        assert_eq!(r.pv("Mystery Orb"), None);
        let c = r.convert(8.0, "Exalted Orb", "Divine Orb").unwrap();
        assert!((c - 0.022776).abs() < 1e-9);
        assert!((r.convert(1.0, "Divine Orb", "Exalted Orb").unwrap() - 351.2).abs() < 0.1);
        assert!(r.is_low("Orb of Augmentation") && !r.is_low("Chaos Orb") && !r.is_low("Mystery Orb"));
    }

    #[test]
    fn split_combines_own_and_rate() {
        let s = split(-10.0, 0.0026, 0.00286).unwrap();
        assert_eq!((s.own_pct, s.rate_pct, s.net_pct), (-10.0, 10.0, -1.0));
        assert!(split(5.0, 0.0, 1.0).is_none());
    }

    #[test]
    fn due_rules() {
        let h = 3_600_000;
        assert!(due(true, 24, 0, 0, 1_000_000_000));
        assert!(!due(true, 24, 100 * h, 0, 110 * h));
        assert!(due(true, 24, 100 * h, 0, 125 * h));
        assert!(!due(false, 24, 0, 0, 125 * h));
        assert!(!due(true, 24, 0, 125 * h, 125 * h + 60_000));
    }

    #[test]
    fn save_load_roundtrip() {
        let dir = std::env::temp_dir().join(format!("poe2rates{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        let f = dir.join("rates.json");
        assert!(Rates::load(&f).is_empty());
        let r = parse(&sample(), "L", 9).unwrap();
        r.save(&f).unwrap();
        assert_eq!(Rates::load(&f), r);
        fs::write(&f, b"{bad").unwrap();
        assert!(Rates::load(&f).is_empty());
        let _ = fs::remove_dir_all(dir);
    }
}
