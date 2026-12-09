//! Text import: URL list with heading lines as groups (`parseText` in wb.js).
use crate::{codec::normalize_url, model::Link};
use regex::Regex;
use std::sync::LazyLock;

static TRADE_RE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?i)https?://(?:www\.)?pathofexile\.com/trade2/.*$").unwrap());
static URL_RE: LazyLock<Regex> = LazyLock::new(|| Regex::new(r#"https?://[^\s"'<>]+"#).unwrap());

#[derive(Debug, Clone, PartialEq)]
pub struct Imported {
    pub url: String,
    pub group: String,
    /// Full record when importing a library JSON (keeps title/notes/prio/last/opens…).
    pub link: Option<Link>,
}

/// A non-empty line without a URL is a heading and becomes the group of the URLs after it.
pub fn parse_text(txt: &str) -> Vec<Imported> {
    let mut out = Vec::new();
    let mut head = String::new();
    for line in txt.lines() {
        let s = line.trim();
        if s.is_empty() {
            continue;
        }
        let url = TRADE_RE
            .find(s)
            .map(|m| normalize_url(m.as_str()))
            .or_else(|| URL_RE.find(s).map(|m| m.as_str().to_string()));
        match url {
            Some(url) => out.push(Imported { url, group: head.clone(), link: None }),
            None => head = s.chars().take(80).collect(),
        }
    }
    out
}

static OPENER_RE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?:var|let|const)\s+(?:L|links)\s*=\s*\[([\s\S]*?)\]\s*;").unwrap());
static STR_RE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r#""((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)'"#).unwrap());
static NAME_ID: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(?i)^[0-9a-f]{8}-").unwrap());
static NAME_EXT: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(?i)\.html?$").unwrap());
static NAME_TAIL: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"_+\d.*$").unwrap());
static NAME_SEP: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"[-_]+").unwrap());

/// Opener HTML: `var L = [...]` / `let links = [...]`. Group is derived from the file name.
pub fn parse_opener(txt: &str, name: &str) -> Option<Vec<Imported>> {
    let m = OPENER_RE.captures(txt)?;
    let g = NAME_ID.replace(name, "");
    let g = NAME_EXT.replace(&g, "");
    let g = NAME_TAIL.replace(&g, "");
    let g: String = NAME_SEP.replace_all(&g, " ").chars().take(40).collect();
    Some(
        STR_RE
            .captures_iter(&m[1])
            .filter_map(|c| c.get(1).or_else(|| c.get(2)).map(|x| x.as_str().replace("\\/", "/")))
            .filter(|u| !u.is_empty())
            .map(|url| Imported { url, group: g.clone(), link: None })
            .collect(),
    )
}

/// Library JSON (`{links:[..]}`, `{L:[..]}` or a bare array of strings/objects).
pub fn parse_json(txt: &str) -> Option<Vec<Imported>> {
    let v: serde_json::Value = serde_json::from_str(txt).ok()?;
    let arr = match &v {
        serde_json::Value::Array(a) => a,
        o => o.get("links").or_else(|| o.get("L"))?.as_array()?,
    };
    Some(
        arr.iter()
            .filter_map(|i| match i {
                serde_json::Value::String(u) => {
                    Some(Imported { url: u.clone(), group: String::new(), link: None })
                }
                o => {
                    let l: Link = serde_json::from_value(o.clone()).ok()?;
                    (!l.url.is_empty()).then(|| Imported { url: l.url.clone(), group: l.group.clone(), link: Some(l) })
                }
            })
            .collect(),
    )
}

/// Same detection order as wb.js `importText`: JSON, then Opener HTML, then plain text.
pub fn parse_any(txt: &str, name: &str) -> Vec<Imported> {
    let t = txt.trim();
    if t.starts_with('[') || t.starts_with('{') {
        if let Some(l) = parse_json(t) {
            return l;
        }
    }
    parse_opener(txt, name).unwrap_or_else(|| parse_text(txt))
}
