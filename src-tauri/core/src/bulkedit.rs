//! Bulk query edit (Bench "Bulk edit" tab): port of `bulkOps/applyOps/planOne` in wb.js.
use crate::{
    codec::{Format, build_url, get_query, parse_url, with_league},
    library::Library,
    model::Kind,
};
use serde::{Deserialize, Serialize};
use serde_json::{Number, Value};

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(default)]
pub struct Ops {
    /// Change league to (empty = keep).
    pub league: String,
    /// "" | securable | online | any
    pub status: String,
    /// Scale `min` values to this percent (0 = off).
    pub scale: f64,
    pub scale_stats: bool,
    pub scale_eq: bool,
    /// Drop disabled stat filters (and empty groups).
    pub drop_off: bool,
    /// "keep" | "q" | "gz"
    pub fmt: String,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Item {
    pub id: String,
    pub title: String,
    pub kind: Kind,
    pub changes: Vec<String>,
    pub new_url: String,
    pub skip: String,
}

/// Integers are floored (relaxes the search, noted in CLAUDE.md), decimals rounded to 2 places.
fn scale_val(v: f64, p: f64) -> Value {
    let r = v * p / 100.0;
    if v.fract() == 0.0 {
        Value::Number(Number::from(r.floor() as i64))
    } else {
        Number::from_f64((r * 100.0).round() / 100.0).map(Value::Number).unwrap_or(Value::Null)
    }
}

fn scale_min(slot: &mut Value, p: f64, n: &mut usize) {
    if let Some(v) = slot.get("min").and_then(|m| m.as_f64()) {
        let nv = scale_val(v, p);
        if nv.as_f64() != Some(v) {
            slot["min"] = nv;
            *n += 1;
        }
    }
}

pub fn apply_ops(obj: &mut Value, o: &Ops, ch: &mut Vec<String>) {
    let Some(q) = obj.get_mut("query") else { return };
    if !o.status.is_empty() && q.pointer("/status/option").and_then(|v| v.as_str()) != Some(&o.status) {
        q["status"] = serde_json::json!({ "option": o.status });
        ch.push(format!("status → {}", o.status));
    }
    if o.drop_off {
        if let Some(groups) = q.get_mut("stats").and_then(|s| s.as_array_mut()) {
            let mut rm = 0;
            for g in groups.iter_mut() {
                if let Some(f) = g.get_mut("filters").and_then(|f| f.as_array_mut()) {
                    let b = f.len();
                    f.retain(|x| x.get("disabled").and_then(|d| d.as_bool()) != Some(true));
                    rm += b - f.len();
                }
            }
            let gb = groups.len();
            groups.retain(|g| g.get("filters").and_then(|f| f.as_array()).is_some_and(|f| !f.is_empty()));
            if rm > 0 {
                ch.push(format!("ตัด stat ที่ปิด {rm}"));
            } else if gb != groups.len() {
                ch.push("ตัดกลุ่มว่าง".into());
            }
        }
    }
    if o.scale > 0.0 {
        let mut n = 0;
        if o.scale_stats {
            if let Some(groups) = q.get_mut("stats").and_then(|s| s.as_array_mut()) {
                for g in groups {
                    for f in g.get_mut("filters").and_then(|f| f.as_array_mut()).into_iter().flatten() {
                        if let Some(v) = f.get_mut("value") {
                            scale_min(v, o.scale, &mut n);
                        }
                    }
                }
            }
        }
        if o.scale_eq {
            if let Some(e) = q.pointer_mut("/filters/equipment_filters/filters").and_then(|e| e.as_object_mut()) {
                for (_, v) in e.iter_mut() {
                    scale_min(v, o.scale, &mut n);
                }
            }
        }
        if n > 0 {
            ch.push(format!("ปรับ min {n} ค่า ({}%)", o.scale));
        }
    }
}

fn plan_one(id: &str, title: &str, url: &str, o: &Ops) -> Item {
    let p = parse_url(url);
    let mut it = Item { id: id.into(), title: title.into(), kind: p.kind, changes: vec![], new_url: url.into(), skip: String::new() };
    let want = !o.league.trim().is_empty() && o.league.trim() != p.league;
    match p.kind {
        Kind::Other => it.skip = "ไม่ใช่ลิงก์ trade".into(),
        Kind::Q | Kind::Gz => match get_query(url) {
            Err(e) => it.skip = format!("decode ไม่ได้: {e}"),
            Ok(src) => {
                let mut obj = src;
                let lg = if want { o.league.trim().to_string() } else { p.league.clone() };
                let mut ch = Vec::new();
                if want {
                    ch.push(format!("league {} → {}", p.league, lg));
                }
                apply_ops(&mut obj, o, &mut ch);
                let fmt = match o.fmt.as_str() {
                    "q" => Format::Q,
                    "gz" => Format::Gz,
                    _ => if p.kind == Kind::Gz { Format::Gz } else { Format::Q },
                };
                if (fmt == Format::Gz) != (p.kind == Kind::Gz) {
                    ch.push(format!("format → {}", if fmt == Format::Gz { "compressed" } else { "?q=" }));
                }
                if !ch.is_empty() {
                    let league_only = ch.iter().all(|c| c.starts_with("league"));
                    match if league_only { Ok(with_league(url, &lg)) } else { build_url(&lg, &obj, fmt) } {
                        Ok(u) => {
                            it.new_url = u;
                            it.changes = ch;
                        }
                        Err(e) => it.skip = e,
                    }
                }
            }
        },
    }
    it
}

#[derive(Debug, Serialize)]
pub struct Summary {
    pub scope: usize,
    pub will_change: usize,
    pub skipped: usize,
}

impl Library {
    pub fn bulk_plan(&self, ids: &[String], o: &Ops) -> Vec<Item> {
        self.links
            .iter()
            .filter(|l| ids.contains(&l.id))
            .map(|l| plan_one(&l.id, &l.title, &l.url, o))
            .collect()
    }

    /// Apply changed items. Returns the previous URLs for a single-level undo.
    pub fn bulk_apply(&mut self, items: &[Item]) -> Vec<(String, String)> {
        let mut undo = Vec::new();
        for it in items.iter().filter(|i| i.skip.is_empty() && !i.changes.is_empty()) {
            if let Some(l) = self.links.iter_mut().find(|l| l.id == it.id) {
                undo.push((l.id.clone(), std::mem::replace(&mut l.url, it.new_url.clone())));
            }
        }
        undo
    }

    pub fn bulk_undo(&mut self, undo: &[(String, String)]) -> usize {
        let mut n = 0;
        for (id, url) in undo {
            if let Some(l) = self.links.iter_mut().find(|l| &l.id == id) {
                l.url = url.clone();
                n += 1;
            }
        }
        n
    }
}

pub fn summarize(items: &[Item]) -> Summary {
    Summary {
        scope: items.len(),
        will_change: items.iter().filter(|i| i.new_url != "" && !i.changes.is_empty() && i.skip.is_empty()).count(),
        skipped: items.iter().filter(|i| !i.skip.is_empty()).count(),
    }
}
