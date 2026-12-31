//! Owns the queue and what is playing. The interface only shows this state.
//!
//! Songs on this PC play through mpv. Online songs play in the service's own player,
//! which lives in the interface: it is told what to do here and reports back. One
//! queue can hold both.

use std::path::Path;
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};

use crate::error::Result;
use crate::library::{Source, Track};
use crate::mpv::{Event, Mpv};
use crate::shuffle::{self, Taste};

#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Repeat {
    #[default]
    Off,
    All,
    One,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase", tag = "when", content = "at")]
pub enum Sleep {
    #[default]
    Off,
    /// Milliseconds since 1970
    Time(u64),
    Song,
}

#[derive(Clone, Debug, Default, PartialEq, Serialize)]
pub struct State {
    pub track: Option<Track>,
    pub playing: bool,
    /// Seconds
    pub position: f64,
    pub duration: f64,
    pub volume: u8,
    pub repeat: Repeat,
    pub shuffle: bool,
    pub sleep: Sleep,
    pub error: Option<String>,
    /// Changes whenever the queue or the place in it does.
    pub queue: u64,
    /// Goes up each time a song starts, even the same one again.
    #[serde(skip)]
    pub turn: u64,
}

#[derive(Debug, Serialize)]
pub struct Queue {
    pub tracks: Vec<Track>,
    pub index: Option<usize>,
}

/// What the online player should do. Which song to show comes from the state.
#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
#[serde(tag = "do", content = "value", rename_all = "lowercase")]
pub enum VideoCommand {
    Play,
    Pause,
    Seek(f64),
    /// Start again from here, after a failure
    Load(f64),
    Volume(u8),
}

/// Somewhere sound can go
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Device {
    pub name: String,
    #[serde(rename(deserialize = "description"))]
    pub label: String,
}

/// What the online player says happened.
#[derive(Clone, Debug, PartialEq, Deserialize)]
#[serde(tag = "event", rename_all = "lowercase")]
pub enum VideoEvent {
    Playing,
    Paused,
    Ended,
    Progress { position: f64, duration: f64 },
    Failed { reason: String },
}

#[derive(Default)]
struct Inner {
    queue: Vec<Track>,
    /// The order before shuffling, kept while shuffle is on.
    unshuffled: Option<Vec<Track>>,
    index: Option<usize>,
    /// mpv's numbers for the file it plays, and the one lined up after it with its place.
    file: Option<i64>,
    following: Option<(i64, usize)>,
    /// False until mpv opens `file`: what it says before that is about the last one.
    started: bool,
    offline: bool,
    /// The song stopped because the connection did, and goes on when it is back.
    lost: bool,
    /// The chosen sound device, and the one in use. Empty means the one Windows uses.
    device: String,
    using: String,
    /// What Smart Shuffle goes by. Without it, shuffling is plain chance.
    taste: Option<Taste>,
    state: State,
}

impl Inner {
    fn shuffle(&self, first: &Track, rest: &mut Vec<Track>) {
        match &self.taste {
            Some(taste) => shuffle::arrange(first, rest, taste),
            None => fastrand::shuffle(rest),
        }
    }

    fn current(&self) -> Option<&Track> {
        self.index.and_then(|index| self.queue.get(index))
    }

    fn online(&self) -> bool {
        self.current().is_some_and(|t| t.source == Source::YouTube)
    }

    fn after(&self, index: usize) -> Option<usize> {
        if index + 1 < self.queue.len() {
            Some(index + 1)
        } else {
            (self.state.repeat == Repeat::All && !self.queue.is_empty()).then_some(0)
        }
    }

    /// Where the queue goes when a song ends by itself.
    fn follower(&self) -> Option<usize> {
        let index = self.index?;
        if self.state.repeat == Repeat::One {
            Some(index)
        } else {
            self.after(index)
        }
    }

    fn show(&mut self, index: Option<usize>) {
        self.index = index.filter(|index| *index < self.queue.len());
        self.state.track = self.current().cloned();
        self.state.position = 0.0;
        self.state.duration = self.state.track.as_ref().map_or(0.0, |t| t.duration);
        self.state.queue += 1;
        self.state.turn += 1;
        if self.state.track.is_none() {
            self.state.playing = false;
        }
    }

    fn failed(&mut self, reason: &str) {
        let name = self.state.track.as_ref().map_or("That song", |t| t.title.as_str());
        self.state.error = Some(format!("{name} could not be played: {reason}"));
    }
}

type OnChange = Box<dyn Fn(&State) + Send + Sync>;
type OnVideo = Box<dyn Fn(VideoCommand) + Send + Sync>;
type Commands = Vec<VideoCommand>;

pub struct Player {
    mpv: Mpv,
    inner: Mutex<Inner>,
    changed: OnChange,
    video: OnVideo,
}

const PROGRESS_EVERY: Duration = Duration::from_millis(250);
/// Pressing Previous later than this into a song starts it again.
const RESTART_AFTER: f64 = 3.0;
/// Autoplay looks for more songs when this few are left.
const RUNNING_LOW: usize = 2;

fn now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| d.as_millis() as u64)
}

impl Player {
    /// `changed` runs after every change worth showing, and `video` when the online
    /// player has something to do. Either may be called from any thread.
    pub fn start(
        library: &Path,
        extra: &[(&str, &str)],
        changed: impl Fn(&State) + Send + Sync + 'static,
        video: impl Fn(VideoCommand) + Send + Sync + 'static,
    ) -> Result<Arc<Self>> {
        let mut options = vec![
            ("config", "no"),
            ("vid", "no"),
            ("ytdl", "no"),
            ("load-scripts", "no"),
            ("audio-client-name", "AuraMusic"),
            ("input-media-keys", "no"),
            ("gapless-audio", "weak"),
            ("prefetch-playlist", "yes"),
            ("idle", "yes"),
            // Free songs come over the network: read ahead, and pick up again after a gap.
            ("demuxer-max-bytes", "32MiB"),
            ("demuxer-max-back-bytes", "8MiB"),
            ("network-timeout", "20"),
            (
                "stream-lavf-o",
                "reconnect=1,reconnect_streamed=1,reconnect_on_network_error=1,reconnect_delay_max=15",
            ),
        ];
        options.extend_from_slice(extra);
        let player = Arc::new(Self {
            mpv: Mpv::load(library, &options)?,
            inner: Mutex::default(),
            changed: Box::new(changed),
            video: Box::new(video),
        });
        player.inner().state.volume = 100;

        let listener = Arc::clone(&player);
        std::thread::Builder::new().name("aura-player".into()).spawn(move || {
            let mut told = Instant::now();
            loop {
                let event = listener.mpv.wait();
                if event == Event::Shutdown {
                    return;
                }
                let progress = matches!(event, Event::Position(_));
                let mut commands = Vec::new();
                let state = {
                    let mut inner = listener.inner();
                    listener.apply(&mut inner, event, &mut commands);
                    inner.state.clone()
                };
                if progress && told.elapsed() < PROGRESS_EVERY {
                    continue;
                }
                told = Instant::now();
                listener.tell(&state, commands);
            }
        })?;
        Ok(player)
    }

    fn inner(&self) -> MutexGuard<'_, Inner> {
        self.inner.lock().unwrap_or_else(PoisonError::into_inner)
    }

    fn tell(&self, state: &State, commands: Commands) {
        (self.changed)(state);
        commands.into_iter().for_each(|command| (self.video)(command));
    }

    /// Makes a change, then tells everyone. mpv is called with the lock held, so its
    /// events about a file can't be read before the file's number is known.
    fn with<T>(&self, change: impl FnOnce(&mut Inner, &mut Commands) -> Result<T>) -> Result<T> {
        let mut commands = Vec::new();
        let mut inner = self.inner();
        let done = change(&mut inner, &mut commands);
        let state = inner.state.clone();
        drop(inner);
        self.tell(&state, commands);
        done
    }

    fn apply(&self, inner: &mut Inner, event: Event, commands: &mut Commands) {
        // Late news about a file that something else has replaced changes nothing.
        let done = match event {
            Event::Position(seconds) if inner.started => {
                inner.state.position = seconds.max(0.0);
                Ok(())
            }
            Event::Duration(seconds) if inner.started => {
                inner.state.duration = seconds;
                Ok(())
            }
            Event::Started(file) if inner.file == Some(file) => {
                inner.started = true;
                Ok(())
            }
            Event::Started(file) => match inner.following {
                Some((following, index)) if following == file => {
                    inner.show(Some(index));
                    inner.file = Some(file);
                    self.line_up(inner)
                }
                _ => Ok(()),
            },
            // With a file lined up, mpv goes on by itself and says it started.
            Event::Ended(file) if inner.file == Some(file) && inner.following.is_none() => self.end(inner, commands),
            Event::Failed(file, reason) if inner.file == Some(file) => self.failed(inner, &reason, commands),
            Event::Devices => self.choose_device(inner),
            _ => Ok(()),
        };
        if let Err(error) = done {
            inner.state.error = Some(error.to_string());
        }
    }

    /// Moves to a place in the queue. Nothing at that place ends it.
    fn go(
        &self,
        inner: &mut Inner,
        index: Option<usize>,
        playing: bool,
        at: f64,
        commands: &mut Commands,
    ) -> Result<()> {
        // The song on show, which the queue may no longer hold.
        let shown = inner.state.track.as_ref().filter(|t| t.source == Source::YouTube);
        let before = shown.map(|t| t.id.clone());
        (inner.file, inner.following, inner.started) = (None, None, false);
        inner.show(index);
        inner.lost = false;
        let Some(track) = inner.state.track.clone() else {
            return self.mpv.command(&["stop"]);
        };
        inner.state.position = at;
        inner.state.playing = playing;

        if track.source != Source::YouTube {
            self.mpv.set("pause", if playing { "no" } else { "yes" })?;
            inner.file = Some(self.mpv.load_file(&track.path.to_string_lossy(), false, at)?);
            return self.line_up(inner);
        }
        self.mpv.command(&["stop"])?;
        // The interface loads a song when it changes, so the same one again needs telling.
        if before.as_ref() == Some(&track.id) {
            commands.push(VideoCommand::Seek(at));
            if inner.state.playing {
                commands.push(VideoCommand::Play);
            }
        }
        Ok(())
    }

    /// Gives mpv the next file early, so it can follow without a gap.
    fn line_up(&self, inner: &mut Inner) -> Result<()> {
        inner.following = None;
        if inner.file.is_none() {
            return Ok(());
        }
        // Forgets everything but the file that is playing.
        self.mpv.command(&["playlist-clear"])?;
        if inner.state.sleep == Sleep::Song {
            return Ok(());
        }
        let Some(index) = inner.follower() else { return Ok(()) };
        let next = &inner.queue[index];
        if next.source != Source::YouTube {
            let file = self.mpv.load_file(&next.path.to_string_lossy(), true, 0.0)?;
            inner.following = Some((file, index));
        }
        Ok(())
    }

    fn end(&self, inner: &mut Inner, commands: &mut Commands) -> Result<()> {
        let asleep = inner.state.sleep == Sleep::Song;
        if asleep {
            inner.state.sleep = Sleep::Off;
        }
        let next = inner.follower();
        self.go(inner, next, !asleep, 0.0, commands)
    }

    /// Skips a song that can't play. Without a connection it waits instead, because the
    /// next one would fail as well.
    fn failed(&self, inner: &mut Inner, reason: &str, commands: &mut Commands) -> Result<()> {
        if inner.offline && inner.current().is_some_and(Track::is_remote) {
            (inner.lost, inner.state.playing) = (true, false);
            (inner.file, inner.following) = (None, None);
            inner.state.error = Some("There is no connection. The music goes on when it is back.".into());
            return Ok(());
        }
        inner.failed(reason);
        // Never goes round again, or a queue that can't play would skip forever.
        let next = inner.index.map(|index| index + 1);
        self.go(inner, next, true, 0.0, commands)
    }

    pub fn state(&self) -> State {
        self.inner().state.clone()
    }

    pub fn queue(&self) -> Queue {
        let inner = self.inner();
        Queue {
            tracks: inner.queue.clone(),
            index: inner.index,
        }
    }

    pub fn play_queue(&self, tracks: Vec<Track>, start: usize) -> Result<()> {
        self.with(|inner, commands| {
            inner.state.error = None;
            inner.unshuffled = None;
            let (mut queue, mut start) = (tracks, start);
            if inner.state.shuffle && start < queue.len() {
                inner.unshuffled = Some(queue.clone());
                let first = queue.remove(start);
                inner.shuffle(&first, &mut queue);
                queue.insert(0, first);
                start = 0;
            }
            inner.queue = queue;
            self.go(inner, Some(start), true, 0.0, commands)
        })
    }

    /// Brings back an earlier queue, paused.
    pub fn restore(&self, tracks: Vec<Track>, index: usize, at: f64) -> Result<()> {
        self.with(|inner, commands| {
            (inner.queue, inner.unshuffled) = (tracks, None);
            self.go(inner, Some(index), false, at, commands)
        })
    }

    pub fn play_at(&self, index: usize) -> Result<()> {
        self.with(|inner, commands| self.go(inner, Some(index), true, 0.0, commands))
    }

    /// Puts songs right after the current one, or at the end.
    pub fn add(&self, tracks: Vec<Track>, next: bool) -> Result<()> {
        if self.inner().index.is_none() {
            return self.play_queue(tracks, 0);
        }
        self.with(|inner, _| {
            let place = match inner.index {
                Some(index) if next => index + 1,
                _ => inner.queue.len(),
            };
            if let Some(unshuffled) = &mut inner.unshuffled {
                unshuffled.extend(tracks.iter().cloned());
            }
            inner.queue.splice(place..place, tracks);
            inner.state.queue += 1;
            self.line_up(inner)
        })
    }

    /// Adds radio songs after `id`, unless something else has been chosen since.
    pub fn follow_with(&self, id: &str, tracks: Vec<Track>) -> Result<()> {
        let new: Vec<Track> = {
            let inner = self.inner();
            if inner.current().is_none_or(|t| t.id != id) {
                return Ok(());
            }
            let known: std::collections::HashSet<&str> = inner.queue.iter().map(|t| t.id.as_str()).collect();
            tracks.into_iter().filter(|t| !known.contains(t.id.as_str())).collect()
        };
        if new.is_empty() {
            Ok(())
        } else {
            self.add(new, false)
        }
    }

    /// The song to continue from, when an online queue is about to run out.
    pub fn running_low(&self) -> Option<String> {
        let inner = self.inner();
        let low = inner.index? + RUNNING_LOW >= inner.queue.len();
        let song = inner.current().filter(|t| t.source == Source::YouTube)?;
        (low && inner.state.repeat == Repeat::Off).then(|| song.id.clone())
    }

    pub fn remove(&self, index: usize) -> Result<()> {
        self.with(|inner, commands| {
            if index >= inner.queue.len() {
                return Ok(());
            }
            let playing = inner.state.playing || inner.lost;
            let current = inner.index;
            let gone = inner.queue.remove(index);
            if let Some(unshuffled) = &mut inner.unshuffled {
                if let Some(place) = unshuffled.iter().position(|t| t.id == gone.id) {
                    unshuffled.remove(place);
                }
            }
            inner.state.queue += 1;
            match current {
                Some(at) if at == index => {
                    inner.index = None;
                    self.go(inner, Some(index), playing, 0.0, commands)
                }
                Some(at) => {
                    inner.index = Some(if index < at { at - 1 } else { at });
                    self.line_up(inner)
                }
                None => Ok(()),
            }
        })
    }

    pub fn move_track(&self, from: usize, to: usize) -> Result<()> {
        self.with(|inner, _| {
            if from >= inner.queue.len() || to >= inner.queue.len() {
                return Ok(());
            }
            let track = inner.queue.remove(from);
            inner.queue.insert(to, track);
            inner.index = inner.index.map(|at| {
                if at == from {
                    to
                } else if from < at && at <= to {
                    at - 1
                } else if to <= at && at < from {
                    at + 1
                } else {
                    at
                }
            });
            inner.state.queue += 1;
            self.line_up(inner)
        })
    }

    /// Used the next time songs are shuffled.
    pub fn set_taste(&self, taste: Option<Taste>) {
        self.inner().taste = taste;
    }

    pub fn set_shuffle(&self, on: bool) -> Result<()> {
        self.with(|inner, _| {
            if inner.state.shuffle == on {
                return Ok(());
            }
            inner.state.shuffle = on;
            if on {
                inner.unshuffled = Some(inner.queue.clone());
                if let Some(index) = inner.index {
                    let current = inner.queue.remove(index);
                    let mut rest = std::mem::take(&mut inner.queue);
                    inner.shuffle(&current, &mut rest);
                    inner.queue = rest;
                    inner.queue.insert(0, current);
                    inner.index = Some(0);
                }
            } else if let Some(unshuffled) = inner.unshuffled.take() {
                let id = inner.current().map(|t| t.id.clone());
                inner.queue = unshuffled;
                inner.index = id.and_then(|id| inner.queue.iter().position(|t| t.id == id));
            }
            inner.state.queue += 1;
            self.line_up(inner)
        })
    }

    pub fn set_playing(&self, playing: bool) -> Result<()> {
        self.with(|inner, commands| {
            if inner.state.track.is_none() {
                return Ok(());
            }
            if inner.lost {
                inner.lost = false;
                return if playing { self.again(inner, commands) } else { Ok(()) };
            }
            if inner.online() {
                inner.state.playing = playing;
                commands.push(if inner.state.playing {
                    VideoCommand::Play
                } else {
                    VideoCommand::Pause
                });
                return Ok(());
            }
            inner.state.playing = playing;
            self.mpv.set("pause", if playing { "no" } else { "yes" })
        })
    }

    pub fn toggle(&self) -> Result<()> {
        let playing = self.state().playing;
        self.set_playing(!playing)
    }

    pub fn next(&self) -> Result<()> {
        self.with(|inner, commands| {
            let Some(index) = inner.index else { return Ok(()) };
            let next = inner.after(index);
            self.go(inner, next, true, 0.0, commands)
        })
    }

    pub fn previous(&self) -> Result<()> {
        self.with(|inner, commands| {
            let Some(index) = inner.index else { return Ok(()) };
            let restart = inner.state.position > RESTART_AFTER || (index == 0 && inner.state.repeat != Repeat::All);
            let last = inner.queue.len() - 1;
            let place = if restart {
                index
            } else {
                index.checked_sub(1).unwrap_or(last)
            };
            let playing = !restart || inner.state.playing;
            self.go(inner, Some(place), playing, 0.0, commands)
        })
    }

    pub fn seek(&self, seconds: f64) -> Result<()> {
        if !seconds.is_finite() {
            return Ok(());
        }
        let seconds = seconds.max(0.0);
        self.with(|inner, commands| {
            if inner.state.track.is_none() {
                return Ok(());
            }
            inner.state.position = seconds;
            if inner.online() {
                commands.push(VideoCommand::Seek(seconds));
                return Ok(());
            }
            self.mpv.command(&["seek", &seconds.to_string(), "absolute"])
        })
    }

    pub fn set_volume(&self, volume: u8) -> Result<()> {
        let volume = volume.min(100);
        self.with(|inner, commands| {
            inner.state.volume = volume;
            commands.push(VideoCommand::Volume(volume));
            self.mpv.set("volume", &volume.to_string())
        })
    }

    pub fn set_repeat(&self, repeat: Repeat) -> Result<()> {
        self.with(|inner, _| {
            inner.state.repeat = repeat;
            self.line_up(inner)
        })
    }

    /// Sound filters in mpv's words. They only reach songs on this PC.
    pub fn set_filters(&self, filters: &str) -> Result<()> {
        self.mpv.set("af", filters)
    }

    /// Pauses after this many minutes.
    pub fn sleep_in(self: &Arc<Self>, minutes: u32) -> Result<()> {
        let length = Duration::from_secs(u64::from(minutes) * 60);
        let sleep = Sleep::Time(now() + length.as_millis() as u64);
        self.set_sleep(sleep)?;
        let player = Arc::clone(self);
        std::thread::Builder::new().name("aura-sleep".into()).spawn(move || {
            std::thread::sleep(length);
            // Another timer may have been set since.
            if player.state().sleep == sleep {
                let _ = player.set_sleep(Sleep::Off);
                let _ = player.set_playing(false);
            }
        })?;
        Ok(())
    }

    pub fn set_sleep(&self, sleep: Sleep) -> Result<()> {
        self.with(|inner, _| {
            inner.state.sleep = sleep;
            self.line_up(inner)
        })
    }

    /// News from the online player about the song `id`. Late news about another one is ignored.
    pub fn video_event(&self, id: &str, event: VideoEvent) {
        let _ = self.with(|inner, commands| {
            if !inner.online() || inner.current().is_none_or(|t| t.id != id) {
                return Ok(());
            }
            match event {
                VideoEvent::Playing => {
                    inner.state.playing = true;
                    inner.state.error = None;
                }
                VideoEvent::Paused => inner.state.playing = false,
                VideoEvent::Progress { position, duration } => {
                    inner.state.position = position.max(0.0);
                    if duration > 0.0 {
                        inner.state.duration = duration;
                    }
                }
                VideoEvent::Ended => return self.end(inner, commands),
                VideoEvent::Failed { reason } => {
                    return self.failed(inner, &reason, commands);
                }
            }
            Ok(())
        });
    }

    /// Loads the song on show again, from where it stopped.
    fn again(&self, inner: &mut Inner, commands: &mut Commands) -> Result<()> {
        let (at, online) = (inner.state.position, inner.online());
        inner.state.error = None;
        if online {
            inner.state.playing = true;
            commands.push(VideoCommand::Load(at));
            return Ok(());
        }
        let index = inner.index;
        self.go(inner, index, true, at, commands)
    }

    pub fn set_connected(&self, connected: bool) -> Result<()> {
        self.with(|inner, commands| {
            inner.offline = !connected;
            if connected && std::mem::take(&mut inner.lost) {
                return self.again(inner, commands);
            }
            Ok(())
        })
    }

    pub fn devices(&self) -> Vec<Device> {
        let list = self.mpv.get("audio-device-list").unwrap_or_default();
        let list: Vec<Device> = serde_json::from_str(&list).unwrap_or_default();
        // mpv names each device once for every way to reach it.
        let own = if cfg!(windows) { "wasapi/" } else { "" };
        list.into_iter()
            .filter(|device| device.name.starts_with(own) && device.name.contains('/'))
            .collect()
    }

    /// An empty name follows Windows. Files and free songs go there, online songs can't.
    pub fn set_device(&self, name: &str) -> Result<()> {
        let mut inner = self.inner();
        inner.device = name.to_string();
        self.choose_device(&mut inner)
    }

    /// Falls back to the usual device while the chosen one is unplugged.
    fn choose_device(&self, inner: &mut Inner) -> Result<()> {
        let there = !inner.device.is_empty() && self.devices().iter().any(|device| device.name == inner.device);
        let wanted = if there { inner.device.clone() } else { String::new() };
        if wanted == inner.using {
            return Ok(());
        }
        self.mpv.set("audio-device", if there { &wanted } else { "auto" })?;
        inner.using = wanted;
        Ok(())
    }

    /// Takes everything after the current song out of the queue.
    pub fn clear_upcoming(&self) -> Result<()> {
        self.with(|inner, _| {
            let keep = inner.index.map_or(0, |index| index + 1);
            inner.queue.truncate(keep);
            inner.unshuffled = inner.unshuffled.as_ref().map(|_| inner.queue.clone());
            inner.state.queue += 1;
            self.line_up(inner)
        })
    }

    /// What plays when this song ends
    pub fn upcoming(&self) -> Option<Track> {
        let inner = self.inner();
        inner.follower().and_then(|index| inner.queue.get(index)).cloned()
    }

    pub fn quit(&self) {
        self.mpv.quit();
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_audio::{folder, write_tone};
    use std::path::PathBuf;

    fn wait_for(player: &Player, what: &str, ready: impl Fn(&State) -> bool) -> State {
        let started = Instant::now();
        loop {
            let state = player.state();
            if ready(&state) {
                return state;
            }
            assert!(
                started.elapsed() < Duration::from_secs(8),
                "never happened: {what}. State: {state:?}"
            );
            std::thread::sleep(Duration::from_millis(10));
        }
    }

    fn title(state: &State) -> &str {
        state.track.as_ref().map_or("", |t| t.title.as_str())
    }

    fn names(player: &Player) -> String {
        player
            .queue()
            .tracks
            .iter()
            .map(|t| t.title.as_str())
            .collect::<Vec<_>>()
            .join(" ")
    }

    fn file(dir: &Path, name: &str, seconds: u32) -> Track {
        let path = dir.join(format!("{name}.wav"));
        write_tone(&path, seconds);
        Track {
            id: name.into(),
            title: name.into(),
            duration: f64::from(seconds),
            path,
            ..Track::default()
        }
    }

    fn online(id: &str) -> Track {
        Track {
            id: id.into(),
            title: id.into(),
            source: Source::YouTube,
            duration: 100.0,
            ..Track::default()
        }
    }

    type Told = Arc<Mutex<Vec<VideoCommand>>>;

    /// Uses the real libmpv with a silent output. Run `npm run setup` first.
    fn player(name: &str) -> (Arc<Player>, PathBuf, Told) {
        let library = Path::new(env!("CARGO_MANIFEST_DIR")).join("lib/libmpv-2.dll");
        let told = Told::default();
        let heard = Arc::clone(&told);
        let video = move |command| heard.lock().unwrap().push(command);
        (
            Player::start(&library, &[("ao", "null")], |_| {}, video).unwrap(),
            folder(name),
            told,
        )
    }

    fn finish(player: &Player, dir: PathBuf) {
        player.quit();
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn files_play_through_the_queue() {
        let (player, dir, _) = player("player");
        let tracks = vec![file(&dir, "One", 2), file(&dir, "Two", 20), file(&dir, "Three", 20)];
        player.play_queue(tracks.clone(), 0).unwrap();
        wait_for(&player, "first song plays", |s| {
            title(s) == "One" && s.playing && s.position > 0.2
        });
        wait_for(&player, "second song follows by itself", |s| {
            title(s) == "Two" && s.position > 0.1
        });

        player.set_playing(false).unwrap();
        player.seek(10.0).unwrap();
        wait_for(&player, "seek while paused", |s| s.position > 9.5 && !s.playing);
        player.previous().unwrap();
        wait_for(&player, "previous restarts the song", |s| {
            title(s) == "Two" && s.position < 1.0
        });
        player.previous().unwrap();
        wait_for(&player, "previous goes back", |s| title(s) == "One" && s.playing);

        player.play_queue(tracks.clone(), 2).unwrap();
        wait_for(&player, "starts in the middle", |s| {
            title(s) == "Three" && s.position > 0.1
        });
        player.set_repeat(Repeat::All).unwrap();
        player.next().unwrap();
        wait_for(&player, "repeat goes round", |s| title(s) == "One" && s.position > 0.1);
        player.set_repeat(Repeat::One).unwrap();
        wait_for(&player, "near the end", |s| s.position > 1.5);
        wait_for(&player, "the same song again", |s| {
            title(s) == "One" && s.position < 1.0
        });
        player.set_repeat(Repeat::Off).unwrap();
        player.set_sleep(Sleep::Song).unwrap();
        let state = wait_for(&player, "asleep after the song", |s| title(s) == "Two");
        assert_eq!((state.playing, state.sleep), (false, Sleep::Off));

        let lost = Track {
            path: dir.join("lost.wav"),
            title: "Lost".into(),
            ..Track::default()
        };
        player
            .play_queue(vec![lost.clone(), tracks[1].clone(), lost], 0)
            .unwrap();
        let state = wait_for(&player, "a lost file is skipped", |s| {
            title(s) == "Two" && s.position > 0.1
        });
        assert!(state.error.unwrap().contains("Lost") && state.playing);
        player.next().unwrap();
        wait_for(&player, "nothing left", |s| s.track.is_none() && !s.playing);

        player.restore(tracks, 1, 12.0).unwrap();
        wait_for(&player, "comes back where it was", |s| {
            title(s) == "Two" && s.position > 11.5 && !s.playing
        });
        player
            .set_filters("lavfi=[equalizer=f=1000:t=o:w=1:g=3,volume=-3dB]")
            .unwrap();
        player.set_playing(true).unwrap();
        wait_for(&player, "plays with the equalizer", |s| s.position > 12.5);
        finish(&player, dir);
    }

    /// How loud a tone comes out of mpv with these filters, from the samples themselves.
    fn loudness(dir: &Path, name: &str, filters: &str) -> f64 {
        let library = Path::new(env!("CARGO_MANIFEST_DIR")).join("lib/libmpv-2.dll");
        let out = dir.join(format!("{name}.out.wav"));
        let options = [
            ("ao", "pcm"),
            ("ao-pcm-file", out.to_str().unwrap()),
            ("audio-format", "s16"),
        ];
        let player = Player::start(&library, &options, |_| {}, |_| {}).unwrap();
        player.set_filters(filters).unwrap();
        player.play_queue(vec![file(dir, name, 3)], 0).unwrap();
        wait_for(&player, "the tone ends", |s| s.track.is_none());
        player.quit();
        let mut bytes = Vec::new();
        // mpv finishes the file a moment after it says the song ended.
        for _ in 0..200 {
            bytes = std::fs::read(&out).unwrap_or_default();
            if bytes.len() > 40_000 {
                break;
            }
            std::thread::sleep(Duration::from_millis(10));
        }
        let samples: Vec<f64> = bytes[44..]
            .as_chunks::<2>()
            .0
            .iter()
            .map(|b| f64::from(i16::from_le_bytes(*b)))
            .collect();
        let middle = &samples[samples.len() / 4..samples.len() * 3 / 4];
        (middle.iter().map(|s| s * s).sum::<f64>() / middle.len() as f64).sqrt()
    }

    #[test]
    fn the_equalizer_changes_the_sound() {
        let dir = folder("equalizer");
        let band = |gain: f32| {
            let mut settings = crate::settings::Settings {
                equalizer: true,
                ..Default::default()
            };
            settings.bands[4] = gain; // 500 Hz, next to the 440 Hz tone
            settings.filters()
        };
        let mut far = crate::settings::Settings {
            equalizer: true,
            ..Default::default()
        };
        far.bands[9] = -12.0; // 16 kHz, far from the tone
        let plain = loudness(&dir, "plain", "");
        let decibels = |name: &str, filters: &str| 20.0 * (loudness(&dir, name, filters) / plain).log10();
        let (cut, other) = (decibels("cut", &band(-12.0)), decibels("far", &far.filters()));
        let boost = decibels("boost", &band(12.0));
        println!("cut {cut:.1} dB, far band {other:.1} dB, boost {boost:.1} dB");
        assert!(plain > 100.0 && cut < -8.0);
        assert!(other.abs() < 0.5);
        // Everything is first turned down by the boost, so the boosted band ends where it was.
        assert!(boost.abs() < 3.0);
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn the_queue_can_be_changed_while_it_plays() {
        let (player, dir, _) = player("queue");
        let [a, b, c, d] = ["A", "B", "C", "D"].map(|name| file(&dir, name, 2));
        player.play_queue(vec![a, b], 0).unwrap();
        player.add(vec![d.clone()], false).unwrap();
        player.add(vec![c], true).unwrap();
        assert_eq!(names(&player), "A C B D");
        player.move_track(3, 1).unwrap();
        assert_eq!(names(&player), "A D C B");
        player.remove(2).unwrap();
        wait_for(&player, "the moved song follows", |s| {
            title(s) == "D" && s.position > 0.1
        });
        player.move_track(1, 0).unwrap();
        assert_eq!((names(&player).as_str(), player.queue().index), ("D A B", Some(0)));
        player.remove(0).unwrap();
        wait_for(&player, "removing the song goes on", |s| title(s) == "A" && s.playing);

        player.set_shuffle(true).unwrap();
        assert_eq!((title(&player.state()), player.queue().index), ("A", Some(0)));
        player.add(vec![d], true).unwrap();
        player.next().unwrap();
        player.set_shuffle(false).unwrap();
        assert_eq!((names(&player).as_str(), player.queue().index), ("A B D", Some(2)));
        finish(&player, dir);
    }

    #[test]
    fn devices_and_the_rest_of_the_queue() {
        let (player, dir, _) = player("devices");
        let song = file(&dir, "File", 2);
        player.play_queue(vec![song.clone(), song.clone(), song], 1).unwrap();
        wait_for(&player, "file plays", |s| s.position > 0.1);
        // One that is not there falls back to the usual device, and the music goes on.
        player.set_device("wasapi/{gone}").unwrap();
        assert_eq!(player.inner().using, "");
        for device in player.devices() {
            assert!(!device.label.is_empty() && device.name.contains('/'), "{device:?}");
        }
        assert!(player.upcoming().is_some());
        player.clear_upcoming().unwrap();
        assert_eq!((player.queue().tracks.len(), player.queue().index), (2, Some(1)));
        assert!(player.upcoming().is_none());
        finish(&player, dir);
    }

    #[test]
    fn online_songs_share_the_queue_and_wait_for_a_connection() {
        let (player, dir, told) = player("video");
        let told = || std::mem::take(&mut *told.lock().unwrap());
        let song = file(&dir, "File", 2);
        let [a, b, c] = ["a", "b", "c"].map(online);

        player
            .play_queue(vec![song.clone(), a.clone(), song.clone(), b.clone()], 0)
            .unwrap();
        wait_for(&player, "file plays", |s| title(s) == "File" && s.position > 0.2);
        wait_for(&player, "online song follows a file", |s| title(s) == "a" && s.playing);
        // mpv's last words about the file arrive during this pause and must change nothing.
        std::thread::sleep(Duration::from_millis(300));
        assert_eq!(player.state().position, 0.0);
        player.video_event(
            "a",
            VideoEvent::Progress {
                position: 50.0,
                duration: 101.0,
            },
        );
        player.video_event("z", VideoEvent::Ended);
        assert_eq!((player.state().position, player.state().duration), (50.0, 101.0));
        player.video_event("a", VideoEvent::Ended);
        wait_for(&player, "file follows an online song", |s| {
            title(s) == "File" && s.position > 0.1
        });
        wait_for(&player, "and on again", |s| title(s) == "b" && s.playing);

        assert_eq!(player.running_low().as_deref(), Some("b"));
        player.follow_with("z", vec![c.clone()]).unwrap();
        player.follow_with("b", vec![a.clone(), c.clone()]).unwrap();
        assert_eq!(names(&player), "File a File b c");

        told();
        player.next().unwrap();
        let progress = VideoEvent::Progress {
            position: 40.0,
            duration: 100.0,
        };
        let failure = || VideoEvent::Failed { reason: "x".into() };
        player.video_event("c", progress);
        player.set_connected(false).unwrap();
        player.video_event("c", failure());
        assert_eq!((title(&player.state()), player.state().playing), ("c", false));
        assert!(player.state().error.is_some() && told().is_empty());
        player.set_connected(true).unwrap();
        assert_eq!((told(), player.state().playing), (vec![VideoCommand::Load(40.0)], true));
        // Paused by the listener while it waits: the connection must not start it.
        player.set_connected(false).unwrap();
        player.video_event("c", failure());
        player.set_playing(false).unwrap();
        player.set_connected(true).unwrap();
        assert_eq!((told(), player.state().playing), (vec![], false));

        player.set_repeat(Repeat::One).unwrap();
        player.video_event("c", VideoEvent::Ended);
        assert_eq!(
            (told(), title(&player.state())),
            (vec![VideoCommand::Seek(0.0), VideoCommand::Play], "c")
        );
        player.set_repeat(Repeat::All).unwrap();
        player.video_event(
            "c",
            VideoEvent::Failed {
                reason: "blocked".into(),
            },
        );
        assert!(player.state().track.is_none() && player.state().error.is_some());
        player.play_queue(vec![a, b], 1).unwrap();
        player.next().unwrap();
        assert_eq!(title(&player.state()), "a");
        finish(&player, dir);
    }
}
