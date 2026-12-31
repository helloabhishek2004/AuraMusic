//! Media keys and the system's now playing panel. On Windows this is the System Media
//! Transport Controls, on Linux MPRIS and on a Mac the Now Playing centre.

use std::path::PathBuf;
use std::sync::Arc;
use std::time::Duration;

use souvlaki::{
    MediaControlEvent, MediaControls, MediaMetadata, MediaPlayback, MediaPosition, PlatformConfig, SeekDirection,
};
use tauri::WebviewWindow;

use crate::player::{Player, State};

const SEEK_STEP: f64 = 10.0;

pub fn create(window: &WebviewWindow) -> Option<MediaControls> {
    #[cfg(windows)]
    let hwnd = Some(window.hwnd().ok()?.0);
    #[cfg(not(windows))]
    let hwnd = {
        let _ = window;
        None
    };
    MediaControls::new(PlatformConfig {
        display_name: "AuraMusic",
        dbus_name: "auramusic",
        hwnd,
    })
    .ok()
}

pub fn attach(controls: &mut MediaControls, player: Arc<Player>) {
    let handle = move |event| {
        let done = match event {
            MediaControlEvent::Play => player.set_playing(true),
            MediaControlEvent::Pause | MediaControlEvent::Stop => player.set_playing(false),
            MediaControlEvent::Toggle => player.toggle(),
            MediaControlEvent::Next => player.next(),
            MediaControlEvent::Previous => player.previous(),
            MediaControlEvent::SetPosition(MediaPosition(at)) => player.seek(at.as_secs_f64()),
            MediaControlEvent::Seek(direction) => player.seek(moved(&player, direction, SEEK_STEP)),
            MediaControlEvent::SeekBy(direction, by) => player.seek(moved(&player, direction, by.as_secs_f64())),
            _ => Ok(()),
        };
        if let Err(error) = done {
            eprintln!("Media key failed: {error}");
        }
    };
    if let Err(error) = controls.attach(handle) {
        eprintln!("Media keys are unavailable: {error:?}");
    }
}

fn moved(player: &Player, direction: SeekDirection, seconds: f64) -> f64 {
    let now = player.state().position;
    match direction {
        SeekDirection::Forward => now + seconds,
        SeekDirection::Backward => now - seconds,
    }
}

/// `previous` is what the system was last told, so the song's details are sent only when they change.
/// `cover` is a file for a song whose picture is not on the web.
pub fn show(
    controls: &mut MediaControls,
    state: &State,
    previous: Option<&State>,
    cover: impl FnOnce() -> Option<PathBuf>,
) {
    if previous.map(|p| &p.track) != Some(&state.track) {
        let track = state.track.as_ref();
        let web = track
            .and_then(|t| t.artwork.clone())
            .filter(|url| url.starts_with("https://"));
        let cover = web.or_else(|| Some(format!("file://{}", cover()?.display())));
        let _ = controls.set_metadata(MediaMetadata {
            title: track.map(|t| t.title.as_str()),
            artist: track.map(|t| t.artist.as_str()),
            album: track.map(|t| t.album.as_str()),
            cover_url: cover.as_deref(),
            duration: track.map(|t| Duration::from_secs_f64(t.duration.max(0.0))),
        });
    }
    let progress = Some(MediaPosition(Duration::from_secs_f64(state.position.max(0.0))));
    let _ = controls.set_playback(match (&state.track, state.playing) {
        (None, _) => MediaPlayback::Stopped,
        (_, true) => MediaPlayback::Playing { progress },
        (_, false) => MediaPlayback::Paused { progress },
    });
}
