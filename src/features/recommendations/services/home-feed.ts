import { coverKey, primaryArtist, songKey } from '../utils/song-identity';

/**
 * How much AuraMusic must know about someone before a shelf is worth showing.
 * One point is one song played; liked songs count for a quarter, up to 15.
 */
export const SHELF_UNLOCKS: Record<string, number> = {
  daily_mixes: 5,
  song_mixes: 8,
  top_tracks: 12,
  similar_1: 15,
  mood_mixes: 20,
  recently_played: 25,
  favorite_albums: 30,
  because_you_like: 40,
  hits_and_formats: 50,
  forgotten_favorites: 70,
  similar_2: 80,
  hidden_gems: 100,
};

export function listeningSignal(plays: number, likedSongs: number): number {
  return Math.max(0, plays) + Math.min(15, Math.floor(Math.max(0, likedSongs) / 4));
}

export function isShelfUnlocked(shelf: string, signal: number): boolean {
  return signal >= (SHELF_UNLOCKS[shelf] ?? 0);
}

/** Shows `count` of a shelf's cards, moving along on each rotation. */
export function rotateShelf<T>(items: T[], count: number, rotation: number): T[] {
  if (items.length <= count) return items;
  const start = Math.abs(Math.trunc(rotation)) % items.length;
  return [...items.slice(start), ...items.slice(0, start)].slice(0, count);
}

export interface HomeSection {
  id: string;
  type: string;
  /** Name in SHELF_UNLOCKS; the section id when left out. */
  shelf?: string;
  /** `songs` and `mixes` are checked for repeats; other shelves pass through. */
  holds?: 'songs' | 'mixes';
  /** Below this many cards, the shelf is left out. */
  min?: number;
  /** A shelf that is about one artist on purpose. */
  oneArtist?: boolean;
  data?: any;
  [key: string]: unknown;
}

const MAX_MIXES_PER_ARTIST = 2;
const SAME_MIX = 0.6;
const artOf = (item: any): string => item?.image || item?.art || item?.artwork || item?.artworkUrl || '';

export function composeHomeFeed(sections: HomeSection[], signal: number): HomeSection[] {
  const songs = new Set<string>();
  const covers = new Set<string>();
  const mixIds = new Set<string>();
  const mixes: Set<string>[] = [];
  const artistMixes = new Map<string, number>();

  const takeMix = (seed: any, oneArtist = false): any | null => {
    if (!seed?.id || mixIds.has(seed.id)) return null;

    const artist = seed.seedArtists?.length ? primaryArtist(seed.seedArtists[0]) : '';
    const used = artistMixes.get(artist) || 0;
    if (!oneArtist && artist && used >= MAX_MIXES_PER_ARTIST) return null;

    const tracks: any[] = Array.isArray(seed.tracks) ? seed.tracks : [];
    const contents = new Set(tracks.map((track) => songKey(track) || track.id));
    if (contents.size >= 4) {
      const repeated = mixes.some((other) => {
        let shared = 0;
        contents.forEach((key) => { if (other.has(key)) shared += 1; });
        return shared / Math.min(contents.size, other.size) > SAME_MIX;
      });
      if (repeated) return null;
      mixes.push(contents);
    }

    mixIds.add(seed.id);
    if (artist && !oneArtist) artistMixes.set(artist, used + 1);

    let image = artOf(seed);
    if (image && covers.has(coverKey(image))) {
      image = tracks.map(artOf).find((art) => art && !covers.has(coverKey(art))) || image;
    }
    if (image) covers.add(coverKey(image));
    return image === seed.image || !image ? seed : { ...seed, image };
  };

  const takeSong = (track: any): any | null => {
    if (!track?.id) return null;
    if (track.type === 'playlist') return takeMix(track);
    const key = songKey(track) || track.id;
    if (songs.has(key)) return null;
    songs.add(key);
    return track;
  };

  const feed: HomeSection[] = [];
  for (const section of sections) {
    if (!isShelfUnlocked(section.shelf ?? section.id, signal)) continue;
    if (section.type === 'hero') {
      const data = section.heroType === 'mix' ? takeMix(section.data) : takeSong(section.data);
      if (data) feed.push({ ...section, data });
      continue;
    }
    if (!section.holds) {
      feed.push(section);
      continue;
    }
    const data = (section.data || [])
      .map((item: any) => (section.holds === 'mixes' ? takeMix(item, section.oneArtist) : takeSong(item)))
      .filter(Boolean);
    if (data.length >= (section.min ?? 1)) feed.push({ ...section, data });
  }
  return feed;
}
