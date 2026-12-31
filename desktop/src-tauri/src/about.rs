//! What is known about a song and its artist: MusicBrainz for facts, the artist's page and
//! Wikipedia for words, and the file itself for how it was recorded.

use std::path::Path;
use std::time::Duration;

use lofty::file::{AudioFile, TaggedFileExt};
use lofty::tag::ItemKey;
use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::error::Result;
use crate::library::{Source, Track};
use crate::youtube::{Opened, YouTube};

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Words {
    pub text: String,
    /// Where they come from
    pub source: String,
    pub link: Option<String>,
}

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct About {
    pub released: String,
    pub genres: Vec<String>,
    pub song: Option<Words>,
    pub artist: Option<Words>,
    pub photo: Option<String>,
    /// More songs by the artist
    pub more: Vec<Track>,
    /// "FLAC", "1,411 kbps", "44.1 kHz" and so on, for a song on this PC
    pub file: Vec<String>,
}

impl About {
    pub fn is_empty(&self) -> bool {
        self.released.is_empty() && self.genres.is_empty() && self.song.is_none() && self.artist.is_none()
    }
}

/// Only letters and numbers, so different ways to write a name still match
fn plain(text: &str) -> String {
    text.chars()
        .filter(|c| c.is_alphanumeric())
        .flat_map(char::to_lowercase)
        .collect()
}

/// "Song (feat. Someone) [Live]" without the additions
fn short(title: &str) -> &str {
    let end = title
        .char_indices()
        .skip(1)
        .find(|(_, c)| matches!(c, '(' | '['))
        .map_or(title.len(), |(at, _)| at);
    title[..end].trim()
}

fn first_artist(track: &Track) -> &str {
    track.artist.split([',', '&']).next().unwrap_or_default().trim()
}

/// The earliest release and the most agreed genres among the recordings that are this song
fn facts(answer: &Value, title: &str, artist: &str) -> (String, Vec<String>) {
    let empty = Vec::new();
    let recordings = answer["recordings"]
        .as_array()
        .unwrap_or(&empty)
        .iter()
        .filter(|recording| {
            let by = recording["artist-credit"].as_array().unwrap_or(&empty);
            plain(short(recording["title"].as_str().unwrap_or_default())) == plain(title)
                && by
                    .iter()
                    .any(|credit| plain(credit["name"].as_str().unwrap_or_default()) == plain(artist))
        });
    let (mut released, mut genres) = (String::new(), Vec::<(i64, String)>::new());
    for recording in recordings {
        let date = recording["first-release-date"].as_str().unwrap_or_default();
        if !date.is_empty() && (released.is_empty() || date < released.as_str()) {
            released = date.to_string();
        }
        for tag in recording["tags"].as_array().unwrap_or(&empty) {
            let (name, count) = (
                tag["name"].as_str().unwrap_or_default(),
                tag["count"].as_i64().unwrap_or_default(),
            );
            if count > 0 && !name.is_empty() && !genres.iter().any(|(_, known)| known == name) {
                genres.push((count, name.to_string()));
            }
        }
    }
    genres.sort_by_key(|(count, _)| std::cmp::Reverse(*count));
    (released, genres.into_iter().take(4).map(|(_, name)| name).collect())
}

const MUSICAL: [&str; 14] = [
    "singer",
    "band",
    "musician",
    "rapper",
    "composer",
    "duo",
    "group",
    "dj",
    "producer",
    "songwriter",
    "orchestra",
    "vocalist",
    "guitarist",
    "pianist",
];

/// The article that is surely about this, or nothing. A wrong story is worse than none.
fn article(answer: &Value, fits: impl Fn(&str, &str, &str) -> bool) -> Option<Words> {
    let mut pages: Vec<&Value> = answer["query"]["pages"].as_object()?.values().collect();
    pages.sort_by_key(|page| page["index"].as_i64().unwrap_or(i64::MAX));
    let page = pages.into_iter().find(|page| {
        let get = |name: &str| page[name].as_str().unwrap_or_default();
        !get("extract").is_empty() && fits(short(get("title")), get("description"), get("extract"))
    })?;
    Some(Words {
        text: page["extract"].as_str()?.trim().to_string(),
        source: "Wikipedia".into(),
        link: page["fullurl"].as_str().map(str::to_string),
    })
}

struct Sources {
    client: reqwest::Client,
}

impl Sources {
    fn new() -> Result<Self> {
        let client = reqwest::Client::builder()
            .timeout(Duration::from_secs(12))
            .user_agent(concat!("AuraMusic/", env!("CARGO_PKG_VERSION")))
            .build()?;
        Ok(Self { client })
    }

    async fn ask(&self, address: &str, query: &[(&str, &str)]) -> Result<Value> {
        let send = || self.client.get(address).query(query).send();
        let mut answer = send().await?;
        // MusicBrainz is often busy for a moment, and asks to be tried again after a second.
        for wait in [1200, 2000, 3000] {
            if answer.status().as_u16() != 503 {
                break;
            }
            tokio::time::sleep(Duration::from_millis(wait)).await;
            answer = send().await?;
        }
        Ok(answer.error_for_status()?.json().await?)
    }

    async fn facts(&self, title: &str, artist: &str) -> Result<(String, Vec<String>)> {
        let clean = |text: &str| text.replace(['"', '\\'], " ");
        let query = format!("recording:\"{}\" AND artist:\"{}\"", clean(title), clean(artist));
        let query = [("query", query.as_str()), ("fmt", "json"), ("limit", "25")];
        Ok(facts(
            &self.ask("https://musicbrainz.org/ws/2/recording", &query).await?,
            title,
            artist,
        ))
    }

    async fn wikipedia(&self, words: &str) -> Result<Value> {
        let query = [
            ("action", "query"),
            ("format", "json"),
            ("generator", "search"),
            ("gsrsearch", words),
            ("gsrlimit", "4"),
            ("prop", "extracts|description|info"),
            ("exintro", "1"),
            ("explaintext", "1"),
            ("exlimit", "4"),
            ("inprop", "url"),
        ];
        self.ask("https://en.wikipedia.org/w/api.php", &query).await
    }
}

/// What a file on this PC says about itself. The names are translated by the interface.
#[derive(Debug, Default, Serialize)]
pub struct FileFacts {
    /// "Album Artist", "Year" and so on, with their values
    pub facts: Vec<(&'static str, String)>,
    /// "FLAC", "44.1 kHz" and so on
    pub sound: Vec<String>,
}

pub fn file_facts(path: &Path) -> FileFacts {
    let mut facts: Vec<(&str, String)> = Vec::new();
    if let Ok(file) = lofty::read_from_path(path) {
        if let Some(tag) = file.primary_tag().or_else(|| file.first_tag()) {
            let get = |key| {
                let text = tag.get_string(key).map(|text| text.trim().to_string());
                text.filter(|text| !text.is_empty())
            };
            let of = |number, total| {
                let number = get(number)?;
                Some(get(total).map_or(number.clone(), |total| format!("{number} / {total}")))
            };
            let year = get(ItemKey::RecordingDate).or_else(|| get(ItemKey::Year));
            for (name, value) in [
                ("Album Artist", get(ItemKey::AlbumArtist)),
                ("Year", year.map(|date| date.chars().take(4).collect())),
                ("Genre", get(ItemKey::Genre)),
                ("Track", of(ItemKey::TrackNumber, ItemKey::TrackTotal)),
                ("Disc", of(ItemKey::DiscNumber, ItemKey::DiscTotal)),
                ("Composer", get(ItemKey::Composer)),
                ("Lyricist", get(ItemKey::Lyricist)),
                ("Label", get(ItemKey::Label).or_else(|| get(ItemKey::Publisher))),
                ("Copyright", get(ItemKey::CopyrightMessage)),
            ] {
                facts.extend(value.map(|value| (name, value)));
            }
        }
    }
    FileFacts {
        facts,
        sound: recorded(path),
    }
}

/// How a file on this PC was recorded
fn recorded(path: &Path) -> Vec<String> {
    let Ok(file) = lofty::read_from_path(path) else {
        return Vec::new();
    };
    let sound = file.properties();
    let mut out = Vec::new();
    if let Some(ending) = path.extension() {
        out.push(ending.to_string_lossy().to_uppercase());
    }
    out.extend(
        sound
            .audio_bitrate()
            .filter(|rate| *rate > 0)
            .map(|rate| format!("{rate} kbps")),
    );
    out.extend(
        sound
            .sample_rate()
            .map(|rate| format!("{} kHz", f64::from(rate) / 1000.0)),
    );
    out.extend(sound.bit_depth().map(|bits| format!("{bits}-bit")));
    out.extend(match sound.channels() {
        Some(1) => Some("Mono".to_string()),
        Some(2) => Some("Stereo".to_string()),
        other => other.map(|count| format!("{count} channels")),
    });
    out
}

/// Gathers everything. Sources that don't answer are left out.
/// The second value is false when one failed, so the answer should not be kept.
pub async fn gather(track: &Track, youtube: &YouTube) -> Result<(About, bool)> {
    let mut about = About::default();
    if track.source == Source::Local {
        about.file = recorded(&track.path);
    }
    let (title, artist) = (short(&track.title), first_artist(track));
    if artist.is_empty() || artist == "Unknown Artist" {
        return Ok((about, true));
    }
    let sources = Sources::new()?;
    let page = async {
        match &track.artist_id {
            Some(id) => youtube.open(id).await.map(Some),
            None => Ok(None),
        }
    };
    let (song_words, artist_words) = (format!("\"{title}\" {artist} song"), format!("{artist} music artist"));
    let (facts, song, story, page) = tokio::join!(
        sources.facts(title, artist),
        sources.wikipedia(&song_words),
        sources.wikipedia(&artist_words),
        page
    );
    let whole = facts.is_ok() && song.is_ok() && story.is_ok() && page.is_ok();

    (about.released, about.genres) = facts.unwrap_or_default();
    about.song = song.ok().and_then(|answer| {
        article(&answer, |name, _, text| {
            plain(name) == plain(title) && plain(text).contains(&plain(artist))
        })
    });
    about.artist = story.ok().and_then(|answer| {
        article(&answer, |name, kind, text| {
            let start: String = format!("{kind} {text}").to_lowercase().chars().take(400).collect();
            plain(name) == plain(artist)
                && start
                    .split(|c: char| !c.is_alphanumeric())
                    .any(|word| MUSICAL.contains(&word))
        })
    });
    if let Ok(Some(Opened {
        about: words,
        artwork,
        tracks,
        ..
    })) = page
    {
        about.photo = artwork;
        about.more = tracks
            .into_iter()
            .filter(|other| other.id != track.id)
            .take(5)
            .collect();
        // The artist's own page is certain to be about the right person.
        if !words.is_empty() {
            about.artist = Some(Words {
                text: words,
                source: "YouTube Music".into(),
                link: None,
            });
        }
    }
    Ok((about, whole))
}

/// A cover for a file that has none, when an online song is surely the same one
pub async fn cover(track: &Track, youtube: &YouTube) -> Result<Option<Vec<u8>>> {
    let (title, artist) = (short(&track.title), first_artist(track));
    if artist.is_empty() || artist == "Unknown Artist" {
        return Ok(None);
    }
    let found = youtube.search(&format!("{title} {artist}")).await?;
    let same = |other: &&Track| {
        plain(short(&other.title)) == plain(title)
            && plain(&other.artist).contains(&plain(artist))
            && (other.duration - track.duration).abs() < 8.0
    };
    let Some(address) = found.iter().take(5).find(same).and_then(|other| other.artwork.clone()) else {
        return Ok(None);
    };
    let address = address.replace("=w226-h226", "=w1000-h1000");
    let answer = Sources::new()?.client.get(address).send().await?.error_for_status()?;
    Ok(Some(answer.bytes().await?.to_vec()))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn facts_come_from_the_same_song() {
        let by = |name: &str| json!([{ "name": name }]);
        let answer = json!({ "recordings": [
            { "title": "Human Nature", "artist-credit": by("Michael Jackson"), "first-release-date": "1982-11-30",
              "tags": [{ "name": "pop", "count": 3 }, { "name": "r&b", "count": 9 }, { "name": "x", "count": 0 }] },
            { "title": "Human Nature (live)", "artist-credit": by("Michael Jackson"), "first-release-date": "1988" },
            { "title": "Human Nature", "artist-credit": by("Madonna"), "first-release-date": "1950" },
        ]});
        let (released, genres) = facts(&answer, "Human Nature", "Michael Jackson");
        assert_eq!(
            (released.as_str(), genres),
            ("1982-11-30", vec!["r&b".to_string(), "pop".to_string()])
        );
    }

    #[test]
    fn stories_must_fit() {
        let answer = json!({ "query": { "pages": {
            "1": { "index": 2, "title": "Queen (band)", "description": "British rock band", "extract": "Queen are a band.", "fullurl": "u" },
            "2": { "index": 1, "title": "Queen", "description": "Female monarch", "extract": "A queen rules." },
        }}});
        let found = article(&answer, |name, kind, _| name == "Queen" && kind.contains("band")).unwrap();
        assert_eq!(
            (found.text.as_str(), found.link.as_deref()),
            ("Queen are a band.", Some("u"))
        );
        assert!(article(&answer, |_, _, _| false).is_none());
        assert_eq!(
            (short("(Sittin' On) The Dock"), short("Halo (Live) [HD]")),
            ("(Sittin' On) The Dock", "Halo")
        );
    }

    /// Asks the real sources: cargo test -- --ignored
    #[tokio::test]
    #[ignore]
    async fn real_songs_have_a_story() {
        let track = Track {
            source: Source::YouTube,
            title: "Human Nature".into(),
            artist: "Michael Jackson".into(),
            ..Track::default()
        };
        let (about, whole) = gather(&track, &YouTube::new().unwrap()).await.unwrap();
        assert!(whole && about.released.starts_with("198"), "{about:?}");
        assert!(about.song.unwrap().text.contains("Thriller"));
        assert!(about.artist.unwrap().text.contains("Jackson"));
    }
}
