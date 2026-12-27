import { HistoryEntry, AffinityMetric, splitArtistNames } from '../../analytics/store/analytics.store';
import { PlayerTrack } from '../../player/types/player';
import { catalogTracks } from '../../../data/music-catalog';
import { MUSIC_LANGUAGES } from '../../../data/music-taxonomy';
import { RecommendationSeed, TasteCluster } from './recommendation-engine';
import { resolveArtwork } from '../../player/utils/artwork-resolver';
import { isMusicOnlyCandidate, pickDynamicSeedArtwork } from '../utils/music-only-filter';

export interface HomeSeedWithMeta extends RecommendationSeed {
  badge?: string;
  /** Filled from a live search; the tracks here only stand in while offline. */
  live?: boolean;
}

export interface SimilarArtistGroup {
  id: string;
  artistName: string;
  title: string;
  subtitle: string;
  items: HomeSeedWithMeta[];
}

export interface DynamicHomeCategoriesInput {
  history: HistoryEntry[];
  trackAffinities: Record<string, AffinityMetric>;
  boostedArtistAffinities: Record<string, AffinityMetric>;
  artistCache: Record<string, { id: string; image: string }>;
  likedTracks: PlayerTrack[];
  libraryPool: PlayerTrack[];
  preferredLanguages: string[];
  preferredGenres: string[];
  onboardingArtists: Array<{ id?: string; name: string; image?: string }>;
  clusters: TasteCluster[];
  rotationOffset?: number;
  daySeed?: number;
  previousCovers?: Record<string, string>;
}

export interface DynamicHomeCategoriesResult {
  songMixes: HomeSeedWithMeta[];
  moodAndVibeMixes: HomeSeedWithMeta[];
  newReleases: HomeSeedWithMeta[];
  hitsAndFormats: HomeSeedWithMeta[];
  similarArtistGroups: SimilarArtistGroup[];
}

const INDIAN_LANGUAGE_IDS = new Set([
  'hi', 'hindi', 'pa', 'punjabi', 'ta', 'tamil', 'te', 'telugu',
  'ml', 'malayalam', 'kn', 'kannada', 'bn', 'bengali', 'mr', 'marathi',
]);

function extractCandidateArtists(input: DynamicHomeCategoriesInput): string[] {
  const seen = new Set<string>();
  const ordered: string[] = [];
  const push = (raw?: string | null) => {
    const clean = (raw || '').trim();
    if (!clean) return;
    const norm = clean.toLowerCase();
    if (norm === 'unknown artist' || norm === 'auramusic' || norm === 'various artists') return;
    if (!seen.has(norm)) {
      seen.add(norm);
      ordered.push(clean);
    }
  };

  Object.entries(input.boostedArtistAffinities || {})
    .sort((a, b) => (b[1]?.score || 0) - (a[1]?.score || 0))
    .forEach(([name]) => push(name));

  (input.clusters || []).forEach((c) => (c.artists || []).forEach(push));
  (input.onboardingArtists || []).forEach((a) => push(a?.name));

  for (const h of input.history || []) {
    if (!isMusicOnlyCandidate(h)) continue;
    splitArtistNames(h.artist).forEach(push);
    if (ordered.length >= 12) break;
  }

  for (const t of [...(input.likedTracks || []), ...(input.libraryPool || [])]) {
    if (!isMusicOnlyCandidate(t)) continue;
    splitArtistNames(t.artist).forEach(push);
    if (ordered.length >= 16) break;
  }

  return ordered;
}

function isIndianTasteProfile(input: DynamicHomeCategoriesInput, artists: string[]): boolean {
  const langs = (input.preferredLanguages || []).map((l) => l.toLowerCase().trim());
  if (langs.some((l) => INDIAN_LANGUAGE_IDS.has(l))) return true;

  const indianHints = ['arijit', 'pritam', 'shreya', 'rahman', 'diljit', 'anirudh', 'sidhu', 'jubin', 'atif', 'badshah', 'neha', 'arman', 'sunidhi', 'sonu'];
  return artists.some((a) => {
    const low = a.toLowerCase();
    return indianHints.some((hint) => low.includes(hint));
  });
}

function collectUnifiedMusicPool(input: DynamicHomeCategoriesInput): PlayerTrack[] {
  const seen = new Set<string>();
  const pool: PlayerTrack[] = [];

  const pushTrack = (t: any) => {
    if (!t?.id || seen.has(t.id)) return;
    if (!isMusicOnlyCandidate(t)) return;
    seen.add(t.id);
    pool.push({
      id: t.id,
      title: t.title || 'Unknown Title',
      artist: t.artist || 'Unknown Artist',
      art: t.art || t.artwork || t.trackSnapshot?.art || '',
      duration: t.duration || (t.durationMs ? Math.round(t.durationMs / 1000) : 240),
      url: t.url || t.trackSnapshot?.url || '',
      album: t.album || t.trackSnapshot?.album,
      albumId: t.albumId,
      artistId: t.artistId,
      source: t.source || 'ytmusic',
      isLocal: Boolean(t.isLocal),
    });
  };

  (input.likedTracks || []).forEach(pushTrack);
  (input.libraryPool || []).forEach(pushTrack);
  (input.history || []).forEach((h) => pushTrack(h.trackSnapshot ? { ...h.trackSnapshot, id: h.id } : h));
  (catalogTracks || []).forEach(pushTrack);

  return pool;
}

function buildSeedCard(params: {
  id: string;
  title: string;
  reason: string;
  query: string;
  badge: string;
  live?: boolean;
  tracks: PlayerTrack[];
  seedArtists?: string[];
  fallbackUrls?: Array<string | undefined | null>;
  rotationSeed: number;
  previousCovers?: Record<string, string>;
}): HomeSeedWithMeta {
  const validTracks = (params.tracks || []).filter(isMusicOnlyCandidate);
  const pickedArt =
    pickDynamicSeedArtwork({
      tracks: validTracks,
      fallbackUrls: params.fallbackUrls,
      rotationSeed: params.rotationSeed,
      previousImage: params.previousCovers?.[params.id],
      size: 'card',
    }) || resolveArtwork({ type: 'playlist', id: params.id, title: params.title, tracks: validTracks }, 'card');

  return {
    type: 'playlist',
    id: params.id,
    title: params.title,
    reason: params.reason,
    query: params.query,
    badge: params.badge,
    live: params.live,
    image: pickedArt,
    score: 90,
    confidence: 94,
    seedArtists: params.seedArtists || [],
    trackIds: validTracks.map((t) => t.id),
    tracks: validTracks.slice(0, 25),
  };
}

function filterPoolByArtists(pool: PlayerTrack[], artists: string[], limit: number = 20): PlayerTrack[] {
  if (artists.length === 0) return pool.slice(0, limit);
  const targets = new Set(artists.map((a) => a.toLowerCase().trim()));
  const matched = pool.filter((t) =>
    splitArtistNames(t.artist).some((n) => targets.has(n.toLowerCase().trim()))
  );
  return matched.length >= 6 ? matched.slice(0, limit) : [...matched, ...pool.filter((t) => !matched.includes(t))].slice(0, limit);
}

/**
 * Generates dynamic, music-only Home shelves customized by the user's listening
 * history, affinity artists (#1, #2, etc.), declared languages, durations, and moods.
 */
export function buildDynamicHomeCategories(
  input: DynamicHomeCategoriesInput
): DynamicHomeCategoriesResult {
  const artists = extractCandidateArtists(input);
  const pool = collectUnifiedMusicPool(input);
  const offset = input.rotationOffset || 0;
  const daySeed = input.daySeed || 1;
  const indianPreference = isIndianTasteProfile(input, artists);
  const year = new Date().getFullYear();

  const primaryArtist = artists[0] || 'Your Favorites';
  const secondaryArtist = artists[1] || '';
  const thirdArtist = artists[2] || '';

  const primaryLangMeta = (input.preferredLanguages || [])
    .map((id) => MUSIC_LANGUAGES.find((l) => l.id.toLowerCase() === id.toLowerCase()))
    .find(Boolean);
  const langLabel = primaryLangMeta?.name || (indianPreference ? 'Hindi & Indian' : 'Global');

  // 1. SONG MIXES (user artist/taste blends)
  const songMixes: HomeSeedWithMeta[] = [
    buildSeedCard({
      id: 'song-mix-supermix',
      title: 'My Supermix',
      badge: 'MIX',
      reason: `Everything you play on repeat — ${artists.slice(0, 3).join(', ') || 'your library'} & fresh gems.`,
      query: artists.length > 0 ? `${artists.slice(0, 2).join(' ')} mix songs` : `${langLabel} top songs mix`,
      tracks: filterPoolByArtists(pool, artists.slice(0, 3), 24),
      seedArtists: artists.slice(0, 3),
      fallbackUrls: artists.slice(0, 3).map((a) => input.artistCache?.[a]?.image),
      rotationSeed: daySeed + offset,
      previousCovers: input.previousCovers,
    }),
    buildSeedCard({
      id: 'song-mix-acoustic',
      live: true,
      title: 'Acoustic & Unplugged',
      badge: 'MIX',
      reason: 'Stripped-back live sessions, warm vocals, and intimate instrumentation.',
      query: indianPreference ? 'Hindi acoustic unplugged songs mix' : 'Acoustic unplugged chill songs mix',
      tracks: pool.filter((t) => /acoustic|unplugged|live|lofi|piano/i.test(`${t.title} ${t.album || ''}`)).slice(0, 20),
      rotationSeed: daySeed + offset + 2,
      previousCovers: input.previousCovers,
    }),
    buildSeedCard({
      id: 'song-mix-vocal',
      title: artists.length > 0 ? `${primaryArtist} & Friends` : 'Vocal Harmonies Mix',
      badge: 'MIX',
      reason: `Smooth melodic songs curated around ${primaryArtist}.`,
      query: `${primaryArtist} hits collaborations mix`,
      tracks: filterPoolByArtists(pool, [primaryArtist, secondaryArtist].filter(Boolean), 20),
      seedArtists: [primaryArtist].filter(Boolean),
      rotationSeed: daySeed + offset + 4,
      previousCovers: input.previousCovers,
    }),
    buildSeedCard({
      id: 'song-mix-genre-blend',
      live: true,
      title: `${langLabel} Essential Mix`,
      badge: 'MIX',
      reason: `Essential ${langLabel} tracks tuned to your rotation.`,
      query: primaryLangMeta?.searchTag || `${langLabel} essential songs`,
      tracks: pool.slice(0, 20),
      rotationSeed: daySeed + offset + 6,
      previousCovers: input.previousCovers,
    }),
  ];

  // 2. FEEL GOOD SONG MIXES & MOODS (Kicking Back, Feeling Happy, Feeling Confident, Feel Good Bollywood & Indian, etc.)
  const rawMoods: HomeSeedWithMeta[] = [
    buildSeedCard({
      id: 'mood-feel-good',
      live: true,
      title: 'Feel Good Song Mixes',
      badge: 'FEEL GOOD',
      reason: 'Warm melodies and upbeat rhythms built to lift your day.',
      query: indianPreference ? 'Feel good Bollywood upbeat songs mix' : 'Feel good upbeat pop hits mix',
      tracks: pool.slice(0, 20),
      seedArtists: artists.slice(0, 2),
      rotationSeed: daySeed + offset + 1,
      previousCovers: input.previousCovers,
    }),
    buildSeedCard({
      id: 'mood-kicking-back',
      live: true,
      title: 'Kicking Back',
      badge: 'MOOD',
      reason: 'Easygoing tempos and soft grooves when you want zero rush.',
      query: indianPreference ? 'Kicking back chill Hindi lofi acoustic songs' : 'Kicking back chill indie acoustic songs',
      tracks: pool.slice(2, 20),
      rotationSeed: daySeed + offset + 3,
      previousCovers: input.previousCovers,
    }),
    buildSeedCard({
      id: 'mood-feeling-happy',
      live: true,
      title: 'Feeling Happy',
      badge: 'MOOD',
      reason: 'Bright choruses, sunny hooks, and joyful energy.',
      query: indianPreference ? 'Happy upbeat Bollywood feel good songs' : 'Feeling happy sunny pop dance hits',
      tracks: pool.slice(4, 22),
      rotationSeed: daySeed + offset + 5,
      previousCovers: input.previousCovers,
    }),
    buildSeedCard({
      id: 'mood-feeling-confident',
      live: true,
      title: 'Feeling Confident',
      badge: 'MOOD',
      reason: 'Bold hooks, driving basslines, and main-character anthems.',
      query: indianPreference ? 'Confident Punjabi hip hop Bollywood swag hits' : 'Confident powerhouse hip hop pop anthems',
      tracks: pool.slice(1, 19),
      rotationSeed: daySeed + offset + 7,
      previousCovers: input.previousCovers,
    }),
    buildSeedCard({
      id: 'mood-bollywood-indian',
      live: true,
      title: 'Feel Good Bollywood and Indian',
      badge: 'INDIAN',
      reason: 'Timeless Hindi romance, sufi calm, and joyful Indian chartbusters.',
      query: 'Feel Good Bollywood Hindi Romantic Hits Mix',
      tracks: pool.filter((t) => /hindi|bollywood|arijit|pritam|shreya|rahman|punjabi|indie india|tauba|kesariya|tum/i.test(`${t.title} ${t.artist} ${t.album || ''}`)),
      rotationSeed: daySeed + offset + 9,
      previousCovers: input.previousCovers,
    }),
    buildSeedCard({
      id: 'mood-focus-flow',
      live: true,
      title: 'Focus & Flow',
      badge: 'FOCUS',
      reason: 'Steady instrumental textures and distraction-free melodies.',
      query: 'Lo-fi Chill Instrumentals Focus Music Mix',
      tracks: pool.filter((t) => /lofi|instrumental|chill|focus|ambient/i.test(`${t.title} ${t.album || ''}`)),
      rotationSeed: daySeed + offset + 11,
      previousCovers: input.previousCovers,
    }),
    buildSeedCard({
      id: 'mood-late-night-chill',
      live: true,
      title: 'Late Night Chill',
      badge: 'NIGHT',
      reason: 'Atmospheric R&B, midnight drive synths, and velvet vocals.',
      query: indianPreference ? 'Late night chill Hindi lofi drive songs' : 'Late night chill R&B midnight drive songs',
      tracks: pool.slice(0, 18),
      rotationSeed: daySeed + offset + 13,
      previousCovers: input.previousCovers,
    }),
    buildSeedCard({
      id: 'mood-workout-energy',
      live: true,
      title: 'Workout & Energy',
      badge: 'ENERGY',
      reason: 'High-BPM momentum to power through training sessions.',
      query: indianPreference ? 'High energy Punjabi Bollywood gym workout songs' : 'High energy workout motivation music hits',
      tracks: pool.slice(3, 21),
      rotationSeed: daySeed + offset + 15,
      previousCovers: input.previousCovers,
    }),
  ];

  // Prioritize Indian mood spotlight closer to the front if user history/languages lean Indian
  const moodAndVibeMixes = indianPreference
    ? [rawMoods[0], rawMoods[4], rawMoods[1], rawMoods[2], rawMoods[3], rawMoods[5], rawMoods[6], rawMoods[7]]
    : rawMoods;

  // 3. NEW RELEASES (dynamic language/artist fresh music shelves)
  const newReleases: HomeSeedWithMeta[] = [
    buildSeedCard({
      id: 'new-releases-personal',
      live: true,
      title: artists.length > 0 ? `Fresh from ${primaryArtist} & Scene` : 'New Releases For You',
      badge: 'NEW',
      reason: `Brand-new releases around artists in your heavy rotation.`,
      query: artists.length > 0 ? `${primaryArtist} latest new song release ${year}` : `New music releases ${year} hits`,
      tracks: filterPoolByArtists(pool, [primaryArtist], 16),
      seedArtists: [primaryArtist].filter(Boolean),
      rotationSeed: daySeed + offset + 2,
      previousCovers: input.previousCovers,
    }),
    buildSeedCard({
      id: 'new-releases-global',
      live: true,
      title: 'New Global Releases',
      badge: 'NEW',
      reason: 'This week’s freshest international singles across pop, R&B, and electronic.',
      query: 'New music friday latest pop indie hits',
      tracks: pool.slice(0, 15),
      rotationSeed: daySeed + offset + 4,
      previousCovers: input.previousCovers,
    }),
    buildSeedCard({
      id: 'new-releases-india',
      live: true,
      title: 'Fresh Bollywood & Desi Hits',
      badge: 'NEW',
      reason: 'New Hindi, Punjabi, and indie Indian singles gaining traction.',
      query: 'Latest new Hindi Bollywood Punjabi songs hits',
      tracks: pool.slice(1, 16),
      rotationSeed: daySeed + offset + 6,
      previousCovers: input.previousCovers,
    }),
    buildSeedCard({
      id: 'new-releases-indie',
      live: true,
      title: 'Fresh Indie Radar',
      badge: 'NEW',
      reason: 'Rising independent releases tuned to your taste profile.',
      query: 'Latest indie pop alternative new music',
      tracks: pool.slice(2, 16),
      rotationSeed: daySeed + offset + 8,
      previousCovers: input.previousCovers,
    }),
  ];

  // 4. TODAY'S HIT, CLASSIC HIT, LONG LISTEN & ERA SPOTLIGHTS
  const longTracks = pool.filter((t) => {
    const durSec = typeof t.duration === 'number' ? t.duration : 240;
    return durSec >= 270 && durSec <= 1500;
  });

  const hitsAndFormats: HomeSeedWithMeta[] = [
    buildSeedCard({
      id: 'era-todays-hit',
      live: true,
      title: "Today's Hit",
      badge: 'HITS',
      reason: `What everyone is streaming right now — tailored to ${langLabel}.`,
      query: indianPreference ? 'Todays top Hindi Indian hits charts' : 'Todays biggest pop hits charts',
      tracks: pool.slice(0, 20),
      rotationSeed: daySeed + offset + 10,
      previousCovers: input.previousCovers,
    }),
    buildSeedCard({
      id: 'era-classic-hit',
      live: true,
      title: 'Classic Hit',
      badge: 'CLASSIC',
      reason: 'All-time anthems and golden-era classics built to last.',
      query: indianPreference ? '90s 2000s classic Bollywood evergreen Hindi hits' : 'Classic 90s 2000s greatest hits songs',
      tracks: pool.slice(2, 22),
      rotationSeed: daySeed + offset + 12,
      previousCovers: input.previousCovers,
    }),
    buildSeedCard({
      id: 'format-long-listen',
      live: true,
      title: 'Long Listen',
      badge: 'EXTENDED',
      reason: 'Extended musical journeys, full-length medleys, and unhurried sessions.',
      query: indianPreference ? 'Bollywood jukebox romantic long drive songs mashup' : 'Extended chill ambient post rock live music session',
      tracks: longTracks.length >= 4 ? longTracks.slice(0, 20) : pool.slice(0, 18),
      rotationSeed: daySeed + offset + 14,
      previousCovers: input.previousCovers,
    }),
    buildSeedCard({
      id: 'era-throwback',
      live: true,
      title: 'Throwback Rewind',
      badge: 'REWIND',
      reason: 'Nostalgic favorites from earlier eras you loved.',
      query: indianPreference ? '2010s Bollywood nostalgic hits playlist' : '2010s pop throwback hits playlist',
      tracks: pool.slice(4, 22),
      rotationSeed: daySeed + offset + 16,
      previousCovers: input.previousCovers,
    }),
  ];

  // 5. SIMILAR TO ARTIST #1 AND SIMILAR TO ARTIST #2
  const buildArtistGroup = (artistName: string, slotIndex: number): SimilarArtistGroup => {
    const slug = artistName.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    const artistTracks = filterPoolByArtists(pool, [artistName], 20);
    const artistCover = input.artistCache?.[artistName]?.image;

    return {
      id: `similar-group-${slotIndex}-${slug}`,
      artistName,
      title: `Similar to ${artistName}`,
      subtitle: `Music, essentials, and artists orbiting ${artistName}`,
      items: [
        buildSeedCard({
          id: `similar-${slotIndex}-radio-${slug}`,
          live: true,
          title: `${artistName} Radio`,
          badge: 'SIMILAR',
          reason: `Continuous mix combining ${artistName} with adjacent voices.`,
          query: `Songs similar to ${artistName}`,
          tracks: artistTracks,
          seedArtists: [artistName],
          fallbackUrls: [artistCover],
          rotationSeed: daySeed + offset + slotIndex * 3,
          previousCovers: input.previousCovers,
        }),
        buildSeedCard({
          id: `similar-${slotIndex}-essentials-${slug}`,
          live: true,
          title: `${artistName} Essentials`,
          badge: 'ARTIST MIX',
          reason: `Signature songs and fan favorites from ${artistName}.`,
          query: `${artistName} best top songs`,
          tracks: artistTracks,
          seedArtists: [artistName],
          fallbackUrls: [artistCover],
          rotationSeed: daySeed + offset + slotIndex * 3 + 1,
          previousCovers: input.previousCovers,
        }),
        buildSeedCard({
          id: `similar-${slotIndex}-deep-${slug}`,
          live: true,
          title: `Vibes Like ${artistName}`,
          badge: 'DISCOVER',
          reason: `Discover fresh artists who share ${artistName}'s sonic palette.`,
          query: `Artists like ${artistName} playlist`,
          tracks: artistTracks,
          seedArtists: [artistName],
          fallbackUrls: [artistCover],
          rotationSeed: daySeed + offset + slotIndex * 3 + 2,
          previousCovers: input.previousCovers,
        }),
      ],
    };
  };

  const similarArtistGroups: SimilarArtistGroup[] = [];
  if (artists[0]) {
    similarArtistGroups.push(buildArtistGroup(artists[0], 1));
  }
  if (artists[1] && artists[1].toLowerCase() !== artists[0]?.toLowerCase()) {
    similarArtistGroups.push(buildArtistGroup(artists[1], 2));
  } else if (thirdArtist) {
    similarArtistGroups.push(buildArtistGroup(thirdArtist, 2));
  }

  return {
    songMixes,
    moodAndVibeMixes,
    newReleases,
    hitsAndFormats,
    similarArtistGroups,
  };
}
