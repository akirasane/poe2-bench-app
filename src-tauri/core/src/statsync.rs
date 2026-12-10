//! Keeping the cached trade stat list (`stats.json`) honest: diff two lists, decide when a re-check is due.
use serde::{Deserialize, Serialize};
use std::collections::HashMap;

/// A stat whose id is unchanged but whose text is different.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct Changed {
    pub id: String,
    pub old: String,
    pub new: String,
}

/// What a refresh changed. `changed` is accumulated across refreshes until the user acknowledges it.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Diff {
    /// Unix ms of the refresh that produced this.
    pub at: u64,
    pub added: usize,
    pub removed: Vec<String>,
    pub changed: Vec<Changed>,
}

impl Diff {
    pub fn is_empty(&self) -> bool {
        self.added == 0 && self.removed.is_empty() && self.changed.is_empty()
    }

    /// Keep earlier `changed` entries that still apply (id still exists, text still differs from what it was)
    /// so a second refresh with no news does not erase the warning. Newer entries win per id.
    pub fn merge_previous(&mut self, prev: &Diff, current: &[(String, String)]) {
        let now: HashMap<&str, &str> = current.iter().map(|(i, t)| (i.as_str(), t.as_str())).collect();
        for c in &prev.changed {
            if self.changed.iter().any(|x| x.id == c.id) {
                continue;
            }
            if let Some(&t) = now.get(c.id.as_str()) {
                if t != c.old {
                    self.changed.push(Changed { id: c.id.clone(), old: c.old.clone(), new: t.to_string() });
                }
            }
        }
    }
}

/// `(id, text)` pairs of the old and new list.
pub fn diff(old: &[(String, String)], new: &[(String, String)], at: u64) -> Diff {
    let o: HashMap<&str, &str> = old.iter().map(|(i, t)| (i.as_str(), t.as_str())).collect();
    let n: HashMap<&str, &str> = new.iter().map(|(i, t)| (i.as_str(), t.as_str())).collect();
    let mut d = Diff { at, ..Diff::default() };
    for (id, text) in new {
        match o.get(id.as_str()) {
            None => d.added += 1,
            Some(&t) if t != text => d.changed.push(Changed { id: id.clone(), old: t.to_string(), new: text.clone() }),
            _ => {}
        }
    }
    for (id, _) in old {
        if !n.contains_key(id.as_str()) {
            d.removed.push(id.clone());
        }
    }
    d
}

pub const MIN_RETRY_MS: u64 = 10 * 60 * 1000;

/// Is an automatic re-check due? `fetched_at` = 0 means never fetched. Never due within `MIN_RETRY_MS` of `last_attempt`.
pub fn due(auto: bool, days: u32, fetched_at: u64, last_attempt: u64, now: u64) -> bool {
    if !auto || now < last_attempt.saturating_add(MIN_RETRY_MS) {
        return false;
    }
    fetched_at == 0 || now >= fetched_at.saturating_add(u64::from(days.clamp(1, 90)) * 86_400_000)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn l(v: &[(&str, &str)]) -> Vec<(String, String)> {
        v.iter().map(|(a, b)| (a.to_string(), b.to_string())).collect()
    }

    #[test]
    fn diff_counts_added_removed_changed() {
        let d = diff(&l(&[("a", "A"), ("b", "B"), ("c", "C")]), &l(&[("a", "A"), ("b", "B2"), ("d", "D")]), 5);
        assert_eq!((d.added, d.at), (1, 5));
        assert_eq!(d.removed, ["c"]);
        assert_eq!(d.changed, [Changed { id: "b".into(), old: "B".into(), new: "B2".into() }]);
        assert!(diff(&l(&[("a", "A")]), &l(&[("a", "A")]), 0).is_empty());
    }

    #[test]
    fn merge_keeps_unacknowledged_changes_until_they_stop_applying() {
        let prev = Diff { changed: vec![Changed { id: "b".into(), old: "B".into(), new: "B2".into() }, Changed { id: "x".into(), old: "X".into(), new: "X2".into() }], ..Diff::default() };
        let mut d = Diff::default(); // second refresh found nothing new
        d.merge_previous(&prev, &l(&[("b", "B2")])); // x is gone from the list, b still differs from its old text
        assert_eq!(d.changed.len(), 1);
        assert_eq!(d.changed[0].id, "b");
        let mut back = Diff::default(); // the game reverted b to its old text: warning no longer applies
        back.merge_previous(&prev, &l(&[("b", "B")]));
        assert!(back.changed.is_empty());
    }

    #[test]
    fn due_rules() {
        let day = 86_400_000;
        assert!(due(true, 7, 0, 0, 1_000_000_000), "never fetched");
        assert!(!due(true, 7, 100 * day, 0, 105 * day), "5 days old, limit 7");
        assert!(due(true, 7, 100 * day, 0, 108 * day));
        assert!(!due(false, 7, 0, 0, 108 * day), "auto off");
        assert!(!due(true, 7, 0, 108 * day, 108 * day + 60_000), "tried a minute ago");
        assert!(due(true, 0, 100 * day, 0, 101 * day + 1), "days 0 is clamped to 1");
    }
}
