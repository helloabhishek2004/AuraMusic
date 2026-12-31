//! A new installation starts as new, even where AuraMusic was before.
//!
//! The installer asks for it with a file. What was there is never deleted: it becomes a backup
//! in Documents, which the welcome pages offer, and the library itself is set aside.

use std::path::Path;
use std::time::Duration;

use tauri::AppHandle;

use crate::error::Result;
use crate::keeper;

/// The installer writes this name too, in `nsis/installer.nsh`.
const ASKED: &str = "start-fresh";
const LIBRARY: &str = "library.db";
const ASIDE: &str = "earlier";

/// Sets an old library aside if the installer asked. Call this before anything opens it.
pub fn begin(app: &AppHandle, data: &Path) -> Result<()> {
    if !data.join(ASKED).exists() {
        return Ok(());
    }
    if data.join(LIBRARY).exists() {
        if let Err(error) = keeper::save_earlier(app, &data.join(LIBRARY)) {
            eprintln!("No backup of the earlier library, which is still set aside: {error}");
        }
        set_aside(data)?;
    }
    // Home's rows and recent searches are in here. The browser may need a moment to let go.
    let web = data.join("EBWebView");
    for _ in 0..10 {
        if !web.exists() || std::fs::remove_dir_all(&web).is_ok() {
            break;
        }
        std::thread::sleep(Duration::from_millis(100));
    }
    // Last, so that a start that was cut short is tried again.
    Ok(std::fs::remove_file(data.join(ASKED))?)
}

fn set_aside(data: &Path) -> Result<()> {
    let place = (1..)
        .map(|number| data.join(ASIDE).join(number.to_string()))
        .find(|place| !place.exists())
        .expect("numbers don't run out");
    std::fs::create_dir_all(&place)?;
    // The library goes last: while it is there, the rest is not lost track of.
    for ending in ["-wal", "-shm", ""] {
        let name = format!("{LIBRARY}{ending}");
        if data.join(&name).exists() {
            std::fs::rename(data.join(&name), place.join(&name))?;
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::library::Library;

    #[test]
    fn an_old_library_is_kept_but_not_used() {
        let data = std::env::temp_dir().join(format!("aura-fresh-{}", std::process::id()));
        std::fs::create_dir_all(&data).unwrap();
        for value in [7, 8] {
            let library = Library::open(&data.join(LIBRARY)).unwrap();
            assert_eq!(library.setting::<i32>("mark").unwrap(), None);
            library.set_setting("mark", &value).unwrap();
            drop(library);
            set_aside(&data).unwrap();
        }
        for (place, value) in [("1", 7), ("2", 8)] {
            let old = Library::open(&data.join(ASIDE).join(place).join(LIBRARY)).unwrap();
            assert_eq!(old.setting::<i32>("mark").unwrap(), Some(value));
        }
        std::fs::remove_dir_all(data).unwrap();
    }
}
