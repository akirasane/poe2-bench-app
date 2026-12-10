mod autogroup_cmds;
mod bridge;
mod builder_cmds;
mod extension;
mod rates_cmds;
mod run;
mod script;
use poe2_core::{
    codec::parse_url,
    import::parse_any,
    library::{Bulk, Library, Meta},
    model::{Kind, Link},
};
use serde::Serialize;
use tauri::Emitter;
use std::{path::PathBuf, sync::Mutex};
use tauri::{Manager, State};

/// Library held in memory, persisted to `<app data dir>/library.json` after every mutation.
pub(crate) struct Store {
    lib: Mutex<Library>,
    path: PathBuf,
    /// Single-level undo for Bulk edit: (link id, previous url).
    undo: Mutex<Vec<(String, String)>>,
}

/// Link plus fields derived from the URL (the UI never parses URLs itself).
#[derive(Serialize)]
struct LinkView {
    #[serde(flatten)]
    link: Link,
    kind: Kind,
    league: String,
    /// Decoded stats and item filters (None for non-trade links).
    bd: Option<poe2_core::facets::Breakdown>,
    /// Divine value of the first saved price (None without rates or for an unknown currency).
    price_div: Option<f64>,
    /// That price's currency trades too little for a trustworthy rate.
    price_low: bool,
}

#[derive(Serialize)]
struct LibraryView {
    links: Vec<LinkView>,
    meta: Meta,
}

#[derive(Serialize)]
struct ImportResult {
    added: usize,
    dup: usize,
    total: usize,
}

fn view(lib: &Library, rates: &poe2_core::rates::Rates) -> LibraryView {
    LibraryView {
        links: lib
            .links
            .iter()
            .map(|l| {
                let p = parse_url(&l.url);
                let first = poe2_core::price::parse_first(&l.price);
                let price_div = first.as_ref().and_then(|f| rates.to_divine(f.amount, &f.currency));
                let price_low = first.as_ref().is_some_and(|f| rates.is_low(&f.currency));
                LinkView { link: l.clone(), kind: p.kind, league: p.league, bd: poe2_core::facets::breakdown(&l.url), price_div, price_low }
            })
            .collect(),
        meta: lib.meta.clone(),
    }
}

fn locked<'a>(s: &'a State<Store>) -> Result<std::sync::MutexGuard<'a, Library>, String> {
    s.lib.lock().map_err(|e| e.to_string())
}

#[tauri::command]
fn library_get(s: State<Store>, r: State<rates_cmds::RatesState>) -> Result<LibraryView, String> {
    let lib = locked(&s)?;
    let rates = r.r.lock().map_err(|e| e.to_string())?;
    Ok(view(&lib, &rates))
}

#[tauri::command]
fn library_import(name: String, text: String, s: State<Store>) -> Result<ImportResult, String> {
    let mut lib = locked(&s)?;
    let r = lib.add_links(&parse_any(&text, &name));
    lib.save(&s.path).map_err(|e| e.to_string())?;
    Ok(ImportResult { added: r.added, dup: r.dup, total: lib.links.len() })
}

/// Paste into one group: every URL in `text` is added with `group` (headings in the text are ignored).
#[tauri::command]
fn library_add_to_group(group: String, text: String, s: State<Store>) -> Result<ImportResult, String> {
    let mut lib = locked(&s)?;
    let mut list = parse_any(&text, "paste");
    for x in &mut list {
        x.group = group.trim().to_string();
        if let Some(l) = x.link.as_mut() {
            l.group = x.group.clone();
        }
    }
    let r = lib.add_links(&list);
    lib.save(&s.path).map_err(|e| e.to_string())?;
    Ok(ImportResult { added: r.added, dup: r.dup, total: lib.links.len() })
}

#[tauri::command]
fn library_rename_group(from: String, to: String, s: State<Store>) -> Result<usize, String> {
    let mut lib = locked(&s)?;
    let n = lib.rename_group(&from, &to);
    lib.save(&s.path).map_err(|e| e.to_string())?;
    Ok(n)
}

/// Master data (leagues, categories, tags, stat aliases) in `master.json`.
pub(crate) struct MasterState {
    pub(crate) m: Mutex<poe2_core::master::Master>,
    path: PathBuf,
}

/// Returns master data after adding whatever the library uses and master lacks (saved if it changed).
#[tauri::command]
fn master_get(m: State<MasterState>, s: State<Store>) -> Result<poe2_core::master::Master, String> {
    let lib = locked(&s)?;
    let mut g = m.m.lock().map_err(|e| e.to_string())?;
    let before = g.clone();
    g.seed_from(&lib);
    if *g != before || !m.path.exists() {
        g.save(&m.path).map_err(|e| e.to_string())?;
    }
    Ok(g.clone())
}

#[tauri::command]
fn master_save(mut master: poe2_core::master::Master, m: State<MasterState>) -> Result<poe2_core::master::Master, String> {
    master.normalize();
    master.save(&m.path).map_err(|e| e.to_string())?;
    *m.m.lock().map_err(|e| e.to_string())? = master.clone();
    Ok(master)
}

#[tauri::command]
fn library_update(link: Link, s: State<Store>) -> Result<bool, String> {
    let mut lib = locked(&s)?;
    let ok = lib.update(link);
    lib.save(&s.path).map_err(|e| e.to_string())?;
    Ok(ok)
}

#[tauri::command]
fn library_delete(ids: Vec<String>, s: State<Store>) -> Result<usize, String> {
    let mut lib = locked(&s)?;
    let n = lib.delete(&ids);
    lib.save(&s.path).map_err(|e| e.to_string())?;
    Ok(n)
}

#[tauri::command]
fn library_bulk(ids: Vec<String>, bulk: Bulk, s: State<Store>) -> Result<usize, String> {
    let mut lib = locked(&s)?;
    let n = lib.bulk(&ids, &bulk);
    lib.save(&s.path).map_err(|e| e.to_string())?;
    Ok(n)
}

#[tauri::command]
fn library_auto_name(ids: Vec<String>, s: State<Store>) -> Result<usize, String> {
    let mut lib = locked(&s)?;
    let n = lib.auto_name(&ids);
    lib.save(&s.path).map_err(|e| e.to_string())?;
    Ok(n)
}

#[derive(Serialize)]
struct LeagueOut {
    changed: usize,
    added: usize,
    kept: usize,
}

#[tauri::command]
fn library_change_league(ids: Vec<String>, leagues: Vec<String>, expand: bool, s: State<Store>) -> Result<LeagueOut, String> {
    let mut lib = locked(&s)?;
    let r = lib.change_league(&ids, &leagues, expand)?;
    lib.save(&s.path).map_err(|e| e.to_string())?;
    Ok(LeagueOut { changed: r.changed, added: r.added, kept: r.kept })
}

#[tauri::command]
fn library_convert_gz(ids: Vec<String>, s: State<Store>) -> Result<(usize, usize), String> {
    let mut lib = locked(&s)?;
    let r = lib.convert_gz_to_q(&ids);
    lib.save(&s.path).map_err(|e| e.to_string())?;
    Ok(r)
}

#[tauri::command]
fn library_delete_spec(spec: String, s: State<Store>) -> Result<usize, String> {
    let mut lib = locked(&s)?;
    let n = lib.delete_by_spec(&spec)?;
    lib.save(&s.path).map_err(|e| e.to_string())?;
    Ok(n)
}

#[derive(Serialize)]
struct BulkPreview {
    summary: poe2_core::bulkedit::Summary,
    /// Changed items only, first 150.
    items: Vec<poe2_core::bulkedit::Item>,
}

#[tauri::command]
fn bulk_preview(ids: Vec<String>, ops: poe2_core::bulkedit::Ops, s: State<Store>) -> Result<BulkPreview, String> {
    let lib = locked(&s)?;
    let plan = lib.bulk_plan(&ids, &ops);
    let summary = poe2_core::bulkedit::summarize(&plan);
    let items = plan.into_iter().filter(|i| i.skip.is_empty() && !i.changes.is_empty()).take(150).collect();
    Ok(BulkPreview { summary, items })
}

#[tauri::command]
fn bulk_apply(ids: Vec<String>, ops: poe2_core::bulkedit::Ops, s: State<Store>) -> Result<usize, String> {
    let mut lib = locked(&s)?;
    let plan = lib.bulk_plan(&ids, &ops);
    let undo = lib.bulk_apply(&plan);
    let n = undo.len();
    if n > 0 {
        *s.undo.lock().map_err(|e| e.to_string())? = undo;
        lib.save(&s.path).map_err(|e| e.to_string())?;
    }
    Ok(n)
}

#[tauri::command]
fn bulk_undo(s: State<Store>) -> Result<usize, String> {
    let mut lib = locked(&s)?;
    let undo = std::mem::take(&mut *s.undo.lock().map_err(|e| e.to_string())?);
    let n = lib.bulk_undo(&undo);
    lib.save(&s.path).map_err(|e| e.to_string())?;
    Ok(n)
}

/// Tracker "checked": bump last/opens and today's counter.
#[tauri::command]
fn library_mark(id: String, s: State<Store>) -> Result<bool, String> {
    let mut lib = locked(&s)?;
    let Some(i) = lib.links.iter().position(|l| l.id == id) else { return Ok(false) };
    let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0);
    lib.mark_checked(i, now, &chrono::Local::now().format("%Y-%m-%d").to_string());
    lib.save(&s.path).map_err(|e| e.to_string())?;
    Ok(true)
}

#[tauri::command]
fn library_clear(s: State<Store>) -> Result<usize, String> {
    let mut lib = locked(&s)?;
    let n = lib.clear();
    lib.save(&s.path).map_err(|e| e.to_string())?;
    Ok(n)
}

#[tauri::command]
fn library_export_json(s: State<Store>) -> Result<String, String> {
    Ok(locked(&s)?.export_json())
}

#[tauri::command]
fn library_export_text(s: State<Store>) -> Result<String, String> {
    Ok(locked(&s)?.export_text())
}

#[tauri::command]
fn browsers_detect() -> Vec<poe2_core::opener::BrowserProfile> {
    run::detect_browsers()
}

#[tauri::command]
fn script_check(src: String) -> Result<(), String> {
    script::check(&src)
}

#[tauri::command]
fn script_templates() -> Vec<(&'static str, &'static str)> {
    script::TEMPLATES.to_vec()
}

#[tauri::command]
fn run_start(app: tauri::AppHandle, args: run::RunArgs) -> Result<(), String> {
    run::start_run(app, args)
}

#[tauri::command]
fn run_stop(app: tauri::AppHandle) {
    run::stop(&app)
}

#[tauri::command]
fn run_continue(app: tauri::AppHandle) {
    run::cont(&app)
}

#[tauri::command]
fn run_preview(app: tauri::AppHandle, args: run::RunArgs) -> Result<run::Preview, String> {
    run::preview(&app, &args)
}

#[tauri::command]
fn run_test_open(app: tauri::AppHandle, browser: Option<poe2_core::opener::BrowserProfile>) -> Result<(), String> {
    run::launch(&app, &browser, run::TEST_URL)
}

#[tauri::command]
fn schedule_set(app: tauri::AppHandle, time: String, repeat: bool, args: run::RunArgs) -> Result<(), String> {
    run::schedule(app, &time, repeat, args)
}

#[tauri::command]
fn schedule_cancel(app: tauri::AppHandle) {
    run::cancel_schedule(&app)
}

/// UI-owned settings blob (`settings.json` in the app data dir); core never reads it.
#[tauri::command]
fn settings_get(s: State<Store>) -> serde_json::Value {
    std::fs::read(s.path.with_file_name("settings.json"))
        .ok()
        .and_then(|b| serde_json::from_slice(&b).ok())
        .unwrap_or(serde_json::Value::Null)
}

#[tauri::command]
fn settings_save(value: serde_json::Value, s: State<Store>) -> Result<(), String> {
    let f = s.path.with_file_name("settings.json");
    let tmp = f.with_extension("tmp");
    std::fs::write(&tmp, serde_json::to_vec_pretty(&value).map_err(|e| e.to_string())?).map_err(|e| e.to_string())?;
    std::fs::rename(tmp, f).map_err(|e| e.to_string())
}

/// Price-watch state (history, remembered listings, settings) kept in `watch.json`.
pub(crate) struct WatchState {
    store: Mutex<poe2_core::watch::Store>,
    path: PathBuf,
}

#[tauri::command]
fn watch_cfg_get(w: State<WatchState>) -> Result<poe2_core::watch::Cfg, String> {
    Ok(w.store.lock().map_err(|e| e.to_string())?.cfg.clone())
}

#[tauri::command]
fn watch_cfg_set(w: State<WatchState>, cfg: poe2_core::watch::Cfg) -> Result<(), String> {
    let mut s = w.store.lock().map_err(|e| e.to_string())?;
    s.cfg = poe2_core::watch::Cfg { drop_pct: cfg.drop_pct.clamp(0.0, 100.0), days: cfg.days.clamp(0.0, 30.0), auto_close: cfg.auto_close };
    s.save(&w.path).map_err(|e| e.to_string())
}

/// Split a same-currency price change into the listing's own move and its currency's rate move.
fn split_of(r: &poe2_core::library::PriceReport, out: &poe2_core::watch::Outcome, rates: Option<&poe2_core::rates::Rates>) -> Option<poe2_core::rates::Split> {
    use poe2_core::price::Delta;
    let own = match r.delta.as_ref()? {
        Delta::Up { pct, .. } if !r.converted => *pct,
        Delta::Down { pct, .. } if !r.converted => -*pct,
        _ => return None,
    };
    let now = rates?.pv(&r.prices.first()?.currency)?;
    poe2_core::rates::split(own, out.prev_rate?, now)
}

#[tauri::command]
fn bridge_info(b: State<std::sync::Arc<bridge::Bridge>>) -> bridge::Info { b.info() }

#[tauri::command]
fn bridge_close_all(b: State<std::sync::Arc<bridge::Bridge>>) -> Result<(), String> { b.close_all() }

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .setup(|app| {
            let dir = app.path().app_data_dir()?;
            std::fs::create_dir_all(&dir)?;
            let path = dir.join("library.json");
            // A corrupt file aborts startup instead of being overwritten by an empty library.
            let lib = Library::load(&path)?;
            app.manage(Store { lib: Mutex::new(lib), path, undo: Mutex::new(Vec::new()) });
            let master_path = dir.join("master.json");
            app.manage(MasterState { m: Mutex::new(poe2_core::master::Master::load(&master_path)?), path: master_path });
            app.manage(run::RunState::default());
            let br = bridge::Bridge::new(bridge::load_token(&dir.join("bridge_token")));
            let rates_path = dir.join("rates.json");
            app.manage(rates_cmds::RatesState { r: Mutex::new(poe2_core::rates::Rates::load(&rates_path)), path: rates_path });
            let watch_path = dir.join("watch.json");
            app.manage(WatchState { store: Mutex::new(poe2_core::watch::Store::load(&watch_path)), path: watch_path });
            let br_close = br.clone();
            let handle = app.handle().clone();
            // Last report per link (keyed by URL key), so switching to a tab can show it again.
            let cache = std::sync::Arc::new(Mutex::new(std::collections::HashMap::<String, poe2_core::library::PriceReport>::new()));
            br.set_sink(move |v| {
                if v["type"] == "active" {
                    // The user switched to a tab the app opened: show that tab's last report.
                    let Some(url) = v["url"].as_str() else { return };
                    let hit = cache.lock().ok().and_then(|c| c.get(&parse_url(url).key).cloned());
                    if let Some(report) = hit {
                        let _ = handle.emit("active", report);
                    }
                    return;
                }
                // The tab's original library URL + the first listings read by the extension.
                // `items` (with listing ids) comes from extension >= 0.4; older ones only send `prices`.
                let items: Vec<poe2_core::watch::Listing> = serde_json::from_value(v["items"].clone()).unwrap_or_default();
                let prices: Vec<poe2_core::price::Price> = if items.is_empty() {
                    serde_json::from_value(v["prices"].clone()).unwrap_or_default()
                } else {
                    items.iter().map(|i| poe2_core::price::Price { amount: i.amount, currency: i.currency.clone() }).collect()
                };
                let Some(url) = v["url"].as_str() else { return };
                let store = handle.state::<Store>();
                let Ok(mut lib) = store.lib.lock() else { return };
                let rates = handle.state::<rates_cmds::RatesState>().r.lock().map(|r| r.clone()).unwrap_or_default();
                let rates_opt = (!rates.is_empty()).then_some(&rates);
                if let Some(mut report) = lib.apply_prices_with(url, &prices, rates_opt) {
                    if !items.is_empty() {
                        let w = handle.state::<WatchState>();
                        if let Ok(mut s) = w.store.lock() {
                            let cfg = s.cfg.clone();
                            let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0);
                            let out = poe2_core::watch::evaluate_with(s.states.entry(parse_url(url).key).or_default(), &items, now, &cfg, rates_opt);
                            let _ = s.save(&w.path);
                            if out.close {
                                br_close.close_url(url);
                            }
                            report.split = split_of(&report, &out, rates_opt);
                            report.watch = Some(out);
                        }
                    }
                    if report.saved {
                        let _ = lib.save(&store.path);
                    }
                    drop(lib);
                    if let Ok(mut c) = cache.lock() {
                        c.insert(parse_url(url).key, report.clone());
                    }
                    let _ = handle.emit("price", report);
                }
            });
            bridge::start(br.clone());
            app.manage(br);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            library_get,
            library_import,
            library_update,
            library_add_to_group,
            library_rename_group,
            master_get,
            master_save,
            library_delete,
            library_bulk,
            library_auto_name,
            library_clear,
            bulk_preview,
            bulk_apply,
            bulk_undo,
            autogroup_cmds::autogroup_preview,
            autogroup_cmds::autogroup_apply,
            autogroup_cmds::autogroup_undo,
            library_mark,
            library_change_league,
            library_convert_gz,
            library_delete_spec,
            library_export_json,
            library_export_text,
            browsers_detect,
            run_start,
            script_check,
            script_templates,
            run_stop,
            run_continue,
            run_preview,
            run_test_open,
            schedule_set,
            schedule_cancel,
            builder_cmds::stats_load,
            builder_cmds::stats_status,
            builder_cmds::stats_refresh,
            builder_cmds::stats_auto,
            rates_cmds::rates_get,
            rates_cmds::rates_cfg_set,
            rates_cmds::rates_refresh,
            rates_cmds::rates_auto,
            builder_cmds::stats_ack,
            builder_cmds::builder_default,
            builder_cmds::builder_from_url,
            builder_cmds::builder_build,
            bridge_info,
            watch_cfg_get,
            watch_cfg_set,
            bridge_close_all,
            settings_get,
            settings_save,
            extension::extension_prepare,
            extension::extension_open_page,
            extension::extension_reveal
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
