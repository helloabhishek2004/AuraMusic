import type { PlayerTrack } from '../../player/types/player';
import { primaryArtist } from '../utils/song-identity';
import { fetchLiveSongs, fetchSongRadio, peekSongRadio } from './live-songs.service';
import type { RecommendationSeed } from './recommendation-engine';
import { buildArtistMix, buildDiscovery, buildStyleMix, groupSeeds, pickSeeds, Radios } from './taste-mixes';
import { buildTaste, Taste, TasteInput, TasteSong } from './taste-model';

const DAY_MS = 24 * 60 * 60 * 1000;
const SEEDS = 14;
const MIN_SONGS = 12;

export interface TasteMixSet {
  hero: RecommendationSeed | null;
  dailyMixes: RecommendationSeed[];
  discoverWeekly: RecommendationSeed | null;
  becauseYouLike: RecommendationSeed[];
  /** By primary artist. */
  similar: Map<string, { radio: PlayerTrack[]; vibes: PlayerTrack[] }>;
}

export function localDay(now = Date.now()): number {
  return Math.floor((now - new Date(now).getTimezoneOffset() * 60 * 1000) / DAY_MS);
}
/** Weeks start on Monday; day 0 was a Thursday. */
export const localWeek = (now = Date.now()): number => Math.floor((localDay(now) + 3) / 7);

const listNames = (names: string[]) =>
  names.length > 3 ? `${names.slice(0, 3).join(', ')} and more` : names.join(', ');

function toSeed(id: string, title: string, reason: string, tracks: PlayerTrack[], artists: string[], score: number): RecommendationSeed {
  return {
    type: 'playlist', id, title, reason, score,
    image: tracks.find((track) => track.art)?.art || '',
    seedArtists: artists,
    trackIds: tracks.map((track) => track.id),
    tracks,
    confidence: 95,
    built: true,
  };
}

/** Before there is anything to go on, the artists picked during setup speak for the listener. */
async function seedsFromArtists(names: string[], online: boolean): Promise<TasteSong[]> {
  if (!online) return [];
  const found = await Promise.all(names.slice(0, 5).map(async (name): Promise<TasteSong | null> => {
    const artist = primaryArtist(name);
    const track = (await fetchLiveSongs(`${name} songs`)).find((song) => primaryArtist(song.artist) === artist);
    return track ? { key: `chosen|${artist}`, track, score: 1, lastPlayedAt: 0 } : null;
  }));
  return found.filter((seed): seed is TasteSong => !!seed);
}

export async function buildTasteMixSet({
  taste: input, chosenArtists, online, rotation = 0, previousDiscovery = null, now = Date.now(),
}: {
  taste: TasteInput;
  chosenArtists: string[];
  /** Without it, only radios already on the phone are used. */
  online: boolean;
  rotation?: number;
  previousDiscovery?: RecommendationSeed | null;
  now?: number;
}): Promise<TasteMixSet | null> {
  const taste: Taste = buildTaste({ ...input, chosenArtists, now });
  const day = localDay(now) + rotation * 101;
  const week = localWeek(now);

  const seeds = pickSeeds(taste, SEEDS, day);
  if (seeds.length < 4) {
    const known = new Set(seeds.map((seed) => primaryArtist(seed.track.artist)));
    seeds.push(...await seedsFromArtists(chosenArtists.filter((name) => !known.has(primaryArtist(name))), online));
  }

  const radios: Radios = new Map();
  await Promise.all(seeds.map(async (seed) => {
    const id = seed.track.id;
    const songs = await (online ? fetchSongRadio(id) : peekSongRadio(id));
    if (songs.length) radios.set(id, songs);
  }));
  const ready = seeds.filter((seed) => radios.has(seed.track.id));
  if (!ready.length) return null;

  const all = { seeds: ready, weight: 0 };
  const supermix = buildStyleMix(all, radios, taste, day, 40);
  const taken = new Set<string>();
  const dailyMixes = groupSeeds(ready, radios, 5)
    .map((group) => buildStyleMix(group, radios, taste, day, 30, taken))
    .filter((mix) => mix.tracks.length >= MIN_SONGS)
    .map((mix, index) => toSeed(`daily-mix-${index + 1}`, `Daily Mix ${index + 1}`, listNames(mix.artists), mix.tracks, mix.artists, 10 - index));

  // One list a week, so there is time to listen to it.
  let discoverWeekly = previousDiscovery?.week === week && (previousDiscovery.tracks?.length ?? 0) >= MIN_SONGS ? previousDiscovery : null;
  if (!discoverWeekly) {
    const discovery = buildDiscovery(ready, radios, taste, week);
    if (discovery.tracks.length >= MIN_SONGS) {
      discoverWeekly = {
        ...toSeed('mix-discover-weekly', 'Discover Weekly', `New to you: ${listNames(discovery.artists)}`, discovery.tracks, discovery.artists, 9),
        week,
      };
    }
  }

  const similar: TasteMixSet['similar'] = new Map();
  const becauseYouLike: RecommendationSeed[] = [];
  const seedArtists = [...new Set(ready.map((seed) => primaryArtist(seed.track.artist)))]
    .sort((a, b) => (taste.artists.get(b) || 0) - (taste.artists.get(a) || 0));
  for (const artist of seedArtists) {
    const vibes = buildArtistMix(artist, ready, radios, taste, day, { includeArtist: false });
    similar.set(artist, { radio: buildArtistMix(artist, ready, radios, taste, day).tracks, vibes: vibes.tracks });
    const name = taste.names.get(artist) || artist;
    if (vibes.tracks.length >= MIN_SONGS && becauseYouLike.length < 6) {
      becauseYouLike.push(toSeed(`byl-${artist.replace(/\s+/g, '-')}`, `Because You Like ${name}`,
        listNames(vibes.artists), vibes.tracks, [name], 8));
    }
  }

  return {
    hero: supermix.tracks.length >= MIN_SONGS
      ? toSeed('mix-supermix', 'Your Supermix', `${listNames(supermix.artists)}, with new songs that fit.`, supermix.tracks, supermix.artists, 11)
      : null,
    dailyMixes,
    discoverWeekly,
    becauseYouLike,
    similar,
  };
}
