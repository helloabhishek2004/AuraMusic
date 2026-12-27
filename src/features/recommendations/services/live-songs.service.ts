import AsyncStorage from '@react-native-async-storage/async-storage';
import { isMusicOnlyCandidate } from '../utils/music-only-filter';
import { songKey } from '../utils/song-identity';
import type { PlayerTrack } from '../../player/types/player';

const MAX_SONGS = 25;
const MAX_PARALLEL = 3;
const RETRY_MS = 20 * 1000;

type Entry = { fetchedAt: number; songs: PlayerTrack[] };
type Search = (query: string) => Promise<any[]>;

let running = 0;
const waiting: (() => void)[] = [];

/** YouTube slows everything down when dozens of searches arrive together. */
async function limited<T>(task: () => Promise<T>): Promise<T> {
  if (running >= MAX_PARALLEL) await new Promise<void>((resolve) => waiting.push(resolve));
  else running += 1;
  try {
    return await task();
  } finally {
    const next = waiting.shift();
    if (next) next();
    else running -= 1;
  }
}

function toSeconds(duration: unknown): number {
  if (typeof duration === 'number') return duration;
  const parts = String(duration || '').split(':').map(Number);
  return parts.some(Number.isNaN) ? 0 : parts.reduce((total, part) => total * 60 + part, 0);
}

export function toLiveTracks(songs: any[], limit = MAX_SONGS): PlayerTrack[] {
  const seen = new Set<string>();
  const tracks: PlayerTrack[] = [];
  for (const song of songs || []) {
    if (!song?.id || !song.title || !isMusicOnlyCandidate(song)) continue;
    const key = songKey(song);
    if (seen.has(song.id) || (key && seen.has(key))) continue;
    seen.add(song.id);
    seen.add(key);
    tracks.push({
      id: song.id,
      title: song.title,
      artist: song.artist || 'Unknown Artist',
      art: song.art || song.artworkUrl || song.thumbnail || '',
      album: song.album || song.albumName || undefined,
      duration: toSeconds(song.duration) || 240,
      url: '',
      source: 'ytmusic',
      ...(song.musicVideoType ? { musicVideoType: song.musicVideoType } : null),
    } as PlayerTrack);
    if (tracks.length >= limit) break;
  }
  return tracks;
}

interface SongCacheOptions {
  storageKey: string;
  freshMs: number;
  forcedFreshMs: number;
  maxEntries: number;
  maxSongs: number;
}

/** Song lists fetched live and kept on the phone. An older list is returned only when a new one can't be fetched. */
function createSongCache({ storageKey, freshMs, forcedFreshMs, maxEntries, maxSongs }: SongCacheOptions) {
  const cache = new Map<string, Entry>();
  const pending = new Map<string, Promise<PlayerTrack[]>>();
  const failedAt = new Map<string, number>();
  let restored: Promise<void> | null = null;

  const restore = (): Promise<void> => {
    restored ??= AsyncStorage.getItem(storageKey)
      .then((raw) => {
        for (const [key, entry] of Object.entries(JSON.parse(raw || '{}') as Record<string, Entry>)) {
          if (Array.isArray(entry?.songs) && entry.songs.length) cache.set(key, entry);
        }
      })
      .catch(() => undefined);
    return restored;
  };

  const save = () => {
    const newest = [...cache].sort((a, b) => b[1].fetchedAt - a[1].fetchedAt).slice(0, maxEntries);
    cache.clear();
    newest.forEach(([key, entry]) => cache.set(key, entry));
    void AsyncStorage.setItem(storageKey, JSON.stringify(Object.fromEntries(newest))).catch(() => undefined);
  };

  return {
    forgetFailures: () => failedAt.clear(),
    async peek(key: string): Promise<PlayerTrack[]> {
      await restore();
      return cache.get(key)?.songs ?? [];
    },
    async get(key: string, load: () => Promise<any[]>, force = false): Promise<PlayerTrack[]> {
      if (!key) return [];
      await restore();
      const cached = cache.get(key);
      if (cached && Date.now() - cached.fetchedAt < (force ? forcedFreshMs : freshMs)) return cached.songs;
      if (!force && Date.now() - (failedAt.get(key) || 0) < RETRY_MS) return cached?.songs ?? [];
      const inFlight = pending.get(key);
      if (inFlight) return inFlight;

      const request = limited(load)
        .then((songs) => toLiveTracks(songs, maxSongs), () => [])
        .then((songs) => {
          if (!songs.length) {
            failedAt.set(key, Date.now());
            return cached?.songs ?? [];
          }
          failedAt.delete(key);
          cache.set(key, { fetchedAt: Date.now(), songs });
          save();
          return songs;
        })
        .finally(() => pending.delete(key));
      pending.set(key, request);
      return request;
    },
  };
}

const HOUR = 60 * 60 * 1000;
const searches = createSongCache({
  storageKey: 'aura-live-songs-v1', freshMs: 6 * HOUR, forcedFreshMs: 5 * 60 * 1000, maxEntries: 40, maxSongs: 25,
});
const radios = createSongCache({
  storageKey: 'aura-song-radios-v1', freshMs: 24 * HOUR, forcedFreshMs: 24 * HOUR, maxEntries: 36, maxSongs: 40,
});

const searchSongs: Search = (query) => require('../../../services/api/music').musicService.searchSongs(query);

/** Songs for a search, kept for six hours. */
export function fetchLiveSongs(
  query: string,
  { force = false, search = searchSongs }: { force?: boolean; search?: Search } = {}
): Promise<PlayerTrack[]> {
  return searches.get(query.trim().toLowerCase(), () => search(query), force);
}

const loadRadio: Search = async (videoId) =>
  (await require('../../../services/native-core').AuraYouTube?.getRadioAutomix(videoId)) ?? [];

/** What YouTube Music plays after a song, best first, kept for a day. */
export function fetchSongRadio(videoId: string, { load = loadRadio }: { load?: Search } = {}): Promise<PlayerTrack[]> {
  return radios.get(videoId, () => load(videoId));
}

/** Lets everything that failed be asked for again, now that the internet is back. */
export function forgetFailedSongs(): void {
  searches.forgetFailures();
  radios.forgetFailures();
}

/** The same, but only if it is already on the phone. */
export function peekSongRadio(videoId: string): Promise<PlayerTrack[]> {
  return radios.peek(videoId);
}
