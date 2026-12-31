//! Backs the library up by itself, a moment after it changes, to a file in the listener's
//! Documents. It is still there after the app is removed.

use std::path::{Path, PathBuf};
use std::sync::mpsc::{channel, RecvTimeoutError, Sender};
use std::sync::Mutex;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager};

use crate::error::{Error, Result};
use crate::library::Library;
use crate::saved::Backup;
use crate::settings::Settings;
use crate::{lock, SETTINGS};

/// Changes often come together.
const SETTLE: Duration = Duration::from_secs(6);
const FILE: &str = "AuraMusic backup.json";
const LAST: &str = "last_backup";

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Last {
    /// Milliseconds since 1970
    pub at: u64,
    pub songs: usize,
    pub playlists: usize,
    pub bytes: u64,
}

pub struct Keeper(Mutex<Sender<()>>);

impl Keeper {
    pub fn start(app: AppHandle) -> Result<Self> {
        let (sender, changes) = channel();
        std::thread::Builder::new().name("aura-backup".into()).spawn(move || {
            while changes.recv().is_ok() {
                while !matches!(changes.recv_timeout(SETTLE), Err(RecvTimeoutError::Timeout)) {}
                if !lock(&app.state::<Mutex<Settings>>()).auto_backup {
                    continue;
                }
                if let Err(error) = write(&app) {
                    eprintln!("The library was not backed up: {error}");
                }
            }
        })?;
        Ok(Self(Mutex::new(sender)))
    }

    pub fn changed(&self) {
        let _ = lock(&self.0).send(());
    }
}

/// Named after the app, so a test copy never touches the real one's backup.
pub fn place(app: &AppHandle) -> Result<PathBuf> {
    Ok(app.path().document_dir()?.join(&app.package_info().name).join(FILE))
}

pub fn last(app: &AppHandle) -> Result<Option<Last>> {
    app.state::<Library>().setting(LAST)
}

/// The choices from the welcome pages, which a backup also holds
fn with_taste(settings: Settings, mut backup: Backup) -> Backup {
    backup.name = settings.name;
    backup.languages = settings.languages;
    backup.genres = settings.genres;
    backup.artists = settings.artists;
    backup.language = settings.language;
    backup.lyrics_script = settings.lyrics_script;
    backup
}

pub fn save(app: &AppHandle, path: &Path) -> Result<Last> {
    let settings = lock(&app.state::<Mutex<Settings>>()).clone();
    save_from(&app.state::<Library>(), settings, path)
}

/// Backs up a library that is about to be set aside.
pub fn save_earlier(app: &AppHandle, library: &Path) -> Result<()> {
    let library = Library::open(library)?;
    if library.is_untouched()? {
        return Ok(());
    }
    let path = place(app)?;
    if let Some(folder) = path.parent() {
        std::fs::create_dir_all(folder)?;
    }
    if library.setting::<Last>(LAST)?.is_none() && path.exists() {
        spare(&path)?;
    }
    let settings = library.setting(SETTINGS)?.unwrap_or_default();
    save_from(&library, settings, &path).map(|_| ())
}

fn save_from(library: &Library, settings: Settings, path: &Path) -> Result<Last> {
    let backup = with_taste(settings, library.backup()?);
    let text = serde_json::to_vec(&backup).map_err(|error| Error::Other(error.to_string()))?;
    // Written beside it first, so a full disk or a crash never ruins the last good one.
    let new = path.with_extension("json.new");
    std::fs::write(&new, &text)?;
    std::fs::rename(&new, path)?;
    let songs: std::collections::HashSet<&str> = backup
        .likes
        .iter()
        .chain(backup.playlists.iter().flat_map(|(_, tracks)| tracks))
        .chain(backup.plays.iter().map(|(track, _)| track))
        .map(|track| track.id.as_str())
        .collect();
    Ok(Last {
        at: SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map_or(0, |d| d.as_millis() as u64),
        songs: songs.len(),
        playlists: backup.playlists.len(),
        bytes: text.len() as u64,
    })
}

/// Moves a backup that this copy of the app did not make out of the way.
/// After a new installation it may be the only one of the old library.
fn spare(path: &Path) -> Result<()> {
    let mut number = 1;
    let mut other = path.with_file_name("AuraMusic backup (earlier).json");
    while other.exists() {
        number += 1;
        other = path.with_file_name(format!("AuraMusic backup (earlier {number}).json"));
    }
    Ok(std::fs::rename(path, other)?)
}

/// Writes the automatic backup now.
pub fn write(app: &AppHandle) -> Result<()> {
    let library = app.state::<Library>();
    let path = place(app)?;
    if library.is_untouched()? {
        return Ok(());
    }
    if let Some(folder) = path.parent() {
        std::fs::create_dir_all(folder)?;
    }
    if last(app)?.is_none() && path.exists() {
        spare(&path)?;
    }
    library.set_setting(LAST, &save(app, &path)?)?;
    let _ = app.emit("backup", ());
    Ok(())
}

/// The newest backup in the usual folder that this copy of the app did not write
pub fn find(app: &AppHandle) -> Result<Option<PathBuf>> {
    let own = place(app)?;
    let mine = last(app)?.is_some();
    let Some(files) = own.parent().and_then(|folder| std::fs::read_dir(folder).ok()) else {
        return Ok(None);
    };
    let found = files
        .flatten()
        .map(|file| file.path())
        .filter(|path| path.extension().is_some_and(|ending| ending == "json") && !(mine && *path == own))
        .filter_map(|path| Some((path.metadata().ok()?.modified().ok()?, path)))
        .max();
    Ok(found.map(|(_, path)| path))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_earlier_backup_is_never_lost() {
        let folder = std::env::temp_dir().join(format!("aura-backup-{}", std::process::id()));
        std::fs::create_dir_all(&folder).unwrap();
        for text in ["one", "two"] {
            std::fs::write(folder.join(FILE), text).unwrap();
            spare(&folder.join(FILE)).unwrap();
        }
        let read = |name: &str| std::fs::read_to_string(folder.join(name)).unwrap();
        assert_eq!(read("AuraMusic backup (earlier).json"), "one");
        assert_eq!(read("AuraMusic backup (earlier 2).json"), "two");
        std::fs::remove_dir_all(folder).unwrap();
    }
}
