//! Prices read from the trade page (first listings) and comparison with the saved price text.
use serde::{Deserialize, Serialize};

/// One listing price as shown on the trade site, e.g. 8 × "Exalted Orb".
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Price {
    pub amount: f64,
    pub currency: String,
}

/// How the new first price relates to the previously saved one.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum Delta {
    /// Nothing saved before (or it could not be read).
    NoPrevious,
    Same,
    Up { diff: f64, pct: f64 },
    Down { diff: f64, pct: f64 },
    /// Both readable but in different currencies, so no honest comparison.
    CurrencyDiffers,
}

fn trim_num(n: f64) -> String {
    let s = format!("{:.2}", n);
    s.trim_end_matches('0').trim_end_matches('.').to_string()
}

/// "8 Exalted Orb · 9 Exalted Orb · 1.5 Divine Orb"
pub fn format_prices(p: &[Price]) -> String {
    p.iter().map(|x| format!("{} {}", trim_num(x.amount), x.currency)).collect::<Vec<_>>().join(" · ")
}

/// First price in a saved text: "8 Exalted Orb · 9 …", "8 ex", "1,5 div". Number first, then the currency words.
pub fn parse_first(s: &str) -> Option<Price> {
    let first = s.split(['·', '|', ';']).next()?.trim();
    let num_end = first.find(|c: char| !(c.is_ascii_digit() || c == '.' || c == ',')).unwrap_or(first.len());
    if num_end == 0 {
        return None;
    }
    let amount: f64 = first[..num_end].replace(',', ".").parse().ok()?;
    let rest = first[num_end..].trim().trim_start_matches(['×', 'x', 'X']).trim();
    if rest.is_empty() {
        return None;
    }
    Some(Price { amount, currency: rest.to_string() })
}

pub fn compare(previous: &str, now: &Price) -> Delta {
    let Some(prev) = parse_first(previous) else { return Delta::NoPrevious };
    if !prev.currency.eq_ignore_ascii_case(&now.currency) {
        return Delta::CurrencyDiffers;
    }
    let diff = now.amount - prev.amount;
    if diff.abs() < 1e-9 {
        return Delta::Same;
    }
    let pct = if prev.amount != 0.0 { diff / prev.amount * 100.0 } else { 0.0 };
    let (diff, pct) = ((diff.abs() * 100.0).round() / 100.0, (pct.abs() * 10.0).round() / 10.0);
    if now.amount > prev.amount { Delta::Up { diff, pct } } else { Delta::Down { diff, pct } }
}

/// Like `compare`, but when the currencies differ and both are known to `rates`, compare through Divine.
/// The second value is true when a conversion was used. `diff` is then in the previous price's currency.
pub fn compare_with(previous: &str, now: &Price, rates: &crate::rates::Rates) -> (Delta, bool) {
    let d = compare(previous, now);
    if d != Delta::CurrencyDiffers {
        return (d, false);
    }
    let Some(prev) = parse_first(previous) else { return (d, false) };
    let Some(now_in_prev) = rates.convert(now.amount, &now.currency, &prev.currency) else { return (d, false) };
    if prev.amount <= 0.0 {
        return (Delta::CurrencyDiffers, false);
    }
    let diff = now_in_prev - prev.amount;
    if (diff / prev.amount).abs() < 1e-9 {
        return (Delta::Same, true);
    }
    let pct = (diff / prev.amount * 100.0).abs();
    let (diff, pct) = ((diff.abs() * 100.0).round() / 100.0, (pct * 10.0).round() / 10.0);
    (if diff >= 0.0 && now_in_prev > prev.amount { Delta::Up { diff, pct } } else { Delta::Down { diff, pct } }, true)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn p(a: f64, c: &str) -> Price { Price { amount: a, currency: c.into() } }

    #[test]
    fn formats_and_parses() {
        let t = format_prices(&[p(8.0, "Exalted Orb"), p(1.5, "Divine Orb")]);
        assert_eq!(t, "8 Exalted Orb · 1.5 Divine Orb");
        assert_eq!(parse_first(&t), Some(p(8.0, "Exalted Orb")));
        assert_eq!(parse_first("1,5 div"), Some(p(1.5, "div")));
        assert_eq!(parse_first("3× Chaos Orb"), Some(p(3.0, "Chaos Orb")));
        assert_eq!(parse_first(""), None);
        assert_eq!(parse_first("cheap"), None);
        assert_eq!(parse_first("12"), None, "number without a currency is not comparable");
    }

    #[test]
    fn compare_with_rates_crosses_currencies() {
        use crate::rates::{Rate, Rates};
        let r = |id: &str, name: &str, pv: f64| Rate { id: id.into(), name: name.into(), pv, volume: 100.0, ..Rate::default() };
        let rates = Rates { items: vec![r("divine", "Divine Orb", 1.0), r("exalted", "Exalted Orb", 0.0025)], ..Rates::default() };
        // 0.016 Divine = 6.4 Exalted vs saved 8 Exalted: 20% cheaper
        assert_eq!(compare_with("8 Exalted Orb", &p(0.016, "Divine Orb"), &rates), (Delta::Down { diff: 1.6, pct: 20.0 }, true));
        assert_eq!(compare_with("8 Exalted Orb", &p(0.02, "Divine Orb"), &rates), (Delta::Same, true));
        assert_eq!(compare_with("8 Exalted Orb", &p(6.0, "Exalted Orb"), &rates).1, false, "same currency needs no conversion");
        assert_eq!(compare_with("8 Mystery", &p(1.0, "Divine Orb"), &rates), (Delta::CurrencyDiffers, false));
    }

    #[test]
    fn compare_cases() {
        let now = p(6.0, "Exalted Orb");
        assert_eq!(compare("", &now), Delta::NoPrevious);
        assert_eq!(compare("8 Exalted Orb · 9 Exalted Orb", &now), Delta::Down { diff: 2.0, pct: 25.0 });
        assert_eq!(compare("4 exalted orb", &now), Delta::Up { diff: 2.0, pct: 50.0 });
        assert_eq!(compare("6 Exalted Orb", &now), Delta::Same);
        assert_eq!(compare("8 ex", &now), Delta::CurrencyDiffers);
    }
}
