//! Async driver around `poe2_core::runner::Runner`: performs the effects (launch browser, sleep,
//! wait for user) and reports progress to the UI through the `runner` event.
use crate::Store;
use poe2_core::{
    codec::parse_url,
    opener::{BrowserProfile, build_args},
    plan::{Order, PlanOpts, PlanSettings, build_plan, plan_stats, to_plan},
    runner::{Next, Runner, seconds_until},
    util::SplitMix,
};
use serde::{Deserialize, Serialize};
use std::{
    path::PathBuf,
    sync::{Arc, Mutex, atomic::{AtomicBool, Ordering}},
    time::{Duration, SystemTime, UNIX_EPOCH},
};
use tauri::{AppHandle, Emitter, Manager, Runtime};
use tauri_plugin_opener::OpenerExt;
use tokio::{sync::Notify, time::sleep};

pub const TEST_URL: &str = "https://www.pathofexile.com/trade2";

#[derive(Debug, Clone, Deserialize)]
pub struct RunArgs {
    pub settings: PlanSettings,
    #[serde(default)]
    pub target: u32,
    #[serde(default = "one")]
    pub start: u32,
    /// library | prio | group | oldest | random
    #[serde(default)]
    pub order: String,
    #[serde(default)]
    pub max: usize,
    /// Only run links in these groups (a path includes its sub-groups). Empty = every enabled link.
    #[serde(default)]
    pub groups: Vec<String>,
    #[serde(default)]
    pub skip_hours: f64,
    /// Seconds to wait before the first tab.
    #[serde(default)]
    pub delay_start: u32,
    /// None = OS default browser.
    #[serde(default)]
    pub browser: Option<BrowserProfile>,
    /// Rune strategy script (replaces the built-in loop when non-empty).
    #[serde(default)]
    pub script: Option<String>,
}
fn one() -> u32 {
    1
}

#[derive(Serialize, Clone)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum RunEvent {
    Started { total: usize },
    Opened { title: String, url: String, group: String, pos: usize, total: usize, opened: u32, batch_no: usize, batches: usize, in_batch: usize, batch_len: usize, since_break: u32 },
    /// kind: start | delay | batch | restart
    Wait { secs: f64, kind: &'static str },
    Alert { at: u32 },
    Break { opened: u32 },
    Finish { opened: u32, loops: u32 },
    Stopped { opened: u32, resume_from: u32 },
    Error { msg: String },
    Schedule { state: String },
    Log { msg: String },
}

/// Stop/continue signals shared between commands and the driver task.
#[derive(Default)]
pub struct Ctl {
    stopped: AtomicBool,
    cont: AtomicBool,
    wake: Notify,
}

impl Ctl {
    pub fn is_stopped(&self) -> bool {
        self.stopped.load(Ordering::SeqCst)
    }

    /// Blocking sleep in 50 ms slices (script thread). Returns false if stopped.
    pub fn sleep_blocking(&self, secs: f64) -> bool {
        let end = std::time::Instant::now() + Duration::from_secs_f64(secs.max(0.0));
        while std::time::Instant::now() < end {
            if self.is_stopped() {
                return false;
            }
            std::thread::sleep(Duration::from_millis(50).min(end - std::time::Instant::now()));
        }
        !self.is_stopped()
    }

    /// Blocking wait for Continue (script thread). Returns false if stopped.
    pub fn wait_continue_blocking(&self) -> bool {
        loop {
            if self.is_stopped() {
                return false;
            }
            if self.cont.swap(false, Ordering::SeqCst) {
                return true;
            }
            std::thread::sleep(Duration::from_millis(50));
        }
    }
}

#[derive(Default)]
pub struct RunState {
    pub ctl: Mutex<Option<Arc<Ctl>>>,
    pub sched: Mutex<Option<tauri::async_runtime::JoinHandle<()>>>,
}

pub(crate) fn emit<R: Runtime>(app: &AppHandle<R>, e: RunEvent) {
    let _ = app.emit("runner", e);
}

fn seed() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_nanos() as u64).unwrap_or(1)
}

fn parse_order(s: &str) -> Order {
    match s {
        "prio" => Order::Prio,
        "group" => Order::Group,
        "oldest" => Order::Oldest,
        "random" => Order::Random,
        _ => Order::Library,
    }
}

fn now_ms() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0)
}

/// Sleep unless stopped. Returns false when stopped.
pub(crate) async fn nap(ctl: &Ctl, secs: f64) -> bool {
    if ctl.stopped.load(Ordering::SeqCst) {
        return false;
    }
    tokio::select! {
        _ = sleep(Duration::from_secs_f64(secs.max(0.0))) => !ctl.stopped.load(Ordering::SeqCst),
        _ = ctl.wake.notified() => !ctl.stopped.load(Ordering::SeqCst),
    }
}

pub(crate) async fn wait_continue(ctl: &Ctl) -> bool {
    loop {
        if ctl.stopped.load(Ordering::SeqCst) {
            return false;
        }
        if ctl.cont.swap(false, Ordering::SeqCst) {
            return true;
        }
        ctl.wake.notified().await;
    }
}

pub fn launch<R: Runtime>(app: &AppHandle<R>, b: &Option<BrowserProfile>, url: &str) -> Result<(), String> {
    let r = launch_raw(app, b, url);
    if r.is_ok() {
        if let Some(br) = app.try_state::<std::sync::Arc<crate::bridge::Bridge>>() { br.expect(url); }
    }
    r
}

fn launch_raw<R: Runtime>(app: &AppHandle<R>, b: &Option<BrowserProfile>, url: &str) -> Result<(), String> {
    match b {
        None => {
            poe2_core::opener::check_url(url)?;
            app.opener().open_url(url, None::<&str>).map_err(|e| e.to_string())
        }
        Some(p) => {
            let args = build_args(p, url)?;
            // No shell: the URL stays one argv entry.
            std::process::Command::new(&p.exe).args(args).spawn().map(|_| ()).map_err(|e| format!("{}: {e}", p.exe))
        }
    }
}

pub fn start_run<R: Runtime>(app: AppHandle<R>, a: RunArgs) -> Result<(), String> {
    let script_src = a.script.clone().filter(|s| !s.trim().is_empty());
    if let Some(src) = &script_src {
        crate::script::check(src)?; // reject a bad script before anything starts
    }
    let st = app.state::<RunState>();
    let mut slot = st.ctl.lock().map_err(|e| e.to_string())?;
    if slot.is_some() {
        return Err("กำลังรันอยู่".into());
    }
    let store = app.state::<Store>();
    let (plan, ids) = {
        let lib = store.lib.lock().map_err(|e| e.to_string())?;
        let o = PlanOpts { order: parse_order(&a.order), max: a.max, skip_hours: a.skip_hours, now_ms: now_ms(), groups: a.groups.clone() };
        let links = build_plan(&lib.links, &o, &mut SplitMix(seed()));
        let ids: Vec<String> = links.iter().map(|l| l.id.clone()).collect();
        (to_plan("", a.settings.clone(), &links), ids)
    };
    let items = plan.links;
    let total = items.len();
    let mut runner = if script_src.is_none() { Some(Runner::new(items.clone(), a.settings.clone(), a.target, a.start)?) } else { None };
    let ctl = Arc::new(Ctl::default());
    *slot = Some(ctl.clone());
    drop(slot);

    if let Some(src) = script_src {
        // Scripts are synchronous and block, so they get a dedicated thread (not a tokio worker).
        std::thread::spawn(move || {
            use crate::script::{Env, Progress, STOPPED};
            emit(&app, RunEvent::Started { total });
            let release = |app: &AppHandle<R>| *app.state::<RunState>().ctl.lock().unwrap() = None;
            if a.delay_start > 0 {
                emit(&app, RunEvent::Wait { secs: a.delay_start as f64, kind: "start" });
                if !ctl.sleep_blocking(a.delay_start as f64) {
                    emit(&app, RunEvent::Stopped { opened: 0, resume_from: 1 });
                    return release(&app);
                }
            }
            let prog = Arc::new(Progress::default());
            let env = Env { app: app.clone(), ctl: ctl.clone(), items: Arc::new(items), ids: Arc::new(ids), browser: a.browser.clone(), seed: seed(), start: a.start as usize };
            let opened = || prog.opened.load(Ordering::SeqCst);
            let resume = || prog.pos.load(Ordering::SeqCst) as u32 + 1;
            match crate::script::run(&src, env, prog.clone()) {
                Ok(()) => emit(&app, RunEvent::Finish { opened: opened(), loops: 0 }),
                Err(e) if e == STOPPED => emit(&app, RunEvent::Stopped { opened: opened(), resume_from: resume() }),
                Err(e) => {
                    emit(&app, RunEvent::Error { msg: e });
                    emit(&app, RunEvent::Stopped { opened: opened(), resume_from: resume() });
                }
            }
            release(&app)
        });
        return Ok(());
    }
    let mut runner = runner.take().unwrap();

    tauri::async_runtime::spawn(async move {
        emit(&app, RunEvent::Started { total });
        let mut rng = SplitMix(seed());
        let finish = |app: &AppHandle<R>| {
            *app.state::<RunState>().ctl.lock().unwrap() = None;
        };
        if a.delay_start > 0 {
            emit(&app, RunEvent::Wait { secs: a.delay_start as f64, kind: "start" });
            if !nap(&ctl, a.delay_start as f64).await {
                emit(&app, RunEvent::Stopped { opened: 0, resume_from: a.start });
                return finish(&app);
            }
        }
        loop {
            let step = runner.step(&mut rng);
            if let Some(o) = &step.opened {
                if let Err(e) = launch(&app, &a.browser, &o.link.u) {
                    emit(&app, RunEvent::Error { msg: e });
                    emit(&app, RunEvent::Stopped { opened: runner.opened(), resume_from: runner.resume_from() });
                    return finish(&app);
                }
                mark_opened(&app, &ids, o.pos, &o.link.u);
                emit(&app, RunEvent::Opened {
                    title: o.link.t.clone(), url: o.link.u.clone(), group: o.link.g.clone(), pos: o.pos, total: o.total,
                    opened: o.opened, batch_no: o.batch_no, batches: o.batches, in_batch: o.in_batch,
                    batch_len: o.batch_len, since_break: o.since_break,
                });
            }
            if step.alert {
                emit(&app, RunEvent::Alert { at: runner.opened() });
            }
            let alive = match step.next {
                Next::Wait(s) => {
                    emit(&app, RunEvent::Wait { secs: s, kind: "delay" });
                    nap(&ctl, s).await
                }
                Next::BatchPause(s) => {
                    emit(&app, RunEvent::Wait { secs: s, kind: "batch" });
                    nap(&ctl, s).await
                }
                Next::Restart => {
                    emit(&app, RunEvent::Wait { secs: 0.5, kind: "restart" });
                    nap(&ctl, 0.5).await
                }
                Next::Break => {
                    emit(&app, RunEvent::Break { opened: runner.opened() });
                    let ok = wait_continue(&ctl).await;
                    if ok {
                        runner.resume();
                    }
                    ok
                }
                Next::Finish => {
                    emit(&app, RunEvent::Finish { opened: runner.opened(), loops: runner.loops() });
                    return finish(&app);
                }
            };
            if !alive {
                emit(&app, RunEvent::Stopped { opened: runner.opened(), resume_from: runner.resume_from() });
                return finish(&app);
            }
        }
    });
    Ok(())
}

/// Update last/opens/day counter for the link just opened and persist. Errors are non-fatal:
/// a failed save must not stop the run.
pub(crate) fn mark_opened<R: Runtime>(app: &AppHandle<R>, ids: &[String], _pos: usize, url: &str) {
    let store = app.state::<Store>();
    let Ok(mut lib) = store.lib.lock() else { return };
    let key = parse_url(url).key;
    let hit = lib.links.iter().position(|l| ids.contains(&l.id) && parse_url(&l.url).key == key);
    if let Some(i) = hit {
        let day = chrono::Local::now().format("%Y-%m-%d").to_string();
        lib.mark_checked(i, now_ms(), &day);
        let _ = lib.save(&store.path);
    }
}

pub fn stop<R: Runtime>(app: &AppHandle<R>) {
    if let Some(c) = app.state::<RunState>().ctl.lock().unwrap().as_ref() {
        c.stopped.store(true, Ordering::SeqCst);
        c.wake.notify_one();
    }
}

pub fn cont<R: Runtime>(app: &AppHandle<R>) {
    if let Some(c) = app.state::<RunState>().ctl.lock().unwrap().as_ref() {
        c.cont.store(true, Ordering::SeqCst);
        c.wake.notify_one();
    }
}

pub fn schedule<R: Runtime>(app: AppHandle<R>, hhmm: &str, repeat: bool, a: RunArgs) -> Result<(), String> {
    let (h, m) = hhmm.split_once(':').and_then(|(h, m)| Some((h.parse::<u32>().ok()?, m.parse::<u32>().ok()?))).ok_or("เวลาไม่ถูกต้อง")?;
    if h > 23 || m > 59 {
        return Err("เวลาไม่ถูกต้อง".into());
    }
    cancel_schedule(&app);
    let label = format!("{h:02}:{m:02} ({})", if repeat { "ทุกวัน" } else { "ครั้งเดียว" });
    emit(&app, RunEvent::Schedule { state: format!("รอเวลา {label}") });
    let app2 = app.clone();
    let handle = tauri::async_runtime::spawn(async move {
        use chrono::Timelike;
        loop {
            let n = chrono::Local::now();
            let wait = seconds_until(h, m, n.hour(), n.minute(), n.second());
            sleep(Duration::from_secs(wait as u64)).await;
            match start_run(app2.clone(), a.clone()) {
                Ok(()) => emit(&app2, RunEvent::Schedule { state: format!("เริ่มแล้ว ตามเวลา {label}") }),
                Err(e) => emit(&app2, RunEvent::Schedule { state: format!("เริ่มไม่ได้: {e}") }),
            }
            if !repeat {
                break;
            }
            sleep(Duration::from_secs(2)).await;
        }
    });
    *app.state::<RunState>().sched.lock().unwrap() = Some(handle);
    Ok(())
}

pub fn cancel_schedule<R: Runtime>(app: &AppHandle<R>) {
    if let Some(h) = app.state::<RunState>().sched.lock().unwrap().take() {
        h.abort();
    }
    emit(app, RunEvent::Schedule { state: String::new() });
}

#[derive(Serialize)]
pub struct Preview {
    pub n: usize,
    pub batches: usize,
    pub secs: f64,
    pub manual: usize,
}

pub fn preview<R: Runtime>(app: &AppHandle<R>, a: &RunArgs) -> Result<Preview, String> {
    let store = app.state::<Store>();
    let lib = store.lib.lock().map_err(|e| e.to_string())?;
    let o = PlanOpts { order: parse_order(&a.order), max: a.max, skip_hours: a.skip_hours, now_ms: now_ms(), groups: a.groups.clone() };
    let n = build_plan(&lib.links, &o, &mut SplitMix(1)).len();
    let s = plan_stats(n, &a.settings);
    Ok(Preview { n: s.n, batches: s.batches, secs: s.secs, manual: s.manual })
}

/// Known install locations of common Windows browsers (only those that exist are returned).
pub fn detect_browsers() -> Vec<BrowserProfile> {
    use poe2_core::opener::Family::*;
    let env = |k: &str| std::env::var(k).ok().map(PathBuf::from);
    let (pf, pf86, la) = (env("ProgramFiles"), env("ProgramFiles(x86)"), env("LOCALAPPDATA"));
    let cands: Vec<(&str, &str, poe2_core::opener::Family, Vec<Option<PathBuf>>)> = vec![
        ("chrome", "Google Chrome", Chromium, vec![
            pf.as_ref().map(|p| p.join(r"Google\Chrome\Application\chrome.exe")),
            pf86.as_ref().map(|p| p.join(r"Google\Chrome\Application\chrome.exe")),
            la.as_ref().map(|p| p.join(r"Google\Chrome\Application\chrome.exe"))]),
        ("firefox", "Mozilla Firefox", Firefox, vec![
            pf.as_ref().map(|p| p.join(r"Mozilla Firefox\firefox.exe")),
            pf86.as_ref().map(|p| p.join(r"Mozilla Firefox\firefox.exe"))]),
        ("edge", "Microsoft Edge", Chromium, vec![
            pf86.as_ref().map(|p| p.join(r"Microsoft\Edge\Application\msedge.exe")),
            pf.as_ref().map(|p| p.join(r"Microsoft\Edge\Application\msedge.exe"))]),
        ("opera", "Opera", Chromium, vec![
            la.as_ref().map(|p| p.join(r"Programs\Opera\opera.exe")),
            pf.as_ref().map(|p| p.join(r"Opera\opera.exe"))]),
        ("operagx", "Opera GX", Chromium, vec![
            la.as_ref().map(|p| p.join(r"Programs\Opera GX\opera.exe")),
            pf.as_ref().map(|p| p.join(r"Opera GX\opera.exe"))]),
        ("brave", "Brave", Chromium, vec![
            pf.as_ref().map(|p| p.join(r"BraveSoftware\Brave-Browser\Application\brave.exe")),
            la.as_ref().map(|p| p.join(r"BraveSoftware\Brave-Browser\Application\brave.exe"))]),
        ("vivaldi", "Vivaldi", Chromium, vec![
            la.as_ref().map(|p| p.join(r"Vivaldi\Application\vivaldi.exe"))]),
    ];
    cands
        .into_iter()
        .filter_map(|(id, name, family, paths)| {
            let exe = paths.into_iter().flatten().find(|p| p.is_file())?;
            Some(BrowserProfile { id: id.into(), name: name.into(), exe: exe.to_string_lossy().into_owned(), family, profile: None, args_template: None })
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use poe2_core::{import::Imported, library::Library, opener::Family};
    use tauri::{Listener, test::{MockRuntime, mock_builder, mock_context, noop_assets}};

    /// End-to-end: real driver + real timers + real process spawn (a python sink script
    /// stands in for the browser), mock Tauri app. ~8 s.
    #[test]
    fn driver_opens_pauses_breaks_continues_and_marks() {
        let dir = std::env::temp_dir().join("poe2bench-run-test");
        std::fs::create_dir_all(&dir).unwrap();
        let log = dir.join("opened");
        let _ = std::fs::remove_dir_all(&log);
        std::fs::create_dir_all(&log).unwrap();
        let sink = dir.join("sink.py");
        // one file per invocation: concurrent appends to a shared file lose lines on Windows
        std::fs::write(&sink, format!("import sys,os,uuid
open(os.path.join(r'{}',uuid.uuid4().hex),'w').write(sys.argv[1]+chr(10))
", log.display())).unwrap();

        let app = mock_builder().build(mock_context(noop_assets())).unwrap();
        let mut lib = Library::default();
        let list: Vec<Imported> = (0..6)
            .map(|i| Imported { url: format!("https://www.pathofexile.com/trade2/search/Standard?q=%7B%22i%22%3A{i}%7D"), group: "g".into(), link: None })
            .collect();
        lib.add_links(&list);
        app.manage(Store { lib: Mutex::new(lib), path: dir.join("library.json"), undo: Mutex::new(Vec::new()) });
        app.manage(RunState::default());

        let events = Arc::new(Mutex::new(Vec::<serde_json::Value>::new()));
        let ev = events.clone();
        app.listen("runner", move |e| ev.lock().unwrap().push(serde_json::from_str(e.payload()).unwrap()));

        let args = RunArgs {
            settings: PlanSettings { delay: 1.0, rand: 0.0, bs: 3, ps: 1.0, brk: 4, alert: 0.0, shuffle: 0 },
            target: 0, start: 1, order: "library".into(), max: 0, groups: vec![], skip_hours: 0.0, delay_start: 0,
            script: None, browser: Some(BrowserProfile { id: "t".into(), name: "t".into(), exe: "python".into(), family: Family::Custom, profile: None,
                args_template: Some(format!("{} {{url}}", sink.display())) }),
        };
        let h: tauri::AppHandle<MockRuntime> = app.handle().clone();
        start_run(h.clone(), args.clone()).unwrap();
        assert!(start_run(h.clone(), args).is_err(), "second run refused while one is active");

        let has = |t: &str| events.lock().unwrap().iter().any(|e| e["type"] == t);
        let t0 = std::time::Instant::now();
        while !has("break") {
            assert!(t0.elapsed().as_secs() < 20, "no break event: {:?}", events.lock().unwrap());
            std::thread::sleep(Duration::from_millis(100));
        }
        let opened_at_break = events.lock().unwrap().iter().filter(|e| e["type"] == "opened").count();
        assert_eq!(opened_at_break, 4, "break after 4 opens");
        std::thread::sleep(Duration::from_millis(1500));
        assert_eq!(events.lock().unwrap().iter().filter(|e| e["type"] == "opened").count(), 4, "waits for Continue");
        cont(&h);
        while !has("finish") {
            assert!(t0.elapsed().as_secs() < 30, "no finish: {:?}", events.lock().unwrap());
            std::thread::sleep(Duration::from_millis(100));
        }
        // each open is its own process: poll for the sink file instead of guessing a sleep
        let seen = read_when_lines(&log, 6);
        assert_eq!(seen.lines().count(), 6);
        // Each open is a separate process; on a slow CI runner a later one can finish first, so check
        // that every link was opened exactly once instead of the order they were written in.
        for i in 0..6 {
            let tag = format!("%7B%22i%22%3A{i}%7D");
            assert_eq!(seen.lines().filter(|l| l.ends_with(&tag)).count(), 1, "link {i} opened once: {seen}");
        }
        let waits: Vec<String> = events.lock().unwrap().iter().filter(|e| e["type"] == "wait").map(|e| e["kind"].as_str().unwrap().to_string()).collect();
        assert!(waits.contains(&"batch".to_string()) && waits.contains(&"delay".to_string()), "{waits:?}");
        let lib = h.state::<Store>().lib.lock().unwrap().clone();
        assert!(lib.links.iter().all(|l| l.opens == 1 && l.last > 0), "every link marked opened once");
        assert!(h.state::<RunState>().ctl.lock().unwrap().is_none(), "run slot released");
    }

    #[test]
    fn stop_reports_resume_point() {
        let app = mock_builder().build(mock_context(noop_assets())).unwrap();
        let mut lib = Library::default();
        let list: Vec<Imported> = (0..5)
            .map(|i| Imported { url: format!("https://www.pathofexile.com/trade2/search/Standard?q=%7B%22i%22%3A{i}%7D"), group: String::new(), link: None })
            .collect();
        lib.add_links(&list);
        let dir = std::env::temp_dir().join("poe2bench-run-test2");
        std::fs::create_dir_all(&dir).unwrap();
        app.manage(Store { lib: Mutex::new(lib), path: dir.join("library.json"), undo: Mutex::new(Vec::new()) });
        app.manage(RunState::default());
        let events = Arc::new(Mutex::new(Vec::<serde_json::Value>::new()));
        let ev = events.clone();
        app.listen("runner", move |e| ev.lock().unwrap().push(serde_json::from_str(e.payload()).unwrap()));
        let sink = dir.join("sink.py");
        std::fs::write(&sink, "pass\n").unwrap();
        let args = RunArgs {
            settings: PlanSettings::default(), target: 0, start: 1, order: "library".into(), max: 0, groups: vec![], skip_hours: 0.0, delay_start: 0,
            script: None, browser: Some(BrowserProfile { id: "t".into(), name: "t".into(), exe: "python".into(), family: Family::Custom, profile: None,
                args_template: Some(format!("{} {{url}}", sink.display())) }),
        };
        let h: tauri::AppHandle<MockRuntime> = app.handle().clone();
        start_run(h.clone(), args).unwrap();
        std::thread::sleep(Duration::from_millis(800));
        stop(&h);
        std::thread::sleep(Duration::from_millis(500));
        let ev = events.lock().unwrap();
        let st = ev.iter().find(|e| e["type"] == "stopped").expect("stopped event");
        assert_eq!(st["opened"], 1);
        assert_eq!(st["resume_from"], 2);
    }

    // ---------- Rune script runs ----------
    type Evs = Arc<Mutex<Vec<serde_json::Value>>>;

    fn setup(name: &str, n: usize) -> (tauri::App<MockRuntime>, Evs, RunArgs, std::path::PathBuf) {
        let dir = std::env::temp_dir().join(name);
        std::fs::create_dir_all(&dir).unwrap();
        let log = dir.join("opened");
        let _ = std::fs::remove_dir_all(&log);
        std::fs::create_dir_all(&log).unwrap();
        let sink = dir.join("sink.py");
        std::fs::write(&sink, format!("import sys,os,uuid
open(os.path.join(r'{}',uuid.uuid4().hex),'w').write(sys.argv[1]+chr(10))
", log.display())).unwrap();
        let app = mock_builder().build(mock_context(noop_assets())).unwrap();
        let mut lib = Library::default();
        let list: Vec<Imported> = (0..n)
            .map(|i| Imported { url: format!("https://www.pathofexile.com/trade2/search/Standard?q=%7B%22i%22%3A{i}%7D"), group: "g".into(), link: None })
            .collect();
        lib.add_links(&list);
        app.manage(Store { lib: Mutex::new(lib), path: dir.join("library.json"), undo: Mutex::new(Vec::new()) });
        app.manage(RunState::default());
        let evs: Evs = Arc::new(Mutex::new(Vec::new()));
        let e2 = evs.clone();
        app.listen("runner", move |e| e2.lock().unwrap().push(serde_json::from_str(e.payload()).unwrap()));
        let args = RunArgs {
            settings: PlanSettings::default(), target: 0, start: 1, order: "library".into(), max: 0, groups: vec![], skip_hours: 0.0, delay_start: 0, script: None,
            browser: Some(BrowserProfile { id: "t".into(), name: "t".into(), exe: "python".into(), family: Family::Custom, profile: None,
                args_template: Some(format!("{} {{url}}", sink.display())) }),
        };
        (app, evs, args, dir)
    }
    fn count(evs: &Evs, t: &str) -> usize {
        evs.lock().unwrap().iter().filter(|e| e["type"] == t).count()
    }
    /// Join the lines of every file in `dir` once there are at least `n` (up to 20 s); returns whatever is there after that.
    fn read_when_lines(dir: &std::path::Path, n: usize) -> String {
        let t0 = std::time::Instant::now();
        loop {
            let s: String = std::fs::read_dir(dir).map(|d| d.flatten().filter_map(|e| std::fs::read_to_string(e.path()).ok()).collect()).unwrap_or_default();
            if s.lines().count() >= n || t0.elapsed().as_secs() >= 20 { return s; }
            std::thread::sleep(Duration::from_millis(100));
        }
    }
    fn wait_for(evs: &Evs, t: &str, secs: u64) {
        let t0 = std::time::Instant::now();
        while count(evs, t) == 0 {
            assert!(t0.elapsed().as_secs() < secs, "no {t} event: {:?}", evs.lock().unwrap());
            std::thread::sleep(Duration::from_millis(50));
        }
    }

    #[test]
    fn script_opens_breaks_continues_and_enforces_min_gap() {
        let (app, evs, mut args, dir) = setup("poe2bench-script1", 4);
        args.script = Some(r#"
            pub fn main() {
                let n = 0;
                for l in links() {
                    open(l);
                    n += 1;
                    if n == 2 { wait_user("พัก"); }
                }
                alarm("done");
            }"#.into());
        let h: tauri::AppHandle<MockRuntime> = app.handle().clone();
        let t0 = std::time::Instant::now();
        start_run(h.clone(), args).unwrap();
        wait_for(&evs, "break", 20);
        assert_eq!(count(&evs, "opened"), 2);
        std::thread::sleep(Duration::from_millis(1200));
        assert_eq!(count(&evs, "opened"), 2, "waits for Continue");
        cont(&h);
        wait_for(&evs, "finish", 20);
        // 4 opens with no sleep() in the script: guard forces >= 1 s between opens (3 gaps)
        assert!(t0.elapsed().as_secs_f64() >= 3.0, "rate guard: {:?}", t0.elapsed());
        let seen = read_when_lines(&dir.join("opened"), 4);
        let urls: Vec<&str> = seen.lines().collect();
        assert_eq!(urls.len(), 4);
        for i in 0..4 {
            let tag = format!("%3A{i}%7D");
            assert_eq!(urls.iter().filter(|u| u.ends_with(&tag)).count(), 1, "link {i} opened once: {urls:?}");
        }
        let lib = h.state::<Store>().lib.lock().unwrap().clone();
        assert!(lib.links.iter().all(|l| l.opens == 1), "marked in library");
        assert!(count(&evs, "alert") == 1);
        assert!(h.state::<RunState>().ctl.lock().unwrap().is_none());
    }

    #[test]
    fn script_cannot_reach_files_process_or_raw_urls() {
        let (app, _evs, args, _d) = setup("poe2bench-script2", 1);
        let h: tauri::AppHandle<MockRuntime> = app.handle().clone();
        for bad in [
            "pub fn main() { open_url(\"https://evil.example\"); }",
            "pub fn main() { std::fs::read_to_string(\"C:/secret\"); }",
            "pub fn main() { std::process::Command::new(\"cmd\"); }",
            "pub fn main() { let x = ; }",
        ] {
            let mut a = args.clone();
            a.script = Some(bad.into());
            let e = start_run(h.clone(), a).expect_err(bad);
            assert!(!e.is_empty(), "{bad}");
        }
        assert!(h.state::<RunState>().ctl.lock().unwrap().is_none(), "rejected scripts never take the run slot");
    }

    #[test]
    fn script_stop_interrupts_sleep_and_reports_resume() {
        let (app, evs, mut args, _d) = setup("poe2bench-script3", 3);
        args.script = Some("pub fn main() { let ls = links(); open(ls[0]); open(ls[1]); sleep(60.0); open(ls[2]); }".into());
        let h: tauri::AppHandle<MockRuntime> = app.handle().clone();
        start_run(h.clone(), args).unwrap();
        let t0 = std::time::Instant::now();
        while count(&evs, "opened") < 2 {
            assert!(t0.elapsed().as_secs() < 15);
            std::thread::sleep(Duration::from_millis(50));
        }
        stop(&h);
        wait_for(&evs, "stopped", 5);
        assert!(t0.elapsed().as_secs() < 10, "stop must not wait out the 60 s sleep");
        let ev = evs.lock().unwrap();
        let st = ev.iter().find(|e| e["type"] == "stopped").unwrap();
        assert_eq!((st["opened"].as_u64(), st["resume_from"].as_u64()), (Some(2), Some(3)));
    }

    #[test]
    fn script_runtime_error_is_reported() {
        let (app, evs, mut args, _d) = setup("poe2bench-script4", 1);
        args.script = Some("pub fn main() { let z = 0; let x = 1 / z; }".into());
        let h: tauri::AppHandle<MockRuntime> = app.handle().clone();
        start_run(h.clone(), args).unwrap();
        wait_for(&evs, "error", 10);
        wait_for(&evs, "stopped", 10);
        assert_eq!(count(&evs, "finish"), 0);
    }
}
