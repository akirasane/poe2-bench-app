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
