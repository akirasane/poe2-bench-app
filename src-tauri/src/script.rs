//! Rune strategy scripts (opt-in). A script replaces the built-in `Runner` loop and drives the
//! same effects through a small host API. Nothing but the functions below is reachable from a
//! script: no filesystem, network, process or raw URL launching.
//!
//! Scripts are plain synchronous Rune (`pub fn main()`): host calls block the script thread
//! (it is a dedicated thread, never a tokio worker). Stop aborts the script at the next host call.
use crate::run::{Ctl, RunEvent, emit, launch, mark_opened};
use poe2_core::{opener::BrowserProfile, plan::PlanLink, util::{Rng, SplitMix}};
use rune::{Any, Context, Diagnostics, Module, Source, Sources, Vm, runtime::{VmError, VmResult}, termcolor::Buffer};
use std::sync::{Arc, Mutex, atomic::{AtomicU32, AtomicUsize, Ordering}};
use std::time::Instant;
use tauri::{AppHandle, Runtime};

/// Minimum seconds between two `open()` calls, whatever the script asks for.
pub const MIN_OPEN_GAP: f64 = 1.0;
pub const STOPPED: &str = "stopped";

#[derive(Any, Clone)]
#[rune(item = ::poe2)]
pub struct Link {
    #[rune(get)]
    pub idx: i64,
    #[rune(get)]
    pub url: String,
    #[rune(get)]
    pub title: String,
    #[rune(get)]
    pub group: String,
}

pub struct Env<R: Runtime> {
    pub app: AppHandle<R>,
    pub ctl: Arc<Ctl>,
    pub items: Arc<Vec<PlanLink>>,
    pub ids: Arc<Vec<String>>,
    pub browser: Option<BrowserProfile>,
    pub seed: u64,
    /// 1-based: `links()` starts here so Stop → resume continues where it left off.
    pub start: usize,
}

impl<R: Runtime> Clone for Env<R> {
    fn clone(&self) -> Self {
        Env { app: self.app.clone(), ctl: self.ctl.clone(), items: self.items.clone(), ids: self.ids.clone(), browser: self.browser.clone(), seed: self.seed, start: self.start }
    }
}

/// Last opened position (1-based) and open counter, shared with the driver for Stop reporting.
#[derive(Default)]
pub struct Progress {
    pub opened: AtomicU32,
    pub pos: AtomicUsize,
}

fn stopped<T>() -> VmResult<T> {
    VmResult::Err(VmError::panic(STOPPED))
}

fn module<R: Runtime>(env: &Env<R>, prog: &Arc<Progress>) -> Result<Module, String> {
    let ce = |e: rune::ContextError| e.to_string();
    let mut m = Module::new();
    m.ty::<Link>().map_err(ce)?;

    let (items, start) = (env.items.clone(), env.start.max(1) - 1);
    m.function("links", move || -> Vec<Link> {
        items.iter().enumerate().skip(start).map(|(i, l)| Link { idx: i as i64, url: l.u.clone(), title: l.t.clone(), group: l.g.clone() }).collect()
    }).build().map_err(ce)?;

    let n = env.items.len() as i64;
    m.function("count", move || n).build().map_err(ce)?;

    let (e, p) = (env.clone(), prog.clone());
    let last: Mutex<Option<Instant>> = Mutex::new(None);
    m.function("open", move |l: Link| -> VmResult<()> {
        let wait = last.lock().unwrap().map(|t| (MIN_OPEN_GAP - t.elapsed().as_secs_f64()).max(0.0)).unwrap_or(0.0);
        if (wait > 0.0 && !e.ctl.sleep_blocking(wait)) || e.ctl.is_stopped() {
            return stopped();
        }
        *last.lock().unwrap() = Some(Instant::now());
        // The URL comes from the plan by index, never from the script: a script cannot launch arbitrary URLs.
        let Some(item) = (l.idx >= 0).then(|| e.items.get(l.idx as usize)).flatten() else {
            return VmResult::Err(VmError::panic("open: link ไม่ถูกต้อง"));
        };
        if let Err(err) = launch(&e.app, &e.browser, &item.u) {
            return VmResult::Err(VmError::panic(err));
        }
        mark_opened(&e.app, &e.ids, 0, &item.u);
        let opened = p.opened.fetch_add(1, Ordering::SeqCst) + 1;
        p.pos.store(l.idx as usize + 1, Ordering::SeqCst);
        emit(&e.app, RunEvent::Opened {
            title: item.t.clone(), url: item.u.clone(), group: item.g.clone(), pos: l.idx as usize + 1, total: e.items.len(),
            opened, batch_no: 0, batches: 0, in_batch: 0, batch_len: 0, since_break: 0,
        });
        VmResult::Ok(())
    }).build().map_err(ce)?;

    let e = env.clone();
    m.function("sleep", move |secs: f64| -> VmResult<()> {
        emit(&e.app, RunEvent::Wait { secs, kind: "delay" });
        if e.ctl.sleep_blocking(secs.clamp(0.0, 86_400.0)) { VmResult::Ok(()) } else { stopped() }
    }).build().map_err(ce)?;

    let rng = Mutex::new(SplitMix(env.seed));
    m.function("rand", move |lo: f64, hi: f64| lo + (hi - lo) * rng.lock().unwrap().unit()).build().map_err(ce)?;

    let (e, p) = (env.clone(), prog.clone());
    m.function("wait_user", move |msg: String| -> VmResult<()> {
        emit(&e.app, RunEvent::Log { msg });
        emit(&e.app, RunEvent::Break { opened: p.opened.load(Ordering::SeqCst) });
        if e.ctl.wait_continue_blocking() { VmResult::Ok(()) } else { stopped() }
    }).build().map_err(ce)?;

    let (e, p) = (env.clone(), prog.clone());
    m.function("alarm", move |msg: String| {
        emit(&e.app, RunEvent::Log { msg });
        emit(&e.app, RunEvent::Alert { at: p.opened.load(Ordering::SeqCst) });
    }).build().map_err(ce)?;

    let e = env.clone();
    m.function("log", move |msg: String| emit(&e.app, RunEvent::Log { msg })).build().map_err(ce)?;
    Ok(m)
}

/// Same names/signatures as the real module, for compile-only checks.
fn stub() -> Result<Module, String> {
    let ce = |e: rune::ContextError| e.to_string();
    let mut m = Module::new();
    m.ty::<Link>().map_err(ce)?;
    m.function("links", || -> Vec<Link> { vec![] }).build().map_err(ce)?;
    m.function("count", || 0i64).build().map_err(ce)?;
    m.function("open", |_l: Link| -> VmResult<()> { VmResult::Ok(()) }).build().map_err(ce)?;
    m.function("sleep", |_s: f64| -> VmResult<()> { VmResult::Ok(()) }).build().map_err(ce)?;
    m.function("rand", |lo: f64, _hi: f64| lo).build().map_err(ce)?;
    m.function("wait_user", |_m: String| -> VmResult<()> { VmResult::Ok(()) }).build().map_err(ce)?;
    m.function("alarm", |_m: String| {}).build().map_err(ce)?;
    m.function("log", |_m: String| {}).build().map_err(ce)?;
    Ok(m)
}

type Built = (Arc<rune::runtime::RuntimeContext>, Arc<rune::Unit>);

fn build(src: &str, m: Module) -> Result<Built, String> {
    if src.contains("async fn main") {
        return Err("main ต้องเป็น `pub fn main()` (ไม่ใช่ async) ฟังก์ชัน open/sleep/wait_user ใช้ได้เลยโดยไม่ต้อง .await".into());
    }
    let mut ctx = Context::with_default_modules().map_err(|e| e.to_string())?;
    ctx.install(m).map_err(|e| e.to_string())?;
    let mut sources = Sources::new();
    sources.insert(Source::memory(src).map_err(|e| e.to_string())?).map_err(|e| e.to_string())?;
    let mut diag = Diagnostics::new();
    let res = rune::prepare(&mut sources).with_context(&ctx).with_diagnostics(&mut diag).build();
    if diag.has_error() || res.is_err() {
        let mut buf = Buffer::no_color();
        let _ = diag.emit(&mut buf, &sources);
        let text = String::from_utf8_lossy(buf.as_slice()).into_owned();
        return Err(if text.trim().is_empty() { "สคริปต์ไม่ถูกต้อง".into() } else { text });
    }
    let unit = res.map_err(|e| e.to_string())?;
    Ok((Arc::new(ctx.runtime().map_err(|e| e.to_string())?), Arc::new(unit)))
}

/// Compile only (reject a bad script before a run starts). Returns readable diagnostics.
pub fn check(src: &str) -> Result<(), String> {
    build(src, stub()?).map(|_| ())
}

/// Run `pub fn main()` to the end. Blocks the calling (dedicated) thread.
pub fn run<R: Runtime>(src: &str, env: Env<R>, prog: Arc<Progress>) -> Result<(), String> {
    let (rt, unit) = build(src, module(&env, &prog)?)?;
    let mut vm = Vm::new(rt, unit);
    match vm.call(["main"], ()) {
        Ok(_) => Ok(()),
        Err(e) if e.to_string().contains(STOPPED) || env.ctl.is_stopped() => Err(STOPPED.into()),
        Err(e) => Err(e.to_string()),
    }
}

/// Starter scripts shown in the UI. Every one must compile (unit test below).
pub const TEMPLATES: &[(&str, &str)] = &[
    ("เทียบเท่า built-in", r#"// ดีเลย์ 10-15 วิ · พักชุดละ 20 tab (60 วิ) · พักเองทุก 100 tab
pub fn main() {
    let n = 0;
    for l in links() {
        open(l);
        n += 1;
        if n == count() { break; }
        if n % 100 == 0 {
            wait_user("พักเอง ครบ 100 tab กดทำต่อ");
        } else if n % 20 == 0 {
            sleep(60.0);
        } else {
            sleep(rand(10.0, 15.0));
        }
    }
    alarm("เสร็จแล้ว");
}
"#),
    ("ช้ากลางคืน", r#"// ช้าและเบา: 20-40 วิ ต่อ tab, พัก 5 นาทีทุก 10 tab
pub fn main() {
    let n = 0;
    for l in links() {
        open(l);
        n += 1;
        if n % 10 == 0 { sleep(300.0); } else { sleep(rand(20.0, 40.0)); }
    }
    alarm("เสร็จแล้ว");
}
"#),
    ("พักเมื่อเปลี่ยนกลุ่ม", r#"// พัก 90 วิ และเตือนทุกครั้งที่ขึ้นกลุ่มใหม่ (เรียงตามกลุ่มในแท็บ Runner)
pub fn main() {
    let last = "";
    for l in links() {
        if l.group != last {
            if last != "" { alarm(`ขึ้นกลุ่ม ${l.group}`); sleep(90.0); }
            last = l.group;
        }
        open(l);
        sleep(rand(8.0, 14.0));
    }
}
"#),
];

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn all_templates_compile() {
        for (name, src) in TEMPLATES {
            check(src).unwrap_or_else(|e| panic!("template {name}: {e}"));
        }
    }

    #[test]
    fn async_main_is_explained() {
        let e = check("pub async fn main() {}").unwrap_err();
        assert!(e.contains("ไม่ใช่ async"), "{e}");
    }

    #[test]
    fn errors_name_the_problem() {
        let e = check("pub fn main() { nope(); }").unwrap_err();
        assert!(e.contains("nope"), "{e}");
    }
}
