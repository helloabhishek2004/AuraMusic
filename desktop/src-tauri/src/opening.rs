//! Plays files that Windows hands over: from Explorer's menus, a double click or a drop.

use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Mutex;
use std::time::Duration;

use tauri::{AppHandle, Emitter, Manager};

use crate::error::{Error, Result};
use crate::library::{is_audio, Library};
use crate::{lock, window, SharedPlayer};

/// Explorer opens the app once for each selected file, one right after another.
const TOGETHER: Duration = Duration::from_millis(350);

#[derive(Default)]
pub struct Opening {
    paths: Mutex<Vec<PathBuf>>,
    turn: AtomicU64,
    /// Files were opened, and the interface has not shown them yet
    fresh: AtomicBool,
}

impl Opening {
    pub fn take(&self) -> bool {
        self.fresh.swap(false, Ordering::AcqRel)
    }
}

/// "Track 2" comes before "Track 10".
fn natural(path: &Path) -> Vec<(u64, String)> {
    let mut parts = vec![(0u64, String::new())];
    let mut in_number = false;
    for letter in path.to_string_lossy().to_lowercase().chars() {
        if let Some(digit) = letter.to_digit(10) {
            if !in_number {
                parts.push((0, String::new()));
            }
            let last = parts.last_mut().expect("starts with one");
            last.0 = last.0.saturating_mul(10).saturating_add(u64::from(digit));
            in_number = true;
        } else {
            parts.last_mut().expect("starts with one").1.push(letter);
            in_number = false;
        }
    }
    parts
}

/// The files that were named, and those inside named folders
fn files(paths: Vec<PathBuf>) -> Vec<PathBuf> {
    let mut files = Vec::new();
    for path in paths {
        if path.is_dir() {
            let inside = walkdir::WalkDir::new(&path).into_iter().flatten();
            files.extend(
                inside
                    .map(walkdir::DirEntry::into_path)
                    .filter(|path| is_audio(path) && path.is_file()),
            );
        } else if path.is_file() {
            files.push(path);
        }
    }
    files.sort_by_cached_key(|path| natural(path));
    files.dedup();
    files
}

/// The files among a program's arguments. The first argument is the program itself.
pub fn from_arguments(arguments: impl IntoIterator<Item = String>, folder: &Path) -> Vec<PathBuf> {
    let named = arguments
        .into_iter()
        .skip(1)
        .filter(|argument| !argument.starts_with("--"));
    named
        .map(|argument| folder.join(argument))
        .filter(|path| path.exists())
        .collect()
}

/// Waits a moment for more, then plays them all as one queue.
pub fn add(app: &AppHandle, paths: Vec<PathBuf>) {
    if paths.is_empty() {
        return;
    }
    let opening = app.state::<Opening>();
    lock(&opening.paths).extend(paths);
    let turn = opening.turn.fetch_add(1, Ordering::AcqRel) + 1;
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(TOGETHER).await;
        let opening = app.state::<Opening>();
        if opening.turn.load(Ordering::Acquire) != turn {
            return;
        }
        let paths = std::mem::take(&mut *lock(&opening.paths));
        let worker = app.clone();
        let done = tauri::async_runtime::spawn_blocking(move || play(&worker, paths)).await;
        if let Ok(Err(error)) = done {
            window::show(&app);
            let _ = app.emit("say", error.to_string());
        }
    });
}

fn play(app: &AppHandle, paths: Vec<PathBuf>) -> Result<()> {
    let tracks = app.state::<Library>().adopt(&files(paths))?;
    if tracks.is_empty() {
        return Err(Error::Other("AuraMusic found no sound it can play in there.".into()));
    }
    app.state::<SharedPlayer>().play_queue(tracks, 0)?;
    // The window may still be starting. It then asks by itself.
    app.state::<Opening>().fresh.store(true, Ordering::Release);
    let _ = app.emit("opened", ());
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_audio::{folder, write_tone};

    #[test]
    fn files_come_in_a_natural_order() {
        let dir = folder("opening");
        for name in ["Track 10.wav", "track 2.wav", "Track 1.wav", "notes.txt"] {
            write_tone(&dir.join(name), 1);
        }
        let names = |paths| -> Vec<String> {
            let found: Vec<PathBuf> = files(paths);
            found
                .iter()
                .map(|path| path.file_name().unwrap().to_string_lossy().into_owned())
                .collect()
        };
        assert_eq!(names(vec![dir.clone()]), ["Track 1.wav", "track 2.wav", "Track 10.wav"]);
        // A file that was picked by hand is tried, whatever it is called.
        assert_eq!(names(vec![dir.join("notes.txt"), dir.join("notes.txt")]), ["notes.txt"]);
        let arguments = ["app.exe", "--at-login", "Track 1.wav", "gone.wav"].map(String::from);
        assert_eq!(from_arguments(arguments, &dir), [dir.join("Track 1.wav")]);
        std::fs::remove_dir_all(dir).unwrap();
    }

    /// Reads and plays real files: AURA_FORMATS=<folder> cargo test every_format -- --ignored
    #[test]
    #[ignore]
    fn every_format_plays() {
        let _ = crate::library::MPV.set(PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("lib/libmpv-2.dll"));
        let folder = PathBuf::from(std::env::var("AURA_FORMATS").unwrap());
        let library = Library::in_memory();
        let found = files(vec![folder.clone()]);
        let tracks = library.adopt(&found).unwrap();
        let mpv = crate::library::MPV.get().unwrap();
        let player = crate::player::Player::start(mpv, &[("ao", "null")], |_| {}, |_| {}).unwrap();
        let mut silent = Vec::new();
        for track in &tracks {
            player.play_queue(vec![track.clone()], 0).unwrap();
            let start = std::time::Instant::now();
            while player.state().position < 0.2 && start.elapsed() < Duration::from_secs(3) {
                std::thread::sleep(Duration::from_millis(10));
            }
            let name = track.path.file_name().unwrap().to_string_lossy().into_owned();
            println!("{name}: {} by {}, {:.1} s", track.title, track.artist, track.duration);
            if player.state().position < 0.2 {
                silent.push(name);
            }
        }
        player.quit();
        let refused: Vec<_> = found
            .iter()
            .filter(|path| !tracks.iter().any(|t| t.path == **path))
            .collect();
        println!(
            "{} of {} play. Refused: {refused:?}",
            tracks.len() - silent.len(),
            found.len()
        );
        assert!(silent.is_empty(), "{silent:?}");
    }
}
