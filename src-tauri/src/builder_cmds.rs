//! Builder + stat-name lookup commands. Stats come from the public trade2 data endpoint,
//! fetched once and cached as `stats.json` in the app data dir (no account data is sent).
use crate::Store;
use poe2_core::builder::{self, Built};
use serde_json::{Value, json};
use tauri::State;

const STATS_URL: &str = "https://www.pathofexile.com/api/trade2/data/stats";

/// Flatten `{result:[{id,label,entries:[{id,text,type}]}]}` into one list the UI can filter.
pub(crate) fn flatten(raw: &Value) -> Vec<Value> {
    let mut out = vec![];
    for g in raw["result"].as_array().into_iter().flatten() {
        let label = g["label"].as_str().unwrap_or("");
        for e in g["entries"].as_array().into_iter().flatten() {
            let mut x = json!({ "id": e["id"], "text": e["text"], "type": e["type"], "group": label });
            if let Some(o) = e.get("option") { x["option"] = o.clone(); }
            out.push(x);
        }
    }
    out
}

fn fetch() -> Result<Value, String> {
    let agent: ureq::Agent = ureq::Agent::config_builder()
        .user_agent("poe2-bench/0.1")
        .timeout_global(Some(std::time::Duration::from_secs(30)))
        .build()
        .into();
    let mut r = agent.get(STATS_URL).call().map_err(|e| format!("ดึง stats ไม่ได้: {e}"))?;
    let body = r.body_mut().read_to_string().map_err(|e| e.to_string())?;
    let v: Value = serde_json::from_str(&body).map_err(|e| e.to_string())?;
    if v["result"].as_array().is_none_or(|a| a.is_empty()) { return Err("stats ว่าง/รูปแบบเปลี่ยน".into()); }
    Ok(v)
}

/// Cached stats; `refresh` (or no cache) hits the network once.
#[tauri::command]
pub(crate) async fn stats_load(refresh: bool, s: State<'_, Store>) -> Result<Vec<Value>, String> {
    let f = s.path.with_file_name("stats.json");
    if !refresh {
        if let Some(v) = std::fs::read(&f).ok().and_then(|b| serde_json::from_slice::<Value>(&b).ok()) {
            return Ok(flatten(&v));
        }
    }
    let v = tauri::async_runtime::spawn_blocking(fetch).await.map_err(|e| e.to_string())??;
    let tmp = f.with_extension("tmp");
    std::fs::write(&tmp, serde_json::to_vec(&v).map_err(|e| e.to_string())?).map_err(|e| e.to_string())?;
    std::fs::rename(tmp, f).map_err(|e| e.to_string())?;
    Ok(flatten(&v))
}

#[tauri::command]
pub(crate) fn builder_default() -> builder::State { builder::State::default() }

#[tauri::command]
pub(crate) fn builder_from_url(url: String) -> Result<builder::State, String> { builder::from_url(&url) }

#[tauri::command]
pub(crate) fn builder_build(state: builder::State, gz: bool) -> Result<Built, String> { builder::build(&state, gz) }

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn flatten_keeps_group_and_ids() {
        let raw = json!({"result":[{"id":"explicit","label":"Explicit","entries":[{"id":"explicit.stat_1","text":"# life","type":"explicit"}]}]});
        let f = flatten(&raw);
        assert_eq!(f.len(), 1);
        assert_eq!((f[0]["id"].as_str(), f[0]["group"].as_str()), (Some("explicit.stat_1"), Some("Explicit")));
    }
}
