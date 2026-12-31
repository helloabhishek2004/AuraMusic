mod about;
#[cfg(windows)]
mod behind;
#[cfg(windows)]
mod crossing;
mod downloads;
mod error;
mod free;
mod fresh;
mod keeper;
mod latin;
mod library;
mod listening;
mod lyrics;
mod media_controls;
mod mpv;
mod network;
mod notices;
mod opening;
mod player;
mod saved;
mod settings;
mod shuffle;
mod sources;
mod storage;
#[cfg(windows)]
mod taskbar;
#[cfg(test)]
mod test_audio;
mod tray;
mod updates;
mod window;
mod youtube;

use std::path::PathBuf;
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use souvlaki::MediaControls;
use tauri::http::{header, Request, Response, StatusCode};
use tauri::{AppHandle, DragDropEvent, Emitter, Manager, RunEvent, State as Managed, WebviewWindow, WindowEvent};

use tauri_plugin_autostart::{MacosLauncher, ManagerExt};
use tauri_plugin_opener::OpenerExt;
use tauri_plugin_window_state::StateFlags;

use about::{About, FileFacts};
use downloads::{Downloads, Job};
use error::{Error, Result};
use keeper::Keeper;
use library::{read_cover, Health, Library, ScanResult, Source, Track};
use listening::{ForYou, Insights};
use lyrics::{Script, Sheet};
use opening::Opening;
use player::{Device, Player, Queue, Repeat, Sleep, State, VideoEvent};
use saved::Playlist;
use settings::{Quality, Settings};
use storage::Storage;
use updates::Updates;
use youtube::{Collection, Kind, Opened, Shelf, YouTube};

type SharedPlayer = Arc<Player>;

const SETTINGS: &str = "settings";
const SESSION: &str = "session";
const TRAY_TOLD: &str = "tray_told";
const SAVE_EVERY: Duration = Duration::from_secs(10);
/// A song counts as played after this long, or half of it if that is sooner.
const PLAYED_AFTER: f64 = 30.0;
/// Leaving a song sooner than it counts, but after this long, is a skip.
const SKIPPED_AFTER: f64 = 2.0;
const MOST_MIXES: usize = 6;
/// What must be known before Home looks for more like one, two or three songs
const MORE_LIKE: [i64; 3] = [15, 40, 80];
/// How many of the artists chosen on the welcome pages have rows on Home at each of those steps.
/// What is really played takes over from them.
const CHOSEN: [usize; 4] = [3, 2, 1, 0];
/// Marks a collection made here from a song and its radio.
const MIX: &str = "mix:";

pub(crate) fn lock<T>(value: &Mutex<T>) -> MutexGuard<'_, T> {
    value.lock().unwrap_or_else(PoisonError::into_inner)
}

/// Seconds into a song before the next one's lyrics are looked up
const PREPARE_AFTER: f64 = 15.0;

/// What comes back when the app opens again.
#[derive(Debug, Serialize, Deserialize)]
struct Session {
    songs: Vec<String>,
    index: Option<usize>,
    position: f64,
    volume: u8,
    repeat: Repeat,
    shuffle: bool,
}

/// Follows the player to save, count plays and keep the music going.
#[derive(Default)]
struct Watch {
    controls: Option<MediaControls>,
    last: Option<State>,
    counted: bool,
    /// Seconds of this song that were really played, and since when it is playing
    heard: f64,
    since: Option<Instant>,
    saved: Option<Instant>,
    asked: Option<String>,
    /// The next song's words were looked up
    prepared: bool,
}

/// Tells the interface that likes, playlists, history or files changed.
pub(crate) fn library_changed(app: &AppHandle) {
    let _ = app.emit("library", ());
    if let Some(keeper) = app.try_state::<Keeper>() {
        keeper.changed();
    }
}

fn find(app: &AppHandle, id: &str) -> Result<Track> {
    let mut track = app
        .state::<YouTube>()
        .get(id)
        .or_else(|_| app.state::<Library>().find(id))
        .or_else(|_| sources::get(id))?;
    // Online songs from YouTube choose their own quality.
    if track.source == Source::Free && track.is_remote() {
        if let Some(address) = sources::of(id).and_then(|place| place.stream(id, stream_quality(app))) {
            track.path = address.into();
        }
    }
    Ok(track)
}

fn stream_quality(app: &AppHandle) -> Quality {
    let kept = app.state::<Mutex<Settings>>();
    let settings = lock(&kept);
    if network::metered() {
        settings.metered_quality
    } else {
        settings.stream_quality
    }
}

fn find_all(app: &AppHandle, ids: &[String]) -> Result<Vec<Track>> {
    ids.iter().map(|id| find(app, id)).collect()
}

fn save_session(app: &AppHandle, with_songs: bool) -> Result<()> {
    let (library, player) = (app.state::<Library>(), app.state::<SharedPlayer>());
    let (state, queue) = (player.state(), player.queue());
    if with_songs {
        library.keep(&queue.tracks)?;
    }
    let session = Session {
        songs: queue.tracks.into_iter().map(|t| t.id).collect(),
        index: queue.index,
        position: state.position,
        volume: state.volume,
        repeat: state.repeat,
        shuffle: state.shuffle,
    };
    library.set_setting(SESSION, &session)
}

// Losing one file should not discard a whole mixed queue. Prefer the next
// surviving song, then the previous one. Never seek into a different song.
fn surviving_queue(
    session: &Session,
    mut lookup: impl FnMut(&str) -> Result<Track>,
) -> Result<Option<(Vec<Track>, usize, f64)>> {
    let Some(current) = session.index else { return Ok(None) };
    let mut tracks = Vec::new();
    let mut before = 0;
    let mut position = 0.0;
    for (i, id) in session.songs.iter().enumerate() {
        match lookup(id) {
            Ok(track) => {
                if i < current {
                    before += 1;
                }
                if i == current {
                    position = session.position;
                }
                tracks.push(track);
            }
            Err(Error::MissingTrack) => continue,
            Err(error) => return Err(error),
        }
    }
    if tracks.is_empty() {
        return Ok(None);
    }
    let index = before.min(tracks.len() - 1);
    Ok(Some((tracks, index, position)))
}

#[test]
fn restoring_across_missing_songs_preserves_the_right_position() {
    let mut session = Session {
        songs: ["a", "gone", "b", "gone"].map(String::from).to_vec(),
        index: Some(2),
        position: 51.0,
        volume: 80,
        repeat: Repeat::default(),
        shuffle: false,
    };
    let lookup = |id: &str| {
        if id == "gone" {
            Err(Error::MissingTrack)
        } else {
            Ok(Track {
                id: id.into(),
                ..Track::default()
            })
        }
    };
    for (current, expected, seconds) in [(2, 1, 51.0), (1, 1, 0.0), (3, 1, 0.0), (0, 0, 51.0)] {
        session.index = Some(current);
        let (tracks, index, at) = surviving_queue(&session, lookup).unwrap().unwrap();
        assert_eq!((tracks.len(), index, at), (2, expected, seconds));
    }
    assert!(surviving_queue(&session, |_| Err(Error::MissingTrack))
        .unwrap()
        .is_none());
    assert!(surviving_queue(&session, |_| Err(Error::Other("read".into()))).is_err());
}

fn restore_session(app: &AppHandle) -> Result<()> {
    let player = app.state::<SharedPlayer>();
    let Some(session) = app.state::<Library>().setting::<Session>(SESSION)? else {
        return Ok(());
    };
    player.set_volume(session.volume)?;
    player.set_repeat(session.repeat)?;
    player.set_shuffle(session.shuffle)?;
    if let Some((tracks, index, at)) = surviving_queue(&session, |id| find(app, id))? {
        player.restore(tracks, index, at)?;
    }
    Ok(())
}

fn keep_playing(app: &AppHandle, watch: &mut Watch) {
    let Some(id) = app.state::<SharedPlayer>().running_low() else {
        return;
    };
    if !lock(&app.state::<Mutex<Settings>>()).autoplay || watch.asked.as_ref() == Some(&id) {
        return;
    }
    watch.asked = Some(id.clone());
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let added = match app.state::<YouTube>().radio(&id).await {
            Ok(tracks) => app.state::<SharedPlayer>().follow_with(&id, tracks),
            Err(error) => Err(error),
        };
        if let Err(error) = added {
            eprintln!("Autoplay found nothing: {error}");
        }
    });
}

/// Writes down how long the last song was heard, or that it was skipped.
fn turned(app: &AppHandle, watch: &mut Watch, last: &State) {
    let heard = std::mem::take(&mut watch.heard) + watch.since.take().map_or(0.0, |at| at.elapsed().as_secs_f64());
    let Some(track) = &last.track else { return };
    let library = app.state::<Library>();
    let done = if watch.counted {
        library.heard(&track.id, heard)
    } else if heard >= SKIPPED_AFTER && last.error.is_none() {
        library.record_skip(track)
    } else {
        Ok(())
    };
    if let Err(error) = done {
        eprintln!("The listening history was not saved: {error}");
    }
}

/// Looks for a cover when a file has none.
fn dress(app: &AppHandle, track: &Track) {
    if track.source != Source::Local {
        return;
    }
    let (app, track) = (app.clone(), track.clone());
    tauri::async_runtime::spawn(async move {
        let Ok(folder) = storage::covers(&app) else { return };
        let place = folder.join(storage::cover_name(&track.path));
        if place.exists() || read_cover(&track.path).is_some() {
            return;
        }
        if let Ok(Some(picture)) = about::cover(&track, &app.state::<YouTube>()).await {
            if std::fs::create_dir_all(&folder)
                .and_then(|()| std::fs::write(&place, picture))
                .is_ok()
            {
                let _ = app.emit("cover", &track.artwork);
            }
        }
    });
}

/// The song's picture as a file, for the parts of Windows that can't use the web.
fn cover_file(app: &AppHandle, track: &Track) -> Option<PathBuf> {
    match track.source {
        Source::Local => storage::shown_cover(app, &track.path),
        _ => None,
    }
}

/// Keeps the taskbar buttons and the tray icon right, and names a new song.
fn tell_windows(app: &AppHandle, last: Option<&State>, state: &State) {
    let new_song = last.is_none_or(|l| l.turn != state.turn);
    if !new_song && last.is_some_and(|l| l.playing == state.playing) {
        return;
    }
    let identifier = app.config().identifier.clone();
    let picture = state
        .track
        .as_ref()
        .filter(|_| new_song)
        .and_then(|track| cover_file(app, track));
    let (handle, state) = (app.clone(), state.clone());
    // Not waited for: the interface thread may itself be waiting for the player.
    let _ = app.run_on_main_thread(move || {
        #[cfg(windows)]
        taskbar::show(state.playing, state.track.is_none());
        if !new_song {
            return;
        }
        tray::name_song(&handle, state.track.as_ref());
        let wanted = lock(&handle.state::<Mutex<Settings>>()).notifications;
        let seen = |name| {
            let window: Option<WebviewWindow> = handle.get_webview_window(name);
            window.is_some_and(|window| {
                window.is_visible().unwrap_or(false) && (name == window::MINI || window.is_focused().unwrap_or(false))
            })
        };
        if let (true, true, Some(track)) = (wanted, state.playing, &state.track) {
            if !seen(window::MAIN) && !seen(window::MINI) {
                notices::show(&identifier, &track.title, &track.artist, picture.as_deref());
            }
        }
    });
}

/// Looks up the next song's words, so they are there when it starts.
fn prepare(app: &AppHandle) {
    let next = app.state::<SharedPlayer>().upcoming();
    if let Some(track) = next.filter(|_| !network::metered()) {
        let app = app.clone();
        tauri::async_runtime::spawn(async move {
            let _ = song_lyrics(app, track.id, true).await;
        });
    }
}

fn follow(app: &AppHandle, watch: &mut Watch, state: &State) {
    let _ = app.emit("player", state);
    if let Some(controls) = &mut watch.controls {
        let cover = || cover_file(app, state.track.as_ref()?);
        media_controls::show(controls, state, watch.last.as_ref(), cover);
    }
    if app.try_state::<Mutex<Settings>>().is_some() {
        tell_windows(app, watch.last.as_ref(), state);
    }
    let last = watch.last.replace(state.clone());
    // The first news arrives while the app is still starting.
    if app.try_state::<SharedPlayer>().is_none() {
        return;
    }
    let queue_changed = last.as_ref().is_none_or(|l| l.queue != state.queue);
    if last.as_ref().is_none_or(|l| l.turn != state.turn) {
        if let Some(last) = &last {
            turned(app, watch, last);
        }
        (watch.counted, watch.prepared) = (false, false);
        if let (Some(track), true) = (&state.track, state.playing) {
            dress(app, track);
        }
    }
    if state.playing {
        watch.since.get_or_insert_with(Instant::now);
    } else if let Some(at) = watch.since.take() {
        watch.heard += at.elapsed().as_secs_f64();
    }
    if queue_changed {
        keep_playing(app, watch);
    }
    if !watch.prepared && state.playing && state.position > PREPARE_AFTER {
        watch.prepared = true;
        prepare(app);
    }
    if queue_changed || watch.saved.is_none_or(|at| at.elapsed() > SAVE_EVERY) {
        watch.saved = Some(Instant::now());
        if let Err(error) = save_session(app, queue_changed) {
            eprintln!("The queue was not saved: {error}");
        }
    }
    if let (false, true, Some(track)) = (watch.counted, state.playing, &state.track) {
        if state.duration > 0.0 && state.position >= PLAYED_AFTER.min(state.duration / 2.0) {
            watch.counted = true;
            match app.state::<Library>().record_play(track) {
                Ok(()) => library_changed(app),
                Err(error) => eprintln!("The play was not counted: {error}"),
            }
        }
    }
}

// Commands marked async run off the interface thread.

#[tauri::command(async)]
fn add_folder(app: AppHandle, library: Managed<Library>, path: PathBuf) -> Result<ScanResult> {
    let done = library.scan(&path);
    library_changed(&app);
    done
}

#[tauri::command(async)]
fn folders(library: Managed<Library>) -> Result<Vec<String>> {
    library.folders()
}

#[tauri::command(async)]
fn remove_folder(app: AppHandle, library: Managed<Library>, path: String) -> Result<()> {
    let done = library.remove_folder(&path);
    library_changed(&app);
    done
}

#[tauri::command(async)]
fn search_library(library: Managed<Library>, words: String) -> Result<Vec<Track>> {
    library.search(&words)
}

#[tauri::command]
async fn search_songs(youtube: Managed<'_, YouTube>, words: String) -> Result<Vec<Track>> {
    youtube.search(&words).await
}

#[tauri::command]
async fn search_collections(youtube: Managed<'_, YouTube>, words: String, kind: Kind) -> Result<Vec<Collection>> {
    youtube.search_collections(&words, kind).await
}

#[tauri::command]
async fn suggest(youtube: Managed<'_, YouTube>, words: String) -> Result<Vec<String>> {
    youtube.suggest(&words).await
}

#[tauri::command]
async fn home(youtube: Managed<'_, YouTube>) -> Result<Vec<Shelf>> {
    youtube.home().await
}

#[tauri::command]
async fn open_collection(app: AppHandle, id: String) -> Result<Opened> {
    let youtube = app.state::<YouTube>();
    if let Some(place) = sources::of(&id) {
        return place.open(&id[place.mark().len()..]).await;
    }
    let Some(song) = id.strip_prefix(MIX) else {
        return youtube.open(&id).await;
    };
    let first = find(&app, song)?;
    let mut tracks = youtube.radio(song).await?;
    tracks.insert(0, first.clone());
    Ok(Opened {
        title: mix_name(&first),
        detail: "Made for you".into(),
        artwork: first.artwork,
        tracks,
        ..Opened::default()
    })
}

#[tauri::command]
async fn search_free(words: String) -> Result<Vec<Collection>> {
    sources::search(&words).await
}

#[tauri::command(async)]
fn for_you(library: Managed<Library>) -> Result<ForYou> {
    library.for_you()
}

#[tauri::command(async)]
fn insights(library: Managed<Library>) -> Result<Insights> {
    library.insights()
}

/// Songs by the chosen artists and songs like theirs. Different artists have their turn each day.
async fn chosen_artists(app: &AppHandle, most: usize) -> Vec<Shelf> {
    let mut artists = lock(&app.state::<Mutex<Settings>>()).artists.clone();
    if !artists.is_empty() {
        let day = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map_or(0, |d| d.as_secs() / 86_400);
        let first = (day as usize).wrapping_mul(most.max(1)) % artists.len();
        artists.rotate_left(first);
    }
    artists.truncate(most);
    let looking: Vec<_> = artists
        .into_iter()
        .map(|artist| {
            let app = app.clone();
            tauri::async_runtime::spawn(async move { around(&app.state::<YouTube>(), &artist).await })
        })
        .collect();
    let mut shelves = Vec::new();
    for rows in looking {
        // One artist who can't be found leaves the others.
        match rows.await {
            Ok(Ok(rows)) => shelves.extend(rows),
            Ok(Err(error)) => eprintln!("Nothing around a chosen artist: {error}"),
            Err(error) => eprintln!("Nothing around a chosen artist: {error}"),
        }
    }
    shelves
}

/// "A. R. Rahman" and "A.R. RAHMAN" are the same.
fn letters(name: &str) -> String {
    let kept = name.chars().filter(|letter| letter.is_alphanumeric());
    kept.flat_map(char::to_lowercase).collect()
}

async fn around(youtube: &YouTube, artist: &Collection) -> Result<Vec<Shelf>> {
    let row = |title: String, songs: Vec<Track>| Shelf {
        title,
        songs,
        collections: Vec::new(),
    };
    let own = youtube.open(&artist.id).await?.tracks;
    let mut like = match own.first() {
        // The artist's own songs are in the row above.
        Some(song) => youtube.radio(&song.id).await.unwrap_or_default(),
        None => Vec::new(),
    };
    let name = letters(&artist.title);
    like.retain(|track| !letters(&track.artist).contains(&name));
    like.truncate(20);
    Ok(vec![
        row(format!("Songs by {}", artist.title), own),
        row(format!("If You Like {}", artist.title), like),
    ])
}

/// Rows of music the listener has not played, around what they enjoy.
#[tauri::command]
async fn discover(app: AppHandle) -> Result<Vec<Shelf>> {
    let (library, youtube) = (app.state::<Library>(), app.state::<YouTube>());
    let signal = library.signal()?;
    let rows = MORE_LIKE.iter().filter(|needs| signal >= **needs).count();
    let seeds = library.seeds(rows)?;
    let mut known = library.familiar()?;
    let mut shelves = chosen_artists(&app, CHOSEN[rows]).await;
    known.extend(
        shelves
            .iter()
            .flat_map(|shelf| &shelf.songs)
            .map(|track| track.id.clone()),
    );
    for seed in &seeds {
        let name = seed.artist.split(", ").next().unwrap_or_default();
        let mut songs = youtube.radio(&seed.id).await?;
        songs.retain(|track| known.insert(track.id.clone()));
        songs.truncate(20);
        shelves.push(Shelf {
            title: format!("Because You Like {name}"),
            songs,
            collections: Vec::new(),
        });
    }
    // Artists that listeners of the first one also play
    if let Some((seed, id)) = seeds.first().and_then(|seed| Some((seed, seed.artist_id.as_ref()?))) {
        let page = youtube.open(id).await?;
        let collections = page.shelves.into_iter().flat_map(|shelf| shelf.collections);
        shelves.push(Shelf {
            title: format!("Artists Like {}", seed.artist.split(", ").next().unwrap_or_default()),
            songs: Vec::new(),
            collections: collections.filter(|item| item.id.starts_with("UC")).take(12).collect(),
        });
    }
    shelves.retain(|shelf| shelf.songs.len() + shelf.collections.len() >= 4);
    Ok(shelves)
}

/// What is known about a song. Looked up once, then kept.
#[tauri::command]
async fn song_about(app: AppHandle, id: String) -> Result<About> {
    let library = app.state::<Library>();
    if let Some(about) = library.about(&id)? {
        return Ok(about);
    }
    let (about, whole) = about::gather(&find(&app, &id)?, &app.state::<YouTube>()).await?;
    if whole && !about.is_empty() {
        library.keep_about(&id, &about)?;
    }
    Ok(about)
}

#[tauri::command(async)]
fn download(app: AppHandle, ids: Vec<String>) -> Result<usize> {
    downloads::add(&app, find_all(&app, &ids)?)
}

#[tauri::command(async)]
fn cancel_download(app: AppHandle, downloads: Managed<Downloads>, id: String) {
    downloads.cancel(&app, &id);
}

#[tauri::command(async)]
fn download_jobs(downloads: Managed<Downloads>) -> Vec<Job> {
    downloads.jobs()
}

#[tauri::command(async)]
fn download_songs(library: Managed<Library>) -> Result<Vec<Track>> {
    library.download_songs()
}

/// Ids of the free songs that are on this PC, and of the files they became
#[tauri::command(async)]
fn downloaded(library: Managed<Library>) -> Result<std::collections::HashSet<String>> {
    let mut ids = library.downloaded()?;
    ids.extend(library.download_songs()?.into_iter().map(|track| track.id));
    Ok(ids)
}

/// Without an id, every download goes.
#[tauri::command(async)]
fn remove_downloads(app: AppHandle, library: Managed<Library>, id: Option<String>) -> Result<()> {
    let done = library.remove_downloads(id.as_deref());
    library_changed(&app);
    done
}

#[tauri::command(async)]
fn show_downloads(app: AppHandle) -> Result<()> {
    let folder = downloads::folder(&app)?;
    std::fs::create_dir_all(&folder)?;
    let opened = app.opener().open_path(folder.to_string_lossy(), None::<&str>);
    opened.map_err(|error| Error::Other(format!("The folder did not open: {error}")))
}

#[tauri::command(async)]
fn storage(app: AppHandle) -> Result<Storage> {
    storage::used(&app)
}

#[tauri::command(async)]
fn clear_cache(app: AppHandle) -> Result<()> {
    storage::clear(&app)
}

#[tauri::command(async)]
fn update_status(updates: Managed<Updates>) -> updates::Status {
    updates.status()
}

#[tauri::command]
async fn check_update(app: AppHandle) -> Result<()> {
    updates::look(&app, true).await
}

/// Closes the app, replaces it and opens it again.
#[tauri::command(async)]
fn install_update(app: AppHandle) -> Result<()> {
    save_session(&app, true)?;
    updates::install(&app, true)
}

#[derive(Serialize)]
struct Backups {
    last: Option<keeper::Last>,
    /// One left by an earlier installation
    earlier: Option<PathBuf>,
}

#[tauri::command(async)]
fn backups(app: AppHandle) -> Result<Backups> {
    Ok(Backups {
        last: keeper::last(&app)?,
        earlier: keeper::find(&app)?,
    })
}

#[tauri::command(async)]
fn back_up_now(app: AppHandle, library: Managed<Library>) -> Result<()> {
    if library.is_untouched()? {
        return Err(Error::Other(
            "There is nothing to back up yet. Like or play a song first.".into(),
        ));
    }
    keeper::write(&app)
}

/// Songs that would suit a playlist, from the radios of songs already in it.
#[tauri::command]
async fn suggest_songs(app: AppHandle, playlist: i64) -> Result<Vec<Track>> {
    let library = app.state::<Library>();
    let there = library.playlist(playlist)?;
    let mut seeds: Vec<Track> = there.clone();
    if !seeds.iter().any(|t| t.source == Source::YouTube) {
        seeds = library.favourites(20)?;
        seeds.extend(library.likes()?);
    }
    seeds.retain(|t| t.source == Source::YouTube);
    fastrand::shuffle(&mut seeds);
    let youtube = app.state::<YouTube>();
    let mut found = Vec::new();
    for seed in seeds.iter().take(2) {
        found.extend(youtube.radio(&seed.id).await?);
    }
    if seeds.is_empty() {
        found = youtube
            .home()
            .await?
            .into_iter()
            .flat_map(|shelf| shelf.songs)
            .collect();
    }
    let mut known: std::collections::HashSet<String> = there.into_iter().map(|t| t.id).collect();
    found.retain(|track| known.insert(track.id.clone()));
    fastrand::shuffle(&mut found);
    found.truncate(30);
    Ok(found)
}

/// Looks for new and removed files without being asked.
#[tauri::command(async)]
fn rescan(app: AppHandle, library: Managed<Library>) -> Result<()> {
    if library.rescan()? {
        library_changed(&app);
    }
    Ok(())
}

#[tauri::command(async)]
fn library_health(library: Managed<Library>) -> Result<Health> {
    library.health()
}

#[tauri::command(async)]
fn show_file(app: AppHandle, library: Managed<Library>, id: String) -> Result<()> {
    let opened = app.opener().reveal_item_in_dir(library.get(&id)?.path);
    opened.map_err(|error| Error::Other(format!("The folder did not open: {error}")))
}

fn mix_name(track: &Track) -> String {
    format!("{} Mix", track.artist.split(", ").next().unwrap_or_default())
}

/// Mixes around the artists played or liked most.
#[tauri::command(async)]
fn mixes(library: Managed<Library>) -> Result<Vec<Collection>> {
    let mut songs = library.favourites(60)?;
    songs.extend(library.likes()?);
    let mut mixes: Vec<Collection> = Vec::new();
    for track in songs.iter().filter(|t| t.source == Source::YouTube) {
        let title = mix_name(track);
        if mixes.len() < MOST_MIXES && mixes.iter().all(|mix| mix.title != title) {
            mixes.push(Collection {
                id: format!("{MIX}{}", track.id),
                title,
                detail: format!("Starts with {}", track.title),
                artwork: track.artwork.clone(),
            });
        }
    }
    Ok(mixes)
}

/// Tells the player what the listener enjoys, before it shuffles.
fn learn(app: &AppHandle) -> Result<()> {
    let smart = lock(&app.state::<Mutex<Settings>>()).smart_shuffle;
    let taste = smart.then(|| app.state::<Library>().taste()).transpose()?;
    app.state::<SharedPlayer>().set_taste(taste);
    Ok(())
}

#[tauri::command(async)]
fn play(app: AppHandle, player: Managed<SharedPlayer>, ids: Vec<String>, start: usize) -> Result<()> {
    if player.state().shuffle {
        learn(&app)?;
    }
    player.play_queue(find_all(&app, &ids)?, start)
}

#[tauri::command(async)]
fn add_to_queue(app: AppHandle, player: Managed<SharedPlayer>, ids: Vec<String>, next: bool) -> Result<()> {
    player.add(find_all(&app, &ids)?, next)
}

#[tauri::command(async)]
fn queue(player: Managed<SharedPlayer>) -> Queue {
    player.queue()
}

#[tauri::command(async)]
fn play_at(player: Managed<SharedPlayer>, index: usize) -> Result<()> {
    player.play_at(index)
}

#[tauri::command(async)]
fn remove_from_queue(player: Managed<SharedPlayer>, index: usize) -> Result<()> {
    player.remove(index)
}

#[tauri::command(async)]
fn move_in_queue(player: Managed<SharedPlayer>, from: usize, to: usize) -> Result<()> {
    player.move_track(from, to)
}

#[tauri::command(async)]
fn player_state(player: Managed<SharedPlayer>) -> State {
    player.state()
}

#[tauri::command(async)]
fn toggle(player: Managed<SharedPlayer>) -> Result<()> {
    player.toggle()
}

#[tauri::command(async)]
fn next(player: Managed<SharedPlayer>) -> Result<()> {
    player.next()
}

#[tauri::command(async)]
fn previous(player: Managed<SharedPlayer>) -> Result<()> {
    player.previous()
}

#[tauri::command(async)]
fn seek(player: Managed<SharedPlayer>, seconds: f64) -> Result<()> {
    player.seek(seconds)
}

#[tauri::command(async)]
fn set_volume(player: Managed<SharedPlayer>, volume: u8) -> Result<()> {
    player.set_volume(volume)
}

#[tauri::command(async)]
fn set_repeat(player: Managed<SharedPlayer>, repeat: Repeat) -> Result<()> {
    player.set_repeat(repeat)
}

#[tauri::command(async)]
fn set_shuffle(app: AppHandle, player: Managed<SharedPlayer>, on: bool) -> Result<()> {
    if on {
        learn(&app)?;
    }
    player.set_shuffle(on)
}

/// Minutes, or 0 for the end of the song, or nothing to turn it off.
#[tauri::command(async)]
fn set_sleep(player: Managed<SharedPlayer>, minutes: Option<u32>) -> Result<()> {
    match minutes {
        None => player.set_sleep(Sleep::Off),
        Some(0) => player.set_sleep(Sleep::Song),
        Some(minutes) => player.sleep_in(minutes),
    }
}

#[tauri::command(async)]
fn video_event(player: Managed<SharedPlayer>, id: String, event: VideoEvent) {
    player.video_event(&id, event);
}

#[tauri::command(async)]
fn likes(library: Managed<Library>) -> Result<Vec<Track>> {
    library.likes()
}

#[tauri::command(async)]
fn set_liked(app: AppHandle, library: Managed<Library>, id: String, liked: bool) -> Result<()> {
    let track = find(&app, &id)?;
    let done = library.set_liked(&track, liked);
    library_changed(&app);
    if liked && track.source == Source::Free && lock(&app.state::<Mutex<Settings>>()).download_liked {
        downloads::add(&app, vec![track])?;
    }
    done
}

#[tauri::command(async)]
fn playlists(library: Managed<Library>) -> Result<Vec<Playlist>> {
    library.playlists()
}

#[tauri::command(async)]
fn playlist(library: Managed<Library>, id: i64) -> Result<Vec<Track>> {
    library.playlist(id)
}

#[tauri::command(async)]
fn create_playlist(app: AppHandle, library: Managed<Library>, name: String) -> Result<i64> {
    let done = library.create_playlist(&name);
    library_changed(&app);
    done
}

#[tauri::command(async)]
fn rename_playlist(app: AppHandle, library: Managed<Library>, id: i64, name: String) -> Result<()> {
    let done = library.rename_playlist(id, &name);
    library_changed(&app);
    done
}

#[tauri::command(async)]
fn delete_playlist(app: AppHandle, library: Managed<Library>, id: i64) -> Result<()> {
    let done = library.delete_playlist(id);
    library_changed(&app);
    done
}

#[tauri::command(async)]
fn add_to_playlist(app: AppHandle, library: Managed<Library>, id: i64, songs: Vec<String>) -> Result<usize> {
    let done = library.add_to_playlist(id, &find_all(&app, &songs)?);
    library_changed(&app);
    done
}

#[tauri::command(async)]
fn remove_from_playlist(app: AppHandle, library: Managed<Library>, id: i64, song: String) -> Result<()> {
    let done = library.remove_from_playlist(id, &song);
    library_changed(&app);
    done
}

#[tauri::command(async)]
fn order_playlist(app: AppHandle, library: Managed<Library>, id: i64, songs: Vec<String>) -> Result<()> {
    let done = library.order_playlist(id, &songs);
    library_changed(&app);
    done
}

#[tauri::command(async)]
fn recent(library: Managed<Library>) -> Result<Vec<Track>> {
    library.recent(200)
}

#[tauri::command(async)]
fn clear_history(app: AppHandle, library: Managed<Library>) -> Result<()> {
    let done = library.clear_history();
    library_changed(&app);
    done
}

#[tauri::command]
async fn song_lyrics(app: AppHandle, id: String, preload: bool) -> Result<Option<Sheet>> {
    let library = app.state::<Library>();
    let wanted = lock(&app.state::<Mutex<Settings>>()).lyrics();
    let track = find(&app, &id)?;
    if track.source == Source::Local {
        let path = track.path.clone();
        let local = tauri::async_runtime::spawn_blocking(move || lyrics::beside(&path)).await;
        if let Ok(Some(text)) = local {
            return Ok(Some(lyrics::show(&text, wanted.script)));
        }
    }
    // Each script may have a version of its own.
    let key = match wanted.script {
        Script::Original => id,
        Script::Latin => format!("latin:{id}"),
    };
    let text = match library.lyrics(&key)?.filter(|text| wanted.accepts(text)) {
        Some(text) => text,
        None if !wanted.lrclib && !wanted.kugou && !wanted.lyrics_ovh => String::new(),
        // Sidecars, embedded lyrics and cached words are available on every connection.
        None if preload && network::metered() => return Ok(None),
        None => {
            let text = lyrics::fetch(&track, wanted).await?;
            // Nothing found is not kept, because someone may add them later.
            if !text.is_empty() {
                library.keep_lyrics(&key, &text)?;
            }
            text
        }
    };
    Ok(Some(lyrics::show(&text, wanted.script)))
}

/// What a file on this PC says about itself. Nothing for other songs.
#[tauri::command(async)]
fn file_facts(library: Managed<Library>, id: String) -> FileFacts {
    library
        .get(&id)
        .map_or_else(|_| FileFacts::default(), |track| about::file_facts(&track.path))
}

/// Whether files were opened from Windows since this was last asked
#[tauri::command(async)]
fn take_opened(opening: Managed<Opening>) -> bool {
    opening.take()
}

#[tauri::command(async)]
fn settings(settings: Managed<Mutex<Settings>>) -> Settings {
    lock(&settings).clone()
}

/// Changes one choice from any window, and tells the others.
fn change_settings(app: &AppHandle, change: impl FnOnce(&mut Settings)) -> Result<()> {
    let settings = {
        let kept = app.state::<Mutex<Settings>>();
        let mut settings = lock(&kept);
        change(&mut settings);
        settings.clone()
    };
    let _ = app.emit("settings", &settings);
    app.state::<Library>().set_setting(SETTINGS, &settings)
}

#[tauri::command(async)]
fn output_devices(player: Managed<SharedPlayer>) -> Vec<Device> {
    player.devices()
}

/// An empty name follows Windows.
#[tauri::command(async)]
fn set_output_device(app: AppHandle, player: Managed<SharedPlayer>, name: String) -> Result<()> {
    player.set_device(&name)?;
    change_settings(&app, |settings| settings.device = name)
}

#[tauri::command(async)]
fn set_mini_opacity(app: AppHandle, percent: u8) -> Result<()> {
    change_settings(&app, |settings| settings.mini_opacity = percent.clamp(30, 100))
}

/// What is behind the mini player, once it changes. Only the mini player may ask.
#[cfg(windows)]
#[tauri::command(async)]
fn behind(window: WebviewWindow, kept: Managed<Mutex<behind::Behind>>, first: bool) -> Result<tauri::ipc::Response> {
    if window.label() != window::MINI {
        return Err(Error::Other("Only the mini player may see this.".into()));
    }
    Ok(tauri::ipc::Response::new(lock(&kept).next(&window, first)?))
}

#[tauri::command(async)]
fn name_tray(app: AppHandle, words: [String; 6]) {
    tray::speak(&app, words);
}

/// Windows' own page for choosing where each app is heard
#[tauri::command(async)]
fn open_sound_settings(app: AppHandle) -> Result<()> {
    let opened = app.opener().open_url("ms-settings:apps-volume", None::<&str>);
    opened.map_err(|error| Error::Other(format!("Windows Settings did not open: {error}")))
}

// Not on the interface thread, which has to make the window.
#[tauri::command(async)]
fn mini_player(app: AppHandle, open: bool) -> Result<()> {
    window::mini(&app, open)
}

/// The mini player has drawn its song, and can take the place of the main window.
#[tauri::command]
fn mini_drawn(window: WebviewWindow) {
    if window.label() == window::MINI {
        window::mini_drawn();
    }
}

#[tauri::command(async)]
fn clear_upcoming(player: Managed<SharedPlayer>) -> Result<()> {
    player.clear_upcoming()
}

#[tauri::command(async)]
fn quit(app: AppHandle) {
    app.exit(0);
}

#[tauri::command(async)]
fn save_settings(
    app: AppHandle,
    library: Managed<Library>,
    player: Managed<SharedPlayer>,
    kept: Managed<Mutex<Settings>>,
    settings: Settings,
) -> Result<()> {
    library.set_setting(SETTINGS, &settings)?;
    let (filters, language) = (settings.filters(), settings.language.clone());
    let before = std::mem::replace(&mut *lock(&kept), settings);
    if language != before.language {
        // The mini player speaks it too.
        let _ = app.emit("settings", &*lock(&kept));
    }
    // Setting the same filters again would still interrupt the sound.
    if filters != before.filters() {
        player.set_filters(&filters)
    } else {
        Ok(())
    }
}

#[tauri::command(async)]
fn starts_at_login(app: AppHandle) -> Result<bool> {
    let on = app.autolaunch().is_enabled();
    on.map_err(|error| Error::Other(format!("Windows did not answer: {error}")))
}

#[tauri::command(async)]
fn set_starts_at_login(app: AppHandle, on: bool) -> Result<bool> {
    let login = app.autolaunch();
    let done = if on { login.enable() } else { login.disable() };
    done.map_err(|error| Error::Other(format!("Windows did not allow the change: {error}")))?;
    starts_at_login(app.clone())
}

#[tauri::command(async)]
fn export_backup(app: AppHandle, path: PathBuf) -> Result<()> {
    keeper::save(&app, &path).map(|_| ())
}

#[tauri::command(async)]
fn import_backup(app: AppHandle, library: Managed<Library>, path: PathBuf) -> Result<()> {
    let backup: saved::Backup = serde_json::from_slice(&std::fs::read(path)?)
        .map_err(|_| Error::Other("That file is not an AuraMusic backup.".into()))?;
    // Choices made here come before those in the backup.
    let settings = {
        let kept = app.state::<Mutex<Settings>>();
        let mut settings = lock(&kept);
        if settings.name.is_empty() {
            settings.name.clone_from(&backup.name);
        }
        if settings.languages.is_empty() && settings.genres.is_empty() && settings.artists.is_empty() {
            settings.languages.clone_from(&backup.languages);
            settings.genres.clone_from(&backup.genres);
            settings.artists.clone_from(&backup.artists);
        }
        if !backup.language.is_empty() && (settings.language.is_empty() || !settings.welcomed) {
            settings.language.clone_from(&backup.language);
        }
        if settings.lyrics_script == Script::Original {
            settings.lyrics_script = backup.lyrics_script;
        }
        settings.clone()
    };
    library.set_setting(SETTINGS, &settings)?;
    let done = library.restore(backup);
    library_changed(&app);
    done
}

fn cover(app: &AppHandle, request: &Request<Vec<u8>>) -> Response<Vec<u8>> {
    let id = request.uri().path().trim_start_matches('/');
    let track = app.try_state::<Library>().and_then(|library| library.get(id).ok());
    let mut answer = Response::builder().header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*");
    let found = |path: &std::path::Path| {
        let picture = std::fs::read(storage::covers(app).ok()?.join(storage::cover_name(path))).ok()?;
        Some((picture, "image/jpeg".to_string()))
    };
    let body = match track.and_then(|track| read_cover(&track.path).or_else(|| found(&track.path))) {
        Some((data, kind)) => {
            answer = answer
                .header(header::CONTENT_TYPE, kind)
                .header(header::CACHE_CONTROL, "max-age=3600");
            data
        }
        None => {
            answer = answer.status(StatusCode::NOT_FOUND);
            Vec::new()
        }
    };
    answer.body(body).unwrap_or_default()
}

fn on_main_window(window: &WebviewWindow, was_hidden: &Mutex<bool>, event: &WindowEvent) {
    let app = window.app_handle();
    match event {
        WindowEvent::Resized(_) => {
            let hidden = window.is_minimized().unwrap_or(false);
            if std::mem::replace(&mut *lock(was_hidden), hidden) != hidden {
                window::rest(window, hidden);
            }
        }
        WindowEvent::CloseRequested { api, .. } => {
            api.prevent_close();
            if tray::wanted(app) {
                window::hide(window);
                stay_quietly(app);
            } else {
                app.exit(0);
            }
        }
        WindowEvent::DragDrop(DragDropEvent::Drop { paths, .. }) => opening::add(app, paths.clone()),
        _ => {}
    }
}

/// Says once that closing the window did not end the app.
fn stay_quietly(app: &AppHandle) {
    let library = app.state::<Library>();
    if let Ok(None) = library.setting::<bool>(TRAY_TOLD) {
        let _ = library.set_setting(TRAY_TOLD, &true);
        let text = "It keeps playing beside the clock. Right-click its icon there to quit.";
        notices::show(&app.config().identifier, "AuraMusic is still open", text, None);
    }
}

fn mpv_path(app: &AppHandle) -> Result<PathBuf> {
    if cfg!(debug_assertions) {
        return Ok(PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("lib/libmpv-2.dll"));
    }
    Ok(app.path().resource_dir()?.join("libmpv-2.dll"))
}

pub fn run() {
    let context = tauri::generate_context!();
    window::name_app(&context.config().identifier);
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, arguments, folder| {
            let files = opening::from_arguments(arguments, std::path::Path::new(&folder));
            if files.is_empty() {
                window::show(app);
            } else {
                // Someone who opens a song wants to see it, unless the mini player shows it.
                if app.get_webview_window(window::MINI).is_none() {
                    window::show(app);
                }
                opening::add(app, files);
            }
        }))
        .plugin(tauri_plugin_autostart::init(
            MacosLauncher::LaunchAgent,
            Some(vec![window::AT_LOGIN]),
        ))
        .plugin(
            tauri_plugin_window_state::Builder::new()
                .with_state_flags(StateFlags::SIZE | StateFlags::POSITION | StateFlags::MAXIMIZED)
                .build(),
        )
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .register_asynchronous_uri_scheme_protocol("cover", |context, request, answer| {
            let app = context.app_handle().clone();
            // Reading a song file can be slow, and this would hold up the window.
            tauri::async_runtime::spawn_blocking(move || answer.respond(cover(&app, &request)));
        })
        .setup(|app| {
            let data = app.path().app_local_data_dir()?;
            std::fs::create_dir_all(&data)?;
            if let Err(error) = fresh::begin(app.handle(), &data) {
                eprintln!("The earlier library is still in use: {error}");
            }
            let library = Library::open(&data.join("library.db"))?;
            let settings: Settings = library.setting(SETTINGS)?.unwrap_or_default();
            let (filters, cache, device) = (settings.filters(), settings.cache_limit, settings.device.clone());
            app.manage(library);
            app.manage(Mutex::new(settings));
            app.manage(YouTube::new()?);
            app.manage(Downloads::default());
            app.manage(Updates::default());
            app.manage(Opening::default());
            #[cfg(windows)]
            app.manage(Mutex::new(behind::Behind::default()));
            app.manage(Keeper::start(app.handle().clone())?);

            let mpv = mpv_path(app.handle())?;
            let _ = library::MPV.set(mpv.clone());
            let window = window::create(app, cache)?;
            let watch = Arc::new(Mutex::new(Watch {
                controls: media_controls::create(&window),
                ..Watch::default()
            }));
            let (handle, teller, watching) = (app.handle().clone(), app.handle().clone(), Arc::clone(&watch));
            let player = Player::start(
                &mpv,
                &[],
                move |state| follow(&handle, &mut lock(&watching), state),
                move |command| {
                    let _ = teller.emit("video", command);
                },
            )?;
            player.set_filters(&filters)?;
            player.set_device(&device)?;
            if let Some(controls) = &mut lock(&watch).controls {
                media_controls::attach(controls, Arc::clone(&player));
            }
            #[cfg(windows)]
            {
                let clicked = Arc::clone(&player);
                let attached = taskbar::attach(window.hwnd()?, move |which| {
                    let player = Arc::clone(&clicked);
                    tauri::async_runtime::spawn_blocking(move || match which {
                        -1 => player.previous(),
                        0 => player.toggle(),
                        _ => player.next(),
                    });
                });
                if let Err(error) = attached {
                    eprintln!("The taskbar has no buttons: {error}");
                }
            }
            if let Err(error) = tray::create(app.handle()) {
                eprintln!("There is no tray icon: {error}");
            }
            let frame = window.clone();
            let was_hidden = Mutex::new(false);
            window.on_window_event(move |event| on_main_window(&frame, &was_hidden, event));
            let connected = Arc::clone(&player);
            network::follow(move |on| {
                if let Err(error) = connected.set_connected(on) {
                    eprintln!("The music did not go on: {error}");
                }
            });
            app.manage(player);
            if let Err(error) = restore_session(app.handle()) {
                eprintln!("The last queue did not come back: {error}");
            }
            let here = std::env::current_dir().unwrap_or_default();
            opening::add(app.handle(), opening::from_arguments(std::env::args(), &here));
            if !cfg!(debug_assertions) {
                updates::follow(app.handle().clone());
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            add_folder,
            folders,
            remove_folder,
            search_library,
            search_songs,
            search_collections,
            suggest,
            home,
            open_collection,
            mixes,
            suggest_songs,
            rescan,
            library_health,
            show_file,
            play,
            add_to_queue,
            queue,
            play_at,
            remove_from_queue,
            move_in_queue,
            player_state,
            toggle,
            next,
            previous,
            seek,
            set_volume,
            set_repeat,
            set_shuffle,
            set_sleep,
            video_event,
            likes,
            set_liked,
            playlists,
            playlist,
            create_playlist,
            rename_playlist,
            delete_playlist,
            add_to_playlist,
            remove_from_playlist,
            order_playlist,
            recent,
            clear_history,
            song_lyrics,
            file_facts,
            take_opened,
            settings,
            starts_at_login,
            set_starts_at_login,
            save_settings,
            export_backup,
            import_backup,
            search_free,
            for_you,
            insights,
            discover,
            song_about,
            download,
            cancel_download,
            download_jobs,
            download_songs,
            downloaded,
            remove_downloads,
            show_downloads,
            storage,
            clear_cache,
            update_status,
            check_update,
            install_update,
            backups,
            back_up_now,
            output_devices,
            set_output_device,
            open_sound_settings,
            set_mini_opacity,
            #[cfg(windows)]
            behind,
            name_tray,
            mini_player,
            mini_drawn,
            clear_upcoming,
            quit
        ])
        .build(context)
        .expect("AuraMusic could not start");

    app.run(|app, event| {
        if let RunEvent::Exit = event {
            let _ = save_session(app, true);
            app.state::<SharedPlayer>().quit();
            // A version that was downloaded goes in now, so the next opening is the new one.
            if let Err(error) = updates::install(app, false) {
                eprintln!("{error}");
            }
        }
    });
}
