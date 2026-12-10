//! Small tests on made-up links. They need no private data and always run (CI included).
use poe2_core::{
    bulkedit::Ops,
    codec::*,
    import::{Imported, parse_text},
    library::Library,
    model::Kind,
};
use serde_json::json;

fn q_url(league: &str, n: u32) -> String {
    build_url(league, &json!({ "query": { "name": format!("item{n}"), "stats": [{ "type": "and", "filters": [{ "id": "x", "value": { "min": 10 } }] }] } }), Format::Q).unwrap()
}

#[test]
fn q_and_gz_roundtrip() {
    let obj = json!({ "query": { "name": "x", "type": "Test Base" } });
    let q = build_url("Standard", &obj, Format::Q).unwrap();
    let gz = build_url("Standard", &obj, Format::Gz).unwrap();
    assert_eq!(parse_url(&q).kind, Kind::Q);
    assert_eq!(parse_url(&gz).kind, Kind::Gz);
    assert_eq!(get_query(&q).unwrap()["query"], obj["query"]);
    assert_eq!(get_query(&gz).unwrap()["query"], obj["query"]);
}

#[test]
fn import_dedupes_by_league_and_skips_short_ids() {
    let text = format!(
        "Boots\n{}\n{}\n{}\nhttps://www.pathofexile.com/trade2/search/poe2/Standard/AbCdEfGhIj\n",
        q_url("Standard", 1), q_url("Standard", 1), q_url("Hardcore", 1)
    );
    let mut lib = Library::default();
    let r = lib.add_links(&parse_text(&text));
    assert_eq!((r.added, r.dup), (2, 1), "same query in another league is a different link");
    assert_eq!(lib.links.len(), 2, "short ID not added");
    assert!(lib.links.iter().all(|l| l.group == "Boots"));
}

#[test]
fn change_league_and_bulk_plan() {
    let mut lib = Library::default();
    lib.add_links(&[Imported { url: q_url("Standard", 2), group: String::new(), link: None }]);
    let ids: Vec<String> = lib.links.iter().map(|l| l.id.clone()).collect();
    let plan = lib.bulk_plan(&ids, &Ops { league: "Hardcore".into(), scale: 90.0, scale_stats: true, ..Ops::default() });
    assert!(plan[0].skip.is_empty());
    assert_eq!(lib.bulk_apply(&plan).len(), 1);
    let u = &lib.links[0].url;
    assert_eq!(parse_url(u).league, "Hardcore");
    assert_eq!(get_query(u).unwrap()["query"]["stats"][0]["filters"][0]["value"]["min"], 9);
}

#[test]
fn prices_overwrite_first_three_and_compare_with_previous() {
    use poe2_core::price::{Delta, Price};
    let url = q_url("Standard", 7);
    let mut lib = Library::default();
    lib.add_links(&[Imported { url: url.clone(), group: "Bows".into(), link: None }]);
    lib.links[0].price = "8 Exalted Orb".into();
    let ex = |a: f64| Price { amount: a, currency: "Exalted Orb".into() };

    let r = lib.apply_prices(&url, &[ex(6.0), ex(7.0), ex(9.0), ex(50.0)]).unwrap();
    assert!(r.saved);
    assert_eq!(r.prices.len(), 3, "only the first 3 are kept");
    assert_eq!(r.previous, "8 Exalted Orb");
    assert_eq!(r.delta, Some(Delta::Down { diff: 2.0, pct: 25.0 }));
    assert_eq!(lib.links[0].price, "6 Exalted Orb · 7 Exalted Orb · 9 Exalted Orb");

    // an empty read never wipes the saved price
    let r = lib.apply_prices(&url, &[]).unwrap();
    assert!(!r.saved && r.delta.is_none());
    assert_eq!(lib.links[0].price, "6 Exalted Orb · 7 Exalted Orb · 9 Exalted Orb");

    // a URL that is not in the library is ignored
    assert!(lib.apply_prices(&q_url("Standard", 99), &[ex(1.0)]).is_none());
}

#[test]
fn rename_group_moves_children_and_merges() {
    let mut lib = Library::default();
    let mk = |n: u32, g: &str| Imported { url: q_url("Standard", n), group: g.into(), link: None };
    lib.add_links(&[mk(1, "CoC / Helmet"), mk(2, "CoC"), mk(3, "CoCx"), mk(4, "Any")]);
    assert_eq!(lib.rename_group("CoC", "Crit"), 2);
    let gs: Vec<&str> = lib.links.iter().map(|l| l.group.as_str()).collect();
    assert_eq!(gs, ["Crit / Helmet", "Crit", "CoCx", "Any"], "prefix match needs the ' / ' boundary");
    assert_eq!(lib.rename_group("Crit", "Any"), 2, "merge into existing group");
    assert_eq!(lib.rename_group("Missing", "X"), 0);
}

#[test]
fn prices_compare_across_currencies_with_rates_and_keep_saved_currency() {
    use poe2_core::price::{Delta, Price};
    use poe2_core::rates::{Rate, Rates};
    let url = q_url("Standard", 8);
    let mut lib = Library::default();
    lib.add_links(&[Imported { url: url.clone(), group: "G".into(), link: None }]);
    lib.links[0].price = "8 Exalted Orb".into();
    let r = |id: &str, name: &str, pv: f64, volume: f64| Rate { id: id.into(), name: name.into(), pv, volume, ..Rate::default() };
    let rates = Rates { items: vec![r("divine", "Divine Orb", 1.0, 100.0), r("exalted", "Exalted Orb", 0.0025, 0.5)], ..Rates::default() };
    let now = [Price { amount: 0.016, currency: "Divine Orb".into() }, Price { amount: 6.0, currency: "Exalted Orb".into() }];

    let rep = lib.apply_prices_with(&url, &now, Some(&rates)).unwrap();
    assert!(rep.converted);
    assert_eq!(rep.delta, Some(Delta::Down { diff: 1.6, pct: 20.0 }));
    assert_eq!(rep.divine, vec![Some(0.016), Some(0.015)]);
    assert_eq!(rep.low, vec![false, true], "Exalted trades under 1 Divine here");
    assert_eq!(lib.links[0].price, "0.02 Divine Orb · 6 Exalted Orb", "saved text keeps the page's own currencies");

    // without rates the old behaviour stays
    lib.links[0].price = "8 Exalted Orb".into();
    let rep = lib.apply_prices(&url, &now).unwrap();
    assert_eq!(rep.delta, Some(Delta::CurrencyDiffers));
    assert!(!rep.converted);
}

#[test]
fn export_text_lists_every_url_grouped_and_imports_back() {
    let (a, b, c, d) = (q_url("Standard", 1), q_url("Standard", 2), q_url("Standard", 3), q_url("Standard", 4));
    let mut lib = Library::default();
    lib.add_links(&[
        Imported { url: a.clone(), group: "CoC / Helmet".into(), link: None },
        Imported { url: b.clone(), group: String::new(), link: None },
        Imported { url: c.clone(), group: "CoC / Helmet".into(), link: None },
        Imported { url: d.clone(), group: "Boots".into(), link: None },
    ]);
    lib.links[2].on = false;
    let t = lib.export_text();
    assert_eq!(t, format!("{b}\n\nCoC / Helmet\n{a}\n{c}\n\nBoots\n{d}\n"), "ungrouped first, disabled links included");
    let mut back = Library::default();
    back.add_links(&poe2_core::import::parse_any(&t, "x.txt"));
    assert_eq!(back.links.len(), 4);
    assert_eq!(back.links.iter().find(|l| l.url == c).unwrap().group, "CoC / Helmet");
    assert_eq!(Library::default().export_text(), "");
}

#[test]
fn plan_runs_only_selected_groups_and_their_children() {
    use poe2_core::plan::{Order, PlanOpts, UNGROUPED, build_plan, in_group};
    use poe2_core::util::SplitMix;
    assert!(in_group("Helmet / Minion / ES", "Helmet") && in_group("Helmet / Minion", "Helmet / Minion"));
    assert!(!in_group("Helmets / X", "Helmet") && !in_group("Helmet", "Helmet / Minion"), "boundary is the separator");
    let mut lib = Library::default();
    let groups = ["Helmet / Minion / ES", "Helmet / Any / ES", "Boots / Any / ES", ""];
    let items: Vec<Imported> = groups.iter().enumerate().map(|(i, g)| Imported { url: q_url("Standard", 100 + i as u32), group: (*g).into(), link: None }).collect();
    lib.add_links(&items);
    lib.links[1].on = false;
    let run = |sel: &[&str]| {
        let o = PlanOpts { order: Order::Library, max: 0, skip_hours: 0.0, now_ms: 0, groups: sel.iter().map(|s| s.to_string()).collect() };
        build_plan(&lib.links, &o, &mut SplitMix(1)).len()
    };
    assert_eq!(run(&[]), 3, "no selection = every enabled link");
    assert_eq!(run(&["Helmet"]), 1, "disabled links never run");
    assert_eq!(run(&["Helmet / Minion", "Boots"]), 2);
    assert_eq!(run(&[UNGROUPED]), 1);
    assert_eq!(run(&["Gone / Group"]), 0, "a selection that matches nothing runs nothing");
}
