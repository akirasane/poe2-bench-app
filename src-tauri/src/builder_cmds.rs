//! Builder + stat-name lookup commands. Stats come from the public trade2 data endpoint,
//! fetched once and cached as `stats.json` in the app data dir (no account data is sent).
use crate::{MasterState, Store};
use poe2_core::statsync::{self, Diff};
use serde::Serialize;
use std::{path::Path, sync::atomic::{AtomicU64, Ordering}};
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

fn now_ms() -> u64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0)
}

fn entries(v: &Value) -> Vec<(String, String)> {
    flatten(v).iter().filter_map(|e| Some((e["id"].as_str()?.to_string(), e["text"].as_str().unwrap_or("").to_string()))).collect()
}

/// When `stats.json` was last written (Unix ms), 0 if it does not exist.
fn fetched_at(f: &Path) -> u64 {
    std::fs::metadata(f).and_then(|m| m.modified()).ok()
        .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok()).map(|d| d.as_millis() as u64).unwrap_or(0)
}

fn diff_path(f: &Path) -> std::path::PathBuf { f.with_file_name("stats_diff.json") }

fn read_diff(f: &Path) -> Option<Diff> {
    std::fs::read(diff_path(f)).ok().and_then(|b| serde_json::from_slice(&b).ok())
}

/// Download, replace the cache, and record what changed (merged with earlier unacknowledged changes).
/// The first ever download has nothing to compare with, so it records no diff.
fn refresh_cache(f: &Path) -> Result<(Value, Diff), String> {
    let old = std::fs::read(f).ok().and_then(|b| serde_json::from_slice::<Value>(&b).ok()).map(|v| entries(&v));
    let v = fetch()?;
    let tmp = f.with_extension("tmp");
    std::fs::write(&tmp, serde_json::to_vec(&v).map_err(|e| e.to_string())?).map_err(|e| e.to_string())?;
    std::fs::rename(tmp, f).map_err(|e| e.to_string())?;
    let new = entries(&v);
    let mut d = match &old { Some(o) => statsync::diff(o, &new, now_ms()), None => Diff { at: now_ms(), ..Diff::default() } };
    if let Some(prev) = read_diff(f) { d.merge_previous(&prev, &new); }
    if old.is_some() || !d.changed.is_empty() {
        let _ = std::fs::write(diff_path(f), serde_json::to_vec(&d).map_err(|e| e.to_string())?);
    }
    Ok((v, d))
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
    let (v, _) = tauri::async_runtime::spawn_blocking(move || refresh_cache(&f)).await.map_err(|e| e.to_string())??;
    Ok(flatten(&v))
}

#[derive(Serialize)]
pub(crate) struct StatsStatus {
    fetched_at: u64,
    count: usize,
    auto: bool,
    days: u32,
    due: bool,
    /// Unacknowledged changes from refreshes (None when there are none).
    diff: Option<Diff>,
}

static LAST_ATTEMPT: AtomicU64 = AtomicU64::new(0);

fn status(f: &Path, cfg: &poe2_core::master::StatsCfg) -> StatsStatus {
    let count = std::fs::read(f).ok().and_then(|b| serde_json::from_slice::<Value>(&b).ok()).map_or(0, |v| flatten(&v).len());
    let at = fetched_at(f);
    StatsStatus {
        fetched_at: at, count, auto: cfg.auto, days: cfg.days,
        due: statsync::due(cfg.auto, cfg.days, at, LAST_ATTEMPT.load(Ordering::Relaxed), now_ms()),
        diff: read_diff(f).filter(|d| !d.is_empty()),
    }
}

fn cfg_of(m: &State<'_, MasterState>) -> Result<poe2_core::master::StatsCfg, String> {
    Ok(m.m.lock().map_err(|e| e.to_string())?.stats.clone())
}

#[tauri::command]
pub(crate) fn stats_status(s: State<'_, Store>, m: State<'_, MasterState>) -> Result<StatsStatus, String> {
    Ok(status(&s.path.with_file_name("stats.json"), &cfg_of(&m)?))
}

/// Manual refresh button: always downloads.
#[tauri::command]
pub(crate) async fn stats_refresh(s: State<'_, Store>, m: State<'_, MasterState>) -> Result<StatsStatus, String> {
    let f = s.path.with_file_name("stats.json");
    let cfg = cfg_of(&m)?;
    LAST_ATTEMPT.store(now_ms(), Ordering::Relaxed);
    let g = f.clone();
    tauri::async_runtime::spawn_blocking(move || refresh_cache(&g)).await.map_err(|e| e.to_string())??;
    Ok(status(&f, &cfg))
}

#[derive(Serialize)]
pub(crate) struct AutoOut {
    refreshed: bool,
    /// Why a due refresh failed (the old cache stays in use).
    error: String,
    status: StatsStatus,
}

/// Called once when the app starts: refreshes only if the cache is older than the configured days.
/// A failure keeps the old cache and is reported, never raised.
#[tauri::command]
pub(crate) async fn stats_auto(s: State<'_, Store>, m: State<'_, MasterState>) -> Result<AutoOut, String> {
    let f = s.path.with_file_name("stats.json");
    let cfg = cfg_of(&m)?;
    let st = status(&f, &cfg);
    if !st.due {
        return Ok(AutoOut { refreshed: false, error: String::new(), status: st });
    }
    LAST_ATTEMPT.store(now_ms(), Ordering::Relaxed);
    let g = f.clone();
    let r = tauri::async_runtime::spawn_blocking(move || refresh_cache(&g)).await.map_err(|e| e.to_string())?;
    let (refreshed, error) = match r { Ok(_) => (true, String::new()), Err(e) => (false, e) };
    Ok(AutoOut { refreshed, error, status: status(&f, &cfg) })
}

/// "Got it": forget the recorded stat changes (the warning badges on links go away).
#[tauri::command]
pub(crate) fn stats_ack(s: State<'_, Store>) -> Result<(), String> {
    match std::fs::remove_file(diff_path(&s.path.with_file_name("stats.json"))) {
        Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(e.to_string()),
        _ => Ok(()),
    }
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
