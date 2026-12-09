//! Runner state machine: a synchronous, timer-free port of Opener's `next()` loop.
//! The caller (async driver) performs the effects: open the URL, sleep, alarm, wait for user.
//! No clock inside, so tests run instantly and deterministically.
use crate::{plan::{PlanLink, PlanSettings}, util::{Rng, shuffle}};
use std::collections::VecDeque;

/// Info about the tab just opened, for the UI.
#[derive(Debug, Clone, PartialEq)]
pub struct Opened {
    pub link: PlanLink,
    /// 1-based position inside the current pass.
    pub pos: usize,
    pub total: usize,
    /// Tabs opened in this run (across loops).
    pub opened: u32,
    pub batch_no: usize,
    pub batches: usize,
    pub in_batch: usize,
    pub batch_len: usize,
    /// Since the last manual break.
    pub since_break: u32,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Next {
    /// Random-jittered delay before the next tab.
    Wait(f64),
    /// Pause between batches.
    BatchPause(f64),
    /// Manual break: alarm, wait for the user to continue (then call `resume`).
    Break,
    /// Pass finished and `target` not reached: list restarted, wait ~0.5 s.
    Restart,
    Finish,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Step {
    pub opened: Option<Opened>,
    /// `alert` threshold hit by this open.
    pub alert: bool,
    pub next: Next,
}

pub struct Runner {
    items: Vec<PlanLink>,
    s: PlanSettings,
    target: u32,
    idx: usize,
    opened: u32,
    loops: u32,
    since_break: u32,
    sq: VecDeque<usize>,
}

impl Runner {
    /// `start` is 1-based. `target` 0 = one pass. Same validation as Opener `doStart`.
    pub fn new(items: Vec<PlanLink>, s: PlanSettings, target: u32, start: u32) -> Result<Runner, String> {
        if start < 1 || start as usize > items.len() {
            return Err(format!("Tab 1-{}", items.len()));
        }
        if s.delay < 1.0 {
            return Err("ดีเลย์อย่างน้อย 1s".into());
        }
        if s.brk < 1 || s.bs < 1 {
            return Err("พักทุกกี่ tab / ขนาดชุด อย่างน้อย 1".into());
        }
        if s.ps < 0.0 || s.rand < 0.0 {
            return Err("ค่าติดลบไม่ได้".into());
        }
        Ok(Runner { items, s, target, idx: start as usize - 1, opened: 0, loops: 0, since_break: 0, sq: VecDeque::new() })
    }

    /// Items consumed in the current pass (== idx for non-shuffled runs).
    pub fn pos(&self) -> usize {
        self.idx - self.sq.len()
    }
    pub fn opened(&self) -> u32 {
        self.opened
    }
    pub fn loops(&self) -> u32 {
        self.loops
    }
    pub fn total(&self) -> usize {
        self.items.len()
    }
    /// 1-based index to resume from after a Stop.
    pub fn resume_from(&self) -> u32 {
        self.pos() as u32 + 1
    }

    /// Call after the user continues from a `Next::Break`.
    pub fn resume(&mut self) {
        self.since_break = 0;
    }

    /// Shuffle only within `shuffle`-sized groups; the group starts at the current index so a
    /// mid-group start never re-opens earlier links.
    fn next_idx(&mut self, rng: &mut impl Rng) -> usize {
        let g = self.s.shuffle as usize;
        if g == 0 {
            self.idx += 1;
            return self.idx - 1;
        }
        if self.sq.is_empty() {
            let end = ((self.idx / g + 1) * g).min(self.items.len());
            let mut a: Vec<usize> = (self.idx..end).collect();
            shuffle(&mut a, rng);
            self.sq = a.into();
            self.idx = end;
        }
        self.sq.pop_front().unwrap()
    }

    pub fn step(&mut self, rng: &mut impl Rng) -> Step {
        let n = self.items.len();
        let done = |next| Step { opened: None, alert: false, next };
        if self.target > 0 && self.opened >= self.target {
            return done(Next::Finish);
        }
        if self.idx >= n && self.sq.is_empty() {
            if self.target == 0 {
                return done(Next::Finish);
            }
            self.loops += 1;
            self.idx = 0;
            return done(Next::Restart);
        }
        let li = self.next_idx(rng);
        self.since_break += 1;
        self.opened += 1;
        let pos = self.pos();
        let bs = self.s.bs as usize;
        let batch_no = (pos - 1) / bs + 1;
        let o = Opened {
            link: self.items[li].clone(),
            pos,
            total: n,
            opened: self.opened,
            batch_no,
            batches: n.div_ceil(bs),
            in_batch: (pos - 1) % bs + 1,
            batch_len: bs.min(n - (batch_no - 1) * bs),
            since_break: self.since_break,
        };
        let last = pos >= n;
        let next = if self.target > 0 && self.opened >= self.target {
            Next::Finish
        } else if self.since_break >= self.s.brk {
            Next::Break
        } else if (pos % bs == 0 || last) && !last {
            Next::BatchPause(self.s.ps)
        } else if last && self.target == 0 {
            Next::Finish
        } else {
            Next::Wait(self.s.delay + if self.s.rand > 0.0 { (rng.unit() * self.s.rand * 100.0).round() / 100.0 } else { 0.0 })
        };
        Step { opened: Some(o), alert: self.s.alert > 0.0 && self.opened as f64 == self.s.alert, next }
    }
}

/// Seconds until the next HH:MM (today if not yet passed, else tomorrow). 0 = now.
pub fn seconds_until(hh: u32, mm: u32, now_h: u32, now_m: u32, now_s: u32) -> u32 {
    let target = hh * 3600 + mm * 60;
    let now = now_h * 3600 + now_m * 60 + now_s;
    if target >= now { target - now } else { 86_400 - now + target }
}
