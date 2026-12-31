//! Songs, albums, artists, playlists and radio from YouTube Music, asked for the same
//! way as the Android app's AuraYouTubeEngine: YouTube Music's own web endpoints, no key.
//!
//! These endpoints are not documented and can change. Anything missing from an answer is
//! left out rather than failing the whole search.
//!
//! Playback is YouTube's own player, shown in the interface: nothing here finds,
//! reads or stores YouTube's audio or video.

use std::collections::{HashMap, HashSet};
use std::sync::{Mutex, MutexGuard, PoisonError};
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use crate::error::{Error, Result};
use crate::library::{Source, Track};

const API: &str = "https://music.youtube.com/youtubei/v1";
const ROW: &str = "musicResponsiveListItemRenderer";
/// 100 songs each
const MOST_PAGES: usize = 50;
/// Asking again while refused only makes the refusal last longer.
const REST: Duration = Duration::from_secs(120);

#[derive(Clone, Copy, Debug, PartialEq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Kind {
    Albums,
    Artists,
    Playlists,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Collection {
    pub id: String,
    pub title: String,
    pub detail: String,
    pub artwork: Option<String>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Default)]
pub struct Opened {
    pub title: String,
    pub detail: String,
    pub artwork: Option<String>,
    pub tracks: Vec<Track>,
    /// An artist's albums, singles and so on
    pub shelves: Vec<Shelf>,
    /// The collection with every song, when an artist's page shows only some
    pub all_songs: Option<String>,
    /// A few words about the artist or record
    pub about: String,
    /// Its page on the web, for records that ask to be credited
    pub link: Option<String>,
}

/// A titled row on Home or an artist's page, holding songs or collections.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Shelf {
    pub title: String,
    pub songs: Vec<Track>,
    pub collections: Vec<Collection>,
}

pub struct YouTube {
    client: reqwest::Client,
    api: String,
    /// Every song shown so far, so the interface only has to send ids back.
    known: Mutex<HashMap<String, Track>>,
    /// The visit YouTube gave its first answer to. Without it, long playlists repeat
    /// their first page. Kept in memory only, so it ends with the app.
    visit: Mutex<Option<String>>,
    /// When each kind of request was last refused
    refused: Mutex<HashMap<String, Instant>>,
}

fn too_many() -> Error {
    Error::Other("The music service is not taking requests from this connection right now. This usually passes by itself. Your own files still play.".into())
}

/// Every value stored under `key`, however deep, in the order they appear.
fn all<'a>(value: &'a Value, key: &str) -> Vec<&'a Value> {
    fn walk<'a>(value: &'a Value, key: &str, found: &mut Vec<&'a Value>) {
        match value {
            Value::Object(map) => {
                for (name, inner) in map {
                    if name == key {
                        found.push(inner);
                    } else {
                        walk(inner, key, found);
                    }
                }
            }
            Value::Array(items) => items.iter().for_each(|item| walk(item, key, found)),
            _ => {}
        }
    }
    let mut found = Vec::new();
    walk(value, key, &mut found);
    found
}

fn text<'a>(value: &'a Value, path: &str) -> &'a str {
    value.pointer(path).and_then(Value::as_str).unwrap_or_default()
}

fn runs(value: &Value) -> &[Value] {
    value["runs"].as_array().map_or(&[], Vec::as_slice)
}

fn joined(value: &Value) -> String {
    runs(value).iter().map(|run| text(run, "/text")).collect()
}

fn page_of(run: &Value) -> &str {
    text(run, "/navigationEndpoint/browseEndpoint/browseId")
}

/// Reads times such as 3:22 or 1:02:03.
fn seconds(time: &str) -> Option<f64> {
    let parts: Vec<u32> = time.trim().split(':').map(|p| p.parse().ok()).collect::<Option<_>>()?;
    (2..=3)
        .contains(&parts.len())
        .then(|| parts.iter().fold(0.0, |total, part| total * 60.0 + f64::from(*part)))
}

fn artwork(item: &Value) -> Option<String> {
    let url = text(all(item, "thumbnails").first()?.as_array()?.last()?, "/url");
    // Song rows come with small covers; the address says which size to send.
    (!url.is_empty()).then(|| {
        url.replace("=w60-h60", "=w226-h226")
            .replace("=w120-h120", "=w226-h226")
    })
}

/// Finds the artists, album and length in a line such as "Artist & Artist • Album • 3:22".
fn read_byline(track: &mut Track, line: &[Value]) {
    let is_name = |run: &&Value| !matches!(text(run, "/text").trim(), "" | "•" | "&" | ",");
    let mut artists: Vec<&str> = Vec::new();
    for run in line.iter().filter(is_name) {
        let (words, page) = (text(run, "/text").trim(), page_of(run));
        if page.starts_with("UC") {
            artists.push(words);
            track.artist_id.get_or_insert_with(|| page.to_string());
        } else if page.starts_with("MPREb_") {
            track.album = words.to_string();
            track.album_id = Some(page.to_string());
        } else if let Some(length) = seconds(words) {
            track.duration = length;
        }
    }
    if artists.is_empty() {
        // Artists without a page of their own have no link.
        artists.extend(line.iter().find(is_name).map(|run| text(run, "/text").trim()));
        artists.retain(|name| seconds(name).is_none());
    }
    if !artists.is_empty() {
        track.artist = artists.join(", ");
    }
}

fn columns(row: &Value) -> Vec<&Value> {
    all(&row["flexColumns"], "text")
        .into_iter()
        .filter(|column| column.is_object())
        .collect()
}

fn song(row: &Value) -> Option<Track> {
    let id = text(row, "/playlistItemData/videoId");
    let columns = columns(row);
    let title = joined(columns.first()?);
    if id.is_empty() || title.is_empty() || text(row, "/musicItemRendererDisplayPolicy").contains("GREY_OUT") {
        return None;
    }
    let mut track = Track {
        id: id.to_string(),
        source: Source::YouTube,
        title,
        artwork: artwork(row),
        ..Track::default()
    };
    if let Some(byline) = columns.get(1) {
        read_byline(&mut track, runs(byline));
    }
    for column in columns.iter().skip(2) {
        if let Some(album) = runs(column).iter().find(|run| page_of(run).starts_with("MPREb_")) {
            track.album = text(album, "/text").to_string();
            track.album_id = Some(page_of(album).to_string());
        }
    }
    if let Some(length) = all(&row["fixedColumns"], "text")
        .into_iter()
        .find_map(|t| seconds(&joined(t)))
    {
        track.duration = length;
    }
    Some(track)
}

/// "Playlist • YouTube Music • 50 songs" says where it is from, which the app doesn't show.
fn described(detail: &str) -> String {
    let parts = detail.split(" • ").filter(|part| !part.trim().starts_with("YouTube"));
    parts.collect::<Vec<_>>().join(" • ")
}

/// A card in a row: an album, playlist or artist, or a video to play.
fn read_card(card: &Value, shelf: &mut Shelf) {
    let (title, detail) = (joined(&card["title"]), joined(&card["subtitle"]));
    let artwork = artwork(card);
    let page = page_of(card);
    let video = text(card, "/navigationEndpoint/watchEndpoint/videoId");
    if title.is_empty() {
        return;
    }
    if ["VL", "MPREb_", "UC"].iter().any(|kind| page.starts_with(kind)) {
        let (id, detail) = (page.to_string(), described(&detail));
        shelf.collections.push(Collection {
            id,
            title,
            detail,
            artwork,
        });
    } else if !video.is_empty() {
        let mut track = Track {
            id: video.to_string(),
            source: Source::YouTube,
            title,
            artwork,
            ..Track::default()
        };
        read_byline(&mut track, runs(&card["subtitle"]));
        shelf.songs.push(track);
    }
}

fn shelves(answer: &Value) -> Vec<Shelf> {
    let read = |row: &Value| {
        let title = all(&row["header"], "title")
            .first()
            .map(|title| joined(title))
            .unwrap_or_default();
        let mut shelf = Shelf {
            title,
            songs: songs(&row["contents"]),
            collections: Vec::new(),
        };
        all(&row["contents"], "musicTwoRowItemRenderer")
            .into_iter()
            .for_each(|card| read_card(card, &mut shelf));
        (!shelf.title.is_empty() && !(shelf.songs.is_empty() && shelf.collections.is_empty())).then_some(shelf)
    };
    all(answer, "musicCarouselShelfRenderer")
        .into_iter()
        .filter_map(read)
        .collect()
}

fn songs(answer: &Value) -> Vec<Track> {
    all(answer, ROW).into_iter().filter_map(song).collect()
}

fn queued(item: &Value) -> Option<Track> {
    let id = text(item, "/videoId");
    let title = joined(&item["title"]);
    if id.is_empty() || title.is_empty() {
        return None;
    }
    let mut track = Track {
        id: id.to_string(),
        source: Source::YouTube,
        title,
        artwork: artwork(item),
        ..Track::default()
    };
    read_byline(&mut track, runs(&item["longBylineText"]));
    track.duration = seconds(&joined(&item["lengthText"])).unwrap_or_default();
    Some(track)
}

/// The next page of a long playlist. The rest of the page has tokens for other things.
fn next_page(answer: &Value) -> Option<String> {
    let token = all(answer, "continuationItemRenderer")
        .into_iter()
        .flat_map(|item| all(item, "continuationCommand"))
        .map(|command| text(command, "/token"))
        .find(|token| !token.is_empty());
    token.map(str::to_string)
}

impl YouTube {
    pub fn new() -> Result<Self> {
        Self::at(API.into())
    }

    fn at(api: String) -> Result<Self> {
        Ok(Self {
            client: reqwest::Client::builder().timeout(Duration::from_secs(15)).build()?,
            api,
            known: Mutex::default(),
            visit: Mutex::default(),
            refused: Mutex::default(),
        })
    }

    async fn ask(&self, what: &str, body: Value) -> Result<Value> {
        self.ask_with(what, body, &[]).await
    }

    async fn ask_with(&self, what: &str, mut body: Value, query: &[(&str, &str)]) -> Result<Value> {
        let refusals = || self.refused.lock().unwrap_or_else(PoisonError::into_inner);
        if refusals().get(what).is_some_and(|at| at.elapsed() < REST) {
            return Err(too_many());
        }
        // Lengths and labels are read as English, so always ask for it.
        body["context"] = json!({ "client": {
            "clientName": "WEB_REMIX", "clientVersion": "1.20250101.01.00", "hl": "en"
        }});
        if let Some(visit) = self.visit().as_deref() {
            body["context"]["client"]["visitorData"] = visit.into();
        }
        let send = || {
            let request = self.client.post(format!("{}/{what}", self.api));
            request
                .query(&[("prettyPrint", "false")])
                .query(query)
                .json(&body)
                .send()
        };
        let mut response = send().await;
        // A dropped connection or a busy server usually answers the second time.
        if response.as_ref().map_or(true, |r| r.status().is_server_error()) {
            tokio::time::sleep(Duration::from_millis(600)).await;
            response = send().await;
        }
        let response = response?;
        if matches!(response.status().as_u16(), 403 | 429) {
            refusals().insert(what.to_string(), Instant::now());
            return Err(too_many());
        }
        if !response.status().is_success() {
            return Err(Error::Other(format!(
                "The music service could not answer just now ({}). Try again in a moment.",
                response.status().as_u16()
            )));
        }
        let answer: Value = response.json().await?;
        let visit = text(&answer, "/responseContext/visitorData");
        if !visit.is_empty() {
            self.visit().get_or_insert_with(|| visit.to_string());
        }
        Ok(answer)
    }

    fn visit(&self) -> MutexGuard<'_, Option<String>> {
        self.visit.lock().unwrap_or_else(PoisonError::into_inner)
    }

    fn remember(&self, tracks: &[Track]) {
        let mut known = self.known.lock().unwrap_or_else(PoisonError::into_inner);
        known.extend(tracks.iter().map(|t| (t.id.clone(), t.clone())));
    }

    pub fn get(&self, id: &str) -> Result<Track> {
        let known = self.known.lock().unwrap_or_else(PoisonError::into_inner);
        known.get(id).cloned().ok_or(Error::MissingTrack)
    }

    pub async fn search(&self, words: &str) -> Result<Vec<Track>> {
        let body = json!({ "query": words, "params": "EgWKAQIIAWoKEAkQBRAKEAMQBA%3D%3D" });
        let tracks = songs(&self.ask("search", body).await?);
        self.remember(&tracks);
        Ok(tracks)
    }

    pub async fn search_collections(&self, words: &str, kind: Kind) -> Result<Vec<Collection>> {
        // The same filters as the Android app.
        let params = match kind {
            Kind::Artists => "EgWKAQIgAWoMEAMQBBAJEA4QChAF",
            Kind::Albums => "EgWKAQIYAWoMEAMQBBAJEA4QChAF",
            Kind::Playlists => "EgWKAQIoAWoMEAMQBBAJEA4QChAF",
        };
        let answer = self.ask("search", json!({ "query": words, "params": params })).await?;
        let collection = |row: &Value| {
            let columns = columns(row);
            let id = page_of(row);
            (!id.is_empty()).then(|| Collection {
                id: id.to_string(),
                title: columns.first().map(|c| joined(c)).unwrap_or_default(),
                detail: columns.get(1).map(|c| described(&joined(c))).unwrap_or_default(),
                artwork: artwork(row),
            })
        };
        Ok(all(&answer, ROW).into_iter().filter_map(collection).collect())
    }

    pub async fn suggest(&self, words: &str) -> Result<Vec<String>> {
        let answer = self
            .ask("music/get_search_suggestions", json!({ "input": words }))
            .await?;
        let found = all(&answer, "searchSuggestionRenderer");
        Ok(found.into_iter().map(|s| joined(&s["suggestion"])).collect())
    }

    /// The rows YouTube Music opens with, for this country.
    pub async fn home(&self) -> Result<Vec<Shelf>> {
        let answer = self.ask("browse", json!({ "browseId": "FEmusic_home" })).await?;
        let mut rows = shelves(&answer);
        let more = all(&answer, "nextContinuationData")
            .first()
            .map(|next| text(next, "/continuation"));
        if let Some(token) = more.filter(|token| !token.is_empty()) {
            let query = [("ctoken", token), ("continuation", token), ("type", "next")];
            // The first rows are worth showing even without the rest.
            if let Ok(answer) = self.ask_with("browse", json!({}), &query).await {
                rows.extend(shelves(&answer));
            }
        }
        rows.iter().for_each(|row| self.remember(&row.songs));
        Ok(rows)
    }

    /// An album, a playlist, or an artist's page.
    pub async fn open(&self, id: &str) -> Result<Opened> {
        let answer = self.ask("browse", json!({ "browseId": id })).await?;
        let header = [
            "musicResponsiveHeaderRenderer",
            "musicImmersiveHeaderRenderer",
            "musicVisualHeaderRenderer",
        ]
        .iter()
        .find_map(|name| all(&answer, name).first().copied())
        .cloned()
        .unwrap_or_default();
        let title = joined(&header["title"]);

        // The header also holds the artist's photo, which is not the cover.
        let cover = artwork(&header["thumbnail"]);
        let line = |name: &str| described(&joined(&header[name]));
        let detail: Vec<String> = ["straplineTextOne", "subtitle", "secondSubtitle"].map(line).into();
        let mut opened = Opened {
            title,
            detail: detail
                .into_iter()
                .filter(|part| !part.is_empty())
                .collect::<Vec<_>>()
                .join(" • "),
            artwork: cover,
            tracks: Vec::new(),
            shelves: shelves(&answer),
            all_songs: None,
            about: joined(&header["description"]),
            link: None,
        };
        opened.shelves.iter().for_each(|row| self.remember(&row.songs));

        if id.starts_with("UC") {
            let list = all(&answer, "musicShelfRenderer");
            opened.tracks = list.iter().flat_map(|shelf| songs(shelf)).collect();
            let pages = list.iter().flat_map(|shelf| runs(&shelf["title"])).map(page_of);
            opened.all_songs = pages
                .into_iter()
                .find(|page| page.starts_with("VL"))
                .map(str::to_string);
            self.remember(&opened.tracks);
            return Ok(opened);
        }

        // A playlist can hold a song twice. The interface tells songs apart by id.
        let mut seen = HashSet::new();
        let mut tracks = songs(&answer);
        tracks.retain(|t| seen.insert(t.id.clone()));
        let mut page = next_page(&answer);
        for _ in 1..MOST_PAGES {
            let Some(token) = page else { break };
            let answer = self.ask("browse", json!({ "continuation": token })).await?;
            let before = tracks.len();
            tracks.extend(songs(&answer).into_iter().filter(|t| seen.insert(t.id.clone())));
            // Some of YouTube's own mixes repeat their pages without end.
            if tracks.len() == before {
                break;
            }
            page = next_page(&answer);
        }

        if id.starts_with("MPREb_") {
            // Songs on an album leave out what the album already says.
            let artist = joined(&header["straplineTextOne"]);
            let artist_id = runs(&header["straplineTextOne"])
                .iter()
                .map(page_of)
                .find(|page| page.starts_with("UC"));
            for track in &mut tracks {
                track.album.clone_from(&opened.title);
                track.album_id = Some(id.to_string());
                if track.artist.is_empty() {
                    track.artist.clone_from(&artist);
                    track.artist_id = artist_id.map(str::to_string);
                }
                track.artwork = track.artwork.take().or_else(|| opened.artwork.clone());
            }
        }
        self.remember(&tracks);
        opened.tracks = tracks;
        Ok(opened)
    }

    /// Songs that go well after this one, without the song itself.
    pub async fn radio(&self, id: &str) -> Result<Vec<Track>> {
        let body = json!({ "videoId": id, "playlistId": format!("RDAMVM{id}"), "isAudioOnly": true });
        let answer = self.ask("next", body).await?;
        let mut seen = HashSet::from([id.to_string()]);
        let mut tracks: Vec<Track> = all(&answer, "playlistPanelVideoRenderer")
            .into_iter()
            .filter_map(queued)
            .collect();
        tracks.retain(|t| seen.insert(t.id.clone()));
        self.remember(&tracks);
        Ok(tracks)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};

    /// Answers each request in turn, on this PC.
    async fn answer(replies: Vec<(u16, Value)>) -> YouTube {
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let youtube = YouTube::at(format!("http://{}", listener.local_addr().unwrap())).unwrap();
        tokio::spawn(async move {
            for (status, body) in replies {
                let (mut stream, _) = listener.accept().await.unwrap();
                let _ = stream.read(&mut [0; 8192]).await.unwrap();
                let body = body.to_string();
                let head = format!(
                    "HTTP/1.1 {status} X\r\nconnection: close\r\ncontent-length: {}\r\n\r\n",
                    body.len()
                );
                stream.write_all((head + &body).as_bytes()).await.unwrap();
            }
        });
        youtube
    }

    fn link(words: &str, page: &str) -> Value {
        json!({ "text": words, "navigationEndpoint": { "browseEndpoint": { "browseId": page } } })
    }

    fn row(id: &str, title: &str, byline: Vec<Value>) -> Value {
        let column =
            |runs: Vec<Value>| json!({ "musicResponsiveListItemFlexColumnRenderer": { "text": { "runs": runs } } });
        json!({ ROW: {
            "playlistItemData": { "videoId": id },
            "flexColumns": [column(vec![json!({ "text": title })]), column(byline)],
        }})
    }

    #[test]
    fn times_are_read() {
        assert_eq!(seconds("3:22"), Some(202.0));
        assert_eq!(seconds("1:02:03"), Some(3723.0));
        assert_eq!(seconds("2016"), None);
        assert_eq!(seconds("Song: 2"), None);
    }

    #[tokio::test]
    async fn search_reads_songs_and_remembers_them() {
        let dot = || json!({ "text": " • " });
        let byline = vec![
            link("One", "UC1"),
            json!({ "text": " & " }),
            link("Two", "UC2"),
            dot(),
            link("Album", "MPREb_1"),
            dot(),
            json!({ "text": "3:51" }),
        ];
        let plain = vec![json!({ "text": "Nobody" }), dot(), json!({ "text": "1:00" })];
        let mut grey = row("ccc", "Gone", vec![]);
        grey[ROW]["musicItemRendererDisplayPolicy"] = json!("MUSIC_ITEM_RENDERER_DISPLAY_POLICY_GREY_OUT");
        let rows =
            json!({ "a": [row("aaa", "Song", byline), row("bbb", "Plain", plain), grey, row("", "No id", vec![])] });
        // A busy server is asked again.
        let youtube = answer(vec![(503, json!({})), (200, rows)]).await;

        let tracks = youtube.search("song").await.unwrap();
        assert_eq!(tracks.len(), 2);
        let first = &tracks[0];
        assert_eq!(
            (first.artist.as_str(), first.album.as_str(), first.duration),
            ("One, Two", "Album", 231.0)
        );
        assert_eq!((tracks[1].artist.as_str(), tracks[1].duration), ("Nobody", 60.0));
        assert_eq!(&youtube.get("aaa").unwrap(), first);
        assert!(youtube.get("ccc").is_err());
    }

    #[tokio::test]
    async fn long_playlists_are_read_to_the_end() {
        let more = json!({ "continuationItemRenderer": { "continuationEndpoint": { "continuationCommand": { "token": "t" } } } });
        let header = json!({ "musicResponsiveHeaderRenderer": { "title": { "runs": [{ "text": "Mix" }] } } });
        let youtube = answer(vec![
            (200, json!({ "h": header, "c": [row("a", "A", vec![]), more] })),
            (
                200,
                json!({ "c": [row("a", "A", vec![]), row("b", "B", vec![]), more] }),
            ),
            // Nothing new, though it offers yet another page: the server has no fourth answer.
            (200, json!({ "c": [row("b", "B", vec![]), more] })),
        ])
        .await;
        let opened = youtube.open("VLPL1").await.unwrap();
        let ids: Vec<&str> = opened.tracks.iter().map(|t| t.id.as_str()).collect();
        assert_eq!((opened.title.as_str(), ids), ("Mix", vec!["a", "b"]));
    }

    #[tokio::test]
    async fn refusals_are_readable() {
        let youtube = answer(vec![(404, json!({})), (403, json!({}))]).await;
        assert!(youtube.search("x").await.unwrap_err().to_string().contains("(404)"));
        // The second time is answered without asking: the server has no third reply.
        for _ in 0..2 {
            let error = youtube.search("x").await.unwrap_err().to_string();
            assert!(error.contains("not taking requests"), "{error}");
        }
    }

    /// Asks the real YouTube Music, so it needs a connection: cargo test -- --ignored
    #[tokio::test]
    #[ignore]
    async fn real_answers_still_have_the_expected_shape() {
        let youtube = YouTube::new().unwrap();
        let found = youtube.search("the weeknd starboy").await.unwrap();
        assert!(found.len() > 5);
        assert!(
            found
                .iter()
                .take(5)
                .all(|t| !t.artist.is_empty() && t.duration > 0.0 && t.artwork.is_some()),
            "{found:?}"
        );
        assert!(!youtube.suggest("starb").await.unwrap().is_empty());
        assert!(youtube.radio(&found[0].id).await.unwrap().len() > 10);
        for (kind, words) in [
            (Kind::Albums, "starboy"),
            (Kind::Artists, "the weeknd"),
            (Kind::Playlists, "pop hits"),
        ] {
            let first = youtube.search_collections(words, kind).await.unwrap().remove(0);
            let opened = youtube.open(&first.id).await.unwrap();
            println!(
                "{kind:?}: {first:?} -> {} songs, first {:?}",
                opened.tracks.len(),
                opened.tracks.first()
            );
            assert!(opened.tracks.len() >= 5 && !opened.title.is_empty());
            let whole = |t: &Track| !t.artist.is_empty() && t.artwork.is_some();
            assert!(opened.tracks.iter().take(5).all(whole), "{:?}", opened.tracks);
            assert_eq!(
                opened.all_songs.is_some() && opened.shelves.len() > 2,
                matches!(kind, Kind::Artists)
            );
        }
        let home = youtube.home().await.unwrap();
        println!(
            "home: {:?}",
            home.iter()
                .map(|s| (&s.title, s.songs.len(), s.collections.len()))
                .collect::<Vec<_>>()
        );
        assert!(home.len() > 2);
        // Longer than one page
        let long = youtube
            .open("VLRDCLAK5uy_nmS3YoxSwVVQk9lEQJ0UX4ZCjXsW_psU8")
            .await
            .unwrap();
        println!("long: {}", long.tracks.len());
        assert!(long.tracks.len() > 105);
    }
}
