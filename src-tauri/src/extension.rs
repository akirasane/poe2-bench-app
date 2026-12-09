//! In-app helper for installing the browser-bridge extension. Browsers do not allow silent installs,
//! so this prepares the files in the app data dir and opens the browser's extensions page; the user
//! finishes with "Load unpacked" (steps are shown in the UI).
use std::{fs, io, path::{Path, PathBuf}};
use tauri::{AppHandle, Manager, path::BaseDirectory};
use tauri_plugin_opener::OpenerExt;

/// Page where the user loads an unpacked extension, by detected browser id.
pub fn extensions_url(id: &str) -> Option<&'static str> {
    Some(match id {
        "chrome" => "chrome://extensions",
        "edge" => "edge://extensions",
        "opera" | "operagx" => "opera://extensions",
        "brave" => "brave://extensions",
        "vivaldi" => "vivaldi://extensions",
        "firefox" => "about:debugging#/runtime/this-firefox",
        _ => return None,
    })
}

/// Recursive copy (files only matter here; the extension folder is flat).
fn copy_dir(from: &Path, to: &Path) -> io::Result<()> {
    fs::create_dir_all(to)?;
    for e in fs::read_dir(from)? {
        let e = e?;
        let dst = to.join(e.file_name());
        if e.file_type()?.is_dir() {
            copy_dir(&e.path(), &dst)?;
        } else {
            fs::copy(e.path(), dst)?;
        }
    }
    Ok(())
}

fn source_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let bundled = app.path().resolve("extension", BaseDirectory::Resource).map_err(|e| e.to_string())?;
    if bundled.join("manifest.json").is_file() {
        return Ok(bundled);
    }
    // `tauri dev` runs from the source tree.
    let dev = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../extension");
    if dev.join("manifest.json").is_file() {
        return Ok(dev);
    }
    Err("ไม่พบไฟล์ extension ในแอป".into())
}

fn target_dir(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(app.path().app_data_dir().map_err(|e| e.to_string())?.join("extension"))
}

/// Copies the bundled extension to `<app data>/extension` (replacing an older copy) and returns that path.
#[tauri::command]
pub fn extension_prepare(app: AppHandle) -> Result<String, String> {
    let (src, dst) = (source_dir(&app)?, target_dir(&app)?);
    if dst.exists() {
        fs::remove_dir_all(&dst).map_err(|e| e.to_string())?;
    }
    copy_dir(&src, &dst).map_err(|e| e.to_string())?;
    Ok(dst.to_string_lossy().into_owned())
}

/// Opens the extensions page of a detected browser (looked up by id, never an exe from the UI).
#[tauri::command]
pub fn extension_open_page(browser_id: String) -> Result<(), String> {
    let url = extensions_url(&browser_id).ok_or("เบราว์เซอร์นี้ยังไม่รองรับการติดตั้งแบบนำทาง")?;
    let b = crate::run::detect_browsers().into_iter().find(|b| b.id == browser_id).ok_or("ไม่พบเบราว์เซอร์นี้ในเครื่อง")?;
    let mut cmd = std::process::Command::new(&b.exe);
    if b.id == "firefox" {
        cmd.arg("-new-tab");
    }
    cmd.arg(url).spawn().map(|_| ()).map_err(|e| format!("{}: {e}", b.exe))
}

/// Shows the prepared folder in Explorer (selects manifest.json).
#[tauri::command]
pub fn extension_reveal(app: AppHandle) -> Result<(), String> {
    let m = target_dir(&app)?.join("manifest.json");
    if !m.is_file() {
        return Err("ยังไม่ได้เตรียมไฟล์ extension".into());
    }
    app.opener().reveal_item_in_dir(m).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn urls_known_and_unknown() {
        assert_eq!(extensions_url("chrome"), Some("chrome://extensions"));
        assert_eq!(extensions_url("operagx"), extensions_url("opera"));
        assert!(extensions_url("firefox").unwrap().starts_with("about:debugging"));
        assert_eq!(extensions_url("rm -rf"), None);
    }

    #[test]
    fn bundled_source_has_manifest_and_copy_works() {
        let src = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../extension");
        assert!(src.join("manifest.json").is_file());
        let dst = std::env::temp_dir().join(format!("poe2-ext-{}", std::process::id()));
        copy_dir(&src, &dst).unwrap();
        assert!(dst.join("manifest.json").is_file() && dst.join("background.js").is_file());
        let _ = fs::remove_dir_all(dst);
    }
}
