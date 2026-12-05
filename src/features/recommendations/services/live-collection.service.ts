import AsyncStorage from '@react-native-async-storage/async-storage';
import { isMusicOnlyCandidate } from '../utils/music-only-filter';

const CACHE_TTL_MS = 6 * 60 * 60 * 1000;

export function filterCollectionTracks<T extends { id: string; title: string }>(tracks: T[] = []): T[] {
  if (!Array.isArray(tracks)) return [];
  const seen = new Set<string>();
  return tracks.filter((track) => {
    if (typeof track?.id !== 'string' || !track.id.trim() ||
        typeof track.title !== 'string' || !track.title.trim() ||
        !isMusicOnlyCandidate(track) || seen.has(track.id)) return false;
    seen.add(track.id);
    return true;
  });
}

type Collection<T> = { tracks?: T[] };

export async function refreshLiveCollection<T extends { id: string; title: string }, C extends Collection<T>>({
  key, load, seed, online, force, publish, isCurrent = () => true,
}: {
  key: string;
  load: () => Promise<C | null>;
  seed?: C | null;
  online: boolean;
  force: boolean;
  publish: (collection: C) => void;
  isCurrent?: () => boolean;
}): Promise<C | null> {
  const normalize = (collection?: C | null): C | null => {
    if (!collection) return null;
    const tracks = filterCollectionTracks(collection.tracks);
    return tracks.length ? { ...collection, tracks } : null;
  };
  let cached: C | null = null;
  let fetchedAt = 0;
  try {
    const raw = await AsyncStorage.getItem(key);
    if (raw) {
      const parsed = JSON.parse(raw);
      cached = normalize(parsed.collection ?? parsed);
      fetchedAt = Number(parsed.fetchedAt) || 0;
    }
  } catch {
    // A malformed cache entry has no bearing on live results.
  }
  const fallback = cached ?? normalize(seed);
  if (!isCurrent()) return null;
  if (fallback) publish(fallback);
  if (!online || (!force && cached && Date.now() - fetchedAt < CACHE_TTL_MS)) return fallback;

  const fresh = normalize(await load().catch(() => null));
  if (!fresh || !isCurrent()) return fallback;
  publish(fresh);
  await AsyncStorage.setItem(key, JSON.stringify({ fetchedAt: Date.now(), collection: fresh })).catch(() => {});
  return fresh;
}
