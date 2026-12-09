use serde::{Deserialize, Serialize};

/// Link kinds: gz = `H4sI…` token,
/// q = `?q=` JSON, other = not a trade2 search URL.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Kind {
    Gz,
    Q,
    Other,
}

/// One library entry. Field names match `poe2wb.v1` so old JSON exports import unchanged.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Link {
    pub id: String,
    pub url: String,
    pub title: String,
    pub group: String,
    pub cat: String,
    pub tags: Vec<String>,
    pub prio: u8,
    pub on: bool,
    pub notes: String,
    pub price: String,
    pub last: u64,
    pub opens: u64,
    pub added: u64,
}

impl Default for Link {
    fn default() -> Self {
        Link {
            id: String::new(),
            url: String::new(),
            title: String::new(),
            group: String::new(),
            cat: String::new(),
            tags: Vec::new(),
            prio: 2,
            on: true,
            notes: String::new(),
            price: String::new(),
            last: 0,
            opens: 0,
            added: 0,
        }
    }
}
