import { extractRawArtworkUrl, getArtworkUrl, ArtworkSize } from '../../player/utils/track-identity';

const NON_MUSIC_KEYWORD_REGEX =
  /\b(podcast|podcasts|full\s+episode|podcast\s+episode|audiobook|audio\s+book|radio\s+show|talk\s+show|ep\.?\s*#?\d+|episode\s+\d+)\b/i;

const EXTERNAL_LINK_REGEX =
  /(https?:\/\/|www\.|youtu\.be\/|youtube\.com\/|open\.spotify\.com\/|spotify:)/i;

const MAX_RECOMMENDATION_TRACK_SEC = 25 * 60; // Reject long >25m podcast/stream dumps from automated mixes

const STATIC_DEFAULT_ARTWORK_URLS = new Set<string>([
  'https://i.ytimg.com/vi/jfKfPfyJRdk/hqdefault.jpg',
  'https://i.ytimg.com/vi/kJQP7kiw5Fk/hqdefault.jpg',
  'https://i.ytimg.com/vi/4xDzrJKXOOY/hqdefault.jpg',
  'https://i.ytimg.com/vi/5qap5aO4i9A/hqdefault.jpg',
  'https://i.ytimg.com/vi/kOCkne-Bku4/hqdefault.jpg',
  'https://i.ytimg.com/vi/fB8TyLTD7EE/hqdefault.jpg',
  'https://i.ytimg.com/vi/JGwWNGJdvx8/hqdefault.jpg',
  'https://i.ytimg.com/vi/21X5lGlDOfg/hqdefault.jpg',
  'https://i.ytimg.com/vi/YVkUvmDQ3HY/hqdefault.jpg',
]);

export function isStaticDefaultArtwork(url?: string | null): boolean {
  if (!url || typeof url !== 'string') return true;
  const trimmed = url.trim();
  if (!trimmed || trimmed === 'null' || trimmed === 'undefined') return true;
  if (trimmed.startsWith('aura://') || trimmed.includes('placeholder')) return true;
  return STATIC_DEFAULT_ARTWORK_URLS.has(trimmed);
}

/**
 * Parses duration in seconds from number or "MM:SS" / "HH:MM:SS" string.
 */
function resolveDurationSec(rawDuration: unknown, rawDurationMs?: unknown): number {
  if (typeof rawDurationMs === 'number' && Number.isFinite(rawDurationMs) && rawDurationMs > 0) {
    return rawDurationMs / 1000;
  }
  if (typeof rawDuration === 'number' && Number.isFinite(rawDuration)) {
    return rawDuration > 36000 ? rawDuration / 1000 : rawDuration;
  }
  if (typeof rawDuration === 'string' && rawDuration.includes(':')) {
    const parts = rawDuration.split(':').map((p) => Number(p.trim()));
    if (!parts.some(Number.isNaN)) {
      if (parts.length === 2) return parts[0] * 60 + parts[1];
      if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
    }
  }
  return 0;
}

/**
 * Returns true only when a track/entity represents music (excluding podcasts,
 * episodes, audiobooks, and external links).
 */
export function isMusicOnlyCandidate(item: any): boolean {
  if (!item || typeof item !== 'object') return false;

  const videoType = String(item.musicVideoType || '').toUpperCase();
  if (videoType.includes('PODCAST') || videoType.includes('EPISODE') || videoType.includes('AUDIOBOOK')) {
    return false;
  }

  const rawType = String(item.type || '').toLowerCase();
  if (rawType === 'podcast' || rawType === 'episode' || rawType === 'audiobook' || rawType === 'show' || rawType === 'link') {
    return false;
  }

  const title = String(item.title || '');
  const artist = String(item.artist || item.artistName || '');
  const album = String(item.album || '');
  const subtitle = String(item.subtitle || '');

  if (EXTERNAL_LINK_REGEX.test(title) || EXTERNAL_LINK_REGEX.test(subtitle)) {
    return false;
  }

  const combinedMeta = `${title} ${artist} ${album} ${subtitle}`.trim();
  if (NON_MUSIC_KEYWORD_REGEX.test(combinedMeta)) {
    return false;
  }

  const durSec = resolveDurationSec(item.duration ?? item.durationSec, item.durationMs);
  if (durSec > MAX_RECOMMENDATION_TRACK_SEC && !item.isLocal) {
    return false;
  }

  return true;
}

/**
 * Picks a fresh, real artwork URL from a seed's tracks or candidate URLs,
 * rotating across tracks based on `rotationSeed` and avoiding `previousImage`
 * whenever an alternative valid artwork exists.
 */
export function pickDynamicSeedArtwork(options: {
  tracks?: any[];
  fallbackUrls?: Array<string | undefined | null>;
  rotationSeed?: number;
  previousImage?: string | null;
  size?: ArtworkSize;
}): string {
  const {
    tracks = [],
    fallbackUrls = [],
    rotationSeed = 0,
    previousImage = null,
    size = 'album',
  } = options;

  const candidates: string[] = [];
  const seen = new Set<string>();

  for (const t of tracks) {
    if (!isMusicOnlyCandidate(t)) continue;
    const raw = extractRawArtworkUrl(t);
    if (!raw || isStaticDefaultArtwork(raw)) continue;
    const sized = getArtworkUrl(raw, size);
    if (sized && !seen.has(sized)) {
      seen.add(sized);
      candidates.push(sized);
    }
  }

  for (const fallback of fallbackUrls) {
    if (!fallback || isStaticDefaultArtwork(fallback)) continue;
    const sized = getArtworkUrl(fallback, size);
    if (sized && !seen.has(sized)) {
      seen.add(sized);
      candidates.push(sized);
    }
  }

  if (candidates.length === 0) {
    return '';
  }

  const prevNormalized = previousImage ? getArtworkUrl(previousImage, size) : '';
  const startIdx = Math.abs(Math.trunc(rotationSeed)) % candidates.length;

  for (let offset = 0; offset < candidates.length; offset++) {
    const picked = candidates[(startIdx + offset) % candidates.length];
    if (!prevNormalized || candidates.length === 1 || picked !== prevNormalized) {
      return picked;
    }
  }

  return candidates[startIdx];
}
