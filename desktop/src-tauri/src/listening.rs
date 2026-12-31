//! What the listener's own history says: Home's personal rows, Smart Shuffle's taste and the
//! figures in Your Listening. All of it is worked out here and stays on this PC.

use std::collections::{HashMap, HashSet};

use rusqlite::params;
use serde::Serialize;

use crate::error::Result;
use crate::library::{Library, Source, Track};
use crate::shuffle::{artist, Taste};
use crate::youtube::{Collection, Shelf};

/// How much must be known before a row of Home is worth showing. One point is one song
/// played; four liked songs are another, up to 15. The Android app counts the same way.
const TOP_SONGS: i64 = 12;
const ON_REPEAT: i64 = 20;
const ALBUMS: i64 = 30;
const THIS_HOUR: i64 = 50;
const FORGOTTEN: i64 = 70;
/// A row with fewer than this looks like a mistake.
const FEWEST: usize = 4;
const MOST: i64 = 20;

#[derive(Debug, Default, Serialize)]
pub struct ForYou {
    pub signal: i64,
    pub shelves: Vec<Shelf>,
}

#[derive(Debug, Serialize)]
pub struct Artist {
    pub name: String,
    pub plays: i64,
    pub id: Option<String>,
    pub artwork: Option<String>,
}

#[derive(Debug, Default, Serialize)]
pub struct Insights {
    /// Seconds heard in the last 7 days, and ever
    pub week: f64,
    pub ever: f64,
    pub plays: i64,
    /// Days in a row with music, up to today or yesterday
    pub streak: i64,
    pub artists: Vec<Artist>,
    pub songs: Vec<Track>,
    /// Songs played in each hour of the day
    pub hours: Vec<i64>,
}

impl Library {
    /// Adds up how long the latest play lasted.
    pub fn heard(&self, song: &str, seconds: f64) -> Result<()> {
        self.connection().execute(
            "UPDATE plays SET seconds = ?2 WHERE rowid = (SELECT MAX(rowid) FROM plays WHERE song = ?1)",
            params![song, seconds],
        )?;
        Ok(())
    }

    pub fn record_skip(&self, track: &Track) -> Result<()> {
        self.keep(std::slice::from_ref(track))?;
        self.connection()
            .execute("INSERT INTO skips (song) VALUES (?1)", [&track.id])?;
        Ok(())
    }

    fn count(&self, sql: &str) -> Result<i64> {
        Ok(self.connection().query_row(sql, [], |row| row.get(0))?)
    }

    /// How much is known about the listener
    pub fn signal(&self) -> Result<i64> {
        let likes = self.count("SELECT COUNT(*) FROM likes")?;
        Ok(self.count("SELECT COUNT(*) FROM plays")? + (likes / 4).min(15))
    }

    /// Songs already played or liked
    pub fn familiar(&self) -> Result<HashSet<String>> {
        let connection = self.connection();
        let mut query = connection.prepare("SELECT song FROM plays UNION SELECT song FROM likes")?;
        let rows = query.query_map([], |row| row.get(0))?;
        Ok(rows.collect::<rusqlite::Result<_>>()?)
    }

    pub fn taste(&self) -> Result<Taste> {
        let mut taste = Taste::default();
        let mut add = |sql: &str, artists: f64, songs: f64| -> Result<()> {
            let connection = self.connection();
            let mut query = connection.prepare(sql)?;
            let rows = query.query_map([], |row| {
                let track = Track {
                    id: row.get(0)?,
                    artist: row.get(1)?,
                    ..Track::default()
                };
                Ok((track, row.get::<_, f64>(2)?))
            })?;
            for row in rows {
                let (track, times) = row?;
                *taste.artists.entry(artist(&track)).or_default() += times * artists;
                *taste.songs.entry(track.id).or_default() += times * songs;
            }
            Ok(())
        };
        let counted = |table: &str| {
            format!("SELECT s.id, s.artist, CAST(COUNT(*) AS REAL) FROM {table} x JOIN songs s ON s.id = x.song GROUP BY s.id")
        };
        add(&counted("plays"), 1.0, 0.0)?;
        add(&counted("likes"), 4.0, 0.0)?;
        add(&counted("skips"), -3.0, -8.0)?;
        taste.recent = self.recent(20)?.into_iter().map(|track| track.id).collect();
        Ok(taste)
    }

    /// Home's rows from this PC. More of them appear the more is known.
    pub fn for_you(&self) -> Result<ForYou> {
        let signal = self.signal()?;
        let mut shelves = Vec::new();
        let mut row = |needs: i64, title: &str, songs: &dyn Fn() -> Result<Vec<Track>>| -> Result<()> {
            if signal < needs {
                return Ok(());
            }
            let songs = songs()?;
            if songs.len() >= FEWEST {
                shelves.push(Shelf {
                    title: title.into(),
                    songs,
                    collections: Vec::new(),
                });
            }
            Ok(())
        };
        row(ON_REPEAT, "On Repeat", &|| {
            self.played(
                "SELECT song, COUNT(*) AS n, MAX(rowid) AS last FROM plays WHERE at > unixepoch() - 14 * 86400
                 GROUP BY song HAVING n >= 3",
            )
        })?;
        row(TOP_SONGS, "Your Top Songs", &|| self.favourites(MOST))?;
        let hour = self.count("SELECT CAST(strftime('%H', 'now', 'localtime') AS INTEGER)")?;
        let (name, from, to) = match hour {
            5..=11 => ("Your Mornings", 5, 11),
            12..=17 => ("Your Afternoons", 12, 17),
            18..=22 => ("Your Evenings", 18, 22),
            _ => ("Your Late Nights", 23, 28),
        };
        row(THIS_HOUR, name, &|| {
            // Hours after midnight belong to the night before.
            self.played(&format!(
                "SELECT song, COUNT(*) AS n, MAX(rowid) AS last,
                    CAST(strftime('%H', at, 'unixepoch', 'localtime') AS INTEGER) AS hour FROM plays
                 WHERE (CASE WHEN hour < 5 THEN hour + 24 ELSE hour END) BETWEEN {from} AND {to} GROUP BY song"
            ))
        })?;
        row(FORGOTTEN, "Forgotten Favourites", &|| {
            self.played(
                "SELECT song, COUNT(*) AS n, MAX(rowid) AS last FROM plays GROUP BY song
                 HAVING n >= 3 AND MAX(at) < unixepoch() - 30 * 86400",
            )
        })?;
        if signal >= ALBUMS {
            let collections = self.albums()?;
            if collections.len() >= FEWEST {
                shelves.push(Shelf {
                    title: "Albums You Love".into(),
                    songs: Vec::new(),
                    collections,
                });
            }
        }
        Ok(ForYou { signal, shelves })
    }

    fn albums(&self) -> Result<Vec<Collection>> {
        let connection = self.connection();
        let mut query = connection.prepare(
            "SELECT s.album_id, s.album, s.artist, s.artwork, COUNT(*) AS n FROM plays p JOIN songs s ON s.id = p.song
             WHERE s.album_id IS NOT NULL AND s.album <> '' GROUP BY s.album_id ORDER BY n DESC, MAX(p.rowid) DESC LIMIT 12",
        )?;
        let rows = query.query_map([], |row| {
            Ok(Collection {
                id: row.get(0)?,
                title: row.get(1)?,
                detail: row.get(2)?,
                artwork: row.get(3)?,
            })
        })?;
        Ok(rows.collect::<rusqlite::Result<_>>()?)
    }

    pub fn insights(&self) -> Result<Insights> {
        let songs = self.favourites(10)?;
        let connection = self.connection();
        let seconds = |since: &str| -> rusqlite::Result<f64> {
            let sql = format!("SELECT COALESCE(SUM(seconds), 0.0) FROM plays WHERE {since}");
            connection.query_row(&sql, [], |row| row.get(0))
        };
        let mut hours = vec![0; 24];
        let mut query = connection.prepare(
            "SELECT CAST(strftime('%H', at, 'unixepoch', 'localtime') AS INTEGER), COUNT(*) FROM plays GROUP BY 1",
        )?;
        for row in query.query_map([], |row| Ok((row.get::<_, i64>(0)?, row.get(1)?)))? {
            let (hour, plays) = row?;
            if let Some(place) = hours.get_mut(hour as usize) {
                *place = plays;
            }
        }
        // How many days ago each day with music was, latest first
        let mut query = connection.prepare(
            "SELECT DISTINCT CAST(julianday('now', 'localtime', 'start of day')
                - julianday(at, 'unixepoch', 'localtime', 'start of day') AS INTEGER) FROM plays ORDER BY 1",
        )?;
        let days: Vec<i64> = query
            .query_map([], |row| row.get(0))?
            .collect::<rusqlite::Result<_>>()?;
        let first = days.first().copied().unwrap_or_default();
        let streak = days
            .iter()
            .zip(first..)
            .take_while(|(day, expected)| **day == *expected)
            .count() as i64;

        let mut query = connection.prepare(
            "SELECT s.artist, s.artist_id, s.artwork, COUNT(*) FROM plays p JOIN songs s ON s.id = p.song
             GROUP BY s.id ORDER BY 4 DESC",
        )?;
        let mut artists: Vec<Artist> = Vec::new();
        let mut places: HashMap<String, usize> = HashMap::new();
        for row in query.query_map([], |row| {
            Ok((
                row.get::<_, String>(0)?,
                row.get(1)?,
                row.get(2)?,
                row.get::<_, i64>(3)?,
            ))
        })? {
            let (byline, id, artwork, plays) = row?;
            let name = byline.split([',', '&']).next().unwrap_or_default().trim().to_string();
            if name.is_empty() || name == "Unknown Artist" {
                continue;
            }
            let place = *places.entry(name.to_lowercase()).or_insert_with(|| {
                artists.push(Artist {
                    name,
                    plays: 0,
                    id: None,
                    artwork: None,
                });
                artists.len() - 1
            });
            let artist = &mut artists[place];
            artist.plays += plays;
            artist.id = artist.id.take().or(id);
            artist.artwork = artist.artwork.take().or(artwork);
        }
        artists.sort_by_key(|artist| std::cmp::Reverse(artist.plays));
        artists.truncate(8);
        Ok(Insights {
            week: seconds("at > unixepoch() - 7 * 86400")?,
            ever: seconds("1")?,
            plays: connection.query_row("SELECT COUNT(*) FROM plays", [], |row| row.get(0))?,
            streak: if first <= 1 { streak } else { 0 },
            artists,
            songs,
            hours,
        })
    }

    /// Songs to look for more like, by different artists. They change from day to day.
    pub fn seeds(&self, most: usize) -> Result<Vec<Track>> {
        let mut songs = self.favourites(40)?;
        songs.extend(self.likes()?.into_iter().take(40));
        songs.retain(|track| track.source == Source::YouTube);
        let mut chance = fastrand::Rng::with_seed(
            self.count("SELECT CAST(julianday('now', 'localtime', 'start of day') AS INTEGER)")? as u64,
        );
        chance.shuffle(&mut songs);
        let mut seen = HashSet::new();
        songs.retain(|track| seen.insert(artist(track)));
        songs.truncate(most);
        Ok(songs)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn song(id: &str, artist: &str) -> Track {
        Track {
            id: id.into(),
            source: Source::YouTube,
            title: format!("Song {id}"),
            artist: artist.into(),
            album: format!("Album {id}"),
            album_id: Some(format!("album {id}")),
            ..Track::default()
        }
    }

    #[test]
    fn home_grows_with_listening() {
        let library = Library::in_memory();
        let titles = |library: &Library| -> Vec<String> {
            library
                .for_you()
                .unwrap()
                .shelves
                .into_iter()
                .map(|shelf| shelf.title)
                .collect()
        };
        assert!(titles(&library).is_empty());
        let play = |times: usize| {
            for index in 0..times {
                library
                    .record_play(&song(&(index % 5).to_string(), &format!("Artist {}, Guest", index % 5)))
                    .unwrap();
            }
        };
        play(12);
        assert_eq!(titles(&library), ["Your Top Songs"]);
        play(20);
        assert_eq!(titles(&library), ["On Repeat", "Your Top Songs", "Albums You Love"]);
        play(40);
        assert!(titles(&library).len() == 4 && library.for_you().unwrap().signal == 72);
        library
            .connection()
            .execute("UPDATE plays SET at = at - 40 * 86400", [])
            .unwrap();
        assert!(titles(&library).contains(&"Forgotten Favourites".to_string()));
        assert_eq!(library.familiar().unwrap().len(), 5);
        assert_eq!(library.seeds(3).unwrap().len(), 3);
        assert_eq!(library.seeds(3).unwrap(), library.seeds(3).unwrap());
    }

    #[test]
    fn figures_add_up() {
        let library = Library::in_memory();
        library.record_play(&song("a", "One & Two")).unwrap();
        library.heard("a", 90.0).unwrap();
        library.record_play(&song("b", "One")).unwrap();
        library.heard("b", 30.5).unwrap();
        library
            .connection()
            .execute("UPDATE plays SET at = at - 86400 WHERE song = 'a'", [])
            .unwrap();
        library.record_skip(&song("c", "Three")).unwrap();
        let shown = library.insights().unwrap();
        assert_eq!(
            (shown.week, shown.ever, shown.plays, shown.streak),
            (120.5, 120.5, 2, 2)
        );
        assert_eq!(
            (
                shown.artists[0].name.as_str(),
                shown.artists[0].plays,
                shown.artists.len()
            ),
            ("One", 2, 1)
        );
        assert_eq!(shown.hours.iter().sum::<i64>(), 2);
        let taste = library.taste().unwrap();
        assert_eq!(
            (taste.artists["one"], taste.artists["three"], taste.songs["c"]),
            (2.0, -3.0, -8.0)
        );
        library.clear_history().unwrap();
        assert_eq!(library.taste().unwrap().artists.len(), 0);
    }
}
