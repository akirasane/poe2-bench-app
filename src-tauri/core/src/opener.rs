//! Browser launch commands. Pure: builds `(exe, args)`; the caller spawns it WITHOUT a shell,
//! so the URL is always a single argument (no injection).
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Family {
    Chromium,
    Firefox,
    /// User-supplied exe + args template containing `{url}`.
    Custom,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct BrowserProfile {
    pub id: String,
    pub name: String,
    pub exe: String,
    pub family: Family,
    /// Chromium `--profile-directory` / Firefox `-P` value.
    #[serde(default)]
    pub profile: Option<String>,
    /// Custom only, e.g. `--new-tab {url}`.
    #[serde(default)]
    pub args_template: Option<String>,
}

/// Only http(s) URLs without whitespace/control characters may be launched.
pub fn check_url(url: &str) -> Result<(), String> {
    let ok = (url.starts_with("https://") || url.starts_with("http://"))
        && !url.chars().any(|c| c.is_control() || c.is_whitespace());
    if ok { Ok(()) } else { Err(format!("URL ไม่ปลอดภัย/ไม่ถูกต้อง: {url}")) }
}

pub fn build_args(p: &BrowserProfile, url: &str) -> Result<Vec<String>, String> {
    check_url(url)?;
    let mut a = Vec::new();
    match p.family {
        Family::Chromium => {
            if let Some(d) = p.profile.as_deref().filter(|d| !d.is_empty()) {
                a.push(format!("--profile-directory={d}"));
            }
            a.push(url.to_string());
        }
        Family::Firefox => {
            if let Some(d) = p.profile.as_deref().filter(|d| !d.is_empty()) {
                a.push("-P".into());
                a.push(d.to_string());
            }
            a.push("-new-tab".into());
            a.push(url.to_string());
        }
        Family::Custom => {
            let t = p.args_template.as_deref().unwrap_or("");
            if !t.split_whitespace().any(|x| x.contains("{url}")) {
                return Err("args template ต้องมี {url}".into());
            }
            a = t.split_whitespace().map(|x| x.replace("{url}", url)).collect();
        }
    }
    Ok(a)
}
