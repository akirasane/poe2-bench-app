//! Trade URL parsing and query codec. Behaviour mirrors `parseUrl`, `gunzipToken`,
//! `gzipToToken`, `getQuery`, `buildUrl`, `withLeague` in `workbench/wb.js`.
use crate::model::Kind;
use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD};
use flate2::{Compression, read::GzDecoder, write::GzEncoder};
use percent_encoding::{AsciiSet, NON_ALPHANUMERIC, percent_decode_str, utf8_percent_encode};
use regex::Regex;
use serde_json::{Value, json};
use std::io::{Read, Write};
use std::sync::LazyLock;

pub const BASE: &str = "https://www.pathofexile.com/trade2/search/";

/// Same unreserved set as JS `encodeURIComponent`.
const COMPONENT: &AsciiSet = &NON_ALPHANUMERIC
    .remove(b'-').remove(b'_').remove(b'.').remove(b'!').remove(b'~')
    .remove(b'*').remove(b'\'').remove(b'(').remove(b')');

static SEARCH_RE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?i)/trade2/search/(?:poe2/)?([^/?#]+)(?:/([^/?#]+))?(\?[^#]*)?").unwrap()
});
static HOST_RE: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(?i)pathofexile\.com").unwrap());
static POE2_RE: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(?i)/trade2/search/poe2/").unwrap());
static Q_RE: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"[?&]q=").unwrap());
static Q_VAL_RE: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"[?&]q=([^&#]*)").unwrap());

#[derive(Debug, Clone, PartialEq)]
pub struct Parsed {
    pub kind: Kind,
    pub league: String,
    /// Dedupe key. Always includes the league (never just the last path segment).
    pub key: String,
    /// `H4sI…` token; empty for q/other.
    pub token: String,
}

pub fn dec(s: &str) -> String {
    percent_decode_str(s).decode_utf8().map(|c| c.into_owned()).unwrap_or_else(|_| s.to_string())
}

pub fn enc(s: &str) -> String {
    utf8_percent_encode(s, COMPONENT).to_string()
}

/// `normU`: league with a space must be `%20`. Only touches pathofexile trade2 URLs.
pub fn normalize_url(u: &str) -> String {
    let u = u.trim();
    if HOST_RE.is_match(u) && u.to_lowercase().contains("/trade2/") {
        u.replace(' ', "%20")
    } else {
        u.to_string()
    }
}

/// Short-ID trade links (`/trade2/search/poe2/<league>/<id>` with a non-`H4sI` id) are not supported
/// by this app: they are rejected on import and purged from a loaded library.
pub fn is_short_id(u: &str) -> bool {
    let u = normalize_url(u);
    let Some(m) = SEARCH_RE.captures(&u) else { return false };
    if !HOST_RE.is_match(&u) || m.get(3).is_some_and(|s| Q_RE.is_match(s.as_str())) {
        return false;
    }
    POE2_RE.is_match(&u) && m.get(2).is_some_and(|id| !id.as_str().starts_with("H4sI"))
}

pub fn parse_url(u: &str) -> Parsed {
    let u = normalize_url(u);
    let other = Parsed { kind: Kind::Other, league: String::new(), key: u.to_lowercase(), token: String::new() };
    let Some(m) = SEARCH_RE.captures(&u) else { return other };
    if !HOST_RE.is_match(&u) {
        return other;
    }
    let league = dec(&m[1]).trim().to_string();
    if m.get(3).is_some_and(|s| Q_RE.is_match(s.as_str())) {
        return Parsed { kind: Kind::Q, league, key: format!("q:{}", u.to_lowercase()), token: String::new() };
    }
    if let (true, Some(id)) = (POE2_RE.is_match(&u), m.get(2)) {
        let id = id.as_str();
        if id.starts_with("H4sI") {
            let key = format!("gz:{}/{id}", league.to_lowercase());
            return Parsed { kind: Kind::Gz, league, key, token: id.to_string() };
        }
    }
    Parsed { league, ..other }
}

pub fn gunzip_token(token: &str) -> Result<Value, String> {
    let bytes = URL_SAFE_NO_PAD.decode(token.trim_end_matches('=')).map_err(|e| e.to_string())?;
    let mut text = String::new();
    GzDecoder::new(&bytes[..]).read_to_string(&mut text).map_err(|e| e.to_string())?;
    serde_json::from_str(&text).map_err(|e| e.to_string())
}

/// `query` object only, no wrapper, keys in given order (serde_json `preserve_order` not needed
/// for correctness; the site accepts any key order).
pub fn gzip_to_token(query: &Value) -> Result<String, String> {
    let mut enc = GzEncoder::new(Vec::new(), Compression::default());
    enc.write_all(query.to_string().as_bytes()).map_err(|e| e.to_string())?;
    Ok(URL_SAFE_NO_PAD.encode(enc.finish().map_err(|e| e.to_string())?))
}

fn wrap(o: Value) -> Value {
    if o.get("query").is_some() { o } else { json!({ "query": o }) }
}

/// Query object `{query:{..}, sort?}` for q and gz links.
pub fn get_query(url: &str) -> Result<Value, String> {
    let p = parse_url(url);
    match p.kind {
        Kind::Q => {
            let u = normalize_url(url);
            let m = Q_VAL_RE.captures(&u).ok_or("no q=")?;
            serde_json::from_str(&dec(&m[1])).map(wrap).map_err(|e| e.to_string())
        }
        Kind::Gz => gunzip_token(&p.token).map(wrap),
        _ => Err("decode ไม่ได้".into()),
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Format {
    Q,
    Gz,
}

pub fn build_url(league: &str, obj: &Value, fmt: Format) -> Result<String, String> {
    let lg = enc(league);
    match fmt {
        Format::Gz => {
            let q = obj.get("query").ok_or("no query")?;
            Ok(format!("{BASE}poe2/{lg}/{}", gzip_to_token(q)?))
        }
        Format::Q => {
            let mut o = obj.clone();
            if o.get("sort").is_none() {
                o["sort"] = json!({ "price": "asc" });
            }
            Ok(format!("{BASE}{lg}?q={}", enc(&o.to_string())))
        }
    }
}

/// Swap league path segment. Valid for q/gz links.
pub fn with_league(url: &str, new_league: &str) -> String {
    let lg = enc(new_league);
    SEARCH_RE.replace(&normalize_url(url), |c: &regex::Captures| {
        let whole = c.get(0).unwrap().as_str();
        let seg = c.get(1).unwrap();
        let start = seg.start() - c.get(0).unwrap().start();
        format!("{}{}{}", &whole[..start], lg, &whole[start + seg.as_str().len()..])
    })
    .into_owned()
}
