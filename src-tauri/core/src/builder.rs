//! Trade Builder model: form state <-> trade2 query. Port of `build()` / `applyQuery()` in
//! workbench/builder-base.html, plus `weight` groups which the old Builder dropped.
//! Anything the form cannot express is kept in `extra` / `extra_query` and written back unchanged.
use crate::codec::{Format, build_url, get_query, parse_url};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value, json};
use std::collections::BTreeMap;

pub const EQ_KEYS: [&str; 10] = ["es", "ar", "ev", "block", "spirit", "dps", "pdps", "edps", "aps", "crit"];
pub const CATEGORIES: [&str; 22] = [
    "armour.helmet", "armour.chest", "armour.gloves", "armour.boots", "armour.shield", "armour.focus", "armour.buckler",
    "armour.quiver", "accessory.amulet", "accessory.ring", "accessory.belt", "weapon.bow", "weapon.crossbow", "weapon.wand",
    "weapon.staff", "weapon.warstaff", "weapon.sceptre", "weapon.spear", "weapon.flail", "weapon.onemace", "weapon.twomace", "weapon.talisman",
];

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Range {
    pub min: Option<f64>,
    pub max: Option<f64>,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Filt {
    pub id: String,
    pub min: Option<f64>,
    pub max: Option<f64>,
    /// `weight` groups only.
    pub weight: Option<f64>,
    /// Choice stats carry `value.option`.
    pub option: Option<Value>,
    pub disabled: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Group {
    /// and | not | count | weight
    #[serde(rename = "type")]
    pub kind: String,
    /// count: minimum matches; weight: minimum total weight.
    pub min: Option<f64>,
    pub disabled: bool,
    pub filters: Vec<Filt>,
}

impl Default for Group {
    fn default() -> Self {
        Group { kind: "and".into(), min: None, disabled: false, filters: vec![] }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct State {
    pub league: String,
    pub status: String,
    /// classic | poe2 (URL path style; only used for ?q= links)
    pub fmt: String,
    pub category: String,
    /// Used when `category` == "__custom".
    pub custom_category: String,
    pub rarity: String,
    pub name: String,
    #[serde(rename = "type")]
    pub base_type: String,
    pub ilvl: Range,
    pub qual: Range,
    pub req_lvl: Range,
    pub eq: BTreeMap<String, Range>,
    pub price: Range,
    pub price_cur: String,
    pub indexed: String,
    pub corrupted: String,
    pub identified: String,
    /// asc | desc
    pub sort: String,
    pub groups: Vec<Group>,
    pub extra: Map<String, Value>,
    pub extra_query: Map<String, Value>,
}

impl Default for State {
    fn default() -> Self {
        State {
            league: "Standard".into(), status: "securable".into(), fmt: "classic".into(), category: String::new(),
            custom_category: String::new(), rarity: String::new(), name: String::new(), base_type: String::new(),
            ilvl: Range::default(), qual: Range::default(), req_lvl: Range::default(),
            eq: EQ_KEYS.iter().map(|k| (k.to_string(), Range::default())).collect(),
            price: Range::default(), price_cur: String::new(), indexed: String::new(), corrupted: String::new(),
            identified: String::new(), sort: "asc".into(), groups: vec![Group::default()],
            extra: Map::new(), extra_query: Map::new(),
        }
    }
}

/// Whole numbers serialise as integers (`5`, not `5.0`) so output matches what the site writes.
fn n(v: f64) -> Value {
    if v.fract() == 0.0 && v.abs() < 9e15 { json!(v as i64) } else { json!(v) }
}

fn rng(r: &Range) -> Option<Value> {
    let mut o = Map::new();
    if let Some(a) = r.min { o.insert("min".into(), n(a)); }
    if let Some(b) = r.max { o.insert("max".into(), n(b)); }
    (!o.is_empty()).then(|| Value::Object(o))
}

pub fn to_query(s: &State) -> Value {
    let mut q = Map::new();
    q.insert("status".into(), json!({ "option": s.status }));
    if !s.name.trim().is_empty() { q.insert("name".into(), json!(s.name.trim())); }
    if !s.base_type.trim().is_empty() { q.insert("type".into(), json!(s.base_type.trim())); }

    let mut stats: Vec<Value> = s.groups.iter().map(|g| {
        let filters: Vec<Value> = g.filters.iter().filter(|f| !f.id.is_empty()).map(|f| {
            let mut x = Map::new();
            x.insert("id".into(), json!(f.id));
            if g.kind != "not" {
                let mut v = rng(&Range { min: f.min, max: f.max }).and_then(|v| v.as_object().cloned()).unwrap_or_default();
                if g.kind == "weight" { if let Some(w) = f.weight { v.insert("weight".into(), n(w)); } }
                if let Some(o) = &f.option { v.insert("option".into(), o.clone()); }
                if !v.is_empty() { x.insert("value".into(), Value::Object(v)); }
            }
            if f.disabled { x.insert("disabled".into(), json!(true)); }
            Value::Object(x)
        }).collect();
        let mut o = Map::new();
        o.insert("type".into(), json!(g.kind));
        o.insert("filters".into(), Value::Array(filters));
        if matches!(g.kind.as_str(), "count" | "weight") {
            if let Some(m) = g.min { o.insert("value".into(), json!({ "min": n(m) })); }
        }
        if g.disabled { o.insert("disabled".into(), json!(true)); }
        Value::Object(o)
    }).collect();
    if stats.is_empty() { stats.push(json!({ "type": "and", "filters": [] })); }
    q.insert("stats".into(), Value::Array(stats));

    let mut f: Map<String, Value> = Map::new();
    let mut put = |sec: &str, key: &str, v: Option<Value>| {
        if let Some(v) = v {
            f.entry(sec).or_insert_with(|| json!({ "filters": {} }))["filters"][key] = v;
        }
    };
    let cat = if s.category == "__custom" { s.custom_category.trim() } else { s.category.as_str() };
    if !cat.is_empty() { put("type_filters", "category", Some(json!({ "option": cat }))); }
    if !s.rarity.is_empty() { put("type_filters", "rarity", Some(json!({ "option": s.rarity }))); }
    put("type_filters", "ilvl", rng(&s.ilvl));
    put("type_filters", "quality", rng(&s.qual));
    for k in EQ_KEYS { if let Some(r) = s.eq.get(k) { put("equipment_filters", k, rng(r)); } }
    put("req_filters", "lvl", rng(&s.req_lvl));
    let mut pr = rng(&s.price).and_then(|v| v.as_object().cloned()).unwrap_or_default();
    if !s.price_cur.is_empty() { pr.insert("option".into(), json!(s.price_cur)); }
    if !pr.is_empty() { put("trade_filters", "price", Some(Value::Object(pr))); }
    if !s.indexed.is_empty() { put("trade_filters", "indexed", Some(json!({ "option": s.indexed }))); }
    let flag = |v: &str| match v { "true" => json!(true), "false" => json!(false), x => json!(x) };
    if !s.corrupted.is_empty() { put("misc_filters", "corrupted", Some(json!({ "option": flag(&s.corrupted) }))); }
    if !s.identified.is_empty() { put("misc_filters", "identified", Some(json!({ "option": flag(&s.identified) }))); }
    for (sec, v) in &s.extra {
        if let Some(fl) = v.get("filters").and_then(|x| x.as_object()) {
            for (k, val) in fl { put(sec, k, Some(val.clone())); }
        }
    }
    if !f.is_empty() { q.insert("filters".into(), Value::Object(f)); }
    for (k, v) in &s.extra_query { q.insert(k.clone(), v.clone()); }
    json!({ "query": Value::Object(q), "sort": { "price": s.sort } })
}

fn range_of(v: &Value) -> Range {
    Range { min: v.get("min").and_then(|x| x.as_f64()), max: v.get("max").and_then(|x| x.as_f64()) }
}

/// Query object (`{query:{..}, sort?}`) -> form state. Unknown parts survive in `extra*`.
pub fn from_query(obj: &Value, league: &str) -> State {
    let mut s = State::default();
    if !league.is_empty() { s.league = league.into(); }
    let empty = json!({});
    let q = obj.get("query").unwrap_or(&empty);
    s.status = q.pointer("/status/option").and_then(|v| v.as_str()).unwrap_or("securable").into();
    if let Some(x) = q.get("name").and_then(|v| v.as_str()) { s.name = x.into(); }
    if let Some(x) = q.get("type").and_then(|v| v.as_str()) { s.base_type = x.into(); }
    s.groups = q.get("stats").and_then(|v| v.as_array()).map(|a| a.iter().map(|g| Group {
        kind: g.get("type").and_then(|v| v.as_str()).unwrap_or("and").into(),
        min: g.pointer("/value/min").and_then(|v| v.as_f64()),
        disabled: g.get("disabled").and_then(|v| v.as_bool()).unwrap_or(false),
        filters: g.get("filters").and_then(|v| v.as_array()).map(|fs| fs.iter().map(|f| Filt {
            id: f.get("id").and_then(|v| v.as_str()).unwrap_or("").into(),
            min: f.pointer("/value/min").and_then(|v| v.as_f64()),
            max: f.pointer("/value/max").and_then(|v| v.as_f64()),
            weight: f.pointer("/value/weight").and_then(|v| v.as_f64()),
            option: f.pointer("/value/option").cloned(),
            disabled: f.get("disabled").and_then(|v| v.as_bool()).unwrap_or(false),
        }).collect()).unwrap_or_default(),
    }).collect()).unwrap_or_default();
    if s.groups.is_empty() { s.groups = vec![Group::default()]; }

    let mut f = q.get("filters").cloned().unwrap_or(json!({}));
    let mut take = |sec: &str, key: &str| -> Option<Value> {
        f.get_mut(sec)?.get_mut("filters")?.as_object_mut()?.remove(key)
    };
    if let Some(c) = take("type_filters", "category") {
        if let Some(o) = c.get("option").and_then(|v| v.as_str()) {
            if CATEGORIES.contains(&o) { s.category = o.into(); } else { s.category = "__custom".into(); s.custom_category = o.into(); }
        }
    }
    if let Some(r) = take("type_filters", "rarity") { if let Some(o) = r.get("option").and_then(|v| v.as_str()) { s.rarity = o.into(); } }
    if let Some(v) = take("type_filters", "ilvl") { s.ilvl = range_of(&v); }
    if let Some(v) = take("type_filters", "quality") { s.qual = range_of(&v); }
    for k in EQ_KEYS { if let Some(v) = take("equipment_filters", k) { s.eq.insert(k.into(), range_of(&v)); } }
    if let Some(v) = take("req_filters", "lvl") { s.req_lvl = range_of(&v); }
    if let Some(v) = take("trade_filters", "price") {
        s.price = range_of(&v);
        s.price_cur = v.get("option").and_then(|x| x.as_str()).unwrap_or("").into();
    }
    if let Some(v) = take("trade_filters", "indexed") { if let Some(o) = v.get("option").and_then(|x| x.as_str()) { s.indexed = o.into(); } }
    let flag = |v: Option<Value>| v.and_then(|v| v.get("option").cloned()).map(|o| match o { Value::Bool(b) => b.to_string(), Value::String(t) => t, x => x.to_string() });
    if let Some(x) = flag(take("misc_filters", "corrupted")) { s.corrupted = x; }
    if let Some(x) = flag(take("misc_filters", "identified")) { s.identified = x; }
    if let Some(o) = f.as_object() {
        for (sec, v) in o {
            if v.get("filters").and_then(|x| x.as_object()).is_some_and(|m| !m.is_empty()) {
                s.extra.insert(sec.clone(), v.clone());
            }
        }
    }
    if let Some(o) = q.as_object() {
        for (k, v) in o {
            if matches!(k.as_str(), "status" | "stats" | "filters" | "name") { continue; }
            if k == "type" && v.is_string() { continue; }
            s.extra_query.insert(k.clone(), v.clone());
        }
    }
    s.sort = obj.pointer("/sort/price").and_then(|v| v.as_str()).unwrap_or("asc").into();
    s
}

/// Any trade URL (`?q=` or `H4sI`) -> form state. 
pub fn from_url(url: &str) -> Result<State, String> {
    let p = parse_url(url);
    let q = get_query(url).map_err(|_| "แกะ query ไม่ได้ (รองรับเฉพาะ ?q= และ H4sI)".to_string())?;
    let mut s = from_query(&q, &p.league);
    s.fmt = if url.contains("/trade2/search/poe2/") { "poe2".into() } else { "classic".into() };
    Ok(s)
}

#[derive(Debug, Serialize)]
pub struct Built {
    pub url: String,
    pub query: Value,
    /// Characters in the URL (long `?q=` links may be truncated by the site above ~2000).
    pub len: usize,
}

/// Build the link. `gz` uses the compressed form (`/poe2/<league>/H4sI…`), `q` the long form.
pub fn build(s: &State, gz: bool) -> Result<Built, String> {
    let query = to_query(s);
    let league = if s.league.trim().is_empty() { "Standard" } else { s.league.trim() };
    let url = if gz {
        build_url(league, &query, Format::Gz)?
    } else {
        let u = build_url(league, &query, Format::Q)?;
        if s.fmt == "poe2" { u.replacen("/trade2/search/", "/trade2/search/poe2/", 1) } else { u }
    };
    Ok(Built { len: url.chars().count(), url, query })
}
