import { OnboardingArtist } from '../types/taste-profile';
import { MUSIC_LANGUAGES, MUSIC_GENRES, getCuratedArtistSuggestions } from '../../../data/music-taxonomy';
import { splitArtistNames } from '../../analytics/store/analytics.store';
import { fetchLiveSongs } from '../../recommendations/services/live-songs.service';
import { primaryArtist } from '../../recommendations/utils/song-identity';

const COUNT = 18;
const LOOKUPS = 4;
const SONGS_TIMEOUT_MS = 9000;
// Labels and channels that YouTube credits as if they were artists.
const NOT_ARTISTS = /\b(unknown artist|various artists|t-series|records|music (company|south|india)|zee music|sony music|saregama|tips official|entertainment|films?|studios?|lyrics|jukebox|playlist|vevo|channel|official)\b/i;

const cache = new Map<string, OnboardingArtist[]>();

type Lookup = (name: string) => Promise<{ id: string; title: string; art?: string } | null>;
type Songs = (query: string) => Promise<{ artist: string }[]>;

const lookupArtist: Lookup = (name) =>
  require('../../../services/api/music').musicService.lookupArtistByName(name);

function queriesFor(languages: string[], genres: string[]): string[] {
  const queries = [
    ...languages.slice(0, 3).map((id) => MUSIC_LANGUAGES.find((item) => item.id === id.toLowerCase())?.searchTag),
    ...genres.slice(0, 3).map((id) => MUSIC_GENRES.find((item) => item.id === id.toLowerCase())?.searchQuery),
  ].filter((query): query is string => !!query);
  return queries.length ? Array.from(new Set(queries)) : ['Global Top Hits'];
}

/** Takes turns between the searches, so one language cannot fill the page. */
export function artistsFromSongs(results: { artist: string }[][], count: number): string[] {
  const lists = results.map((songs) => {
    const names = new Map<string, { name: string; songs: number }>();
    for (const song of songs) {
      for (const name of splitArtistNames(song.artist || '')) {
        const key = primaryArtist(name);
        if (key.length < 2 || NOT_ARTISTS.test(name)) continue;
        const entry = names.get(key) ?? { name, songs: 0 };
        entry.songs += 1;
        names.set(key, entry);
      }
    }
    return [...names.entries()].sort((a, b) => b[1].songs - a[1].songs);
  });
  const picked = new Map<string, string>();
  for (let index = 0; picked.size < count && lists.some((list) => index < list.length); index++) {
    for (const list of lists) {
      const entry = list[index];
      if (entry && picked.size < count && !picked.has(entry[0])) picked.set(entry[0], entry[1].name);
    }
  }
  return [...picked.values()];
}

/**
 * Suggests artists behind the songs that are popular right now in the chosen
 * languages and genres. `onUpdate` receives names first, then their photos.
 * The built-in list only fills gaps and covers for a missing connection.
 */
export async function discoverArtists(
  languages: string[],
  genres: string[],
  onUpdate: (artists: OnboardingArtist[]) => void = () => undefined,
  { lookup = lookupArtist, songs = fetchLiveSongs }: { lookup?: Lookup; songs?: Songs } = {}
): Promise<{ artists: OnboardingArtist[]; live: boolean }> {
  const key = `${[...languages].sort()}|${[...genres].sort()}`;
  const cached = cache.get(key);
  if (cached) {
    onUpdate(cached);
    return { artists: cached, live: true };
  }

  const builtIn = getCuratedArtistSuggestions(languages, genres);
  const timeout = new Promise<never[]>((resolve) => setTimeout(() => resolve([]), SONGS_TIMEOUT_MS));
  const results = await Promise.all(
    queriesFor(languages, genres).map((query) => Promise.race([songs(query).catch(() => []), timeout]))
  );
  const names = artistsFromSongs(results, COUNT);
  if (names.length < 3) {
    onUpdate(builtIn);
    return { artists: builtIn, live: false };
  }

  const known = new Map(builtIn.map((artist) => [primaryArtist(artist.name), artist]));
  const artists: OnboardingArtist[] = names.map((name) => {
    const match = known.get(primaryArtist(name));
    return {
      id: match?.id || `dynamic_${primaryArtist(name)}`,
      name: match?.name || name,
      source: 'dynamic',
    };
  });
  for (const artist of builtIn) {
    if (artists.length >= COUNT) break;
    if (!artists.some((item) => primaryArtist(item.name) === primaryArtist(artist.name))) artists.push({ ...artist });
  }
  onUpdate([...artists]);

  let next = 0;
  let found = 0;
  const worker = async () => {
    while (next < artists.length) {
      const index = next++;
      const artist = artists[index];
      const match = await lookup(artist.name).catch(() => null);
      const same = match && primaryArtist(match.title) === primaryArtist(artist.name);
      if (same && match.art) found += 1;
      artists[index] = {
        ...artist,
        id: (same && match.id) || artist.id,
        artworkUrl: (same && match.art) || known.get(primaryArtist(artist.name))?.artworkUrl || artist.artworkUrl,
      };
      onUpdate([...artists]);
    }
  };
  await Promise.all(Array.from({ length: LOOKUPS }, worker));
  if (found >= artists.length / 2) cache.set(key, artists);
  return { artists, live: true };
}
