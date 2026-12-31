//! Songs the listener has, kept in SQLite.

use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard, OnceLock, PoisonError};

use lofty::file::{AudioFile, TaggedFileExt};
use lofty::picture::PictureType;
use lofty::tag::ItemKey;
use rusqlite::{params, Connection, OptionalExtension, Row};
use serde::{Deserialize, Serialize};
use walkdir::WalkDir;

use crate::error::{Error, Result};
use crate::mpv::Prober;

/// Everything that is a sound file by its name. The installer offers the app for the same ones.
pub const EXTENSIONS: [&str; 57] = [
    "mp3", "mp2", "mp1", "mpa", "mpga", "m4a", "m4b", "m4r", "aac", "adts", "flac", "ogg", "oga", "opus", "spx", "wav",
    "wave", "wma", "aif", "aiff", "aifc", "ape", "wv", "tta", "tak", "mpc", "mpp", "dsf", "dff", "ac3", "eac3", "ec3",
    "dts", "dtshd", "thd", "mlp", "mka", "weba", "amr", "awb", "3ga", "au", "snd", "caf", "w64", "rf64", "voc", "ra",
    "oma", "aa3", "at3", "shn", "adx", "gsm", "ast", "brstm", "vqf",
];

/// Where mpv is, for files whose tags lofty can't read. Set once, when the app starts.
pub static MPV: OnceLock<PathBuf> = OnceLock::new();

/// Files that were opened from Explorer are kept under this name, apart from the folders
/// the listener added.
const OPENED: &str = "";

pub fn is_audio(path: &Path) -> bool {
    let ending = path.extension().and_then(|ending| ending.to_str());
    ending.is_some_and(|ending| EXTENSIONS.contains(&ending.to_ascii_lowercase().as_str()))
}

/// Each entry moves the database up one version. Never edit one that has shipped.
const MIGRATIONS: [&str; 4] = [
    "
    CREATE TABLE folders (path TEXT PRIMARY KEY);
    CREATE TABLE tracks (
        id INTEGER PRIMARY KEY,
        path TEXT NOT NULL UNIQUE,
        folder TEXT NOT NULL REFERENCES folders(path) ON DELETE CASCADE,
        title TEXT NOT NULL,
        artist TEXT NOT NULL,
        album TEXT NOT NULL,
        duration REAL NOT NULL,
        modified INTEGER NOT NULL
    );
    CREATE INDEX tracks_by_name ON tracks (title COLLATE NOCASE);
",
    "
    CREATE TABLE songs (
        id TEXT PRIMARY KEY,
        source TEXT NOT NULL,
        title TEXT NOT NULL,
        artist TEXT NOT NULL,
        album TEXT NOT NULL,
        duration REAL NOT NULL,
        artwork TEXT,
        artist_id TEXT,
        album_id TEXT
    );
    CREATE TABLE likes (
        song TEXT PRIMARY KEY REFERENCES songs(id),
        at INTEGER NOT NULL DEFAULT (unixepoch())
    );
    CREATE TABLE playlists (id INTEGER PRIMARY KEY, name TEXT NOT NULL);
    CREATE TABLE playlist_songs (
        playlist INTEGER NOT NULL REFERENCES playlists(id) ON DELETE CASCADE,
        song TEXT NOT NULL REFERENCES songs(id),
        place INTEGER NOT NULL,
        PRIMARY KEY (playlist, song)
    );
    CREATE TABLE plays (
        song TEXT NOT NULL REFERENCES songs(id),
        at INTEGER NOT NULL DEFAULT (unixepoch())
    );
    CREATE INDEX plays_by_song ON plays (song);
    CREATE TABLE settings (name TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE lyrics (song TEXT PRIMARY KEY, text TEXT NOT NULL);
",
    "
    ALTER TABLE plays ADD COLUMN seconds REAL NOT NULL DEFAULT 0;
    CREATE TABLE skips (
        song TEXT NOT NULL REFERENCES songs(id),
        at INTEGER NOT NULL DEFAULT (unixepoch())
    );
    CREATE TABLE about (song TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE downloads (song TEXT PRIMARY KEY REFERENCES songs(id), path TEXT NOT NULL, licence TEXT NOT NULL);
",
    // Files without tags are read again, because more can now be told from their names.
    "UPDATE tracks SET modified = 0 WHERE artist = 'Unknown Artist';",
];

#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Source {
    #[default]
    Local,
    YouTube,
    /// From a place in `sources.rs`, so it plays as a file. All of today's are freely licensed.
    Free,
}

impl Source {
    pub fn name(self) -> &'static str {
        match self {
            Self::Local => "local",
            Self::YouTube => "youtube",
            Self::Free => "free",
        }
    }

    pub fn named(name: &str) -> Self {
        match name {
            "local" => Self::Local,
            "free" => Self::Free,
            _ => Self::YouTube,
        }
    }
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Track {
    /// The library's number for a local song, or YouTube's video id.
    pub id: String,
    pub source: Source,
    pub title: String,
    pub artist: String,
    pub album: String,
    /// Seconds
    pub duration: f64,
    pub artwork: Option<String>,
    pub artist_id: Option<String>,
    pub album_id: Option<String>,
    /// The file, or the address of a free song. Empty for songs from YouTube.
    #[serde(skip)]
    pub path: PathBuf,
}

impl Track {
    /// Needs a connection to play
    pub fn is_remote(&self) -> bool {
        match self.source {
            Source::Local => false,
            Source::YouTube => true,
            Source::Free => !self.path.is_file(),
        }
    }
}

#[derive(Debug, Default, PartialEq, Serialize)]
pub struct ScanResult {
    pub found: usize,
    pub unreadable: usize,
}

struct Tags {
    title: String,
    artist: String,
    album: String,
    duration: f64,
}

pub struct Library {
    connection: Mutex<Connection>,
}

/// Where the interface asks for the picture inside a song file. See `lib.rs`.
/// Seconds two copies of a song may differ by.
const SAME_LENGTH: f64 = 2.0;

#[derive(Debug, Default, Serialize)]
pub struct Health {
    pub files: usize,
    pub bytes: u64,
    pub seconds: f64,
    pub missing: Vec<String>,
    /// Copies of the same song, the one worth keeping first
    pub duplicates: Vec<Vec<Copy>>,
}

#[derive(Debug, Serialize)]
pub struct Copy {
    pub id: String,
    pub title: String,
    pub artist: String,
    pub duration: f64,
    pub path: String,
    pub bytes: u64,
}

pub fn cover_address(id: &str) -> String {
    // WebView2 has no custom schemes of its own, so Tauri gives them a host name there.
    let base = if cfg!(windows) {
        "http://cover.localhost"
    } else {
        "cover://localhost"
    };
    format!("{base}/{id}")
}

/// The picture inside a song file, or beside it, with its type.
pub fn read_cover(path: &Path) -> Option<(Vec<u8>, String)> {
    let inside = lofty::read_from_path(path).ok().and_then(|file| {
        let tag = file.primary_tag().or_else(|| file.first_tag())?;
        let front = tag.pictures().iter().find(|p| p.pic_type() == PictureType::CoverFront);
        let picture = front.or_else(|| tag.pictures().first())?;
        let kind = picture.mime_type().map_or("image/jpeg", |kind| kind.as_str());
        Some((picture.data().to_vec(), kind.to_string()))
    });
    let beside = || {
        let names = [
            ("cover.jpg", "jpeg"),
            ("folder.jpg", "jpeg"),
            ("cover.png", "png"),
            ("folder.png", "png"),
        ];
        names.iter().find_map(|(name, kind)| {
            let data = std::fs::read(path.with_file_name(name)).ok()?;
            Some((data, format!("image/{kind}")))
        })
    };
    inside.or_else(beside)
}

fn track(row: &Row) -> rusqlite::Result<Track> {
    let id: String = row.get(0)?;
    Ok(Track {
        artwork: Some(cover_address(&id)),
        id,
        title: row.get(1)?,
        artist: row.get(2)?,
        album: row.get(3)?,
        duration: row.get(4)?,
        path: PathBuf::from(row.get::<_, String>(5)?),
        ..Track::default()
    })
}

fn read_tags(path: &Path) -> Option<Tags> {
    let file = lofty::read_from_path(path).ok()?;
    let tag = file.primary_tag().or_else(|| file.first_tag());
    let get = |key| tag.and_then(|tag| tag.get_string(key)).map(str::to_string);
    let artist = get(ItemKey::TrackArtist).filter(|artist| !artist.trim().is_empty());
    Some(described(
        path,
        get(ItemKey::TrackTitle),
        artist.or_else(|| get(ItemKey::AlbumArtist)),
        get(ItemKey::AlbumTitle),
        file.properties().duration().as_secs_f64(),
    ))
}

/// "03 - Someone - A_Song" is "A Song" by Someone. Only used when the file says nothing itself.
fn from_name(path: &Path) -> (Option<String>, String) {
    let whole = path
        .file_stem()
        .map(|name| name.to_string_lossy().into_owned())
        .unwrap_or_default();
    let spaced = if whole.contains(' ') {
        whole.clone()
    } else {
        whole.replace('_', " ")
    };
    let digits = spaced.chars().take_while(char::is_ascii_digit).count();
    let after = spaced[digits..].trim_start();
    // "99 Luftballons" keeps its number, and "01 - " and "01. " do not.
    let numbered = (1..=3).contains(&digits) && after.starts_with(['-', '.', ')', ']']);
    let rest = if numbered { after[1..].trim() } else { spaced.trim() };
    match rest.split_once(" - ") {
        Some((artist, title)) if !artist.trim().is_empty() && !title.trim().is_empty() => {
            (Some(artist.trim().into()), title.trim().into())
        }
        _ if rest.is_empty() => (None, whole),
        _ => (None, rest.to_string()),
    }
}

fn described(path: &Path, title: Option<String>, artist: Option<String>, album: Option<String>, duration: f64) -> Tags {
    let clean = |value: Option<String>| {
        let value = value.map(|v| v.trim_matches(|c: char| c.is_whitespace() || c == '\0').to_string());
        value.filter(|v| !v.is_empty())
    };
    let (title, artist) = match (clean(title), clean(artist)) {
        (Some(title), artist) => (title, artist),
        (None, artist) => {
            let (named, title) = from_name(path);
            (title, artist.or(named))
        }
    };
    Tags {
        title,
        artist: artist.unwrap_or_else(|| "Unknown Artist".into()),
        album: clean(album).unwrap_or_default(),
        duration,
    }
}

/// Reads tags quickly where it can, and asks mpv about the rest. mpv is started only if needed.
#[derive(Default)]
struct Reader {
    prober: Option<Option<Prober>>,
}

impl Reader {
    fn read(&mut self, path: &Path) -> Option<Tags> {
        if let Some(tags) = read_tags(path).filter(|tags| tags.duration > 0.0) {
            return Some(tags);
        }
        let start = || Prober::new(MPV.get()?).ok();
        let found = self.prober.get_or_insert_with(start).as_ref()?.read(path)?;
        Some(described(path, found.title, found.artist, found.album, found.duration))
    }
}

fn modified(path: &Path) -> i64 {
    std::fs::metadata(path)
        .and_then(|m| m.modified())
        .ok()
        .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
        .map_or(0, |d| d.as_secs() as i64)
}

impl Library {
    pub fn open(path: &Path) -> Result<Self> {
        Self::prepare(Connection::open(path)?)
    }

    fn prepare(mut connection: Connection) -> Result<Self> {
        connection.execute_batch("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;")?;
        let version: usize = connection.query_row("PRAGMA user_version", [], |row| row.get::<_, i64>(0))? as usize;
        for (index, migration) in MIGRATIONS.iter().enumerate().skip(version) {
            let change = connection.transaction()?;
            change.execute_batch(migration)?;
            change.pragma_update(None, "user_version", (index + 1) as i64)?;
            change.commit()?;
        }
        Ok(Self {
            connection: Mutex::new(connection),
        })
    }

    #[cfg(test)]
    pub fn in_memory() -> Self {
        Self::prepare(Connection::open_in_memory().unwrap()).unwrap()
    }

    pub fn folders(&self) -> Result<Vec<String>> {
        let connection = self.connection();
        let mut query = connection.prepare("SELECT path FROM folders WHERE path <> '' ORDER BY path")?;
        let rows = query.query_map([], |row| row.get(0))?;
        Ok(rows.collect::<rusqlite::Result<_>>()?)
    }

    /// Forgets a folder and its songs. The files stay where they are.
    pub fn remove_folder(&self, path: &str) -> Result<()> {
        self.connection()
            .execute("DELETE FROM folders WHERE path = ?1", [path])?;
        Ok(())
    }

    pub(crate) fn connection(&self) -> MutexGuard<'_, Connection> {
        self.connection.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// Reads a folder's songs, skipping files that have not changed since last time.
    pub fn scan(&self, folder: &Path) -> Result<ScanResult> {
        let root = folder.to_string_lossy().into_owned();
        std::fs::read_dir(folder)?;
        let known: std::collections::HashMap<String, i64> = {
            let connection = self.connection();
            let mut query = connection.prepare("SELECT path, modified FROM tracks WHERE folder <> ''")?;
            let rows = query.query_map([], |row| Ok((row.get(0)?, row.get(1)?)))?;
            rows.collect::<rusqlite::Result<_>>()?
        };

        // Files are read before the database is locked, so playback and search stay responsive.
        let mut reader = Reader::default();
        let mut result = ScanResult::default();
        let mut changed = Vec::new();
        let mut seen = std::collections::HashSet::new();
        let mut complete = true;
        for entry in WalkDir::new(folder) {
            let Ok(entry) = entry else {
                complete = false;
                continue;
            };
            let path = entry.path();
            if !entry.file_type().is_file() || !is_audio(path) {
                continue;
            }
            let key = path.to_string_lossy().into_owned();
            let time = modified(path);
            if known.get(&key) == Some(&time) {
                result.found += 1;
            } else if let Some(tags) = reader.read(path) {
                result.found += 1;
                changed.push((key.clone(), time, tags));
            } else {
                result.unreadable += 1;
            }
            seen.insert(key);
        }

        let mut connection = self.connection();
        let change = connection.transaction()?;
        change.execute("INSERT OR IGNORE INTO folders (path) VALUES (?1)", [&root])?;
        for (path, time, tags) in &changed {
            change.execute(
                "INSERT INTO tracks (path, folder, title, artist, album, duration, modified)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
                 ON CONFLICT (path) DO UPDATE SET title = excluded.title, artist = excluded.artist,
                    album = excluded.album, duration = excluded.duration, modified = excluded.modified,
                    folder = CASE folder WHEN '' THEN excluded.folder ELSE folder END",
                params![path, root, tags.title, tags.artist, tags.album, tags.duration, time],
            )?;
        }
        // Part of the folder could not be read, so a missing file may still be there.
        if complete {
            let stored: Vec<String> = {
                let mut query = change.prepare("SELECT path FROM tracks WHERE folder = ?1")?;
                let rows = query.query_map([&root], |row| row.get(0))?;
                rows.collect::<rusqlite::Result<_>>()?
            };
            for path in stored.iter().filter(|path| !seen.contains(*path)) {
                change.execute("DELETE FROM tracks WHERE path = ?1", [path])?;
            }
        }
        change.commit()?;
        Ok(result)
    }

    /// Takes in files from anywhere, so they can be played, liked and put into playlists.
    /// Those without sound are left out.
    pub fn adopt(&self, paths: &[PathBuf]) -> Result<Vec<Track>> {
        let mut reader = Reader::default();
        let mut tracks = Vec::new();
        for path in paths {
            let key = path.to_string_lossy();
            let known: Option<(String, i64)> = self
                .connection()
                .query_row(
                    "SELECT CAST(id AS TEXT), modified FROM tracks WHERE path = ?1",
                    [&key],
                    |row| Ok((row.get(0)?, row.get(1)?)),
                )
                .optional()?;
            let time = modified(path);
            let id = match known {
                Some((id, then)) if then == time => id,
                _ => {
                    let Some(tags) = reader.read(path) else { continue };
                    let connection = self.connection();
                    connection.execute("INSERT OR IGNORE INTO folders (path) VALUES (?1)", [OPENED])?;
                    connection.query_row(
                        "INSERT INTO tracks (path, folder, title, artist, album, duration, modified)
                         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
                         ON CONFLICT (path) DO UPDATE SET title = excluded.title, artist = excluded.artist,
                            album = excluded.album, duration = excluded.duration, modified = excluded.modified
                         RETURNING CAST(id AS TEXT)",
                        params![key, OPENED, tags.title, tags.artist, tags.album, tags.duration, time],
                        |row| row.get(0),
                    )?
                }
            };
            tracks.push(self.get(&id)?);
        }
        Ok(tracks)
    }

    /// Looks for changes in every folder. True when there were any.
    pub fn rescan(&self) -> Result<bool> {
        let before = self.stamp()?;
        for folder in self.folders()? {
            // An unplugged drive keeps its songs until it is back.
            if let Err(error) = self.scan(Path::new(&folder)) {
                eprintln!("{folder} was not read: {error}");
            }
        }
        Ok(self.stamp()? != before)
    }

    fn stamp(&self) -> Result<(i64, i64, i64)> {
        let sql = "SELECT COUNT(*), COALESCE(SUM(modified), 0), COALESCE(MAX(id), 0) FROM tracks";
        let read = |row: &rusqlite::Row| Ok((row.get(0)?, row.get(1)?, row.get(2)?));
        Ok(self.connection().query_row(sql, [], read)?)
    }

    /// Looks for lost files and songs that are there more than once.
    pub fn health(&self) -> Result<Health> {
        let mut health = Health::default();
        let mut same: std::collections::BTreeMap<(String, String), Vec<Copy>> = Default::default();
        for track in self.search("")? {
            let path = track.path.to_string_lossy().into_owned();
            let Ok(file) = std::fs::metadata(&track.path) else {
                health.missing.push(path);
                continue;
            };
            health.files += 1;
            health.bytes += file.len();
            health.seconds += track.duration;
            let key = (track.title.to_lowercase(), track.artist.to_lowercase());
            same.entry(key).or_default().push(Copy {
                id: track.id,
                title: track.title,
                artist: track.artist,
                duration: track.duration,
                path,
                bytes: file.len(),
            });
        }
        for mut copies in same.into_values() {
            copies.sort_by(|a, b| a.duration.total_cmp(&b.duration));
            // A live version shares the name but not the length.
            let mut groups = vec![Vec::<Copy>::new()];
            for copy in copies {
                let last = groups.last().and_then(|group| group.last());
                if last.is_some_and(|last| copy.duration - last.duration > SAME_LENGTH) {
                    groups.push(Vec::new());
                }
                groups.last_mut().expect("starts with one").push(copy);
            }
            for mut group in groups.into_iter().filter(|group| group.len() > 1) {
                // The largest file is usually the best sounding one.
                group.sort_by_key(|copy| std::cmp::Reverse(copy.bytes));
                health.duplicates.push(group);
            }
        }
        Ok(health)
    }

    pub fn search(&self, words: &str) -> Result<Vec<Track>> {
        let escaped = words
            .trim()
            .replace('\\', "\\\\")
            .replace('%', "\\%")
            .replace('_', "\\_");
        let connection = self.connection();
        let mut query = connection.prepare_cached(
            "SELECT CAST(id AS TEXT), title, artist, album, duration, path FROM tracks
             WHERE folder <> '' AND (title LIKE ?1 ESCAPE '\\' OR artist LIKE ?1 ESCAPE '\\' OR album LIKE ?1 ESCAPE '\\')
             ORDER BY title COLLATE NOCASE, id",
        )?;
        let rows = query.query_map([format!("%{escaped}%")], track)?;
        Ok(rows.collect::<rusqlite::Result<_>>()?)
    }

    pub fn get(&self, id: &str) -> Result<Track> {
        self.connection()
            .prepare_cached("SELECT CAST(id AS TEXT), title, artist, album, duration, path FROM tracks WHERE id = ?1")?
            .query_row([id], track)
            .optional()?
            .ok_or(Error::MissingTrack)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names_tell_what_tags_do_not() {
        let read = |name: &str| {
            let (artist, title) = from_name(Path::new(name));
            format!("{}|{title}", artist.unwrap_or_default())
        };
        for (name, expected) in [
            ("03 - Someone - A Song.mp3", "Someone|A Song"),
            ("Someone - A Song.flac", "Someone|A Song"),
            ("01. Intro.mp3", "|Intro"),
            ("99 Luftballons.mp3", "|99 Luftballons"),
            ("My_Song_Name.wav", "|My Song Name"),
            ("1999.mp3", "|1999"),
            ("07.mp3", "|07"),
        ] {
            assert_eq!(read(name), expected);
        }
    }
    use crate::test_audio::{folder, write_tone};

    #[test]
    fn scan_follows_files_added_and_removed() {
        let dir = folder("scan");
        write_tone(&dir.join("First Song.wav"), 1);
        write_tone(&dir.join("100% Second.wav"), 1);
        std::fs::write(dir.join("notes.txt"), "not music").unwrap();
        std::fs::write(dir.join("broken.mp3"), "not really audio").unwrap();
        let library = Library::in_memory();

        assert_eq!(
            library.scan(&dir).unwrap(),
            ScanResult {
                found: 2,
                unreadable: 1
            }
        );
        assert_eq!(library.search("").unwrap().len(), 2);
        let first = library.search("first").unwrap().remove(0);
        assert_eq!(
            (first.title.as_str(), first.artist.as_str()),
            ("First Song", "Unknown Artist")
        );
        assert!((first.duration - 1.0).abs() < 0.05);

        std::fs::remove_file(dir.join("100% Second.wav")).unwrap();
        library.scan(&dir).unwrap();
        assert_eq!(library.search("").unwrap(), vec![first.clone()]);
        assert_eq!(library.get(&first.id).unwrap(), first);
        assert!(matches!(library.get("9999"), Err(Error::MissingTrack)));
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn search_treats_symbols_as_text() {
        let dir = folder("symbols");
        write_tone(&dir.join("100% Real.wav"), 1);
        write_tone(&dir.join("Plain.wav"), 1);
        let library = Library::in_memory();
        library.scan(&dir).unwrap();
        assert_eq!(library.search("%").unwrap().len(), 1);
        assert_eq!(library.search("_").unwrap().len(), 0);
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn a_folder_that_is_gone_keeps_its_songs() {
        let dir = folder("gone");
        write_tone(&dir.join("Song.wav"), 1);
        let library = Library::in_memory();
        library.scan(&dir).unwrap();
        std::fs::remove_dir_all(&dir).unwrap();
        assert!(library.scan(&dir).is_err());
        assert_eq!(library.search("").unwrap().len(), 1);
    }

    #[test]
    fn health_finds_copies_and_lost_files() {
        let dir = folder("health");
        write_tone(&dir.join("Song.wav"), 2);
        write_tone(&dir.join("Lost.wav"), 2);
        let library = Library::in_memory();
        library.scan(&dir).unwrap();
        assert!(!library.rescan().unwrap());
        // Without tags a song is named after its file, so a second folder holds the copy.
        std::fs::create_dir(dir.join("again")).unwrap();
        write_tone(&dir.join("again/Song.wav"), 3);
        assert!(library.rescan().unwrap());
        std::fs::remove_file(dir.join("Lost.wav")).unwrap();

        let health = library.health().unwrap();
        assert_eq!((health.files, health.missing.len(), health.duplicates.len()), (2, 1, 1));
        assert!(health.duplicates[0][0].path.contains("again"));
        std::fs::remove_dir_all(dir).unwrap();
    }
}
