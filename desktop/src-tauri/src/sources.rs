//! Places that give the app a song's own audio address.
//!
//! Such songs play in the app's own player, so the equalizer, volume levelling, the choice of
//! output device, quality, gapless playback and downloads all work for them.
//!
//! To add a place: write a type with [`Provider`], as `free.rs` does, and add it to [`all`].
//! Nothing else has to change. Songs from YouTube are not part of this. They play in YouTube's
//! own player (`OnlinePlayer.tsx`).

use std::future::Future;
use std::pin::Pin;
use std::sync::LazyLock;

use crate::error::{Error, Result};
use crate::free::Free;
use crate::library::Track;
use crate::settings::Quality;
use crate::youtube::{Collection, Opened};

pub type Answer<'a, T> = Pin<Box<dyn Future<Output = Result<T>> + Send + 'a>>;

/// What a song can be downloaded as
pub struct Files {
    pub high: String,
    /// The lossless one, if there is one
    pub best: Option<String>,
    /// Written into the file
    pub licence: String,
    pub cover: Option<String>,
}

pub trait Provider: Send + Sync {
    /// What its ids begin with, such as "ia:". Songs are "ia:collection/song".
    fn mark(&self) -> &'static str;

    /// Collections that match, or popular ones when there are no words
    fn search<'a>(&'a self, words: &'a str) -> Answer<'a, Vec<Collection>>;

    /// A collection and its songs, from an id without the mark. Each song has
    /// `Source::Free`, an id with the mark, and its address as `path`.
    fn open<'a>(&'a self, id: &'a str) -> Answer<'a, Opened>;

    /// A song that was opened before
    fn get(&self, id: &str) -> Result<Track>;

    /// The usual address, from nothing but the id. Songs in playlists and history need it
    /// after the app was closed.
    fn address(&self, id: &str) -> Option<String>;

    /// The address in another quality, or nothing for the usual one
    fn stream(&self, _id: &str, _quality: Quality) -> Option<String> {
        None
    }

    /// Only for places whose songs may be kept
    fn files<'a>(&'a self, _id: &'a str) -> Answer<'a, Files> {
        Box::pin(async { Err(Error::Other("Songs from here can’t be downloaded.".into())) })
    }
}

pub fn all() -> &'static [Box<dyn Provider>] {
    static ALL: LazyLock<Vec<Box<dyn Provider>>> = LazyLock::new(|| vec![Box::new(Free::new())]);
    &ALL
}

/// The place an id belongs to
pub fn of(id: &str) -> Option<&'static dyn Provider> {
    all()
        .iter()
        .find(|place| id.starts_with(place.mark()))
        .map(|place| &**place)
}

pub fn get(id: &str) -> Result<Track> {
    of(id).ok_or(Error::MissingTrack)?.get(id)
}

/// Every place's answer, one after another. One that fails leaves the others.
pub async fn search(words: &str) -> Result<Vec<Collection>> {
    let (mut found, mut failure) = (Vec::new(), None);
    for place in all() {
        match place.search(words).await {
            Ok(more) => found.extend(more),
            Err(error) => failure = Some(error),
        }
    }
    match failure {
        Some(error) if found.is_empty() => Err(error),
        _ => Ok(found),
    }
}

/// The ending of the file at an address, which may have more after its name
pub fn ending(address: &str) -> String {
    let name = address.split(['?', '#']).next().unwrap_or_default();
    let ending = name.rsplit('/').next().and_then(|name| name.rsplit_once('.'));
    let ending = ending.map(|(_, ending)| ending.to_lowercase()).unwrap_or_default();
    if crate::library::EXTENSIONS.contains(&ending.as_str()) {
        ending
    } else {
        "mp3".into()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ids_find_their_place() {
        let mut marks: Vec<_> = all().iter().map(|place| place.mark()).collect();
        marks.sort_unstable();
        marks.dedup();
        assert_eq!(marks.len(), all().len(), "two places share a mark");
        assert!(of("dQw4w9WgXcQ").is_none() && get("dQw4w9WgXcQ").is_err());
        let place = of("ia:record/a song.mp3").unwrap();
        assert_eq!(
            place.address("ia:record/a song.mp3").unwrap(),
            "https://archive.org/download/record/a%20song.mp3"
        );
    }

    #[test]
    fn endings_come_from_the_name() {
        let shown = ["https://a.b/c/d.FLAC?key=x.wav", "https://a.b/c", "https://a.b/d.m4a#t"].map(ending);
        assert_eq!(shown, ["flac", "mp3", "m4a"]);
    }
}
