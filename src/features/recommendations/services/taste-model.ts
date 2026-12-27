import type { PlayerTrack } from '../../player/types/player';
import { primaryArtist, songKey } from '../utils/song-identity';

const DAY_MS = 24 * 60 * 60 * 1000;
/** What someone plays this month matters most, but an old favourite never fades to nothing. */
const RECENT_HALF_LIFE_DAYS = 21;
const LASTING_HALF_LIFE_DAYS = 240;
const LASTING_SHARE = 0.3;
const LIKED = 1.6;
const SAVED = 0.7;
const QUICK_SKIP = 0.35;

export interface TastePlay {
  id: string;
  title: string;
  artist: string;
  playedAt: number;
  completionRatio?: number;
  skipped?: boolean;
  [key: string]: any;
}

export interface TasteSong {
  key: string;
  track: PlayerTrack;
  score: number;
  lastPlayedAt: number;
}

export interface Taste {
  /** Songs the listener has played, liked or saved, by song key. */
  songs: Map<string, TasteSong>;
  /** 0 to 1 by primary artist; the favourite is 1. */
  artists: Map<string, number>;
  /** How each artist's name is written. */
  names: Map<string, string>;
  dislikedSongs: Set<string>;
  dislikedArtists: Set<string>;
  now: number;
}

export interface TasteInput {
  history: TastePlay[];
  liked: PlayerTrack[];
  saved: PlayerTrack[];
  /** Artists picked during setup. */
  chosenArtists?: string[];
  now?: number;
}

const fade = (ageDays: number, halfLife: number) => Math.pow(0.5, Math.max(0, ageDays) / halfLife);

export function toTasteTrack(item: any): PlayerTrack {
  const snapshot = item.trackSnapshot || {};
  return {
    id: item.id,
    title: item.title,
    artist: item.artist || 'Unknown Artist',
    art: item.art || item.artwork || snapshot.art || '',
    duration: (item.durationMs ? item.durationMs / 1000 : item.duration) || 240,
    url: item.url || snapshot.url || '',
    album: item.album || snapshot.album || undefined,
    artistId: item.artistId || snapshot.artistId || undefined,
    albumId: item.albumId || snapshot.albumId || undefined,
    source: item.source || snapshot.source || 'youtube',
    isLocal: item.isLocal ?? snapshot.isLocal,
  } as PlayerTrack;
}

export function buildTaste({ history, liked, saved, chosenArtists = [], now = Date.now() }: TasteInput): Taste {
  const songs = new Map<string, TasteSong>();
  const names = new Map<string, string>();
  const skips = new Map<string, { quick: number; plays: number }>();
  const artistSkips = new Map<string, { quick: number; plays: number }>();
  const kept = new Set<string>();
  const keptArtists = new Set<string>();

  const note = (item: any): TasteSong | null => {
    const key = item?.id && item.title ? songKey(item) : '';
    if (!key) return null;
    const artist = primaryArtist(item.artist);
    if (artist && !names.has(artist)) names.set(artist, String(item.artist).split(/,|&|\/|\s(?:feat|ft|vs|x)\.?\s/i)[0].trim());
    let song = songs.get(key);
    if (!song) {
      song = { key, track: toTasteTrack(item), score: 0, lastPlayedAt: 0 };
      songs.set(key, song);
    }
    return song;
  };
  const tally = (map: typeof skips, key: string, quick: boolean) => {
    const count = map.get(key) || { quick: 0, plays: 0 };
    count.plays += 1;
    if (quick) count.quick += 1;
    map.set(key, count);
  };

  for (const play of history) {
    const song = note(play);
    if (!song) continue;
    const heard = Math.min(1, Math.max(0, play.completionRatio ?? (play.skipped ? 0.2 : 1)));
    const quick = !!play.skipped && heard < QUICK_SKIP;
    const age = (now - (play.playedAt || 0)) / DAY_MS;
    const weight = (1 - LASTING_SHARE) * fade(age, RECENT_HALF_LIFE_DAYS) + LASTING_SHARE * fade(age, LASTING_HALF_LIFE_DAYS);
    song.score += (quick ? -0.8 : 0.25 + 0.75 * heard) * weight;
    song.lastPlayedAt = Math.max(song.lastPlayedAt, play.playedAt || 0);
    tally(skips, song.key, quick);
    tally(artistSkips, primaryArtist(play.artist), quick);
  }

  const keep = (tracks: PlayerTrack[], bonus: number) => {
    for (const track of tracks) {
      const song = note(track);
      if (!song || kept.has(song.key)) continue;
      kept.add(song.key);
      keptArtists.add(primaryArtist(track.artist));
      song.score += bonus;
    }
  };
  keep(liked, LIKED);
  keep(saved, SAVED);

  const dislikedSongs = new Set<string>();
  skips.forEach(({ quick, plays }, key) => {
    if (quick >= 2 && quick / plays >= 0.6 && !kept.has(key)) dislikedSongs.add(key);
  });
  const dislikedArtists = new Set<string>();
  artistSkips.forEach(({ quick, plays }, artist) => {
    if (plays >= 4 && quick / plays >= 0.7 && !keptArtists.has(artist)) dislikedArtists.add(artist);
  });

  // Ten songs by one artist say more than one song ten times, but not ten times more.
  const byArtist = new Map<string, number[]>();
  songs.forEach((song) => {
    const artist = primaryArtist(song.track.artist);
    if (!artist || artist === 'unknown artist' || song.score <= 0) return;
    byArtist.set(artist, [...(byArtist.get(artist) || []), song.score]);
  });
  const raw = new Map<string, number>();
  byArtist.forEach((scores, artist) => {
    if (dislikedArtists.has(artist)) return;
    raw.set(artist, scores.sort((a, b) => b - a).reduce((sum, score, index) => sum + Math.sqrt(score) / Math.sqrt(index + 1), 0));
  });
  for (const name of chosenArtists) {
    const artist = primaryArtist(name);
    if (!artist) continue;
    if (!names.has(artist)) names.set(artist, name);
    raw.set(artist, (raw.get(artist) || 0) + 1);
  }
  const top = Math.max(0, ...raw.values()) || 1;
  const artists = new Map([...raw].map(([artist, score]) => [artist, score / top] as const).sort((a, b) => b[1] - a[1]));

  return { songs, artists, names, dislikedSongs, dislikedArtists, now };
}

/** 1 for a song just played, falling to 0 over three days. */
export function tiredness(taste: Taste, key: string): number {
  const last = taste.songs.get(key)?.lastPlayedAt || 0;
  return last ? Math.max(0, 1 - (taste.now - last) / (3 * DAY_MS)) : 0;
}
