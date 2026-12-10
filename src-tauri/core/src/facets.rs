//! Stat breakdown of a trade link: which stats a query uses and in what role.
//! The UI shows these as chips and filters on them; it never parses URLs itself.
use crate::codec::get_query;
use serde::Serialize;
use serde_json::Value;

/// How a stat takes part in the query.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Role {
    /// Required (`and` group).
    Req,
    /// Part of a weighted sum (`weight` group).
    Wt,
    /// One of "at least N of these" (`count` group).
    Cnt,
    /// Must not be present (`not` group).
    Not,
    /// Filter or its group is disabled: kept in the link but not applied.
    Off,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct StatRef {
    pub id: String,
    pub role: Role,
    pub weight: Option<f64>,
    pub min: Option<f64>,
    pub max: Option<f64>,
    /// `value.min` of the owning group (weight sum or match count).
    pub group_min: Option<f64>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct EqRange {
    pub key: String,
    pub min: Option<f64>,
    pub max: Option<f64>,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize)]
pub struct Breakdown {
    pub stats: Vec<StatRef>,
    /// `armour.helmet`, `weapon.wand`, ... (empty when the query has no category).
    pub category: String,
    /// `query.type` (base type name), if set.
    pub base_type: String,
    /// `equipment_filters` ranges (es, ar, ev, ...).
    pub eq: Vec<EqRange>,
}

fn num(v: &Value, k: &str) -> Option<f64> {
    v.get(k).and_then(Value::as_f64)
}

/// Decode a q/gz link. `None` for other links or an undecodable query.
pub fn breakdown(url: &str) -> Option<Breakdown> {
    let root = get_query(url).ok()?;
    let q = root.get("query")?;
    let mut b = Breakdown::default();
    for g in q.get("stats").and_then(Value::as_array).into_iter().flatten() {
        let gtype = g.get("type").and_then(Value::as_str).unwrap_or("and");
        let group_off = g.get("disabled").and_then(Value::as_bool).unwrap_or(false);
        let group_min = g.get("value").and_then(|v| num(v, "min"));
        for f in g.get("filters").and_then(Value::as_array).into_iter().flatten() {
            let Some(id) = f.get("id").and_then(Value::as_str) else { continue };
            let off = group_off || f.get("disabled").and_then(Value::as_bool).unwrap_or(false);
            let role = if off {
                Role::Off
            } else {
                match gtype {
                    "weight" => Role::Wt,
                    "count" => Role::Cnt,
                    "not" => Role::Not,
                    _ => Role::Req,
                }
            };
            let val = f.get("value");
            b.stats.push(StatRef {
                id: id.to_string(),
                role,
                weight: val.and_then(|v| num(v, "weight")),
                min: val.and_then(|v| num(v, "min")),
                max: val.and_then(|v| num(v, "max")),
                group_min,
            });
        }
    }
    let ptr = |p: &str| q.pointer(p).and_then(Value::as_str).unwrap_or("").to_string();
    b.category = ptr("/filters/type_filters/filters/category/option");
    b.base_type = q.get("type").and_then(Value::as_str).unwrap_or("").to_string();
    if let Some(m) = q.pointer("/filters/equipment_filters/filters").and_then(Value::as_object) {
        for (k, v) in m {
            b.eq.push(EqRange { key: k.clone(), min: num(v, "min"), max: num(v, "max") });
        }
        b.eq.sort_by(|a, b| a.key.cmp(&b.key));
    }
    Some(b)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::codec::{Format, build_url};
    use serde_json::json;

    #[test]
    fn roles_weights_and_item_filters() {
        let obj = json!({ "query": {
            "type": "Mnemonic Ring",
            "stats": [
                { "type": "and", "filters": [
                    { "id": "explicit.stat_1" },
                    { "id": "explicit.stat_2", "disabled": true } ] },
                { "type": "weight", "value": { "min": 150 }, "filters": [
                    { "id": "explicit.stat_3", "value": { "weight": 2 } } ] },
                { "type": "count", "value": { "min": 1 }, "filters": [ { "id": "explicit.stat_4" } ] },
                { "type": "not", "filters": [ { "id": "explicit.stat_5" } ] },
            ],
            "filters": {
                "type_filters": { "filters": { "category": { "option": "accessory.ring" } } },
                "equipment_filters": { "filters": { "es": { "min": 100 } } }
            } } });
        let url = build_url("Standard", &obj, Format::Q).unwrap();
        let b = breakdown(&url).unwrap();
        let roles: Vec<Role> = b.stats.iter().map(|s| s.role).collect();
        assert_eq!(roles, [Role::Req, Role::Off, Role::Wt, Role::Cnt, Role::Not]);
        assert_eq!((b.stats[2].weight, b.stats[2].group_min), (Some(2.0), Some(150.0)));
        assert_eq!(b.stats[3].group_min, Some(1.0));
        assert_eq!((b.category.as_str(), b.base_type.as_str()), ("accessory.ring", "Mnemonic Ring"));
        assert_eq!(b.eq, [EqRange { key: "es".into(), min: Some(100.0), max: None }]);
        // gz form gives the same result
        let gz = build_url("Standard", &obj, Format::Gz).unwrap();
        assert_eq!(breakdown(&gz).unwrap(), b);
    }

    #[test]
    fn non_trade_link_has_no_breakdown() {
        assert!(breakdown("https://example.com/x").is_none());
    }
}
