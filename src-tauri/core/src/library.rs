//! Library: in-memory link list with dedupe on import and atomic JSON persistence.
use crate::{codec::{is_short_id, parse_url}, import::Imported, model::{Kind, Link}, plan::RunLog, price::{self, Delta, Price}};
use serde::{Deserialize, Serialize};
use std::{collections::{BTreeMap, HashMap, HashSet}, fs, io, path::Path, time::{SystemTime, UNIX_EPOCH}};

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct Library {
    pub links: Vec<Link>,
    pub meta: Meta,
}

/// Same shape as `DB.meta` in wb.js: duplicate counter, opens per day, imported run IDs.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct Meta {
    pub dup: u64,
    pub days: BTreeMap<String, u64>,
    pub runs: Vec<String>,
}

#[derive(Debug, PartialEq, Eq)]
pub struct AddResult {
    pub added: usize,
    pub dup: usize,
}

/// Result of saving prices read from a just-opened tab (sent to the UI as the "last tab" card).
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct PriceReport {
    pub id: String,
    pub title: String,
    pub group: String,
    pub url: String,
    /// First (up to 3) listing prices as read from the page.
    pub prices: Vec<Price>,
    /// Saved price text before this update.
    pub previous: String,
    /// Whether the link's price was overwritten (false when the page had no priced listing).
    pub saved: bool,
    pub delta: Option<Delta>,
    pub at: u64,
    /// Result of the price watch for this round (None when the extension sent no listing ids).
    pub watch: Option<crate::watch::Outcome>,
    /// Divine value of each price in `prices` (None: currency unknown to the rates, or no rates yet).
    pub divine: Vec<Option<f64>>,
    /// Same length as `prices`: the currency trades too little for a trustworthy rate.
    pub low: Vec<bool>,
    /// `delta` compares prices of different currencies through the rates.
    pub converted: bool,
    /// Why the change happened, when the currency's own rate moved since the previous round.
    pub split: Option<crate::rates::Split>,
}

#[derive(Debug, PartialEq, Eq)]
pub struct RunLogResult {
    pub hit: usize,
    pub miss: usize,
}

fn now_ms() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0)
}

impl Library {
    /// Adds links, skipping any whose dedupe key (league + id, or full q-URL) already exists.
    pub fn add_links(&mut self, list: &[Imported]) -> AddResult {
        let mut seen: HashSet<String> = self.links.iter().map(|l| parse_url(&l.url).key).collect();
        let (mut added, mut dup) = (0, 0);
        let t = now_ms();
        for (i, x) in list.iter().enumerate() {
            if is_short_id(&x.url) {
                continue;
            }
            let p = parse_url(&x.url);
            if !seen.insert(p.key) {
                dup += 1;
                continue;
            }
            let base = x.link.clone().unwrap_or_else(|| Link { group: x.group.clone(), ..Link::default() });
            self.links.push(Link {
                id: format!("l{t:x}{:x}", self.links.len() + i),
                url: crate::codec::normalize_url(&x.url),
                added: if base.added > 0 { base.added } else { t },
                ..base
            });
            added += 1;
        }
        self.meta.dup += dup as u64;
        AddResult { added, dup }
    }

    /// Port of `markChecked`: bump last/opens and the per-day counter.
    pub fn mark_checked(&mut self, idx: usize, ts: u64, day: &str) {
        let l = &mut self.links[idx];
        l.last = l.last.max(ts);
        l.opens += 1;
        *self.meta.days.entry(day.to_string()).or_insert(0) += 1;
    }

    /// Port of `importRunLog`. `day_of` maps a ms timestamp to a local-day key (caller owns timezone).
    /// A `runId` already imported is rejected so a log never double-counts.
    pub fn import_runlog(&mut self, log: &RunLog, day_of: impl Fn(u64) -> String) -> Result<RunLogResult, String> {
        if log.v != 1 || log.kind != "poe2-runlog" {
            return Err("not a poe2-runlog v1".into());
        }
        if !log.run_id.is_empty() && self.meta.runs.contains(&log.run_id) {
            return Err("บันทึกรอบนี้ถูกนำเข้าไปแล้ว".into());
        }
        let map: HashMap<String, usize> =
            self.links.iter().enumerate().map(|(i, l)| (parse_url(&l.url).key, i)).collect();
        let (mut hit, mut miss) = (0, 0);
        for o in &log.opens {
            match map.get(&parse_url(&o.u).key) {
                Some(&i) => {
                    let ts = if o.t > 0 { o.t } else { now_ms() };
                    self.mark_checked(i, ts, &day_of(ts));
                    hit += 1;
                }
                None => miss += 1,
            }
        }
        if !log.run_id.is_empty() {
            self.meta.runs.push(log.run_id.clone());
            let n = self.meta.runs.len();
            if n > 200 {
                self.meta.runs.drain(..n - 200);
            }
        }
        Ok(RunLogResult { hit, miss })
    }

    /// Overwrite the price of the link behind `url` with the first 3 listing prices and compare the
    /// first one with what was saved. `None` when no link matches (e.g. the tab was not from the library).
    pub fn apply_prices(&mut self, url: &str, prices: &[Price]) -> Option<PriceReport> {
        self.apply_prices_with(url, prices, None)
    }

    /// As `apply_prices`; with rates, a change across currencies is compared through Divine and each price gets its Divine value.
    pub fn apply_prices_with(&mut self, url: &str, prices: &[Price], rates: Option<&crate::rates::Rates>) -> Option<PriceReport> {
        let key = parse_url(url).key;
        let l = self.links.iter_mut().find(|l| parse_url(&l.url).key == key)?;
        let prices: Vec<Price> = prices.iter().take(3).cloned().collect();
        let previous = l.price.clone();
        let (delta, converted) = match (prices.first(), rates) {
            (Some(f), Some(r)) => { let (d, c) = price::compare_with(&previous, f, r); (Some(d), c) }
            (Some(f), None) => (Some(price::compare(&previous, f)), false),
            _ => (None, false),
        };
        let divine = prices.iter().map(|p| rates.and_then(|r| r.to_divine(p.amount, &p.currency))).collect();
        let low = prices.iter().map(|p| rates.is_some_and(|r| r.is_low(&p.currency))).collect();
        let saved = !prices.is_empty();
        if saved {
            l.price = price::format_prices(&prices);
        }
        Some(PriceReport {
            id: l.id.clone(),
            title: l.title.clone(),
            group: l.group.clone(),
            url: l.url.clone(),
            prices,
            previous,
            saved,
            delta,
            at: now_ms(),
            watch: None,
            divine,
            low,
            converted,
            split: None,
        })
    }

    /// Replace a link by id (edit from the UI). Returns false if the id is unknown.
    pub fn update(&mut self, l: Link) -> bool {
        match self.links.iter_mut().find(|x| x.id == l.id) {
            Some(x) => {
                *x = Link { url: crate::codec::normalize_url(&l.url), ..l };
                true
            }
            None => false,
        }
    }

    pub fn delete(&mut self, ids: &[String]) -> usize {
        let n = self.links.len();
        self.links.retain(|l| !ids.contains(&l.id));
        n - self.links.len()
    }

    pub fn count_kind(&self, k: Kind) -> usize {
        self.links.iter().filter(|l| parse_url(&l.url).kind == k).count()
    }

    /// Write to `<path>.tmp` then rename, so a crash never leaves a half-written library.
    pub fn save(&self, path: &Path) -> io::Result<()> {
        let tmp = path.with_extension("tmp");
        fs::write(&tmp, serde_json::to_vec_pretty(self).map_err(io::Error::other)?)?;
        fs::rename(tmp, path)
    }

    /// Missing file = empty library. A corrupt file is an error (never silently overwritten).
    pub fn load(path: &Path) -> io::Result<Library> {
        match fs::read(path) {
            Ok(b) => {
                let mut lib: Library = serde_json::from_slice(&b).map_err(io::Error::other)?;
                lib.links.retain(|l| !is_short_id(&l.url));
                Ok(lib)
            }
            Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(Library::default()),
            Err(e) => Err(e),
        }
    }
}

/// Bulk edit applied to the selected links (Library bulk bar).
#[derive(Debug, Clone, PartialEq, Deserialize)]
#[serde(tag = "op", content = "value", rename_all = "lowercase")]
pub enum Bulk {
    Group(String),
    Tag(String),
    Prio(u8),
    On(bool),
}

/// `pretty` from wb.js: last dotted segment, underscores to spaces, capitalised.
fn pretty(s: &str) -> String {
    let t = s.rsplit('.').next().unwrap_or("").replace('_', " ");
    let mut c = t.chars();
    c.next().map(|f| f.to_uppercase().collect::<String>() + c.as_str()).unwrap_or_default()
}

impl Library {
    pub fn bulk(&mut self, ids: &[String], op: &Bulk) -> usize {
        let mut n = 0;
        for l in self.links.iter_mut().filter(|l| ids.contains(&l.id)) {
            match op {
                Bulk::Group(g) => l.group = g.trim().to_string(),
                Bulk::Tag(t) => {
                    let t = t.trim().trim_start_matches('#');
                    if !t.is_empty() && !l.tags.iter().any(|x| x == t) {
                        l.tags.push(t.to_string());
                    }
                }
                Bulk::Prio(p) => l.prio = (*p).clamp(1, 3),
                Bulk::On(b) => l.on = *b,
            }
            n += 1;
        }
        n
    }

    /// Port of `autoName`: for q/gz links fill empty `cat` and `title` from the decoded query.
    /// Returns how many links were decoded (not how many changed).
    pub fn auto_name(&mut self, ids: &[String]) -> usize {
        let mut done = 0;
        for l in self.links.iter_mut().filter(|l| ids.contains(&l.id)) {
            let Ok(q) = crate::codec::get_query(&l.url) else { continue };
            let cat = q.pointer("/query/filters/type_filters/filters/category/option").and_then(|v| v.as_str()).unwrap_or("");
            let stats: usize = q.pointer("/query/stats").and_then(|v| v.as_array()).map_or(0, |a| {
                a.iter().map(|g| g.get("filters").and_then(|f| f.as_array()).map_or(0, |f| f.len())).sum()
            });
            if l.cat.is_empty() && !cat.is_empty() {
                l.cat = cat.to_string();
            }
            if l.title.is_empty() {
                let name = if cat.is_empty() { "Item".to_string() } else { pretty(cat) };
                l.title = format!("{name} · {stats} stat{}", if stats == 1 { "" } else { "s" });
            }
            done += 1;
        }
        done
    }

    /// Rename group `from` to `to`; sub-groups (`from / x`) follow. Renaming onto an existing group merges.
    /// Returns how many links changed.
    pub fn rename_group(&mut self, from: &str, to: &str) -> usize {
        let (from, to) = (from.trim(), to.trim());
        if from.is_empty() || from == to {
            return 0;
        }
        let sub = format!("{from} / ");
        let mut n = 0;
        for l in &mut self.links {
            if l.group == from {
                l.group = to.to_string();
            } else if let Some(rest) = l.group.strip_prefix(&sub) {
                l.group = if to.is_empty() { rest.to_string() } else { format!("{to} / {rest}") };
            } else {
                continue;
            }
            n += 1;
        }
        n
    }

    pub fn clear(&mut self) -> usize {
        let n = self.links.len();
        self.links.clear();
        n
    }

    /// Every URL (disabled ones too) as text the importer reads back: links without a group first, then one
    /// heading line per group followed by its URLs, a blank line between blocks. Groups keep first-seen order.
    pub fn export_text(&self) -> String {
        let mut order: Vec<&str> = Vec::new();
        for l in &self.links {
            if !order.contains(&l.group.as_str()) {
                order.push(&l.group);
            }
        }
        order.sort_by_key(|g| !g.is_empty());
        let blocks: Vec<String> = order.iter().map(|g| {
            let mut lines: Vec<&str> = Vec::new();
            if !g.is_empty() {
                lines.push(g);
            }
            lines.extend(self.links.iter().filter(|l| l.group == *g).map(|l| l.url.as_str()));
            lines.join("\n")
        }).collect();
        if blocks.is_empty() { String::new() } else { blocks.join("\n\n") + "\n" }
    }

    /// Old "Copy JSON ทั้งหมด" format: `{v:1, links, meta}`.
    pub fn export_json(&self) -> String {
        serde_json::json!({ "v": 1, "links": self.links, "meta": self.meta }).to_string()
    }
}

#[derive(Debug, PartialEq, Eq)]
pub struct LeagueResult {
    pub changed: usize,
    pub added: usize,
    /// Selected links that cannot change league (non-trade).
    pub kept: usize,
}

/// "1,5,10-20" (1-based) -> zero-based indices, each < n. Errors on junk so nothing is deleted by typo.
pub fn parse_index_spec(spec: &str, n: usize) -> Result<Vec<usize>, String> {
    let mut out = Vec::new();
    for part in spec.split(',').map(str::trim).filter(|p| !p.is_empty()) {
        let (a, b) = match part.split_once('-') {
            Some((a, b)) => (a.trim(), b.trim()),
            None => (part, part),
        };
        let (a, b): (usize, usize) = (
            a.parse().map_err(|_| format!("ไม่ใช่ตัวเลข: {part}"))?,
            b.parse().map_err(|_| format!("ไม่ใช่ตัวเลข: {part}"))?,
        );
        if a < 1 || b < a || b > n {
            return Err(format!("เลขลำดับต้องอยู่ใน 1-{n}: {part}"));
        }
        out.extend(a - 1..b);
    }
    if out.is_empty() {
        return Err("ไม่ได้ระบุลำดับ".into());
    }
    out.sort_unstable();
    out.dedup();
    Ok(out)
}

impl Library {
    /// Delete by 1-based library positions ("1,5,10-20"). Returns how many were removed.
    pub fn delete_by_spec(&mut self, spec: &str) -> Result<usize, String> {
        let idx = parse_index_spec(spec, self.links.len())?;
        let ids: Vec<String> = idx.iter().map(|&i| self.links[i].id.clone()).collect();
        Ok(self.delete(&ids))
    }

    /// Port of Opener `doLeague`. q/gz links among `ids` get the first league; with `expand`
    /// every extra league adds a copy (metadata kept, last/opens reset). Duplicate keys are skipped.
    pub fn change_league(&mut self, ids: &[String], leagues: &[String], expand: bool) -> Result<LeagueResult, String> {
        let leagues: Vec<&str> = leagues.iter().map(|s| s.trim()).filter(|s| !s.is_empty()).collect();
        let Some(first) = leagues.first() else { return Err("กรอกชื่อเลกก่อน".into()) };
        let mut seen: HashSet<String> = self.links.iter().map(|l| parse_url(&l.url).key).collect();
        let (mut changed, mut kept, mut extra) = (0, 0, Vec::new());
        let t = now_ms();
        for l in self.links.iter_mut().filter(|l| ids.contains(&l.id)) {
            let kind = parse_url(&l.url).kind;
            if !matches!(kind, Kind::Q | Kind::Gz) {
                kept += 1;
                continue;
            }
            let old = parse_url(&l.url).key;
            let nu = crate::codec::with_league(&l.url, first);
            let nk = parse_url(&nu).key;
            if nk != old && !seen.contains(&nk) {
                seen.remove(&old);
                seen.insert(nk);
                l.url = nu;
                changed += 1;
            }
            if expand {
                for lg in &leagues[1..] {
                    let u = crate::codec::with_league(&l.url, lg);
                    if seen.insert(parse_url(&u).key) {
                        extra.push(Link { id: String::new(), url: u, last: 0, opens: 0, added: t, ..l.clone() });
                    }
                }
            }
        }
        let added = extra.len();
        for (i, mut l) in extra.into_iter().enumerate() {
            l.id = format!("l{t:x}x{:x}", self.links.len() + i);
            self.links.push(l);
        }
        Ok(LeagueResult { changed, added, kept })
    }

    /// Port of Opener `doConvert`: `H4sI…` links become long `?q=` URLs. Failures stay unchanged.
    /// Returns (converted, failed).
    pub fn convert_gz_to_q(&mut self, ids: &[String]) -> (usize, usize) {
        let (mut ok, mut fail) = (0, 0);
        for l in self.links.iter_mut().filter(|l| ids.contains(&l.id)) {
            let p = parse_url(&l.url);
            if p.kind != Kind::Gz {
                continue;
            }
            match crate::codec::get_query(&l.url).and_then(|q| crate::codec::build_url(&p.league, &q, crate::codec::Format::Q)) {
                Ok(u) => {
                    l.url = u;
                    ok += 1;
                }
                Err(_) => fail += 1,
            }
        }
        (ok, fail)
    }
}
