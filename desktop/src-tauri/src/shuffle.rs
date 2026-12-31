//! Smart Shuffle: still random, but it leans towards what the listener enjoys and keeps
//! songs by one artist apart. The weights are those of the Android app.

use std::collections::{HashMap, HashSet, VecDeque};

use crate::library::Track;

/// How many songs should lie between two by the same artist
const APART: usize = 4;

#[derive(Clone, Debug, Default)]
pub struct Taste {
    /// What each artist and song adds to its chance, by `artist` and by id
    pub artists: HashMap<String, f64>,
    pub songs: HashMap<String, f64>,
    pub recent: HashSet<String>,
}

/// The first name of a byline, the way artists are told apart
pub fn artist(track: &Track) -> String {
    track
        .artist
        .split([',', '&'])
        .next()
        .unwrap_or_default()
        .trim()
        .to_lowercase()
}

/// Puts `rest` in the order to play after `first`. No song is left out.
pub fn arrange(first: &Track, rest: &mut Vec<Track>, taste: &Taste) {
    let mut weighed: Vec<(f64, Track)> = std::mem::take(rest)
        .into_iter()
        .map(|track| {
            let mut weight = fastrand::f64() * 100.0;
            weight += taste.artists.get(&artist(&track)).map_or(0.0, |w| w.clamp(-20.0, 20.0));
            weight += taste.songs.get(&track.id).map_or(0.0, |w| w.clamp(-30.0, 30.0));
            if taste.recent.contains(&track.id) {
                weight -= 35.0;
            }
            (weight, track)
        })
        .collect();
    weighed.sort_by(|a, b| b.0.total_cmp(&a.0));
    let mut pool: VecDeque<Track> = weighed.into_iter().map(|(_, track)| track).collect();
    let mut near = VecDeque::from([artist(first)]);
    while !pool.is_empty() {
        let place = pool
            .iter()
            .position(|track| !near.contains(&artist(track)))
            .unwrap_or(0);
        let Some(track) = pool.remove(place) else { break };
        near.push_back(artist(&track));
        if near.len() > APART {
            near.pop_front();
        }
        rest.push(track);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn song(id: usize, artist: &str) -> Track {
        Track {
            id: id.to_string(),
            artist: artist.into(),
            ..Track::default()
        }
    }

    #[test]
    fn nothing_is_lost_and_artists_stay_apart() {
        let first = song(0, "A");
        let mut rest: Vec<Track> = (1..60)
            .map(|id| song(id, ["A", "B", "C", "D", "E", "F"][id % 6]))
            .collect();
        arrange(&first, &mut rest, &Taste::default());
        assert_eq!(rest.iter().map(|t| &t.id).collect::<HashSet<_>>().len(), 59);
        for pair in rest[..40].windows(2) {
            assert_ne!(pair[0].artist, pair[1].artist);
        }
    }

    #[test]
    fn taste_leans_the_order() {
        let taste = Taste {
            songs: HashMap::from([("1".into(), -30.0)]),
            recent: HashSet::from(["1".into()]),
            ..Taste::default()
        };
        // Skipped often and just heard, so it comes late on average.
        let place = |_| {
            let mut rest: Vec<Track> = (1..=20).map(|id| song(id, &id.to_string())).collect();
            arrange(&song(0, "x"), &mut rest, &taste);
            rest.iter().position(|t| t.id == "1").unwrap()
        };
        let average = (0..300).map(place).sum::<usize>() as f64 / 300.0;
        assert!(average > 13.0, "{average}");
    }
}
