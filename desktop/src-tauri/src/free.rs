//! Music that its makers allow anyone to keep, from the Internet Archive's netlabels.
//! Every record here has a Creative Commons licence, so its songs may be downloaded.

use std::collections::HashMap;
use std::sync::Mutex;
use std::time::Duration;

use serde_json::Value;

use crate::error::{Error, Result};
use crate::library::{Source, Track};
use crate::lock;
use crate::settings::Quality;
use crate::sources::{Answer, Files, Provider};
use crate::youtube::{Collection, Opened};

/// Marks ids that belong here: "ia:record" or "ia:record/file.mp3".
const MARK: &str = "ia:";
const SITE: &str = "https://archive.org";
const MOST: &str = "40";

pub struct Free {
    client: reqwest::Client,
    known: Mutex<HashMap<String, Track>>,
    /// Addresses of the smaller and the lossless file of a song
    sizes: Mutex<HashMap<String, [Option<String>; 2]>>,
}

/// A value that the archive gives as text, or as a list of texts.
fn text(value: &Value) -> String {
    match value {
        Value::String(text) => text.trim().to_string(),
        Value::Array(list) => list
            .iter()
            .map(text)
            .filter(|t| !t.is_empty())
            .collect::<Vec<_>>()
            .join(", "),
        _ => String::new(),
    }
}

/// "http://creativecommons.org/licenses/by-nc-nd/3.0/de/" is "CC BY-NC-ND".
fn licence(url: &str) -> Option<String> {
    let url = reqwest::Url::parse(url.trim()).ok()?;
    if !matches!(url.scheme(), "http" | "https")
        || !matches!(url.host_str(), Some("creativecommons.org" | "www.creativecommons.org"))
    {
        return None;
    }
    let mut parts = url.path_segments()?;
    match (parts.next()?, parts.next()) {
        ("licenses", Some(kind @ ("by" | "by-sa" | "by-nd" | "by-nc" | "by-nc-sa" | "by-nc-nd"))) => {
            Some(format!("CC {}", kind.to_uppercase()))
        }
        ("publicdomain", Some("zero" | "mark")) => Some("Public domain".into()),
        _ => None,
    }
}

/// "212.57" or "3:32", in seconds
fn length(value: &Value) -> f64 {
    text(value)
        .split(':')
        .try_fold(0.0, |sum, part| part.parse::<f64>().ok().map(|part| sum * 60.0 + part))
        .unwrap_or_default()
}

/// The archive's descriptions are written in HTML.
fn plain(html: &str) -> String {
    let mut out = String::new();
    let mut inside = false;
    for letter in html.replace("<br", "\n<br").replace("</p>", "\n</p>").chars() {
        match letter {
            '<' => inside = true,
            '>' if inside => inside = false,
            _ if !inside => out.push(letter),
            _ => {}
        }
    }
    let out = out
        .replace("&nbsp;", " ")
        .replace("&quot;", "\"")
        .replace("&#39;", "'")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&amp;", "&");
    let lines = out.lines().map(str::trim).filter(|line| !line.is_empty());
    lines.collect::<Vec<_>>().join("\n")
}

/// Where a song or picture is, with its name made safe for an address.
fn address(record: &str, file: &str) -> String {
    let mut url = reqwest::Url::parse(SITE).expect("a fixed address");
    if let Ok(mut path) = url.path_segments_mut() {
        path.push("download").push(record).extend(file.split('/'));
    }
    url.into()
}

/// The same from a song's id
fn address_of(id: &str) -> Option<String> {
    let (record, file) = id.strip_prefix(MARK)?.split_once('/')?;
    Some(address(record, file))
}

fn stem(name: &str) -> &str {
    let name = name.rsplit_once('.').map_or(name, |(stem, _)| stem);
    name.strip_suffix("_vbr")
        .or_else(|| name.strip_suffix("_64kb"))
        .unwrap_or(name)
}

fn is(file: &Value, ending: &str) -> bool {
    text(&file["name"]).to_lowercase().ends_with(ending)
}

/// One MP3 for each song. The archive often holds several sizes of the same one.
fn songs(record: &str, answer: &Value) -> Vec<Track> {
    let about = &answer["metadata"];
    let (album, creator) = (text(&about["title"]), text(&about["creator"]));
    let mut seen = std::collections::HashSet::new();
    let files = answer["files"].as_array().map(Vec::as_slice).unwrap_or_default();
    let mut mp3s: Vec<&Value> = files.iter().filter(|file| is(file, ".mp3")).collect();
    mp3s.sort_by_key(|file| is(file, "_64kb.mp3"));
    mp3s.retain(|file| seen.insert(stem(&text(&file["name"])).to_string()));
    mp3s.sort_by_key(|file| {
        let place = text(&file["track"]);
        let place = place.split('/').next().and_then(|n| n.trim().parse::<u32>().ok());
        (place.unwrap_or(u32::MAX), text(&file["name"]))
    });
    let or = |value: String, other: &str| if value.is_empty() { other.to_string() } else { value };
    mp3s.into_iter()
        .map(|file| {
            let name = text(&file["name"]);
            let artist = or(
                text(&file["artist"]),
                &or(text(&file["creator"]), &or(creator.clone(), "Unknown Artist")),
            );
            Track {
                id: format!("{MARK}{record}/{name}"),
                source: Source::Free,
                title: or(text(&file["title"]), stem(name.rsplit('/').next().unwrap_or(&name))),
                artist,
                album: album.clone(),
                duration: length(&file["length"]),
                artwork: Some(format!("{SITE}/services/img/{record}")),
                artist_id: None,
                album_id: Some(format!("{MARK}{record}")),
                path: address(record, &name).into(),
            }
        })
        .collect()
}

/// The addresses of a song's 64 kbps MP3 and its FLAC file
fn sizes(record: &str, id: &str, answer: &Value) -> [Option<String>; 2] {
    let song = id
        .split_once('/')
        .map(|(_, name)| stem(name).to_string())
        .unwrap_or_default();
    let files = answer["files"].as_array().map(Vec::as_slice).unwrap_or_default();
    ["_64kb.mp3", ".flac"].map(|ending| {
        let same = |file: &&Value| is(file, ending) && stem(&text(&file["name"])) == song;
        files
            .iter()
            .find(same)
            .map(|file| address(record, &text(&file["name"])))
    })
}

/// Used for downloads too
pub fn client() -> reqwest::Client {
    static CLIENT: std::sync::LazyLock<reqwest::Client> = std::sync::LazyLock::new(|| {
        reqwest::Client::builder()
            .connect_timeout(Duration::from_secs(15))
            .read_timeout(Duration::from_secs(30))
            .user_agent(concat!("AuraMusic/", env!("CARGO_PKG_VERSION")))
            .build()
            .expect("fixed settings")
    });
    CLIENT.clone()
}

impl Free {
    pub fn new() -> Self {
        let client = client();
        Self {
            client,
            known: Mutex::default(),
            sizes: Mutex::default(),
        }
    }

    /// Records that match, or the most downloaded ones when there are no words.
    async fn find(&self, words: &str) -> Result<Vec<Collection>> {
        let words: String = words
            .chars()
            .map(|c| if c.is_alphanumeric() { c } else { ' ' })
            .collect();
        let words = words
            .split_whitespace()
            .map(str::to_lowercase)
            .collect::<Vec<_>>()
            .join(" AND ");
        let mut query = "collection:netlabels AND mediatype:audio AND licenseurl:*creativecommons*".to_string();
        if !words.is_empty() {
            query += &format!(" AND (title:({words}) OR creator:({words}) OR subject:({words}))");
        }
        let request = self.client.get(format!("{SITE}/advancedsearch.php")).query(&[
            ("q", query.as_str()),
            ("fl[]", "identifier,title,creator,licenseurl"),
            ("sort[]", "downloads desc"),
            ("rows", MOST),
            ("output", "json"),
        ]);
        let answer: Value = request.send().await?.error_for_status()?.json().await?;
        let found = answer["response"]["docs"].as_array().cloned().unwrap_or_default();
        Ok(found.iter().filter_map(record).collect())
    }

    async fn look_up(&self, record: &str) -> Result<Value> {
        let mut url = reqwest::Url::parse(SITE).expect("a fixed address");
        if let Ok(mut path) = url.path_segments_mut() {
            path.push("metadata").push(record);
        }
        let answer: Value = self.client.get(url).send().await?.error_for_status()?.json().await?;
        if licence(&text(&answer["metadata"]["licenseurl"])).is_none() {
            return Err(Error::Other(
                "This record can’t be opened, because it has no free licence.".into(),
            ));
        }
        Ok(answer)
    }

    async fn read(&self, record: &str) -> Result<Opened> {
        let answer = self.look_up(record).await?;
        let about = &answer["metadata"];
        let tracks = songs(record, &answer);
        lock(&self.known).extend(tracks.iter().map(|t| (t.id.clone(), t.clone())));
        lock(&self.sizes).extend(tracks.iter().map(|t| (t.id.clone(), sizes(record, &t.id, &answer))));
        let year = text(&about["date"]).chars().take(4).collect::<String>();
        let parts = [
            text(&about["creator"]),
            year,
            licence(&text(&about["licenseurl"])).unwrap_or_default(),
        ];
        Ok(Opened {
            title: text(&about["title"]),
            detail: parts
                .into_iter()
                .filter(|part| !part.is_empty())
                .collect::<Vec<_>>()
                .join(" • "),
            artwork: Some(format!("{SITE}/services/img/{record}")),
            tracks,
            about: plain(&text(&about["description"])),
            link: Some(format!("{SITE}/details/{record}")),
            ..Opened::default()
        })
    }

    async fn choices(&self, id: &str) -> Result<Files> {
        let (record, name) = id
            .strip_prefix(MARK)
            .and_then(|id| id.split_once('/'))
            .ok_or(Error::MissingTrack)?;
        let answer = self.look_up(record).await?;
        let files = answer["files"].as_array().map(Vec::as_slice).unwrap_or_default();
        let same = |file: &&Value| is(file, ".flac") && stem(&text(&file["name"])) == stem(name);
        Ok(Files {
            high: address(record, name),
            best: files
                .iter()
                .find(same)
                .map(|file| address(record, &text(&file["name"]))),
            licence: text(&answer["metadata"]["licenseurl"]),
            cover: Some(format!("{SITE}/services/img/{record}")),
        })
    }
}

impl Provider for Free {
    fn mark(&self) -> &'static str {
        MARK
    }

    fn search<'a>(&'a self, words: &'a str) -> Answer<'a, Vec<Collection>> {
        Box::pin(self.find(words))
    }

    fn open<'a>(&'a self, id: &'a str) -> Answer<'a, Opened> {
        Box::pin(self.read(id))
    }

    fn get(&self, id: &str) -> Result<Track> {
        lock(&self.known).get(id).cloned().ok_or(Error::MissingTrack)
    }

    fn address(&self, id: &str) -> Option<String> {
        address_of(id)
    }

    /// Known once the song's record was opened
    fn stream(&self, id: &str, quality: Quality) -> Option<String> {
        let [low, best] = lock(&self.sizes).get(id)?.clone();
        match quality {
            Quality::Low => low,
            Quality::High => None,
            Quality::Best => best,
        }
    }

    fn files<'a>(&'a self, id: &'a str) -> Answer<'a, Files> {
        Box::pin(self.choices(id))
    }
}

fn record(found: &Value) -> Option<Collection> {
    let id = text(&found["identifier"]);
    let licence = licence(&text(&found["licenseurl"]))?;
    let creator = text(&found["creator"]);
    Some(Collection {
        title: text(&found["title"]),
        detail: if creator.is_empty() {
            licence
        } else {
            format!("{creator} • {licence}")
        },
        artwork: Some(format!("{SITE}/services/img/{id}")),
        id: format!("{MARK}{id}"),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn records_become_songs() {
        let answer = json!({
            "metadata": { "title": "Record", "creator": ["A", "B"] },
            "files": [
                { "name": "02 two_64kb.mp3", "track": "2", "length": "1:02" },
                { "name": "02 two.mp3", "track": "2/9", "length": "62.5", "title": "Two" },
                { "name": "01 one.mp3", "track": "1", "artist": "C" },
                { "name": "cover.jpg" },
            ],
        });
        let found = songs("rec", &answer);
        let shown: Vec<_> = found
            .iter()
            .map(|t| (t.title.as_str(), t.artist.as_str(), t.duration))
            .collect();
        assert_eq!(shown, [("01 one", "C", 0.0), ("Two", "A, B", 62.5)]);
        assert_eq!(found[1].id, "ia:rec/02 two.mp3");
        assert_eq!(
            found[1].path.to_str(),
            Some("https://archive.org/download/rec/02%20two.mp3")
        );
        assert_eq!(address_of(&found[1].id).as_deref(), found[1].path.to_str());
        let [low, best] = sizes("rec", &found[1].id, &answer);
        assert_eq!(
            low.as_deref(),
            Some("https://archive.org/download/rec/02%20two_64kb.mp3")
        );
        assert!(best.is_none());
    }

    #[test]
    fn only_free_licences_count() {
        assert_eq!(
            licence("http://creativecommons.org/licenses/by-nc-nd/3.0/de/").as_deref(),
            Some("CC BY-NC-ND")
        );
        assert_eq!(
            licence("https://creativecommons.org/publicdomain/zero/1.0/").as_deref(),
            Some("Public domain")
        );
        assert_eq!(licence("https://example.org/licenses/by/"), None);
        assert_eq!(licence("https://notcreativecommons.org/licenses/by/4.0/"), None);
        assert_eq!(licence("https://creativecommons.org/licenses/unknown/"), None);
        assert!(record(&json!({ "identifier": "x", "title": "T" })).is_none());
        assert_eq!(plain("<p>A &amp; B</p><br>C"), "A & B\nC");
    }

    /// Asks the real archive: cargo test -- --ignored
    #[tokio::test]
    #[ignore]
    async fn real_records_still_open() {
        let free = Free::new();
        let found = free.search("ambient").await.unwrap();
        assert!(found.len() > 10, "{}", found.len());
        let opened = free.open("mia061").await.unwrap();
        assert!(
            opened.tracks.len() >= 5 && opened.tracks[0].duration > 60.0,
            "{:?}",
            opened.tracks
        );
        let files = free.files(&opened.tracks[0].id).await.unwrap();
        assert!(files.high.ends_with(".mp3") && files.licence.contains("by-nd"));
    }
}
