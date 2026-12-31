//! What the listener keeps: likes, playlists, history, lyrics and settings.

use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};

use rusqlite::{params, Connection, OptionalExtension, Row};
use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};

use crate::error::{Error, Result};
use crate::library::{cover_address, Library, Source, Track};
use crate::lyrics::Script;
use crate::sources;
use crate::youtube::Collection;

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Playlist {
    pub id: i64,
    pub name: String,
    pub count: i64,
    pub artwork: Option<String>,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct Backup {
    pub version: u32,
    pub likes: Vec<Track>,
    pub playlists: Vec<(String, Vec<Track>)>,
    pub plays: Vec<(Track, i64)>,
    /// The choices from the welcome pages
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub languages: Vec<String>,
    #[serde(default)]
    pub genres: Vec<String>,
    #[serde(default)]
    pub artists: Vec<Collection>,
    /// The app's language and how lyrics are written
    #[serde(default)]
    pub language: String,
    #[serde(default)]
    pub lyrics_script: Script,
}

const BACKUP_VERSION: u32 = 1;

/// A saved song keeps its details, so it still shows when its file or connection is gone.
const SONG: &str = "s.id, s.source, s.title, s.artist, s.album, s.duration, s.artwork, s.artist_id, s.album_id,
    COALESCE(t.path, d.path, '') FROM songs s LEFT JOIN tracks t ON s.source = 'local' AND t.id = CAST(s.id AS INTEGER)
    LEFT JOIN downloads d ON d.song = s.id";

fn song(row: &Row) -> rusqlite::Result<Track> {
    let id: String = row.get(0)?;
    let source = Source::named(&row.get::<_, String>(1)?);
    let mut path: PathBuf = row.get::<_, String>(9)?.into();
    if source == Source::Free && !path.is_file() {
        path = sources::of(&id)
            .and_then(|place| place.address(&id))
            .unwrap_or_default()
            .into();
    }
    Ok(Track {
        id,
        source,
        title: row.get(2)?,
        artist: row.get(3)?,
        album: row.get(4)?,
        duration: row.get(5)?,
        artwork: row.get(6)?,
        artist_id: row.get(7)?,
        album_id: row.get(8)?,
        path,
    })
}

fn keep(connection: &Connection, track: &Track) -> rusqlite::Result<()> {
    connection
        .prepare_cached(
            "INSERT INTO songs (id, source, title, artist, album, duration, artwork, artist_id, album_id)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)
             ON CONFLICT (id) DO UPDATE SET title = excluded.title, artist = excluded.artist, album = excluded.album,
                duration = excluded.duration, artwork = excluded.artwork,
                artist_id = COALESCE(excluded.artist_id, artist_id), album_id = COALESCE(excluded.album_id, album_id)",
        )?
        .execute(params![
            track.id,
            track.source.name(),
            track.title,
            track.artist,
            track.album,
            track.duration,
            track.artwork,
            track.artist_id,
            track.album_id
        ])?;
    Ok(())
}

fn name_for(name: &str) -> Result<&str> {
    let name = name.trim();
    if name.is_empty() {
        return Err(Error::Other("Give the playlist a name.".into()));
    }
    Ok(name)
}

impl Library {
    fn songs(&self, sql: &str, values: impl rusqlite::Params) -> Result<Vec<Track>> {
        let connection = self.connection();
        let mut query = connection.prepare_cached(sql)?;
        let rows = query.query_map(values, song)?;
        Ok(rows.collect::<rusqlite::Result<_>>()?)
    }

    pub fn keep(&self, tracks: &[Track]) -> Result<()> {
        let mut connection = self.connection();
        let change = connection.transaction()?;
        tracks.iter().try_for_each(|track| keep(&change, track))?;
        Ok(change.commit()?)
    }

    /// A song seen before, wherever it plays from.
    pub fn find(&self, id: &str) -> Result<Track> {
        if let Ok(track) = self.get(id) {
            return Ok(track);
        }
        let found = self.songs(&format!("SELECT {SONG} WHERE s.id = ?1"), [id])?;
        found.into_iter().next().ok_or(Error::MissingTrack)
    }

    pub fn set_liked(&self, track: &Track, liked: bool) -> Result<()> {
        let connection = self.connection();
        if liked {
            keep(&connection, track)?;
            connection.execute("INSERT OR IGNORE INTO likes (song) VALUES (?1)", [&track.id])?;
        } else {
            connection.execute("DELETE FROM likes WHERE song = ?1", [&track.id])?;
        }
        Ok(())
    }

    pub fn likes(&self) -> Result<Vec<Track>> {
        self.songs(
            &format!("SELECT {SONG} JOIN likes l ON l.song = s.id ORDER BY l.at DESC, l.rowid DESC"),
            [],
        )
    }

    pub fn playlists(&self) -> Result<Vec<Playlist>> {
        let connection = self.connection();
        let mut query = connection.prepare_cached(
            "SELECT p.id, p.name, (SELECT COUNT(*) FROM playlist_songs WHERE playlist = p.id),
                (SELECT s.artwork FROM playlist_songs i JOIN songs s ON s.id = i.song
                 WHERE i.playlist = p.id AND s.artwork IS NOT NULL ORDER BY i.place LIMIT 1)
             FROM playlists p ORDER BY p.name COLLATE NOCASE",
        )?;
        let rows = query.query_map([], |row| {
            Ok(Playlist {
                id: row.get(0)?,
                name: row.get(1)?,
                count: row.get(2)?,
                artwork: row.get(3)?,
            })
        })?;
        Ok(rows.collect::<rusqlite::Result<_>>()?)
    }

    pub fn playlist(&self, id: i64) -> Result<Vec<Track>> {
        self.songs(
            &format!("SELECT {SONG} JOIN playlist_songs i ON i.song = s.id WHERE i.playlist = ?1 ORDER BY i.place"),
            [id],
        )
    }

    pub fn create_playlist(&self, name: &str) -> Result<i64> {
        let connection = self.connection();
        connection.execute("INSERT INTO playlists (name) VALUES (?1)", [name_for(name)?])?;
        Ok(connection.last_insert_rowid())
    }

    pub fn rename_playlist(&self, id: i64, name: &str) -> Result<()> {
        let values = params![name_for(name)?, id];
        self.connection()
            .execute("UPDATE playlists SET name = ?1 WHERE id = ?2", values)?;
        Ok(())
    }

    pub fn delete_playlist(&self, id: i64) -> Result<()> {
        self.connection().execute("DELETE FROM playlists WHERE id = ?1", [id])?;
        Ok(())
    }

    /// Adds songs to the end, leaving out those already there. Returns how many were added.
    pub fn add_to_playlist(&self, id: i64, tracks: &[Track]) -> Result<usize> {
        let mut connection = self.connection();
        let change = connection.transaction()?;
        let mut added = 0;
        for track in tracks {
            keep(&change, track)?;
            added += change.execute(
                "INSERT OR IGNORE INTO playlist_songs (playlist, song, place)
                 VALUES (?1, ?2, (SELECT COALESCE(MAX(place), 0) + 1 FROM playlist_songs WHERE playlist = ?1))",
                params![id, track.id],
            )?;
        }
        change.commit()?;
        Ok(added)
    }

    pub fn remove_from_playlist(&self, id: i64, song: &str) -> Result<()> {
        let sql = "DELETE FROM playlist_songs WHERE playlist = ?1 AND song = ?2";
        self.connection().execute(sql, params![id, song])?;
        Ok(())
    }

    /// Puts a playlist's songs in this order.
    pub fn order_playlist(&self, id: i64, songs: &[String]) -> Result<()> {
        let mut connection = self.connection();
        let change = connection.transaction()?;
        for (place, song) in songs.iter().enumerate() {
            change.execute(
                "UPDATE playlist_songs SET place = ?3 WHERE playlist = ?1 AND song = ?2",
                params![id, song, place as i64 + 1],
            )?;
        }
        Ok(change.commit()?)
    }

    pub fn record_play(&self, track: &Track) -> Result<()> {
        let connection = self.connection();
        keep(&connection, track)?;
        connection.execute("INSERT INTO plays (song) VALUES (?1)", [&track.id])?;
        Ok(())
    }

    /// Latest first, each song once.
    pub fn recent(&self, most: i64) -> Result<Vec<Track>> {
        self.songs(
            &format!(
                "SELECT {SONG} JOIN (SELECT song, MAX(rowid) AS last FROM plays GROUP BY song) p ON p.song = s.id
                 ORDER BY p.last DESC LIMIT ?1"
            ),
            [most],
        )
    }

    /// Played most in the last 90 days.
    pub fn favourites(&self, most: i64) -> Result<Vec<Track>> {
        self.songs(
            &format!(
                "SELECT {SONG} JOIN (SELECT song, COUNT(*) AS times, MAX(rowid) AS last FROM plays
                    WHERE at > unixepoch() - 90 * 86400 GROUP BY song) p ON p.song = s.id
                 ORDER BY p.times DESC, p.last DESC LIMIT ?1"
            ),
            [most],
        )
    }

    /// Songs picked by a query that gives each `song` with its count `n` and its `last` play
    pub(crate) fn played(&self, picked: &str) -> Result<Vec<Track>> {
        self.songs(
            &format!("SELECT {SONG} JOIN ({picked}) p ON p.song = s.id ORDER BY p.n DESC, p.last DESC LIMIT 20"),
            [],
        )
    }

    pub fn clear_history(&self) -> Result<()> {
        self.connection()
            .execute_batch("DELETE FROM plays; DELETE FROM skips;")?;
        Ok(())
    }

    pub fn setting<T: DeserializeOwned>(&self, name: &str) -> Result<Option<T>> {
        let sql = "SELECT value FROM settings WHERE name = ?1";
        let value: Option<String> = self.connection().query_row(sql, [name], |row| row.get(0)).optional()?;
        // One written by another version may not fit. Starting afresh beats not starting.
        Ok(value.and_then(|value| serde_json::from_str(&value).ok()))
    }

    pub fn set_setting(&self, name: &str, value: &impl Serialize) -> Result<()> {
        let value = serde_json::to_string(value).map_err(|error| Error::Other(error.to_string()))?;
        self.connection().execute(
            "INSERT OR REPLACE INTO settings (name, value) VALUES (?1, ?2)",
            [name, &value],
        )?;
        Ok(())
    }

    pub fn lyrics(&self, song: &str) -> Result<Option<String>> {
        let sql = "SELECT text FROM lyrics WHERE song = ?1";
        Ok(self.connection().query_row(sql, [song], |row| row.get(0)).optional()?)
    }

    pub fn keep_lyrics(&self, song: &str, text: &str) -> Result<()> {
        self.connection().execute(
            "INSERT OR REPLACE INTO lyrics (song, text) VALUES (?1, ?2)",
            [song, text],
        )?;
        Ok(())
    }

    /// What was found out about a song before
    pub fn about<T: DeserializeOwned>(&self, song: &str) -> Result<Option<T>> {
        let sql = "SELECT value FROM about WHERE song = ?1";
        let value: Option<String> = self.connection().query_row(sql, [song], |row| row.get(0)).optional()?;
        Ok(value.and_then(|value| serde_json::from_str(&value).ok()))
    }

    pub fn keep_about(&self, song: &str, value: &impl Serialize) -> Result<()> {
        let value = serde_json::to_string(value).map_err(|error| Error::Other(error.to_string()))?;
        self.connection().execute(
            "INSERT OR REPLACE INTO about (song, value) VALUES (?1, ?2)",
            [song, &value],
        )?;
        Ok(())
    }

    /// Forgets lyrics and stories, which can be looked up again.
    pub fn forget_found(&self) -> Result<()> {
        Ok(self
            .connection()
            .execute_batch("DELETE FROM lyrics; DELETE FROM about;")?)
    }

    /// True while there is nothing worth a backup.
    pub fn is_untouched(&self) -> Result<bool> {
        let sql = "SELECT NOT EXISTS (SELECT 1 FROM likes) AND NOT EXISTS (SELECT 1 FROM playlists)
            AND NOT EXISTS (SELECT 1 FROM plays)";
        Ok(self.connection().query_row(sql, [], |row| row.get(0))?)
    }

    pub fn keep_download(&self, song: &str, path: &Path, licence: &str) -> Result<()> {
        self.connection().execute(
            "INSERT OR REPLACE INTO downloads (song, path, licence) VALUES (?1, ?2, ?3)",
            params![song, path.to_string_lossy(), licence],
        )?;
        Ok(())
    }

    fn download_rows(&self) -> Result<Vec<(String, PathBuf)>> {
        let connection = self.connection();
        let mut query = connection.prepare_cached("SELECT song, path FROM downloads")?;
        let rows = query.query_map([], |row| Ok((row.get(0)?, row.get::<_, String>(1)?.into())))?;
        Ok(rows.collect::<rusqlite::Result<_>>()?)
    }

    /// Ids of the songs whose files are still there
    pub fn downloaded(&self) -> Result<HashSet<String>> {
        let rows = self.download_rows()?.into_iter();
        Ok(rows.filter(|(_, path)| path.is_file()).map(|(song, _)| song).collect())
    }

    pub fn download_files(&self) -> Result<Vec<PathBuf>> {
        Ok(self.download_rows()?.into_iter().map(|(_, path)| path).collect())
    }

    /// The downloaded songs, as the files they are. Latest first.
    pub fn download_songs(&self) -> Result<Vec<Track>> {
        let ids: Vec<String> = {
            let connection = self.connection();
            let mut query = connection.prepare_cached(
                "SELECT CAST(t.id AS TEXT) FROM downloads d JOIN tracks t ON t.path = d.path ORDER BY d.rowid DESC",
            )?;
            let rows = query.query_map([], |row| row.get(0))?;
            rows.collect::<rusqlite::Result<_>>()?
        };
        ids.iter().map(|id| self.get(id)).collect()
    }

    /// Deletes downloaded files, all of them or the one that is this song.
    /// Files the listener put in the same folder are not touched.
    pub fn remove_downloads(&self, only: Option<&str>) -> Result<()> {
        let only = only.map(|id| self.get(id)).transpose()?.map(|track| track.path);
        for (song, path) in self.download_rows()? {
            if only.as_ref().is_some_and(|only| *only != path) {
                continue;
            }
            if path.exists() {
                std::fs::remove_file(&path)?;
            }
            let connection = self.connection();
            connection.execute("DELETE FROM downloads WHERE song = ?1", [&song])?;
            connection.execute("DELETE FROM tracks WHERE path = ?1", [path.to_string_lossy()])?;
        }
        Ok(())
    }

    pub fn backup(&self) -> Result<Backup> {
        let playlists = self.playlists()?;
        let plays: Vec<(String, i64)> = {
            let connection = self.connection();
            let mut query = connection.prepare("SELECT song, at FROM plays ORDER BY rowid")?;
            let rows = query.query_map([], |row| Ok((row.get(0)?, row.get(1)?)))?;
            rows.collect::<rusqlite::Result<_>>()?
        };
        let songs: HashMap<String, Track> = self
            .songs(&format!("SELECT {SONG}"), [])?
            .into_iter()
            .map(|track| (track.id.clone(), track))
            .collect();
        Ok(Backup {
            version: BACKUP_VERSION,
            likes: self.likes()?,
            playlists: playlists
                .into_iter()
                .map(|p| Ok((p.name, self.playlist(p.id)?)))
                .collect::<Result<_>>()?,
            plays: plays
                .into_iter()
                .filter_map(|(id, at)| Some((songs.get(&id)?.clone(), at)))
                .collect(),
            name: String::new(),
            language: String::new(),
            lyrics_script: Script::default(),
            languages: Vec::new(),
            genres: Vec::new(),
            artists: Vec::new(),
        })
    }

    /// Adds what a backup holds, and removes nothing. A song on this PC is matched by its
    /// name, because its number can differ, and is left out if it isn't here.
    pub fn restore(&self, backup: Backup) -> Result<()> {
        if backup.version > BACKUP_VERSION {
            return Err(Error::Other(
                "That backup was made by a newer AuraMusic. Update the app first.".into(),
            ));
        }
        let mut connection = self.connection();
        let change = connection.transaction()?;
        let place = |mut track: Track| -> rusqlite::Result<Option<Track>> {
            if track.source == Source::Local {
                let sql = "SELECT CAST(id AS TEXT) FROM tracks WHERE title = ?1 AND artist = ?2 AND album = ?3";
                let found = change.query_row(sql, [&track.title, &track.artist, &track.album], |row| row.get(0));
                let Some(id): Option<String> = found.optional()? else {
                    return Ok(None);
                };
                track.artwork = Some(cover_address(&id));
                track.id = id;
            }
            keep(&change, &track)?;
            Ok(Some(track))
        };
        for track in backup.likes.into_iter().rev() {
            if let Some(track) = place(track)? {
                change.execute("INSERT OR IGNORE INTO likes (song) VALUES (?1)", [&track.id])?;
            }
        }
        for (name, tracks) in backup.playlists {
            let known = change.query_row("SELECT id FROM playlists WHERE name = ?1", [&name], |row| row.get(0));
            let id: i64 = match known.optional()? {
                Some(id) => id,
                None => {
                    change.execute("INSERT INTO playlists (name) VALUES (?1)", [&name])?;
                    change.last_insert_rowid()
                }
            };
            for track in tracks {
                if let Some(track) = place(track)? {
                    change.execute(
                        "INSERT OR IGNORE INTO playlist_songs (playlist, song, place)
                         VALUES (?1, ?2, (SELECT COALESCE(MAX(place), 0) + 1 FROM playlist_songs WHERE playlist = ?1))",
                        params![id, track.id],
                    )?;
                }
            }
        }
        for (track, at) in backup.plays {
            if let Some(track) = place(track)? {
                change.execute(
                    "INSERT INTO plays (song, at) SELECT ?1, ?2
                     WHERE NOT EXISTS (SELECT 1 FROM plays WHERE song = ?1 AND at = ?2)",
                    params![track.id, at],
                )?;
            }
        }
        Ok(change.commit()?)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn online(id: &str) -> Track {
        Track {
            id: id.into(),
            source: Source::YouTube,
            title: format!("Song {id}"),
            ..Track::default()
        }
    }

    fn ids(tracks: &[Track]) -> Vec<&str> {
        tracks.iter().map(|t| t.id.as_str()).collect()
    }

    #[test]
    fn likes_playlists_and_history_are_kept() {
        let library = Library::in_memory();
        let (a, b, c) = (online("aaaaaaaaaaa"), online("bbbbbbbbbbb"), online("ccccccccccc"));
        library.set_liked(&a, true).unwrap();
        library.set_liked(&b, true).unwrap();
        library.set_liked(&b, true).unwrap();
        assert_eq!(ids(&library.likes().unwrap()), [&b.id, &a.id]);
        library.set_liked(&a, false).unwrap();
        assert_eq!(library.likes().unwrap(), vec![b.clone()]);
        assert_eq!(library.find(&a.id).unwrap(), a);

        assert!(library.create_playlist("  ").is_err());
        let list = library.create_playlist(" Drive ").unwrap();
        let songs = [a.clone(), b.clone(), c.clone()];
        assert_eq!(library.add_to_playlist(list, &songs).unwrap(), 3);
        assert_eq!(library.add_to_playlist(list, &songs[..1]).unwrap(), 0);
        library
            .order_playlist(list, &[c.id.clone(), a.id.clone(), b.id.clone()])
            .unwrap();
        library.remove_from_playlist(list, &a.id).unwrap();
        assert_eq!(ids(&library.playlist(list).unwrap()), [&c.id, &b.id]);
        let shown = library.playlists().unwrap();
        assert_eq!((shown[0].name.as_str(), shown[0].count), ("Drive", 2));

        for track in [&a, &b, &a, &c] {
            library.record_play(track).unwrap();
        }
        assert_eq!(ids(&library.recent(10).unwrap()), [&c.id, &a.id, &b.id]);
        assert_eq!(library.favourites(1).unwrap()[0].id, a.id);

        library.set_setting("volume", &40).unwrap();
        assert_eq!(library.setting::<u8>("volume").unwrap(), Some(40));
        assert_eq!(library.setting::<Vec<u8>>("volume").unwrap(), None);

        // Restoring adds, twice changes nothing, and what is there stays. The two plays of `a`
        // share a second here, so they count once.
        let backup = serde_json::to_string(&library.backup().unwrap()).unwrap();
        let other = Library::in_memory();
        other.set_liked(&c, true).unwrap();
        for _ in 0..2 {
            other.restore(serde_json::from_str(&backup).unwrap()).unwrap();
        }
        assert_eq!(other.likes().unwrap().len(), 2);
        assert_eq!(
            ids(&other.playlist(other.playlists().unwrap()[0].id).unwrap()),
            [&c.id, &b.id]
        );
        assert_eq!(other.backup().unwrap().plays.len(), 3);

        library.delete_playlist(list).unwrap();
        library.clear_history().unwrap();
        assert!(library.playlists().unwrap().is_empty() && library.recent(5).unwrap().is_empty());
    }
}
