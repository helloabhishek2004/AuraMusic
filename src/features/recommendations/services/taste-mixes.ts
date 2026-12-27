import type { PlayerTrack } from '../../player/types/player';
import { primaryArtist, songKey } from '../utils/song-identity';
import { Taste, TasteSong, tiredness } from './taste-model';

/** Songs YouTube Music plays after a song, best first, by that song's id. */
export type Radios = Map<string, PlayerTrack[]>;

export interface TasteMix {
  tracks: PlayerTrack[];
  /** Artists the mix is about, written as listeners know them. */
  artists: string[];
}

export interface SeedGroup {
  seeds: TasteSong[];
  weight: number;
}

const isStreamable = (id: string) => /^[\w-]{11}$/.test(id);
const SAME_STYLE = 0.2;

/** A number from 0 to 1 that stays the same for one song on one day. */
export function dailyChance(key: string, day: number): number {
  let hash = 2166136261 ^ Math.trunc(day);
  for (let i = 0; i < key.length; i++) hash = Math.imul(hash ^ key.charCodeAt(i), 16777619);
  hash = Math.imul(hash ^ (hash >>> 15), 2246822507);
  return ((hash ^ (hash >>> 13)) >>> 0) / 4294967296;
}

/** The songs that stand for this listener: steady favourites, then others that change daily. */
export function pickSeeds(taste: Taste, count: number, day: number): TasteSong[] {
  const ranked = [...taste.songs.values()]
    .filter((song) => song.score > 0 && isStreamable(song.track.id) &&
      !taste.dislikedSongs.has(song.key) && !taste.dislikedArtists.has(primaryArtist(song.track.artist)))
    .sort((a, b) => b.score - a.score);

  const perArtist = new Map<string, number>();
  const spread = ranked.filter((song) => {
    const artist = primaryArtist(song.track.artist);
    const used = perArtist.get(artist) || 0;
    perArtist.set(artist, used + 1);
    return used < 2;
  });
  const steady = Math.ceil(count * 0.6);
  const rest = spread.slice(steady, steady + count * 3)
    .sort((a, b) => dailyChance(b.key, day) - dailyChance(a.key, day));
  return [...spread.slice(0, steady), ...rest].slice(0, count);
}

function styleOf(seed: TasteSong, radio: PlayerTrack[]): Map<string, number> {
  const style = new Map<string, number>();
  const add = (artist: string, weight: number) => {
    if (artist) style.set(artist, (style.get(artist) || 0) + weight);
  };
  add(primaryArtist(seed.track.artist), 2);
  radio.forEach((track, index) => add(primaryArtist(track.artist), 1 / Math.sqrt(1 + index / 6)));
  return style;
}

function alike(a: Map<string, number>, b: Map<string, number>): number {
  let shared = 0;
  let sizeA = 0;
  let sizeB = 0;
  a.forEach((value, artist) => { sizeA += value * value; shared += value * (b.get(artist) || 0); });
  b.forEach((value) => { sizeB += value * value; });
  return sizeA && sizeB ? shared / Math.sqrt(sizeA * sizeB) : 0;
}

/** Sorts seeds into styles by how much their radios agree. */
export function groupSeeds(seeds: TasteSong[], radios: Radios, most: number): SeedGroup[] {
  const styles = new Map(seeds.map((seed) => [seed.key, styleOf(seed, radios.get(seed.track.id) || [])]));
  const likeness = (a: TasteSong[], b: TasteSong[]) => {
    let total = 0;
    for (const one of a) for (const two of b) {
      total += primaryArtist(one.track.artist) === primaryArtist(two.track.artist)
        ? 1 : alike(styles.get(one.key)!, styles.get(two.key)!);
    }
    return total / (a.length * b.length);
  };

  const groups = seeds.map((seed) => [seed]);
  while (groups.length > 1) {
    let best = { value: -1, a: 0, b: 0 };
    for (let a = 0; a < groups.length; a++) for (let b = a + 1; b < groups.length; b++) {
      const value = likeness(groups[a], groups[b]);
      if (value > best.value) best = { value, a, b };
    }
    if (best.value < SAME_STYLE) break;
    groups[best.a].push(...groups[best.b]);
    groups.splice(best.b, 1);
  }
  return groups
    .map((group) => ({ seeds: group, weight: group.reduce((sum, seed) => sum + seed.score, 0) }))
    .sort((a, b) => b.weight - a.weight)
    .slice(0, most);
}

interface Candidate {
  key: string;
  track: PlayerTrack;
  score: number;
  artist: string;
}

/** Songs that several radios agree on rise to the top, then the listener's own taste decides. */
export function rankCandidates(seeds: TasteSong[], radios: Radios, taste: Taste): Candidate[] {
  const votes = new Map<string, { track: PlayerTrack; votes: number }>();
  for (const seed of seeds) {
    const weight = Math.sqrt(Math.max(0.1, seed.score));
    (radios.get(seed.track.id) || []).forEach((track, rank) => {
      const key = songKey(track);
      if (!key || !track.id) return;
      const entry = votes.get(key) || { track, votes: 0 };
      entry.votes += weight / (12 + rank);
      // The album version has the right cover and no video intro.
      if (track.musicVideoType === 'MUSIC_VIDEO_TYPE_ATV') entry.track = track;
      votes.set(key, entry);
    });
  }
  const top = Math.max(0, ...[...votes.values()].map((entry) => entry.votes)) || 1;
  const candidates: Candidate[] = [];
  votes.forEach(({ track, votes: value }, key) => {
    const artist = primaryArtist(track.artist);
    if (taste.dislikedSongs.has(key) || taste.dislikedArtists.has(artist)) return;
    const upload = track.musicVideoType === 'MUSIC_VIDEO_TYPE_UGC' ? 0.3 : 0;
    const score = value / top + 0.3 * (taste.artists.get(artist) || 0) - 0.5 * tiredness(taste, key) - upload;
    candidates.push({ key, track, score, artist });
  });
  return candidates.sort((a, b) => b.score - a.score);
}

/** Takes the best songs without letting one artist or album take over. */
function choose(items: Candidate[], count: number, perArtist: number, taken: Set<string>, artists = new Map<string, number>()): Candidate[] {
  const albums = new Map<string, number>();
  const chosen: Candidate[] = [];
  for (const item of items) {
    if (chosen.length >= count) break;
    const used = artists.get(item.artist) || 0;
    const album = item.track.album ? `${item.track.album}|${item.artist}` : '';
    if (taken.has(item.key) || used >= perArtist || (album && (albums.get(album) || 0) >= 2)) continue;
    taken.add(item.key);
    artists.set(item.artist, used + 1);
    if (album) albums.set(album, (albums.get(album) || 0) + 1);
    chosen.push(item);
  }
  return chosen;
}

/** Keeps songs by one artist apart where it can. */
export function spaceArtists(tracks: PlayerTrack[], gap = 3): PlayerTrack[] {
  const left = [...tracks];
  const result: PlayerTrack[] = [];
  while (left.length) {
    const nearby = new Set(result.slice(-gap).map((track) => primaryArtist(track.artist)));
    const index = left.findIndex((track) => !nearby.has(primaryArtist(track.artist)));
    result.push(left.splice(Math.max(0, index), 1)[0]);
  }
  return result;
}

/** Two songs they know, then one they don't. */
function blend(known: Candidate[], fresh: Candidate[], count: number, knownInARow: number): PlayerTrack[] {
  const a = known.map((item) => item.track);
  const b = fresh.map((item) => item.track);
  const result: PlayerTrack[] = [];
  while (result.length < count && (a.length || b.length)) {
    result.push(...a.splice(0, knownInARow), ...b.splice(0, 1));
  }
  return result.slice(0, count);
}

const namesOf = (tracks: PlayerTrack[], taste: Taste, first: string[]): string[] => {
  const counts = new Map<string, number>();
  tracks.forEach((track) => {
    const artist = primaryArtist(track.artist);
    counts.set(artist, (counts.get(artist) || 0) + 1);
  });
  const order = [...counts].sort((a, b) => b[1] - a[1]).map(([artist]) => artist);
  const written = (artist: string) => taste.names.get(artist) ||
    tracks.find((track) => primaryArtist(track.artist) === artist)?.artist.split(/,|&/)[0].trim() || '';
  return [...new Set([...first.filter((artist) => counts.has(artist)), ...order])].map(written).filter(Boolean).slice(0, 5);
};

/** One style the listener plays: mostly songs they know, with new ones that fit between them. */
export function buildStyleMix(group: SeedGroup, radios: Radios, taste: Taste, day: number, count = 30, taken = new Set<string>()): TasteMix {
  const candidates = rankCandidates(group.seeds, radios, taste);
  const seedArtists = new Set(group.seeds.map((seed) => primaryArtist(seed.track.artist)));
  const inStyle = new Set(candidates.map((item) => item.key));
  const styleArtists = new Set([...seedArtists, ...candidates.slice(0, 40).map((item) => item.artist)]);

  const known = [...taste.songs.values()]
    .filter((song) => song.score > 0 && !taste.dislikedSongs.has(song.key) && !taste.dislikedArtists.has(primaryArtist(song.track.artist)) &&
      (inStyle.has(song.key) || styleArtists.has(primaryArtist(song.track.artist))))
    .map((song): Candidate => ({
      key: song.key,
      track: song.track,
      artist: primaryArtist(song.track.artist),
      score: Math.sqrt(song.score) * (0.6 + 0.8 * dailyChance(song.key, day)) - 0.6 * tiredness(taste, song.key),
    }))
    .sort((a, b) => b.score - a.score);
  const fresh = candidates.filter((item) => !taste.songs.has(item.key));

  const perArtist = new Map<string, number>();
  const chosenKnown = choose(known, Math.round(count * 0.6), 4, taken, perArtist);
  const chosenFresh = choose(fresh, count - chosenKnown.length, 4, taken, perArtist);
  const tracks = spaceArtists(blend(chosenKnown, chosenFresh, count, 2));
  return { tracks, artists: namesOf(tracks, taste, [...seedArtists]) };
}

/** Songs the listener has never played, from every style they like. */
export function buildDiscovery(seeds: TasteSong[], radios: Radios, taste: Taste, week: number, count = 30, taken = new Set<string>()): TasteMix {
  const fresh = rankCandidates(seeds, radios, taste)
    .filter((item) => !taste.songs.has(item.key))
    .map((item) => ({
      ...item,
      // Undo the favourite-artist bonus: here a new name is worth more than a familiar one.
      score: item.score + (taste.artists.has(item.artist) ? -0.45 * (taste.artists.get(item.artist) || 0) : 0.15) +
        0.2 * dailyChance(item.key, week),
    }))
    .sort((a, b) => b.score - a.score);
  const tracks = spaceArtists(choose(fresh, count, 2, taken).map((item) => item.track));
  return { tracks, artists: namesOf(tracks, taste, []) };
}

/** Music for fans of one artist. Without the artist, it is all new names. */
export function buildArtistMix(artist: string, seeds: TasteSong[], radios: Radios, taste: Taste, day: number,
  { includeArtist = true, count = 25 }: { includeArtist?: boolean; count?: number } = {}): TasteMix {
  const key = primaryArtist(artist);
  const own = seeds.filter((seed) => primaryArtist(seed.track.artist) === key);
  if (!own.length) return { tracks: [], artists: [] };
  const items = rankCandidates(own, radios, taste)
    .filter((item) => includeArtist || (item.artist !== key && !taste.songs.has(item.key)))
    .map((item) => ({ ...item, score: item.score + 0.15 * dailyChance(item.key, day) }))
    .sort((a, b) => b.score - a.score);
  const tracks = spaceArtists(choose(items, count, includeArtist ? 5 : 3, new Set()).map((item) => item.track), 2);
  return { tracks, artists: namesOf(tracks, taste, includeArtist ? [key] : []) };
}

/** Merges radios into one order; the first counts most, later ones only nudge it. */
export function mergeRadios(radios: PlayerTrack[][], weights: number[]): PlayerTrack[] {
  const votes = new Map<string, { track: PlayerTrack; votes: number }>();
  radios.forEach((radio, index) => radio.forEach((track, rank) => {
    const key = songKey(track) || track.id;
    const entry = votes.get(key) || { track, votes: 0 };
    entry.votes += (weights[index] ?? 0) / (12 + rank);
    votes.set(key, entry);
  }));
  return [...votes.values()].sort((a, b) => b.votes - a.votes).map((entry) => entry.track);
}
