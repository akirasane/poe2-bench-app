//! Golden tests against a real list of trade URLs. The list is private and not in the repo:
//! put it at `samples/links.txt` (or set `POE2_SAMPLE`). Without it these tests are skipped.
use poe2_core::{codec::*, import::parse_text, model::Kind};
use std::collections::HashSet;

const SAMPLE: &str = "../../samples/links.txt";

fn sample_path() -> String {
    std::env::var("POE2_SAMPLE").unwrap_or_else(|_| SAMPLE.to_string())
}
fn have_sample() -> bool {
    std::path::Path::new(&sample_path()).exists()
}
fn sample() -> String {
    std::fs::read_to_string(sample_path()).expect("sample file")
}

#[test]
fn imports_all_868_and_classifies() {
    if !have_sample() {
        return;
    }
    let txt = sample();
    let list = parse_text(&txt);
    assert_eq!(list.len(), 868);
    assert!(list.iter().any(|l| !l.group.is_empty()), "headings become groups");
    let mut keys = HashSet::new();
    for l in &list {
        let p = parse_url(&l.url);
        assert_eq!(p.kind, Kind::Q, "{}", l.url);
        assert!(!p.league.is_empty());
        keys.insert(p.key);
    }
    println!("unique keys: {} of {}", keys.len(), list.len());
}

#[test]
fn every_query_decodes_and_roundtrips_via_gz() {
    if !have_sample() {
        return;
    }
    let txt = sample();
    for l in parse_text(&txt) {
        let q = get_query(&l.url).unwrap_or_else(|e| panic!("{e}: {}", l.url));
        let league = parse_url(&l.url).league;
        let gz = build_url(&league, &q, Format::Gz).unwrap();
        assert_eq!(parse_url(&gz).kind, Kind::Gz);
        let back = get_query(&gz).unwrap();
        assert_eq!(back["query"], q["query"], "{}", l.url);
    }
}

#[test]
fn league_with_space_and_swap() {
    let u = "https://www.pathofexile.com/trade2/search/Forbidden Rites?q=%7B%7D";
    assert_eq!(parse_url(u).league, "Forbidden Rites");
    assert_eq!(normalize_url(u), "https://www.pathofexile.com/trade2/search/Forbidden%20Rites?q=%7B%7D");
    assert_eq!(parse_url(u).key, parse_url(&normalize_url(u)).key);
    assert_eq!(
        with_league(u, "Standard"),
        "https://www.pathofexile.com/trade2/search/Standard?q=%7B%7D"
    );
}

#[test]
fn gz_keys_include_league_and_short_ids_are_rejected() {
    let a = parse_url("https://www.pathofexile.com/trade2/search/poe2/Standard/H4sIAAAA");
    let b = parse_url("https://www.pathofexile.com/trade2/search/poe2/Hardcore/H4sIAAAA");
    assert_eq!(a.kind, Kind::Gz);
    assert_ne!(a.key, b.key);
    assert_eq!(parse_url("https://example.com/x").kind, Kind::Other);
    assert!(is_short_id("https://www.pathofexile.com/trade2/search/poe2/Standard/AbCdEfGhIj"));
    assert!(!is_short_id("https://www.pathofexile.com/trade2/search/poe2/Standard/H4sIAAAA"));
    assert!(!is_short_id("https://www.pathofexile.com/trade2/search/Standard?q=%7B%7D"));
    assert!(!is_short_id("https://example.com/x"));
}

#[test]
fn short_ids_not_imported_and_purged_on_load() {
    use poe2_core::{import::Imported, library::Library};
    let short = "https://www.pathofexile.com/trade2/search/poe2/Standard/AbCdEfGhIj";
    let mut lib = Library::default();
    let r = lib.add_links(&[Imported { url: short.into(), group: String::new(), link: None }]);
    assert_eq!((r.added, r.dup, lib.links.len()), (0, 0, 0));
    let dir = std::env::temp_dir().join(format!("poe2-short-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    let path = dir.join("library.json");
    std::fs::write(&path, serde_json::json!({"links":[
        {"id":"a","url":short},
        {"id":"b","url":"https://www.pathofexile.com/trade2/search/Standard?q=%7B%7D"}]}).to_string()).unwrap();
    let lib = Library::load(&path).unwrap();
    assert_eq!(lib.links.len(), 1);
    assert_eq!(lib.links[0].id, "b");
    let _ = std::fs::remove_dir_all(dir);
}

#[test]
fn library_dedupes_and_persists() {
    if !have_sample() {
        return;
    }
    use poe2_core::library::Library;
    let list = parse_text(&sample());
    let mut lib = Library::default();
    let r = lib.add_links(&list);
    assert_eq!(r.added + r.dup, 868);
    assert_eq!(lib.links.len(), r.added);
    assert_eq!(lib.add_links(&list).added, 0, "re-import adds nothing");
    let dir = std::env::temp_dir().join("poe2core-test");
    std::fs::create_dir_all(&dir).unwrap();
    let f = dir.join("lib.json");
    lib.save(&f).unwrap();
    assert_eq!(Library::load(&f).unwrap().links, lib.links);
    assert!(Library::load(&dir.join("missing.json")).unwrap().links.is_empty());
    std::fs::write(&f, b"{bad").unwrap();
    assert!(Library::load(&f).is_err());
}

#[test]
fn plan_build_stats_and_json_contract() {
    if !have_sample() {
        return;
    }
    use poe2_core::{library::Library, plan::*, util::SplitMix};
    let mut lib = Library::default();
    lib.add_links(&parse_text(&sample()));
    let o = PlanOpts { order: Order::Random, max: 100, skip_hours: 0.0, now_ms: 1_000_000_000, groups: vec![] };
    let a = build_plan(&lib.links, &o, &mut SplitMix(7));
    let b = build_plan(&lib.links, &o, &mut SplitMix(7));
    assert_eq!(a.len(), 100);
    assert_eq!(a, b, "same seed, same shuffle");
    let st = plan_stats(936, &PlanSettings::default());
    assert_eq!((st.batches, st.manual), (47, 9));
    let plan = to_plan("t", PlanSettings::default(), &a);
    let j = serde_json::to_value(&plan).unwrap();
    assert_eq!(j["v"], 1);
    assert_eq!(j["kind"], "poe2-plan");
    assert!(j["links"][0]["u"].is_string() && j["links"][0]["g"].is_string());
    assert_eq!(j["settings"]["bs"], 20);
}

#[test]
fn skip_recent_and_runlog_import_once() {
    if !have_sample() {
        return;
    }
    use poe2_core::{library::Library, plan::*, util::SplitMix};
    let mut lib = Library::default();
    lib.add_links(&parse_text(&sample()));
    let url = lib.links[0].url.clone();
    let log = RunLog { v: 1, kind: "poe2-runlog".into(), run_id: "r1".into(),
        opens: vec![RunOpen { u: url, t: 1_000_000_000 }, RunOpen { u: "https://www.pathofexile.com/trade2/search/X?q=%7B%7D".into(), t: 1 }] };
    let day = |_| "2026-12-09".to_string();
    assert_eq!(lib.import_runlog(&log, day).unwrap().hit, 1);
    assert!(lib.import_runlog(&log, day).is_err(), "same runId twice rejected");
    assert_eq!((lib.links[0].opens, lib.links[0].last), (1, 1_000_000_000));
    assert_eq!(lib.meta.days["2026-12-09"], 1);
    let o = PlanOpts { order: Order::Library, max: 0, skip_hours: 1.0, now_ms: 1_000_000_000 + 60_000, groups: vec![] };
    let p = build_plan(&lib.links, &o, &mut SplitMix(1));
    assert_eq!(p.len(), lib.links.len() - 1, "recently opened link skipped");
}

#[test]
fn old_localstorage_json_imports() {
    use poe2_core::library::Library;
    // Shape written by wb.js `save()` (extra fields kind/league/key/token must be tolerated).
    let old = r#"{"links":[{"id":"labc","url":"https://www.pathofexile.com/trade2/search/Standard?q=%7B%7D","title":"T","group":"G","cat":"wand","tags":["a"],"prio":1,"on":false,"notes":"n","price":"5 ex","last":123,"opens":4,"added":9,"kind":"q","league":"Standard","key":"q:x","token":""}],"meta":{"dup":3,"days":{"2026-12-01":5},"runs":["r0"]}}"#;
    let lib: Library = serde_json::from_str(old).unwrap();
    assert_eq!((lib.links[0].prio, lib.links[0].on, lib.links[0].opens), (1, false, 4));
    assert_eq!((lib.meta.dup, lib.meta.days["2026-12-01"], lib.meta.runs.len()), (3, 5, 1));
}

#[test]
fn import_detects_opener_json_and_text() {
    use poe2_core::{import::parse_any, library::Library};
    let html = r#"<script>let links = ["https:\/\/www.pathofexile.com\/trade2\/search\/poe2\/Standard\/AbCdEfGhIj", 'https://www.pathofexile.com/trade2/search/Standard?q=%7B%7D'];</script>"#;
    let l = parse_any(html, "729bddfa-open-runes-of-aldur_16_1_1_1_13__8.html");
    assert_eq!(l.len(), 2);
    assert_eq!(l[0].group, "open runes of aldur");
    assert!(l[0].url.contains("/trade2/search/poe2/Standard/AbCdEfGhIj"));
    let j = r#"{"links":[{"url":"https://www.pathofexile.com/trade2/search/Standard?q=%7B%7D","title":"T","opens":7,"last":5}, "https://www.pathofexile.com/trade2/search/Hardcore?q=%7B%7D"]}"#;
    let mut lib = Library::default();
    let r = lib.add_links(&parse_any(j, "x.json"));
    assert_eq!(r.added, 2);
    assert_eq!((lib.links[0].title.as_str(), lib.links[0].opens), ("T", 7), "JSON keeps fields");
    let mut e = lib.links[0].clone();
    e.title = "New".into();
    assert!(lib.update(e));
    assert_eq!(lib.delete(&[lib.links[1].id.clone()]), 1);
    assert_eq!(lib.links.len(), 1);
}

#[test]
fn bulk_auto_name_clear_export() {
    if !have_sample() {
        return;
    }
    use poe2_core::library::{Bulk, Library};
    let mut lib = Library::default();
    lib.add_links(&parse_text(&sample()));
    let ids: Vec<String> = lib.links.iter().take(3).map(|l| l.id.clone()).collect();
    assert_eq!(lib.bulk(&ids, &Bulk::Group("  G1 ".into())), 3);
    assert_eq!(lib.links[0].group, "G1");
    lib.bulk(&ids, &Bulk::Tag("#x".into()));
    lib.bulk(&ids, &Bulk::Tag("x".into()));
    assert_eq!(lib.links[0].tags, vec!["x"], "tag added once, # stripped");
    lib.bulk(&ids, &Bulk::Prio(9));
    assert_eq!(lib.links[0].prio, 3, "prio clamped");
    lib.bulk(&ids, &Bulk::On(false));
    assert!(!lib.links[1].on);
    assert_eq!(lib.auto_name(&ids), 3);
    assert!(lib.links[0].title.contains(" stat"), "{}", lib.links[0].title);
    let j: serde_json::Value = serde_json::from_str(&lib.export_json()).unwrap();
    assert_eq!(j["v"], 1);
    assert_eq!(j["links"].as_array().unwrap().len(), lib.links.len());
    let n = lib.links.len();
    assert_eq!(lib.clear(), n);
    assert!(lib.links.is_empty());
    let b: Bulk = serde_json::from_str(r#"{"op":"prio","value":2}"#).unwrap();
    assert_eq!(b, Bulk::Prio(2));
}

mod runner_tests {
    use poe2_core::{opener::*, plan::{PlanLink, PlanSettings}, runner::*, util::SplitMix};

    fn items(n: usize) -> Vec<PlanLink> {
        (0..n).map(|i| PlanLink { u: format!("https://x/{i}"), t: format!("t{i}"), g: "g".into() }).collect()
    }
    fn s(bs: u32, ps: f64, brk: u32, shuffle: u32) -> PlanSettings {
        PlanSettings { delay: 10.0, rand: 0.0, bs, ps, brk, alert: 0.0, shuffle }
    }
    /// Drive to the end like the async driver would; returns (urls opened in order, directives).
    fn drive(mut r: Runner, max: usize) -> (Vec<String>, Vec<Next>) {
        let mut rng = SplitMix(1);
        let (mut urls, mut nexts) = (vec![], vec![]);
        for _ in 0..max {
            let st = r.step(&mut rng);
            if let Some(o) = &st.opened { urls.push(o.link.u.clone()); }
            nexts.push(st.next);
            match st.next {
                Next::Finish => break,
                Next::Break => r.resume(),
                _ => {}
            }
        }
        (urls, nexts)
    }

    #[test]
    fn batches_pause_break_and_finish() {
        let (urls, n) = drive(Runner::new(items(45), s(20, 60.0, 30, 0), 0, 1).unwrap(), 1000);
        assert_eq!(urls.len(), 45);
        assert_eq!(urls[0], "https://x/0");
        assert_eq!(urls[44], "https://x/44");
        // 20th and 40th open -> batch pause; 30th -> manual break; last -> finish
        assert_eq!(n[19], Next::BatchPause(60.0));
        assert_eq!(n[39], Next::BatchPause(60.0));
        assert_eq!(n[29], Next::Break);
        assert_eq!(n[44], Next::Finish);
        assert_eq!(n.iter().filter(|x| **x == Next::BatchPause(60.0)).count(), 2, "none after the last batch");
        assert_eq!(n[0], Next::Wait(10.0));
    }

    #[test]
    fn default_936_links() {
        let (urls, n) = drive(Runner::new(items(936), PlanSettings::default(), 0, 1).unwrap(), 5000);
        assert_eq!(urls.len(), 936);
        assert_eq!(n.iter().filter(|x| **x == Next::Break).count(), 9);
        assert_eq!(n.iter().filter(|x| matches!(x, Next::BatchPause(_))).count(), 37, "46 batch gaps minus 9 that coincide with a manual break");
    }

    #[test]
    fn random_delay_is_bounded_and_deterministic() {
        let mut st = PlanSettings::default();
        st.rand = 5.0;
        let mut r = Runner::new(items(50), st, 0, 1).unwrap();
        let mut rng = SplitMix(9);
        for _ in 0..10 {
            if let Next::Wait(w) = r.step(&mut rng).next { assert!((10.0..=15.0).contains(&w), "{w}"); }
        }
    }

    #[test]
    fn target_loops_and_start_from() {
        let (urls, n) = drive(Runner::new(items(5), s(20, 0.0, 1000, 0), 12, 3).unwrap(), 100);
        assert_eq!(urls.len(), 12);
        assert_eq!(urls[0], "https://x/2", "starts at #3");
        assert_eq!(urls[3], "https://x/0", "wraps after the pass");
        assert!(n.contains(&Next::Restart));
        assert_eq!(*n.last().unwrap(), Next::Finish);
    }

    #[test]
    fn shuffle_stays_in_groups_and_never_repeats() {
        let (urls, _) = drive(Runner::new(items(30), s(100, 0.0, 1000, 10), 0, 1).unwrap(), 100);
        assert_eq!(urls.len(), 30);
        for g in 0..3 {
            let mut grp: Vec<usize> = urls[g * 10..g * 10 + 10].iter().map(|u| u.rsplit('/').next().unwrap().parse().unwrap()).collect();
            assert!(grp.iter().all(|i| i / 10 == g), "group {g} mixed");
            grp.sort();
            assert_eq!(grp, (g * 10..g * 10 + 10).collect::<Vec<_>>());
        }
        assert_ne!(urls[..10], (0..10).map(|i| format!("https://x/{i}")).collect::<Vec<_>>()[..], "actually shuffled");
    }

    #[test]
    fn shuffle_mid_group_start_does_not_reopen_earlier() {
        let (urls, _) = drive(Runner::new(items(20), s(100, 0.0, 1000, 10), 0, 6).unwrap(), 100);
        assert_eq!(urls.len(), 15);
        assert!(urls[..5].iter().all(|u| { let i: usize = u.rsplit('/').next().unwrap().parse().unwrap(); (5..10).contains(&i) }));
    }

    #[test]
    fn validation_and_alert_and_schedule() {
        assert!(Runner::new(items(3), PlanSettings::default(), 0, 4).is_err());
        assert!(Runner::new(items(3), PlanSettings::default(), 0, 0).is_err());
        let mut bad = PlanSettings::default();
        bad.delay = 0.5;
        assert!(Runner::new(items(3), bad, 0, 1).is_err());
        let mut st = PlanSettings::default();
        st.alert = 2.0;
        let mut r = Runner::new(items(5), st, 0, 1).unwrap();
        let mut rng = SplitMix(1);
        let flags: Vec<bool> = (0..4).map(|_| r.step(&mut rng).alert).collect();
        assert_eq!(flags, vec![false, true, false, false]);
        assert_eq!(seconds_until(10, 0, 9, 59, 0), 60);
        assert_eq!(seconds_until(10, 0, 10, 0, 0), 0);
        assert_eq!(seconds_until(10, 0, 10, 0, 1), 86_399);
    }

    #[test]
    fn browser_args_are_safe() {
        let c = BrowserProfile { id: "c".into(), name: "C".into(), exe: "chrome.exe".into(), family: Family::Chromium, profile: Some("Profile 1".into()), args_template: None };
        let u = "https://www.pathofexile.com/trade2/search/Standard?q=%7B%7D&x=1";
        assert_eq!(build_args(&c, u).unwrap(), vec!["--profile-directory=Profile 1", u]);
        let f = BrowserProfile { family: Family::Firefox, profile: None, ..c.clone() };
        assert_eq!(build_args(&f, u).unwrap(), vec!["-new-tab", u]);
        for bad in ["javascript:alert(1)", "file:///c:/x", "https://a b", "https://a\n--evil", "ftp://x"] {
            assert!(build_args(&c, bad).is_err(), "{bad}");
        }
        let cu = BrowserProfile { family: Family::Custom, args_template: Some("--new-tab {url}".into()), ..c.clone() };
        assert_eq!(build_args(&cu, u).unwrap(), vec!["--new-tab", u]);
        let no = BrowserProfile { args_template: Some("--new-tab".into()), ..cu };
        assert!(build_args(&no, u).is_err());
    }
}

#[test]
fn league_convert_and_range_delete() {
    if !have_sample() {
        return;
    }
    use poe2_core::library::{Library, parse_index_spec};
    let mut lib = Library::default();
    lib.add_links(&parse_text(&sample()));
    let n = lib.links.len();
    // gz appended after the q links
    let q0 = lib.links[0].url.clone();
    let gz = build_url("Standard", &get_query(&q0).unwrap(), Format::Gz).unwrap();
    lib.add_links(&[poe2_core::import::Imported { url: gz.clone(), group: "gz".into(), link: None }]);
    assert_eq!(lib.links.len(), n + 1);
    let ids: Vec<String> = lib.links.iter().skip(n - 2).map(|l| l.id.clone()).collect(); // last two q, gz
    // convert gz -> q
    let (ok, fail) = lib.convert_gz_to_q(&ids);
    assert_eq!((ok, fail), (1, 0));
    assert_eq!(parse_url(&lib.links[n].url).kind, Kind::Q);
    assert_eq!(get_query(&lib.links[n].url).unwrap()["query"], get_query(&q0).unwrap()["query"]);
    // replace league
    let r = lib.change_league(&ids, &["Hardcore".into()], false).unwrap();
    assert_eq!(r.kept, 0);
    assert!(r.changed >= 1);
    assert_eq!(parse_url(&lib.links[n].url).league, "Hardcore");
    // expand adds copies once, never duplicates
    let before = lib.links.len();
    let r = lib.change_league(&ids, &["Hardcore".into(), "Forbidden Rites".into()], true).unwrap();
    assert!(r.added >= 1);
    assert_eq!(lib.links.len(), before + r.added);
    assert!(lib.links.iter().any(|l| parse_url(&l.url).league == "Forbidden Rites"));
    let again = lib.change_league(&ids, &["Hardcore".into(), "Forbidden Rites".into()], true).unwrap();
    assert_eq!(again.added, 0, "idempotent");
    assert!(lib.change_league(&ids, &[" ".into()], false).is_err());
    // ranges
    assert_eq!(parse_index_spec("1,5,10-12", 20).unwrap(), vec![0, 4, 9, 10, 11]);
    assert_eq!(parse_index_spec("3-3, 3", 20).unwrap(), vec![2]);
    for bad in ["", "0", "5-3", "21", "a", "1-x"] {
        assert!(parse_index_spec(bad, 20).is_err(), "{bad}");
    }
    let total = lib.links.len();
    assert_eq!(lib.delete_by_spec("1-3,5").unwrap(), 4);
    assert_eq!(lib.links.len(), total - 4);
    assert!(lib.delete_by_spec("99999").is_err());
    assert_eq!(lib.links.len(), total - 4, "bad spec deletes nothing");
}

#[test]
fn bulkedit_ops_preview_apply_undo() {
    if !have_sample() {
        return;
    }
    use poe2_core::{bulkedit::*, library::Library};
    let mut lib = Library::default();
    lib.add_links(&parse_text(&sample()));
    let ids: Vec<String> = lib.links.iter().take(50).map(|l| l.id.clone()).collect();

    // nothing set -> nothing changes
    let none = lib.bulk_plan(&ids, &Ops::default());
    assert!(none.iter().all(|i| i.changes.is_empty() && i.new_url == lib.links.iter().find(|l| l.id == i.id).unwrap().url));

    // status + drop disabled + format gz
    let o = Ops { status: "online".into(), drop_off: true, fmt: "gz".into(), ..Ops::default() };
    let plan = lib.bulk_plan(&ids, &o);
    let s = summarize(&plan);
    assert_eq!(s.scope, 50);
    assert!(s.will_change >= 40, "{s:?}");
    let first = plan.iter().find(|i| !i.changes.is_empty()).unwrap();
    assert_eq!(parse_url(&first.new_url).kind, Kind::Gz);
    let q = get_query(&first.new_url).unwrap();
    assert_eq!(q["query"]["status"]["option"], "online");
    let has_disabled = q["query"]["stats"].as_array().into_iter().flatten()
        .flat_map(|g| g["filters"].as_array().into_iter().flatten()).any(|f| f["disabled"] == true);
    assert!(!has_disabled, "disabled stats removed");

    // apply, then undo restores exactly
    let before: Vec<String> = lib.links.iter().map(|l| l.url.clone()).collect();
    let undo = lib.bulk_apply(&plan);
    assert_eq!(undo.len(), s.will_change);
    assert_ne!(lib.links[0].url, before[0]);
    assert_eq!(lib.bulk_undo(&undo), undo.len());
    assert_eq!(lib.links.iter().map(|l| l.url.clone()).collect::<Vec<_>>(), before);
}

#[test]
fn bulkedit_scale_rules() {
    use poe2_core::bulkedit::*;
    use serde_json::json;
    let mut obj = json!({"query":{"stats":[{"filters":[
        {"id":"a","value":{"min":10}},{"id":"b","value":{"min":2.5}},{"id":"c","value":{"max":5}}]}],
        "filters":{"equipment_filters":{"filters":{"dps":{"min":300},"ar":{"max":9}}}}}});
    let mut ch = vec![];
    apply_ops(&mut obj, &Ops { scale: 90.0, scale_stats: true, scale_eq: true, ..Ops::default() }, &mut ch);
    assert_eq!(obj["query"]["stats"][0]["filters"][0]["value"]["min"], 9);
    assert_eq!(obj["query"]["stats"][0]["filters"][1]["value"]["min"], 2.25);
    assert_eq!(obj["query"]["filters"]["equipment_filters"]["filters"]["dps"]["min"], 270);
    assert!(obj["query"]["stats"][0]["filters"][2]["value"].get("min").is_none(), "max untouched");
    assert_eq!(ch, vec!["ปรับ min 3 ค่า (90%)"]);
    // integers floor: 7 * 90% = 6.3 -> 6
    let mut o2 = json!({"query":{"stats":[{"filters":[{"value":{"min":7}}]}]}});
    apply_ops(&mut o2, &Ops { scale: 90.0, scale_stats: true, ..Ops::default() }, &mut vec![]);
    assert_eq!(o2["query"]["stats"][0]["filters"][0]["value"]["min"], 6);
}

#[test]
fn bulkedit_other_skipped() {
    use poe2_core::{bulkedit::*, import::Imported, library::Library};
    let mut lib = Library::default();
    lib.add_links(&[
        Imported { url: "https://www.pathofexile.com/trade2/search/Standard?q=%7B%22query%22%3A%7B%7D%7D".into(), group: String::new(), link: None },
        Imported { url: "https://example.com/x".into(), group: String::new(), link: None },
    ]);
    let ids: Vec<String> = lib.links.iter().map(|l| l.id.clone()).collect();
    let p = lib.bulk_plan(&ids, &Ops { league: "Hardcore".into(), ..Ops::default() });
    assert!(p[0].new_url.contains("Hardcore") && p[1].skip.contains("ไม่ใช่"));
    assert_eq!(lib.bulk_apply(&p).len(), 1);
}

mod builder_tests {
    use super::*;
    use poe2_core::builder::*;
    use serde_json::{Value, json};

    /// Remove things that do not change meaning: `disabled:false`, and key order is ignored by Value eq.
    fn norm(v: &mut Value) {
        match v {
            Value::Object(m) => {
                if m.get("disabled") == Some(&json!(false)) { m.remove("disabled"); }
                if m.get("value") == Some(&json!({})) { m.remove("value"); }
                for x in m.values_mut() { norm(x); }
            }
            Value::Array(a) => a.iter_mut().for_each(norm),
            _ => {}
        }
    }

    #[test]
    fn all_868_samples_roundtrip_losslessly() {
        if !have_sample() {
            return;
        }
        let list = parse_text(&sample());
        let (mut bad, mut weight_groups) = (vec![], 0);
        for l in &list {
            let orig = get_query(&l.url).unwrap();
            let st = from_url(&l.url).unwrap();
            weight_groups += st.groups.iter().filter(|g| g.kind == "weight").count();
            let (mut a, mut b) = (orig["query"].clone(), to_query(&st)["query"].clone());
            // the form always writes a stats array; the site omits an empty one
            if a.get("stats").is_none() { b.as_object_mut().unwrap().remove("stats"); }
            norm(&mut a);
            norm(&mut b);
            if a != b { bad.push((l.url.chars().take(60).collect::<String>(), a.to_string(), b.to_string())); }
        }
        if let Some((u, a, b)) = bad.first() { eprintln!("first mismatch {u}\n orig {a}\n new  {b}"); }
        assert!(bad.is_empty(), "{} of {} samples changed on round trip (weight groups seen: {weight_groups})", bad.len(), list.len());
        assert!(weight_groups > 0, "sample has weight groups, Builder must keep them");
    }

    #[test]
    fn state_defaults_and_build_formats() {
        let mut s = State::default();
        s.league = "Forbidden Rites".into();
        s.category = "armour.helmet".into();
        s.groups[0].filters.push(Filt { id: "explicit.stat_1".into(), min: Some(39.0), ..Filt::default() });
        let b = build(&s, false).unwrap();
        assert!(b.url.starts_with("https://www.pathofexile.com/trade2/search/Forbidden%20Rites?q="));
        assert_eq!(b.query["query"]["stats"][0]["filters"][0]["value"]["min"], 39, "integers stay integers");
        assert_eq!(from_url(&b.url).unwrap().groups[0].filters[0].min, Some(39.0));
        let g = build(&s, true).unwrap();
        assert!(g.url.contains("/poe2/Forbidden%20Rites/H4sI"));
        assert_eq!(get_query(&g.url).unwrap()["query"]["filters"]["type_filters"]["filters"]["category"]["option"], "armour.helmet");
        s.fmt = "poe2".into();
        assert!(build(&s, false).unwrap().url.contains("/trade2/search/poe2/Forbidden%20Rites?q="));
        assert!(from_url("https://www.pathofexile.com/trade2/search/poe2/Standard/AbCdEfGhIj").is_err());
    }

    #[test]
    fn weight_group_and_unknown_parts_are_kept() {
        let q = json!({"query":{"status":{"option":"online"},"name":"Doom","stats":[
            {"type":"weight","value":{"min":5},"filters":[{"id":"a","value":{"weight":2}},{"id":"b","value":{"weight":1.5},"disabled":true}]},
            {"type":"count","value":{"min":2},"filters":[{"id":"c","value":{"min":1,"max":9}}]},
            {"type":"not","filters":[{"id":"d"}]}],
            "filters":{"type_filters":{"filters":{"category":{"option":"weapon.weird"}}},"trade_filters":{"filters":{"collapse":{"option":"true"}}}},
            "unknown_key":{"x":1}},"sort":{"price":"desc"}});
        let s = from_query(&q, "Standard");
        assert_eq!(s.groups[0].kind, "weight");
        assert_eq!(s.groups[0].min, Some(5.0));
        assert_eq!(s.groups[0].filters[1].weight, Some(1.5));
        assert_eq!((s.category.as_str(), s.custom_category.as_str()), ("__custom", "weapon.weird"));
        assert!(s.extra.contains_key("trade_filters") && s.extra_query.contains_key("unknown_key"));
        let mut back = to_query(&s);
        assert_eq!(back["query"], q["query"]);
        assert_eq!(back["sort"]["price"], "desc");
        // editing a weight survives
        let mut s2 = s.clone();
        s2.groups[0].filters[0].weight = Some(3.0);
        back = to_query(&s2);
        assert_eq!(back["query"]["stats"][0]["filters"][0]["value"]["weight"], 3);
    }
}
