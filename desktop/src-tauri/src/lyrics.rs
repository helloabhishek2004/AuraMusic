//! Lyrics from the file itself, LRCLIB, KuGou and Lyrics.ovh. The Android app uses the same services.

use std::path::Path;
use std::time::Duration;

use base64::Engine;
use lofty::file::TaggedFileExt;
use lofty::tag::ItemKey;
use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::error::Result;
use crate::latin;
use crate::library::Track;

/// Starts the note that says which service the words came from
const SERVICE: &str = "aura:";
/// Seconds two versions of a song may differ by and still share timing.
const SAME_LENGTH: f64 = 4.0;

#[derive(Debug, PartialEq, Serialize)]
pub struct Line {
    /// Seconds, or none when the lyrics have no timing.
    pub at: Option<f64>,
    pub text: String,
}

#[derive(Debug, PartialEq, Serialize)]
pub struct Sheet {
    /// The service, or none for lyrics that came with the file
    pub source: Option<String>,
    pub lines: Vec<Line>,
}

/// How lyrics are written
#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Script {
    /// As the song's own language is written
    #[default]
    Original,
    /// In English letters
    Latin,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Found {
    #[serde(default)]
    duration: f64,
    synced_lyrics: Option<String>,
    plain_lyrics: Option<String>,
}

/// Reads "[01:02.30] Words". A line can carry several times.
pub fn read(text: &str) -> Vec<Line> {
    let mut lines = Vec::new();
    for line in text.lines() {
        let (mut rest, mut times) = (line.trim(), Vec::new());
        while let Some((stamp, after)) = rest.strip_prefix('[').and_then(|r| r.split_once(']')) {
            let time = stamp
                .split_once(':')
                .and_then(|(m, s)| Some(m.parse::<f64>().ok()? * 60.0 + s.parse::<f64>().ok()?));
            let Some(time) = time.filter(|t| t.is_finite() && *t >= 0.0) else {
                break;
            };
            times.push(time);
            rest = after.trim_start();
        }
        if times.is_empty() {
            // Notes such as [ar:Artist]
            if !(rest.starts_with('[') && rest.ends_with(']')) {
                lines.push(Line {
                    at: None,
                    text: rest.to_string(),
                });
            }
        }
        lines.extend(times.into_iter().map(|at| Line {
            at: Some(at),
            text: rest.to_string(),
        }));
    }
    if lines.iter().any(|line| line.at.is_some()) {
        lines.retain(|line| line.at.is_some());
        lines.sort_by(|a, b| a.at.unwrap_or_default().total_cmp(&b.at.unwrap_or_default()));
    }
    lines
}

/// "Song (feat. Someone) [Official Video]" is filed as "Song".
fn plain_title(title: &str) -> &str {
    let end = title
        .find(" (")
        .into_iter()
        .chain(title.find(" ["))
        .min()
        .unwrap_or(title.len());
    title[..end].trim()
}

/// Only letters and numbers, so different ways to write a name still match
fn letters(text: &str) -> String {
    let kept = text.chars().filter(|letter| letter.is_alphanumeric());
    kept.flat_map(char::to_lowercase).collect()
}

/// Which services to ask, and how their words should be written
#[derive(Clone, Copy, Debug)]
pub struct Wanted {
    pub script: Script,
    pub lrclib: bool,
    pub kugou: bool,
    pub lyrics_ovh: bool,
}

/// Remembers who the words came from, in a note that players ignore.
fn from(service: &str, text: &str) -> String {
    format!("[{SERVICE}{service}]\n{text}")
}

fn service(text: &str) -> Option<&str> {
    text.strip_prefix('[')?
        .strip_prefix(SERVICE)?
        .split_once(']')
        .map(|(name, _)| name)
}

impl Wanted {
    pub fn accepts(self, text: &str) -> bool {
        match service(text) {
            Some("LRCLIB") => self.lrclib,
            Some("KuGou") => self.kugou,
            Some("Lyrics.ovh") => self.lyrics_ovh,
            _ => self.lrclib && self.kugou && self.lyrics_ovh,
        }
    }
}

/// The version in the wanted script. Many songs are filed in their own script and in English letters.
fn choose(texts: Vec<String>, script: Script) -> Option<String> {
    let own = texts.iter().filter(|text| !latin::is_latin(text)).count();
    // One translation among many is not the song's own script.
    let latin = script == Script::Latin || own * 3 < texts.len();
    let fits = texts.iter().position(|text| latin::is_latin(text) == latin);
    texts.into_iter().nth(fits.unwrap_or_default())
}

struct Services {
    client: reqwest::Client,
}

impl Services {
    async fn lrclib(&self, title: &str, artist: &str) -> Result<Vec<Found>> {
        let query = [("track_name", title), ("artist_name", artist)];
        let request = self.client.get("https://lrclib.net/api/search").query(&query);
        Ok(request.send().await?.error_for_status()?.json().await?)
    }

    /// Timed lyrics, or nothing when the song it found is not surely this one
    async fn kugou(&self, title: &str, artist: &str, seconds: f64) -> Result<Option<String>> {
        let (words, length) = (format!("{artist} - {title}"), format!("{:.0}", seconds * 1000.0));
        let query = [
            ("ver", "1"),
            ("man", "yes"),
            ("client", "pc"),
            ("keyword", words.as_str()),
            ("duration", length.as_str()),
        ];
        let request = self.client.get("https://lyrics.kugou.com/search").query(&query);
        let answer: Value = request.send().await?.error_for_status()?.json().await?;
        let same = |found: &&Value| {
            let get = |name: &str| letters(found[name].as_str().unwrap_or_default());
            let length = found["duration"].as_f64().unwrap_or_default() / 1000.0;
            let (song, singer) = (get("song"), get("singer"));
            !song.is_empty()
                && !singer.is_empty()
                && song.starts_with(&letters(title))
                && (singer.contains(&letters(artist)) || letters(artist).contains(&singer))
                && (length - seconds).abs() <= SAME_LENGTH
        };
        let candidates = answer["candidates"].as_array().map(Vec::as_slice).unwrap_or_default();
        let Some(found) = candidates.iter().find(same) else {
            return Ok(None);
        };
        let id = found["id"]
            .as_str()
            .map_or_else(|| found["id"].to_string(), str::to_string);
        let query = [
            ("ver", "1"),
            ("client", "pc"),
            ("fmt", "lrc"),
            ("charset", "utf8"),
            ("id", id.as_str()),
            ("accesskey", found["accesskey"].as_str().unwrap_or_default()),
        ];
        let request = self.client.get("https://lyrics.kugou.com/download").query(&query);
        let answer: Value = request.send().await?.error_for_status()?.json().await?;
        let text = base64::engine::general_purpose::STANDARD
            .decode(answer["content"].as_str().unwrap_or_default())
            .ok()
            .and_then(|data| String::from_utf8(data).ok())
            .map(|text| without_credits(&text, title));
        Ok(text.filter(|text| read(text).iter().any(|line| line.at.is_some() && !line.text.is_empty())))
    }

    /// Lyrics without timing
    async fn lyrics_ovh(&self, title: &str, artist: &str) -> Result<Option<String>> {
        let mut url = reqwest::Url::parse("https://api.lyrics.ovh").expect("a fixed address");
        if let Ok(mut path) = url.path_segments_mut() {
            path.extend(["v1", artist, title]);
        }
        let answer = self.client.get(url).send().await?;
        if answer.status() == reqwest::StatusCode::NOT_FOUND {
            return Ok(None);
        }
        let answer: Value = answer.error_for_status()?.json().await?;
        let text = answer["lyrics"].as_str().unwrap_or_default();
        // It begins some with a French heading of its own.
        let lines = text.lines().filter(|line| !line.starts_with("Paroles de la chanson"));
        let text = lines.collect::<Vec<_>>().join("\n").trim().to_string();
        Ok(Some(text).filter(|text| !text.is_empty()))
    }
}

/// KuGou starts with lines such as "Yellow - Coldplay" and "Composed by：Coldplay".
fn without_credits(text: &str, title: &str) -> String {
    let mut started = false;
    let kept = text.lines().filter(|line| {
        let words = line.rsplit(']').next().unwrap_or_default().trim();
        let lower = words.to_lowercase();
        let credit = words.contains('：')
            || lower.contains(" by:")
            || (words.contains(" - ") && letters(words).contains(&letters(title)));
        let note = words.is_empty();
        started |= !credit && !note;
        started || note
    });
    kept.collect::<Vec<_>>().join("\n")
}

/// Asks one service after another, and only as many as it takes. Lyrics with timing come first.
/// Empty when nobody has added lyrics for the song.
pub async fn fetch(track: &Track, wanted: Wanted) -> Result<String> {
    let services = Services {
        client: reqwest::Client::builder()
            .timeout(Duration::from_secs(12))
            .user_agent(concat!("AuraMusic/", env!("CARGO_PKG_VERSION")))
            .build()?,
    };
    let artist = track.artist.split([',', '&']).next().unwrap_or_default().trim();
    let title = plain_title(&track.title);
    let mut failure = None;
    let mut plain = None;
    let mut answered = false;
    if wanted.lrclib {
        match services.lrclib(title, artist).await {
            Ok(found) => {
                answered = true;
                let near = |f: &&Found| (f.duration - track.duration).abs() <= SAME_LENGTH;
                let timed = found.iter().filter(near).filter_map(|f| f.synced_lyrics.clone());
                if let Some(text) = choose(timed.collect(), wanted.script) {
                    return Ok(from("LRCLIB", &text));
                }
                plain = choose(
                    found.into_iter().filter_map(|f| f.plain_lyrics).collect(),
                    wanted.script,
                );
            }
            Err(error) => failure = Some(error),
        }
    }
    if wanted.kugou {
        match services.kugou(title, artist, track.duration).await {
            Ok(Some(text)) => return Ok(from("KuGou", &text)),
            Ok(None) => answered = true,
            Err(error) => failure = Some(error),
        }
    }
    if let Some(text) = plain {
        return Ok(from("LRCLIB", &text));
    }
    if wanted.lyrics_ovh {
        match services.lyrics_ovh(title, artist).await {
            Ok(Some(text)) => return Ok(from("Lyrics.ovh", &text)),
            Ok(None) => answered = true,
            Err(error) => failure = Some(error),
        }
    }
    match failure {
        Some(error) if !answered => Err(error),
        _ => Ok(String::new()),
    }
}

/// Lyrics that came with a file: inside it, or beside it as "Song.lrc"
pub fn beside(path: &Path) -> Option<String> {
    let near = std::fs::read(path.with_extension("lrc")).ok();
    let near = near.map(|data| {
        String::from_utf8_lossy(&data)
            .trim_start_matches('\u{feff}')
            .to_string()
    });
    let inside = || {
        let file = lofty::read_from_path(path).ok()?;
        let tags = file.tags().iter();
        let words = tags.flat_map(|tag| [tag.get_string(ItemKey::Lyrics), tag.get_string(ItemKey::UnsyncLyrics)]);
        let found = words.flatten().find(|text| !text.trim().is_empty());
        found.map(str::to_string)
    };
    near.filter(|text| !text.trim().is_empty()).or_else(inside)
}

/// The lines to show, in the wanted script
pub fn show(text: &str, script: Script) -> Sheet {
    let source = service(text).map(str::to_string);
    let mut lines = read(text);
    if script == Script::Latin {
        let japanese = latin::has_kana(text);
        for line in &mut lines {
            if !line.text.is_ascii() && !latin::is_latin(&line.text) {
                line.text = latin::write(&line.text, japanese);
            }
        }
    }
    Sheet { source, lines }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cached_lyrics_follow_service_choices() {
        let wanted = Wanted {
            script: Script::Original,
            lrclib: true,
            kugou: false,
            lyrics_ovh: false,
        };
        assert!(wanted.accepts(&from("LRCLIB", "test")));
        assert!(!wanted.accepts(&from("KuGou", "test")));
        assert!(!wanted.accepts(&from("Lyrics.ovh", "test")));
        assert!(!wanted.accepts("unknown"));
    }

    #[test]
    fn invalid_timestamps_cannot_break_synced_lines() {
        let lines = read("[00:NaN]bad\n[00:inf]bad\n[-1:00]bad\n[01:01]ok");
        assert_eq!(lines.len(), 1);
        assert_eq!(lines[0].at, Some(61.0));
    }

    #[test]
    fn timed_and_plain_lyrics_are_read() {
        let lines = read("[ar:Someone]\n[00:12.50] Two\n[00:01.00][01:00.00]One\n[00:20.00]");
        let shown: Vec<_> = lines.iter().map(|l| (l.at.unwrap(), l.text.as_str())).collect();
        assert_eq!(shown, [(1.0, "One"), (12.5, "Two"), (20.0, ""), (60.0, "One")]);
        assert_eq!(read("Just words\n\nMore").iter().filter(|l| l.at.is_none()).count(), 3);
        assert_eq!(plain_title("Starboy (feat. Daft Punk)"), "Starboy");
        assert_eq!(
            plain_title("(I Can't Get No) Satisfaction"),
            "(I Can't Get No) Satisfaction"
        );
        assert_eq!(plain_title("Halo"), "Halo");
    }

    #[test]
    fn versions_are_chosen_by_script() {
        let texts = || vec!["मुझको इतना".to_string(), "Mujhko itna".into(), "मुझको".into()];
        assert_eq!(choose(texts(), Script::Original).unwrap(), "मुझको इतना");
        assert_eq!(choose(texts(), Script::Latin).unwrap(), "Mujhko itna");
        let english = ["Yellow", "Yellow", "Yellow", "Желтый"].map(String::from).to_vec();
        assert_eq!(choose(english, Script::Original).unwrap(), "Yellow");
        let sheet = show(&from("KuGou", "[00:01.00]मुझको"), Script::Latin);
        assert_eq!(
            (sheet.source.as_deref(), sheet.lines[0].text.as_str()),
            (Some("KuGou"), "mujhko")
        );
        assert_eq!(show("Plain", Script::Original).source, None);
    }

    #[test]
    fn credits_are_left_out() {
        let text = "[ti:Yellow]\n[00:00.10]Yellow - Coldplay\n[00:00.20]Lyrics by：Someone\n[00:33.00]Look at the stars\n[00:35.00]Note：kept";
        let shown: Vec<_> = read(&without_credits(text, "Yellow"))
            .into_iter()
            .map(|line| line.text)
            .collect();
        assert_eq!(shown, ["Look at the stars", "Note：kept"]);
    }

    /// Asks the real services: cargo test services_still_answer -- --ignored
    #[tokio::test]
    #[ignore]
    async fn services_still_answer() {
        let track = Track {
            title: "Yellow".into(),
            artist: "Coldplay".into(),
            duration: 267.0,
            ..Track::default()
        };
        let none = Wanted {
            script: Script::Original,
            lrclib: false,
            kugou: false,
            lyrics_ovh: false,
        };
        for (name, wanted) in [
            ("LRCLIB", Wanted { lrclib: true, ..none }),
            ("KuGou", Wanted { kugou: true, ..none }),
            (
                "Lyrics.ovh",
                Wanted {
                    lyrics_ovh: true,
                    ..none
                },
            ),
        ] {
            let sheet = show(&fetch(&track, wanted).await.unwrap(), Script::Original);
            assert_eq!(sheet.source.as_deref(), Some(name));
            assert!(sheet.lines.iter().any(|line| line.text.contains("stars")), "{name}");
        }
        assert_eq!(fetch(&track, none).await.unwrap(), "");
    }
}
