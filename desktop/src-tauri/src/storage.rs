//! How much room the app takes, and giving it back.

use std::path::{Path, PathBuf};
use std::sync::mpsc::channel;
use std::time::Duration;

use serde::Serialize;
use tauri::{AppHandle, Manager};
use walkdir::WalkDir;

use crate::error::{Error, Result};
use crate::library::{read_cover, Library};

/// Folders of the web view that it fills again by itself
const CACHES: [&str; 5] = [
    "Cache",
    "Code Cache",
    "GPUCache",
    "DawnWebGPUCache",
    "DawnGraphiteCache",
];

#[derive(Debug, Serialize)]
pub struct Storage {
    pub downloads: u64,
    pub cache: u64,
}

fn size(folder: &Path) -> u64 {
    let files = WalkDir::new(folder).into_iter().flatten();
    files
        .filter_map(|file| file.metadata().ok())
        .filter(|file| file.is_file())
        .map(|file| file.len())
        .sum()
}

/// Covers found online for files that have none
pub fn covers(app: &AppHandle) -> Result<PathBuf> {
    Ok(app.path().app_local_data_dir()?.join("covers"))
}

/// A name for a file's cover that stays the same for as long as the file does
pub fn cover_name(path: &Path) -> String {
    let hash = path
        .to_string_lossy()
        .bytes()
        .fold(0xcbf2_9ce4_8422_2325u64, |hash, byte| {
            (hash ^ u64::from(byte)).wrapping_mul(0x0100_0000_01b3)
        });
    format!("{hash:016x}")
}

/// Marks the cover that Windows is showing
const SHOWN: &str = "now-";

/// The cover of a file, as a file of its own. Windows can't look inside a song.
pub fn shown_cover(app: &AppHandle, path: &Path) -> Option<PathBuf> {
    let folder = covers(app).ok()?;
    let found = folder.join(cover_name(path));
    if found.is_file() {
        return Some(found);
    }
    let place = folder.join(format!("{SHOWN}{}.jpg", cover_name(path)));
    if !place.is_file() {
        let (picture, _) = read_cover(path)?;
        std::fs::create_dir_all(&folder).ok()?;
        // Only the latest is needed.
        for old in std::fs::read_dir(&folder).ok()?.flatten() {
            if old.file_name().to_string_lossy().starts_with(SHOWN) {
                let _ = std::fs::remove_file(old.path());
            }
        }
        std::fs::write(&place, picture).ok()?;
    }
    Some(place)
}

pub fn used(app: &AppHandle) -> Result<Storage> {
    let web = app.path().app_local_data_dir()?.join("EBWebView").join("Default");
    let cache = CACHES.iter().map(|name| size(&web.join(name))).sum::<u64>() + size(&covers(app)?);
    let downloads = app.state::<Library>().download_files()?;
    Ok(Storage {
        downloads: downloads
            .iter()
            .filter_map(|path| path.metadata().ok())
            .map(|file| file.len())
            .sum(),
        cache,
    })
}

pub fn clear(app: &AppHandle) -> Result<()> {
    app.state::<Library>().forget_found()?;
    let covers = covers(app)?;
    if covers.exists() {
        std::fs::remove_dir_all(covers)?;
    }
    #[cfg(windows)]
    clear_web(app)?;
    Ok(())
}

/// Empties the web view's cache, and leaves what the interface keeps, such as recent searches.
#[cfg(windows)]
fn clear_web(app: &AppHandle) -> Result<()> {
    use webview2_com::ClearBrowsingDataCompletedHandler;
    use webview2_com::Microsoft::Web::WebView2::Win32::{
        ICoreWebView2Profile2, ICoreWebView2_13, COREWEBVIEW2_BROWSING_DATA_KINDS_DISK_CACHE,
    };
    use windows::core::Interface;

    let window = app
        .get_webview_window("main")
        .ok_or_else(|| Error::Other("The window is closed.".into()))?;
    let (sender, done) = channel();
    window.with_webview(move |webview| {
        let handler = ClearBrowsingDataCompletedHandler::create(Box::new(move |result| {
            let _ = sender.send(result.is_ok());
            Ok(())
        }));
        // SAFETY: Tauri runs this on the interface thread, where WebView2 must be used.
        let asked = unsafe {
            webview.controller().CoreWebView2().and_then(|core| {
                let profile = core
                    .cast::<ICoreWebView2_13>()?
                    .Profile()?
                    .cast::<ICoreWebView2Profile2>()?;
                profile.ClearBrowsingData(COREWEBVIEW2_BROWSING_DATA_KINDS_DISK_CACHE, &handler)
            })
        };
        if let Err(error) = asked {
            eprintln!("The cache was not cleared: {error}");
        }
    })?;
    match done.recv_timeout(Duration::from_secs(20)) {
        Ok(true) => Ok(()),
        _ => Err(Error::Other("The cache could not be cleared just now.".into())),
    }
}
