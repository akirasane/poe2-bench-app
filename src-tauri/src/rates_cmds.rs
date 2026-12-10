//! Currency rates commands. Rates come from the poe.ninja exchange overview (a public endpoint that exists to
//! serve their website, so it is fetched rarely, cached in `rates.json`, and no personal data is sent).
use crate::MasterState;
use poe2_core::{master::RatesCfg, rates::{self, Rates}};
use serde::Serialize;
use serde_json::Value;
use std::{path::PathBuf, sync::{Mutex, atomic::{AtomicU64, Ordering}}};
use tauri::{AppHandle, Manager, State};

pub(crate) struct RatesState {
    pub(crate) r: Mutex<Rates>,
    pub(crate) path: PathBuf,
}

static LAST_ATTEMPT: AtomicU64 = AtomicU64::new(0);

fn now_ms() -> u64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0)
}

/// Percent-encode everything but unreserved characters (league names have spaces and sometimes apostrophes).
fn enc(s: &str) -> String {
    s.bytes().map(|b| if b.is_ascii_alphanumeric() || b"-_.~".contains(&b) { (b as char).to_string() } else { format!("%{b:02X}") }).collect()
}

fn url(league: &str) -> String {
    format!("https://poe.ninja/poe2/api/economy/exchange/current/overview?league={}&type=Currency", enc(league))
}

fn fetch(league: &str) -> Result<Rates, String> {
    let agent: ureq::Agent = ureq::Agent::config_builder()
        .user_agent("poe2-bench/0.1")
        .timeout_global(Some(std::time::Duration::from_secs(30)))
        .build()
        .into();
    let mut r = agent.get(&url(league)).call().map_err(|e| format!("ดึงอัตราไม่ได้: {e}"))?;
    let body = r.body_mut().read_to_string().map_err(|e| e.to_string())?;
    let v: Value = serde_json::from_str(&body).map_err(|e| format!("อ่านข้อมูลอัตราไม่ได้: {e}"))?;
    rates::parse(&v, league, now_ms())
}

/// League used for the request: the one set in the Currency page, else the Master default league.
fn effective_league(m: &poe2_core::master::Master) -> String {
    if m.rates.league.is_empty() { m.default_league.clone() } else { m.rates.league.clone() }
}

#[derive(Serialize)]
pub(crate) struct RatesView {
    rates: Rates,
    cfg: RatesCfg,
    /// League that the next fetch will use.
    league: String,
    due: bool,
}

fn view(r: &RatesState, m: &MasterState) -> Result<RatesView, String> {
    let rates = r.r.lock().map_err(|e| e.to_string())?.clone();
    let g = m.m.lock().map_err(|e| e.to_string())?;
    let due = rates::due(g.rates.auto, g.rates.hours, rates.fetched_at, LAST_ATTEMPT.load(Ordering::Relaxed), now_ms());
    Ok(RatesView { league: effective_league(&g), cfg: g.rates.clone(), rates, due })
}

#[tauri::command]
pub(crate) fn rates_get(r: State<'_, RatesState>, m: State<'_, MasterState>) -> Result<RatesView, String> {
    view(&r, &m)
}

/// Save settings (league, unit, interval…). Does not fetch.
#[tauri::command]
pub(crate) fn rates_cfg_set(cfg: RatesCfg, r: State<'_, RatesState>, m: State<'_, MasterState>) -> Result<RatesView, String> {
    {
        let mut g = m.m.lock().map_err(|e| e.to_string())?;
        g.rates = cfg;
        g.normalize();
        g.save(&m.path).map_err(|e| e.to_string())?;
    }
    view(&r, &m)
}

fn do_fetch(r: &RatesState, m: &MasterState) -> Result<(), String> {
    let league = { let g = m.m.lock().map_err(|e| e.to_string())?; effective_league(&g) };
    if league.is_empty() {
        return Err("ยังไม่ได้ตั้ง league".into());
    }
    LAST_ATTEMPT.store(now_ms(), Ordering::Relaxed);
    let new = fetch(&league)?;
    new.save(&r.path).map_err(|e| e.to_string())?;
    *r.r.lock().map_err(|e| e.to_string())? = new;
    Ok(())
}

/// Manual refresh button: always downloads. On failure the old rates stay.
#[tauri::command]
pub(crate) async fn rates_refresh(app: AppHandle, r: State<'_, RatesState>, m: State<'_, MasterState>) -> Result<RatesView, String> {
    let a = app.clone();
    tauri::async_runtime::spawn_blocking(move || do_fetch(&a.state::<RatesState>(), &a.state::<MasterState>()))
        .await.map_err(|e| e.to_string())??;
    view(&r, &m)
}

#[derive(Serialize)]
pub(crate) struct AutoOut {
    refreshed: bool,
    error: String,
    view: RatesView,
}

/// Called once at start: fetches only if the cache is older than the configured hours. Failure keeps the old rates.
#[tauri::command]
pub(crate) async fn rates_auto(app: AppHandle, r: State<'_, RatesState>, m: State<'_, MasterState>) -> Result<AutoOut, String> {
    let v = view(&r, &m)?;
    if !v.due {
        return Ok(AutoOut { refreshed: false, error: String::new(), view: v });
    }
    let a = app.clone();
    let res = tauri::async_runtime::spawn_blocking(move || do_fetch(&a.state::<RatesState>(), &a.state::<MasterState>()))
        .await.map_err(|e| e.to_string())?;
    let (refreshed, error) = match res { Ok(()) => (true, String::new()), Err(e) => (false, e) };
    Ok(AutoOut { refreshed, error, view: view(&r, &m)? })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn league_is_percent_encoded_in_the_url() {
        assert_eq!(url("Forbidden Rites"), "https://poe.ninja/poe2/api/economy/exchange/current/overview?league=Forbidden%20Rites&type=Currency");
        assert_eq!(enc("Hardcore SSF's"), "Hardcore%20SSF%27s");
    }
}
