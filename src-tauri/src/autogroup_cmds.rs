//! Automatic sub-groups (Bulk edit). Preview first; apply moves links between groups only, never touches URLs.
use crate::Store;
use poe2_core::autogroup::{self, Opts, Proposal};
use serde::Serialize;
use std::{collections::HashMap, sync::Mutex};
use tauri::State;

/// Single-level undo: (link id, previous group).
static UNDO: Mutex<Vec<(String, String)>> = Mutex::new(Vec::new());

/// Stat id → text from the cached trade stat list.
fn names(s: &Store) -> Result<HashMap<String, String>, String> {
    let f = s.path.with_file_name("stats.json");
    let raw = std::fs::read(&f).map_err(|_| "ยังไม่มี stat list: เปิด Master แล้วกด “รีเฟรช stat list ตอนนี้” ก่อน".to_string())?;
    let v: serde_json::Value = serde_json::from_slice(&raw).map_err(|e| e.to_string())?;
    Ok(crate::builder_cmds::flatten(&v)
        .into_iter()
        .filter_map(|e| Some((e["id"].as_str()?.to_string(), e["text"].as_str()?.to_string())))
        .collect())
}

#[derive(Serialize)]
pub(crate) struct Summary {
    total: usize,
    will_move: usize,
    skipped: usize,
    /// New groups with how many links each would hold, largest first.
    groups: Vec<(String, usize)>,
    /// Why links are left alone, with counts.
    skips: Vec<(String, usize)>,
}

#[derive(Serialize)]
pub(crate) struct Preview {
    summary: Summary,
    /// First 150 links that would move.
    items: Vec<Proposal>,
}

fn proposals(s: &Store, ids: &[String], o: &Opts) -> Result<Vec<Proposal>, String> {
    let names = names(s)?;
    let lib = s.lib.lock().map_err(|e| e.to_string())?;
    Ok(autogroup::plan(&lib, ids, &names, o))
}

#[tauri::command]
pub(crate) fn autogroup_preview(ids: Vec<String>, opts: Opts, s: State<'_, Store>) -> Result<Preview, String> {
    let all = proposals(&s, &ids, &opts)?;
    let mut groups: HashMap<&str, usize> = HashMap::new();
    let mut skips: HashMap<&str, usize> = HashMap::new();
    for p in &all {
        if p.skip.is_empty() { *groups.entry(&p.new).or_default() += 1 } else { *skips.entry(&p.skip).or_default() += 1 }
    }
    let sort = |m: HashMap<&str, usize>| {
        let mut v: Vec<(String, usize)> = m.into_iter().map(|(k, n)| (k.to_string(), n)).collect();
        v.sort_by(|a, b| b.1.cmp(&a.1).then(a.0.cmp(&b.0)));
        v
    };
    let will_move = all.iter().filter(|p| p.skip.is_empty()).count();
    let summary = Summary { total: all.len(), will_move, skipped: all.len() - will_move, groups: sort(groups), skips: sort(skips) };
    let items = all.into_iter().filter(|p| p.skip.is_empty()).take(150).collect();
    Ok(Preview { summary, items })
}

/// Apply the same proposals the preview showed, except links in `exclude` (unticked in the preview).
#[tauri::command]
pub(crate) fn autogroup_apply(ids: Vec<String>, opts: Opts, exclude: Vec<String>, s: State<'_, Store>) -> Result<usize, String> {
    let changes: Vec<(String, String)> = proposals(&s, &ids, &opts)?
        .into_iter()
        .filter(|p| p.skip.is_empty() && !exclude.contains(&p.id))
        .map(|p| (p.id, p.new))
        .collect();
    let mut lib = s.lib.lock().map_err(|e| e.to_string())?;
    let undo = autogroup::apply(&mut lib, &changes);
    let n = undo.len();
    if n > 0 {
        *UNDO.lock().map_err(|e| e.to_string())? = undo;
        lib.save(&s.path).map_err(|e| e.to_string())?;
    }
    Ok(n)
}

#[tauri::command]
pub(crate) fn autogroup_undo(s: State<'_, Store>) -> Result<usize, String> {
    let undo = std::mem::take(&mut *UNDO.lock().map_err(|e| e.to_string())?);
    let mut lib = s.lib.lock().map_err(|e| e.to_string())?;
    let n = autogroup::undo(&mut lib, &undo);
    if n > 0 {
        lib.save(&s.path).map_err(|e| e.to_string())?;
    }
    Ok(n)
}
