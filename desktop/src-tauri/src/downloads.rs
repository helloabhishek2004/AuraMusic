//! Keeps free songs on this PC, as ordinary music files in the listener's Music folder.

use std::collections::HashSet;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use lofty::config::WriteOptions;
use lofty::file::{AudioFile, TaggedFileExt};
use lofty::picture::{MimeType, Picture, PictureType};
use lofty::tag::{Accessor, ItemKey, Tag};
use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager};

use crate::error::{Error, Result};
use crate::free;
use crate::library::{Library, Source, Track};
use crate::settings::{Quality, Settings};
use crate::{library_changed, lock, network, sources};

#[derive(Clone, Debug, Serialize)]
pub struct Job {
    pub track: Track,
    /// From 0 to 1
    pub progress: f64,
    pub error: Option<String>,
}

#[derive(Default)]
pub struct Downloads {
    jobs: Mutex<Vec<Job>>,
    working: Mutex<bool>,
    /// Songs taken back while they were on their way
    cancelled: Mutex<HashSet<String>>,
}

/// Named after the app, so a test copy never touches the real one's files.
pub fn folder(app: &AppHandle) -> Result<PathBuf> {
    Ok(app.path().audio_dir()?.join(&app.package_info().name))
}

/// A name every version of Windows accepts
fn file_name(track: &Track, ending: &str) -> String {
    let name = format!("{} - {}", track.artist, track.title);
    let safe: String = name
        .chars()
        .map(|c| {
            if c.is_control() || r#"<>:"/\|?*"#.contains(c) {
                '_'
            } else {
                c
            }
        })
        .take(120)
        .collect();
    format!("{}.{ending}", safe.trim_matches([' ', '.']))
}

/// The same name with a number, when another song has it already
fn free_place(folder: &Path, name: &str) -> PathBuf {
    let (stem, ending) = name.rsplit_once('.').unwrap_or((name, ""));
    let mut place = folder.join(name);
    let mut number = 2;
    while place.exists() {
        place = folder.join(format!("{stem} ({number}).{ending}"));
        number += 1;
    }
    place
}

/// Fills in what the file doesn't say about itself, so it looks right in any player.
fn describe(path: &Path, track: &Track, licence: &str, cover: Option<Vec<u8>>) -> std::result::Result<(), String> {
    let mut file = lofty::read_from_path(path).map_err(|error| error.to_string())?;
    if file.primary_tag().is_none() {
        file.insert_tag(Tag::new(file.primary_tag_type()));
    }
    let Some(tag) = file.primary_tag_mut() else {
        return Ok(());
    };
    if tag.title().is_none_or(|title| title.trim().is_empty()) {
        tag.set_title(track.title.clone());
    }
    if tag.artist().is_none_or(|artist| artist.trim().is_empty()) {
        tag.set_artist(track.artist.clone());
    }
    if tag.album().is_none_or(|album| album.trim().is_empty()) {
        tag.set_album(track.album.clone());
    }
    tag.insert_text(ItemKey::CopyrightMessage, licence.to_string());
    if let (true, Some(data)) = (tag.pictures().is_empty(), cover) {
        let kind = if data.starts_with(b"\x89PNG") {
            MimeType::Png
        } else {
            MimeType::Jpeg
        };
        tag.push_picture(
            Picture::unchecked(data)
                .pic_type(PictureType::CoverFront)
                .mime_type(kind)
                .build(),
        );
    }
    file.save_to_path(path, WriteOptions::default())
        .map_err(|error| error.to_string())
}

impl Downloads {
    pub fn jobs(&self) -> Vec<Job> {
        lock(&self.jobs).clone()
    }

    pub fn cancel(&self, app: &AppHandle, id: &str) {
        lock(&self.jobs).retain(|job| job.track.id != id);
        lock(&self.cancelled).insert(id.to_string());
        tell(app);
    }
}

fn tell(app: &AppHandle) {
    let _ = app.emit("downloads", app.state::<Downloads>().jobs());
}

/// Lines songs up. Returns how many were new.
pub fn add(app: &AppHandle, tracks: Vec<Track>) -> Result<usize> {
    let library = app.state::<Library>();
    let kept = library.downloaded()?;
    if tracks.iter().any(|track| track.source != Source::Free) {
        return Err(Error::Other("Only music with a free licence can be downloaded.".into()));
    }
    if network::metered() && lock(&app.state::<Mutex<Settings>>()).unmetered_only {
        return Err(Error::Other(
            "This connection is metered, so nothing was downloaded. You can allow it in Settings, under Downloads."
                .into(),
        ));
    }
    library.keep(&tracks)?;
    let downloads = app.state::<Downloads>();
    let mut added = 0;
    {
        let mut jobs = lock(&downloads.jobs);
        for track in tracks {
            // Asking again for one that failed is another try.
            jobs.retain(|job| job.track.id != track.id || job.error.is_none());
            if kept.contains(&track.id) || jobs.iter().any(|job| job.track.id == track.id) {
                continue;
            }
            lock(&downloads.cancelled).remove(&track.id);
            jobs.push(Job {
                track,
                progress: 0.0,
                error: None,
            });
            added += 1;
        }
    }
    tell(app);
    if !std::mem::replace(&mut *lock(&downloads.working), true) {
        let app = app.clone();
        tauri::async_runtime::spawn(async move { work(&app).await });
    }
    Ok(added)
}

/// One song after another, which is kind to the archive and to the connection.
async fn work(app: &AppHandle) {
    let downloads = app.state::<Downloads>();
    loop {
        let next = {
            // Held together, so a song added at this moment is not left waiting.
            let mut working = lock(&downloads.working);
            let next = downloads.jobs().into_iter().find(|job| job.error.is_none());
            *working = next.is_some();
            next
        };
        let Some(Job { track, .. }) = next else { return };
        let done = fetch(app, &track).await;
        let cancelled = lock(&downloads.cancelled).remove(&track.id);
        {
            let mut jobs = lock(&downloads.jobs);
            match done {
                Err(error) if !cancelled => {
                    if let Some(job) = jobs.iter_mut().find(|job| job.track.id == track.id) {
                        job.error = Some(error.to_string());
                    }
                }
                _ => jobs.retain(|job| job.track.id != track.id),
            }
        }
        tell(app);
        library_changed(app);
    }
}

async fn fetch(app: &AppHandle, track: &Track) -> Result<()> {
    let downloads = app.state::<Downloads>();
    let place = sources::of(&track.id).ok_or(Error::MissingTrack)?;
    let files = place.files(&track.id).await?;
    let best = lock(&app.state::<Mutex<Settings>>()).download_quality == Quality::Best;
    let from = files.best.filter(|_| best).unwrap_or(files.high);
    let ending = sources::ending(&from);
    let ending = ending.as_str();

    let folder = folder(app)?;
    std::fs::create_dir_all(&folder)?;
    let part = folder.join(format!("{}.part", file_name(track, ending)));
    let received = async {
        let mut response = free::client().get(&from).send().await?.error_for_status()?;
        let total = response.content_length();
        let mut file = std::fs::File::create(&part)?;
        let (mut bytes, mut told) = (0u64, 0.0);
        while let Some(chunk) = response.chunk().await? {
            if lock(&downloads.cancelled).contains(&track.id) {
                return Err(Error::Other("Cancelled".into()));
            }
            file.write_all(&chunk)?;
            bytes += chunk.len() as u64;
            let progress = total.map_or(0.0, |total| bytes as f64 / total.max(1) as f64);
            if progress - told >= 0.02 {
                told = progress;
                if let Some(job) = lock(&downloads.jobs).iter_mut().find(|job| job.track.id == track.id) {
                    job.progress = progress;
                }
                tell(app);
            }
        }
        if bytes == 0 || total.is_some_and(|total| total != bytes) {
            return Err(Error::Other("The download was cut short. Try again.".into()));
        }
        Ok(file.sync_all()?)
    }
    .await;
    if let Err(error) = received {
        let _ = std::fs::remove_file(&part);
        return Err(error);
    }

    let place = free_place(&folder, &file_name(track, ending));
    let cover = async {
        let answer = free::client()
            .get(files.cover.as_ref()?)
            .send()
            .await
            .ok()?
            .error_for_status()
            .ok()?;
        Some(answer.bytes().await.ok()?.to_vec())
    };
    let cover = cover.await;
    // A slow artwork request must not turn a cancelled job into a saved song.
    if lock(&downloads.cancelled).contains(&track.id) {
        let _ = std::fs::remove_file(&part);
        return Err(Error::Other("Cancelled".into()));
    }
    std::fs::rename(&part, &place)?;
    if let Err(error) = describe(&place, track, &files.licence, cover) {
        eprintln!("The song's details were not added to its file: {error}");
    }
    let library = app.state::<Library>();
    library.keep_download(&track.id, &place, &files.licence)?;
    library.scan(&folder)?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names_are_safe_and_unique() {
        let track = Track {
            title: "What? A/B".into(),
            artist: "..Some:one".into(),
            ..Track::default()
        };
        assert_eq!(file_name(&track, "mp3"), "Some_one - What_ A_B.mp3");
        let folder = std::env::temp_dir().join(format!("aura-names-{}", std::process::id()));
        std::fs::create_dir_all(&folder).unwrap();
        std::fs::write(folder.join("a.mp3"), "").unwrap();
        assert_eq!(free_place(&folder, "a.mp3"), folder.join("a (2).mp3"));
        std::fs::remove_dir_all(folder).unwrap();
    }
}
