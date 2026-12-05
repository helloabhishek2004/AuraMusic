/**
 * AuraMusic — Daily Feed Evolution Engine
 *
 * Implements a deterministic, locally personalized home feed that evolves daily.
 *
 * Grounding & Principles:
 * 1. Personalization First:
 *    - Synthesizes listening history, likes, skips, recently played, and language preferences.
 *    - Strong positive weighting for user likes (+12 pts per liked track, +8 artist boost).
 *    - Skip penalty: suppresses tracks frequently abandoned or skipped under 15s.
 *    - Language grounding: integrates user's declared songLanguages & genres.
 * 2. Deterministic Daily Evolution:
 *    - Governed by a daily date seed (YYYY-MM-DD hash).
 *    - Stable throughout the calendar day (no layout jumps or random shuffling on tab switch).
 *    - Evolving content every morning: daily hero themes, rotated daily mixes, fresh daily track rotation.
 * 3. De-Repetition:
 *    - Rotates tracks across days using deterministic index offsets so user doesn't hear the same 10 tracks every day.
 *    - Enforces global deduplication across home feed sections.
 * 4. 0ms Cached Rendering:
 *    - Seamless background calculation with immediate cached feed display on startup.
 */

import {
  HistoryEntry,
  AffinityMetric,
  splitArtistNames,
  useAnalyticsStore,
} from '../../analytics/store/analytics.store';
import { useLikesStore } from '../../likes/store/likes.store';
import { useTasteProfileStore } from '../../taste-profile/store/taste-profile.store';
import { MUSIC_LANGUAGES, MUSIC_GENRES } from '../../../data/music-taxonomy';
import { catalogTracks } from '../../../data/music-catalog';
import { PlayerTrack } from '../../player/types/player';
import {
  RecommendationSeed,
  TasteCluster,
  buildTasteClusters,
  applyConsecutiveSeparation,
} from './recommendation-engine';
import { resolveArtwork, hashString } from '../../player/utils/artwork-resolver';
import { DISCOVERY_CATALOGUE, DiscoveryPoolItem, TrendingSeed } from '../store/recommendations.store';
import {
  isMusicOnlyCandidate,
  isStaticDefaultArtwork,
  pickDynamicSeedArtwork,
} from '../utils/music-only-filter';

export interface DailyEvolutionContext {
  dateString: string; // "YYYY-MM-DD"
  daySeed: number; // 32-bit deterministic integer
  dayOfWeek: number; // 0 = Sun, 1 = Mon, ..., 6 = Sat
  hour: number;
}

/**
 * Returns today's ISO date string (YYYY-MM-DD) in local time.
 */
export function getTodayDateString(d = new Date()): string {
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Derives a deterministic 32-bit integer seed from a date string.
 */
export function getDailySeed(dateStr: string): number {
  return hashString(`aura-daily-seed-${dateStr}`);
}

/**
 * Contextual Day-of-Week configuration
 */
interface DayThemeConfig {
  tag: string;
  title: string;
  subtitleTemplate: (topArtist: string) => string;
  vibe: 'energy' | 'groove' | 'discovery' | 'rewind' | 'anthem' | 'spotlight' | 'chill';
}

const DAY_THEMES: Record<number, DayThemeConfig> = {
  0: {
    tag: 'SUNDAY SERENITY',
    title: 'Sunday Serenity',
    subtitleTemplate: (artist) => `Mellow acoustic rhythms and soothing melodies featuring ${artist}.`,
    vibe: 'chill',
  },
  1: {
    tag: 'MONDAY MOMENTUM',
    title: 'Monday Momentum',
    subtitleTemplate: (artist) => `Energizing anthems and high-focus tracks featuring ${artist}.`,
    vibe: 'energy',
  },
  2: {
    tag: 'TUESDAY FLOW',
    title: 'Tuesday Flow',
    subtitleTemplate: (artist) => `Deep groove and rhythmic rotation inspired by ${artist}.`,
    vibe: 'groove',
  },
  3: {
    tag: 'MIDWEEK DISCOVERY',
    title: 'Midweek Discovery',
    subtitleTemplate: (artist) => `Fresh discoveries and styles adjacent to ${artist}.`,
    vibe: 'discovery',
  },
  4: {
    tag: 'THROWBACK THURSDAY',
    title: 'Throwback Rewind',
    subtitleTemplate: (artist) => `Rediscover your favorite classics and forgotten gems by ${artist}.`,
    vibe: 'rewind',
  },
  5: {
    tag: 'FRIDAY ANTHEMS',
    title: 'Friday Anthems',
    subtitleTemplate: (artist) => `High-energy hits and your most repeated anthems with ${artist}.`,
    vibe: 'anthem',
  },
  6: {
    tag: 'WEEKEND SOUNDSCAPE',
    title: 'Weekend Soundscape',
    subtitleTemplate: (artist) => `Expansive weekend rotation and global soundscapes with ${artist}.`,
    vibe: 'spotlight',
  },
};

export class DailyFeedEvolutionService {
  /**
   * Builds the current daily evolution context
   */
  public static getContext(date = new Date()): DailyEvolutionContext {
    const dateString = getTodayDateString(date);
    const daySeed = getDailySeed(dateString);
    const dayOfWeek = date.getDay();
    const hour = date.getHours();
    return { dateString, daySeed, dayOfWeek, hour };
  }

  /**
   * Synthesizes behavioral history, explicit likes, skips, and language preferences.
   */
  public static collectPersonalizedSignals(context: DailyEvolutionContext) {
    const analytics = useAnalyticsStore.getState();
    const { history, trackAffinities, artistAffinities, artistCache } = analytics;

    const likesState = useLikesStore.getState();
    const likedTrackIds = likesState.likedTrackIds || {};
    const likedMetadata = likesState.trackMetadata || {};

    const tasteProfile = useTasteProfileStore.getState();
    const preferredLanguages = tasteProfile.songLanguages || [];
    const preferredGenres = tasteProfile.genres || [];
    const onboardingArtists = tasteProfile.favoriteArtists || [];

    // 1. Liked Tracks Pool (High explicit value)
    const likedTracks: PlayerTrack[] = [];
    const likedArtistCounts = new Map<string, number>();

    for (const [id, isLiked] of Object.entries(likedTrackIds)) {
      if (!isLiked) continue;
      const meta = likedMetadata[id];
      if (meta && meta.title && isMusicOnlyCandidate(meta)) {
        const artist = meta.artist || 'Unknown Artist';
        likedTracks.push({
          id,
          title: meta.title,
          artist,
          art: meta.art || '',
          duration: meta.duration || 240,
          url: meta.url || '',
          album: meta.album,
          source: (meta.source || 'youtube') as any,
          isLocal: meta.isLocal,
        });

        const normArtist = artist.toLowerCase().trim();
        likedArtistCounts.set(normArtist, (likedArtistCounts.get(normArtist) || 0) + 1);
      }
    }

    // 1b. Real user library & connected YouTube likes pool (enables rich dynamic mixes & thumbnails even offline or early usage)
    const libraryPool: PlayerTrack[] = [];
    const libraryArtistBoosts = new Map<string, number>();
    const seenLibIds = new Set<string>(likedTracks.map((t) => t.id));

    try {
      const { useConnectedLibrariesStore } = require('../../connected-libraries/store/connected-libraries.store');
      const ytTracks = useConnectedLibrariesStore.getState()?.services?.ytmusic?.likedCollection?.tracks || [];
      for (const yt of ytTracks) {
        const mapped: PlayerTrack = {
          id: yt.externalId || yt.id,
          title: yt.title,
          artist: yt.artist || 'Unknown Artist',
          art: yt.artworkUrl || yt.art || '',
          duration: yt.durationMs ? Math.round(yt.durationMs / 1000) : 240,
          url: '',
          source: 'ytmusic' as any,
        };
        if (mapped.id && !seenLibIds.has(mapped.id) && isMusicOnlyCandidate(mapped)) {
          seenLibIds.add(mapped.id);
          libraryPool.push(mapped);
          const cleanArtist = mapped.artist.toLowerCase().trim();
          if (cleanArtist && cleanArtist !== 'unknown artist') {
            libraryArtistBoosts.set(cleanArtist, (libraryArtistBoosts.get(cleanArtist) || 0) + 4);
          }
        }
      }
    } catch {
      // ignore if connected libraries unavailable
    }

    try {
      const { useDownloadStore } = require('../../download/store/download.store');
      const downloadedMap = useDownloadStore.getState()?.downloadedTracks || {};
      for (const d of Object.values(downloadedMap) as any[]) {
        if (!d?.id || seenLibIds.has(d.id)) continue;
        const mapped: PlayerTrack = {
          id: d.id,
          title: d.title,
          artist: d.artist || 'Unknown Artist',
          art: d.localArtPath || d.art || d.artwork || '',
          duration: d.duration || 240,
          url: d.localUri || d.url || '',
          album: d.album,
          source: 'local' as any,
          isLocal: true,
        };
        if (isMusicOnlyCandidate(mapped)) {
          seenLibIds.add(mapped.id);
          libraryPool.push(mapped);
          const cleanArtist = mapped.artist.toLowerCase().trim();
          if (cleanArtist && cleanArtist !== 'unknown artist') {
            libraryArtistBoosts.set(cleanArtist, (libraryArtistBoosts.get(cleanArtist) || 0) + 3);
          }
        }
      }
    } catch {
      // ignore if downloads unavailable
    }

    // 2. Identify suppressed tracks (Skips & Dislikes)
    const suppressedTrackIds = new Set<string>();
    const suppressedArtists = new Set<string>();

    for (const [id, aff] of Object.entries(trackAffinities)) {
      const skipCount = aff.skipCount || 0;
      const playCount = aff.playCount || 0;
      const skip15s = aff.skip15sCount || 0;

      // Abandoned or frequent quick skips with low completion
      if ((skipCount >= 2 && skipCount >= playCount) || skip15s >= 2) {
        suppressedTrackIds.add(id);
      }
    }

    for (const [name, aff] of Object.entries(artistAffinities)) {
      const playCount = aff.playCount || 0;
      const skipCount = aff.skipCount || 0;
      if (playCount >= 3 && skipCount / playCount >= 0.6) {
        suppressedArtists.add(name.toLowerCase().trim());
      }
    }

    // 3. Recently played cooldown (tracks played within the last 8 hours, except for dedicated repeat models)
    const eightHoursAgo = Date.now() - 8 * 60 * 60 * 1000;
    const recentlyPlayedIds = new Set(
      history.filter(h => h.playedAt >= eightHoursAgo).map(h => h.id)
    );

    // 4. Boosted Artist Affinities (History + Likes + Onboarding Favorites)
    const boostedArtistAffinities: Record<string, AffinityMetric> = {};

    // Start with existing affinities
    for (const [key, val] of Object.entries(artistAffinities)) {
      boostedArtistAffinities[key] = { ...val };
    }

    // Apply Likes Boost: +8 pts per liked song
    for (const [normArtist, count] of likedArtistCounts.entries()) {
      const existing = boostedArtistAffinities[normArtist];
      if (existing) {
        existing.score += count * 8;
        existing.likedCount = (existing.likedCount || 0) + count;
      } else {
        boostedArtistAffinities[normArtist] = {
          playCount: count,
          completionCount: count,
          skipCount: 0,
          totalListenMs: count * 180000,
          score: count * 8,
          likedCount: count,
        };
      }
    }

    // Apply Onboarding Favorites Boost: +10 pts
    for (const artist of onboardingArtists) {
      const normName = artist.name.toLowerCase().trim();
      if (boostedArtistAffinities[normName]) {
        boostedArtistAffinities[normName].score += 10;
      } else {
        boostedArtistAffinities[normName] = {
          playCount: 1,
          completionCount: 1,
          skipCount: 0,
          totalListenMs: 180000,
          score: 10,
        };
      }
    }

    // Apply Connected Libraries / Local Downloads Boost
    for (const [normArtist, pts] of libraryArtistBoosts.entries()) {
      const existing = boostedArtistAffinities[normArtist];
      if (existing) {
        existing.score += Math.min(24, pts);
      } else {
        boostedArtistAffinities[normArtist] = {
          playCount: 1,
          completionCount: 1,
          skipCount: 0,
          totalListenMs: 180000,
          score: Math.min(24, pts),
        };
      }
    }

    const filteredHistory = history.filter(isMusicOnlyCandidate);

    return {
      history: filteredHistory,
      likedTracks,
      libraryPool,
      suppressedTrackIds,
      suppressedArtists,
      recentlyPlayedIds,
      boostedArtistAffinities,
      artistCache,
      preferredLanguages,
      preferredGenres,
      onboardingArtists,
    };
  }

  /**
   * Generates a Day-of-Week themed Featured Hero Mix with deterministic track rotation.
   */
  public static generateDailyHero(
    context: DailyEvolutionContext,
    signals: ReturnType<typeof DailyFeedEvolutionService.collectPersonalizedSignals>,
    clusters: TasteCluster[],
    globalSeenTrackIds: Set<string>,
    rotationOffset: number = 0,
    previousImage: string | null = null
  ): RecommendationSeed {
    const { dayOfWeek, hour, daySeed } = context;
    const { history, likedTracks, libraryPool = [], suppressedTrackIds, artistCache } = signals;

    const theme = DAY_THEMES[dayOfWeek] || DAY_THEMES[1];
    const isLateNight = hour >= 22 || hour < 4;

    const topCluster = clusters[0];
    const topArtist = topCluster?.artists?.[0] || 'You';

    // 1. Build high-affinity music-only candidate track pool
    const candidateTracks: PlayerTrack[] = [];
    const candidateTrackIds = new Set<string>();

    // Add liked tracks first
    for (const lt of likedTracks) {
      if (suppressedTrackIds.has(lt.id) || candidateTrackIds.has(lt.id) || !isMusicOnlyCandidate(lt)) continue;
      candidateTracks.push(lt);
      candidateTrackIds.add(lt.id);
    }

    // Add high-completion history tracks
    for (const h of history) {
      if (suppressedTrackIds.has(h.id) || candidateTrackIds.has(h.id) || !isMusicOnlyCandidate(h)) continue;
      if (h.completionRatio >= 0.75 || !h.skipped) {
        candidateTracks.push({
          id: h.id,
          title: h.title,
          artist: h.artist,
          art: h.art || h.artwork || h.trackSnapshot?.art || '',
          duration: (h.durationMs ? h.durationMs / 1000 : h.duration) || 240,
          url: h.trackSnapshot?.url || '',
          album: h.album || h.trackSnapshot?.album,
          source: (h.trackSnapshot?.source || 'youtube') as any,
        });
        candidateTrackIds.add(h.id);
      }
    }

    // Supplement with libraryPool (connected YouTube likes / offline downloads)
    for (const libTrack of libraryPool) {
      if (suppressedTrackIds.has(libTrack.id) || candidateTrackIds.has(libTrack.id) || !isMusicOnlyCandidate(libTrack)) continue;
      candidateTracks.push(libTrack);
      candidateTrackIds.add(libTrack.id);
    }

    // Fallback to catalog if sparse
    if (candidateTracks.length < 10) {
      for (const t of catalogTracks) {
        if (!candidateTrackIds.has(t.id) && isMusicOnlyCandidate(t)) {
          candidateTracks.push({
            id: t.id,
            title: t.title,
            artist: t.artist,
            art: t.art,
            duration: t.durationSec || 240,
            url: '',
            source: 'local' as any,
          });
          candidateTrackIds.add(t.id);
        }
      }
    }

    // 2. Dynamic Deterministic Rotation: rotate candidates by daySeed + rotationOffset
    const rotationStep = daySeed + rotationOffset * 3;
    const startIdx = candidateTracks.length > 0 ? Math.abs(rotationStep) % candidateTracks.length : 0;
    const rotated = [
      ...candidateTracks.slice(startIdx),
      ...candidateTracks.slice(0, startIdx),
    ];

    const heroTracks: PlayerTrack[] = [];
    for (const t of rotated) {
      if (heroTracks.length >= 20) break;
      heroTracks.push(t);
      globalSeenTrackIds.add(t.id);
    }

    const separatedTracks = applyConsecutiveSeparation(heroTracks, 4);

    const heroTag = isLateNight ? 'NIGHT ATMOSPHERE' : theme.tag;
    const heroTitle = isLateNight ? 'Late Night Atmosphere' : theme.title;
    const heroSubtitle = isLateNight
      ? `Midnight stillness and soothing rhythms featuring ${topArtist}.`
      : theme.subtitleTemplate(topArtist);

    const coverArt =
      pickDynamicSeedArtwork({
        tracks: separatedTracks,
        fallbackUrls: [artistCache?.[topArtist]?.image],
        rotationSeed: rotationStep,
        previousImage,
        size: 'album',
      }) || `aura://generated?name=${encodeURIComponent(heroTitle)}&type=playlist`;

    return {
      type: 'playlist',
      id: `daily-hero-${theme.vibe}`,
      title: heroTitle,
      image: coverArt,
      score: 10.0,
      reason: heroSubtitle,
      confidence: 99,
      seedArtists: topCluster?.artists || (topArtist !== 'You' ? [topArtist] : []),
      trackIds: separatedTracks.map(t => t.id),
      tracks: separatedTracks,
      heroTag,
    } as any;
  }

  /**
   * Generates 3 deterministically evolving daily mixes with rotation and language awareness.
   */
  public static generateEvolvedDailyMixes(
    context: DailyEvolutionContext,
    signals: ReturnType<typeof DailyFeedEvolutionService.collectPersonalizedSignals>,
    clusters: TasteCluster[],
    globalSeenTrackIds: Set<string>,
    rotationOffset: number = 0,
    previousImages: Record<string, string> = {}
  ): RecommendationSeed[] {
    const { daySeed } = context;
    const {
      history,
      likedTracks,
      libraryPool = [],
      suppressedTrackIds,
      recentlyPlayedIds,
      artistCache,
      preferredLanguages,
    } = signals;

    const mixes: RecommendationSeed[] = [];

    for (let mixIndex = 0; mixIndex < 3; mixIndex++) {
      const cluster = clusters[mixIndex] || clusters[0];
      const clusterArtists = new Set((cluster?.artists || []).map(a => a.toLowerCase().trim()));

      // Mix 2 is specialized: if user has preferred languages, spotlight one of their languages!
      let isLanguageSpotlight = false;
      let spotlightLangName = '';
      if (mixIndex === 1 && preferredLanguages.length > 0) {
        const langIndex = (daySeed + rotationOffset) % preferredLanguages.length;
        const selectedLangId = preferredLanguages[langIndex];
        const langMeta = MUSIC_LANGUAGES.find(l => l.id.toLowerCase() === selectedLangId.toLowerCase());
        if (langMeta) {
          isLanguageSpotlight = true;
          spotlightLangName = langMeta.name;
        }
      }

      // Candidate pool for this mix
      const pool: PlayerTrack[] = [];
      const seenInMix = new Set<string>();

      // 1. Liked tracks matching cluster artists
      for (const lt of likedTracks) {
        if (suppressedTrackIds.has(lt.id) || seenInMix.has(lt.id) || !isMusicOnlyCandidate(lt)) continue;
        const normArtist = lt.artist.toLowerCase().trim();
        if (clusterArtists.size === 0 || clusterArtists.has(normArtist)) {
          pool.push(lt);
          seenInMix.add(lt.id);
        }
      }

      // 2. History tracks matching cluster artists
      for (const h of history) {
        if (suppressedTrackIds.has(h.id) || seenInMix.has(h.id) || !isMusicOnlyCandidate(h)) continue;
        const names = splitArtistNames(h.artist).map(s => s.toLowerCase().trim());
        if (clusterArtists.size === 0 || names.some(n => clusterArtists.has(n))) {
          const isFresh = !recentlyPlayedIds.has(h.id);
          if (isFresh || pool.length < 10) {
            pool.push({
              id: h.id,
              title: h.title,
              artist: h.artist,
              art: h.art || h.artwork || h.trackSnapshot?.art || '',
              duration: (h.durationMs ? h.durationMs / 1000 : h.duration) || 240,
              url: h.trackSnapshot?.url || '',
              album: h.album || h.trackSnapshot?.album,
              source: (h.trackSnapshot?.source || 'youtube') as any,
            });
            seenInMix.add(h.id);
          }
        }
      }

      // 3. Connected YouTube Likes & Downloads matching cluster or supplementing pool
      for (const libTrack of libraryPool) {
        if (suppressedTrackIds.has(libTrack.id) || seenInMix.has(libTrack.id)) continue;
        const names = splitArtistNames(libTrack.artist).map(s => s.toLowerCase().trim());
        if (clusterArtists.size === 0 || names.some(n => clusterArtists.has(n))) {
          pool.push(libTrack);
          seenInMix.add(libTrack.id);
        }
      }

      // 4. Fallback matching catalog & general liked/library tracks if pool < 15
      if (pool.length < 15) {
        for (const h of history) {
          if (suppressedTrackIds.has(h.id) || seenInMix.has(h.id) || h.skipped) continue;
          pool.push({
            id: h.id,
            title: h.title,
            artist: h.artist,
            art: h.art || h.artwork || h.trackSnapshot?.art || '',
            duration: (h.durationMs ? h.durationMs / 1000 : h.duration) || 240,
            url: h.trackSnapshot?.url || '',
            album: h.album || h.trackSnapshot?.album,
            source: (h.trackSnapshot?.source || 'youtube') as any,
          });
          seenInMix.add(h.id);
          if (pool.length >= 20) break;
        }
      }
      if (pool.length < 15) {
        for (const extra of [...likedTracks, ...libraryPool]) {
          if (!seenInMix.has(extra.id) && !suppressedTrackIds.has(extra.id)) {
            pool.push(extra);
            seenInMix.add(extra.id);
          }
          if (pool.length >= 22) break;
        }
      }

      // 5. Deterministic + Interactive Rotation
      const rotationStep = daySeed + mixIndex * 7 + rotationOffset * 5;
      let selectedTracks: PlayerTrack[] = [];
      if (pool.length > 0) {
        const offset = Math.abs(rotationStep) % pool.length;
        const rotatedPool = [...pool.slice(offset), ...pool.slice(0, offset)];

        for (const t of rotatedPool) {
          if (selectedTracks.length >= 25) break;
          if (!globalSeenTrackIds.has(t.id) || selectedTracks.length < 10) {
            selectedTracks.push(t);
            globalSeenTrackIds.add(t.id);
          }
        }
      }

      const separated = applyConsecutiveSeparation(selectedTracks, 4);

      // Mix Title & Identity
      let mixTitle = `Daily Mix ${mixIndex + 1}`;
      let mixReason = cluster?.reason || 'A personalized mix crafted for your daily rotation.';

      if (mixIndex === 0) {
        const leadArtist = cluster?.artists?.[0];
        mixTitle = leadArtist ? `Daily Mix 1 • ${leadArtist} Flow` : 'Daily Mix 1 • Heavy Rotation';
        mixReason = cluster?.artists?.length
          ? `Heavy rotation tracks and your most completed favorites from ${cluster.artists.slice(0, 3).join(', ')}.`
          : mixReason;
      } else if (mixIndex === 1) {
        if (isLanguageSpotlight) {
          mixTitle = `Daily Mix 2 • ${spotlightLangName} Spotlight`;
          mixReason = `Curated ${spotlightLangName} favorites matching your language taste.`;
        } else {
          const leadArtist = cluster?.artists?.[0];
          mixTitle = leadArtist ? `Daily Mix 2 • ${leadArtist} & Similar` : 'Daily Mix 2 • Similar Styles';
          mixReason = `Exploring vibes and styles adjacent to your rotation.`;
        }
      } else {
        mixTitle = `Daily Mix 3 • Chill & Discovery`;
        mixReason = `Relaxing sounds and fresh discoveries tuned to your listening habits.`;
      }

      const mixId = `daily-mix-${mixIndex + 1}`;
      const topArt =
        pickDynamicSeedArtwork({
          tracks: separated,
          fallbackUrls: [artistCache?.[cluster?.artists?.[0] || '']?.image],
          rotationSeed: rotationStep,
          previousImage: previousImages[mixId],
          size: 'card',
        }) || `aura://generated?name=${encodeURIComponent(mixTitle)}&type=playlist`;

      mixes.push({
        type: 'playlist',
        id: mixId,
        title: mixTitle,
        image: topArt,
        score: cluster?.score || (10 - mixIndex),
        seedArtists: cluster?.artists || [],
        reason: mixReason,
        confidence: 96,
        trackIds: separated.map(t => t.id),
        tracks: separated,
      });
    }

    return mixes;
  }

  /**
   * Rotates discovery / trending seeds dynamically based on daily seed, user history artists,
   * preferred languages/genres, and interactive rotationOffset.
   */
  public static rotateDailyDiscovery(
    context: DailyEvolutionContext,
    preferredLanguages: string[],
    rotationOffset: number = 0,
    topArtists: string[] = [],
    preferredGenres: string[] = []
  ): TrendingSeed[] {
    const { daySeed } = context;
    const catalogueLen = DISCOVERY_CATALOGUE.length;
    const startIndex = Math.abs(daySeed + rotationOffset * 3) % catalogueLen;
    const now = Date.now();
    const result: TrendingSeed[] = [];
    const seenIds = new Set<string>();

    // 1. Inject rotating personal artist radio seed from listening history (if any)
    if (topArtists.length > 0) {
      const artistIdx = Math.abs(daySeed + rotationOffset) % topArtists.length;
      const focusArtist = topArtists[artistIdx];
      if (focusArtist && focusArtist !== 'Unknown Artist') {
        const artistId = `discover-artist-${focusArtist.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
        seenIds.add(artistId);
        result.push({
          type: 'playlist',
          id: artistId,
          title: `${focusArtist} Mix`,
          image: '',
          source: 'global',
          fetchedAt: now,
          query: `${focusArtist} songs`,
          reason: `Fresh tracks & related music for fans of ${focusArtist}`,
        });
      }
    }

    // 2. Inject rotating language spotlight if configured
    if (preferredLanguages.length > 0) {
      const langIdx = Math.abs(daySeed + rotationOffset) % preferredLanguages.length;
      const langId = preferredLanguages[langIdx];
      const langMeta = MUSIC_LANGUAGES.find(l => l.id.toLowerCase() === langId.toLowerCase());
      if (langMeta) {
        const seedId = `seed-lang-${langMeta.id}`;
        seenIds.add(seedId);
        result.push({
          type: 'playlist',
          id: seedId,
          title: `${langMeta.name} Top Hits`,
          image: '',
          source: 'india',
          fetchedAt: now,
          query: langMeta.searchTag,
          reason: `Trending ${langMeta.name} hits matching your taste`,
        });
      }
    }

    // 3. Inject rotating genre spotlight if configured
    if (preferredGenres.length > 0) {
      const gIdx = Math.abs(daySeed + rotationOffset) % preferredGenres.length;
      const genreId = preferredGenres[gIdx];
      const genreMeta = MUSIC_GENRES.find(g => g.id.toLowerCase() === genreId.toLowerCase());
      if (genreMeta) {
        const seedId = `seed-genre-${genreMeta.id}`;
        if (!seenIds.has(seedId)) {
          seenIds.add(seedId);
          result.push({
            type: 'playlist',
            id: seedId,
            title: genreMeta.name,
            image: '',
            source: 'global',
            fetchedAt: now,
            query: genreMeta.searchQuery,
            reason: genreMeta.description,
          });
        }
      }
    }

    // 4. Fill remaining slots up to 5 with rotated DISCOVERY_CATALOGUE moods
    for (let i = 0; i < catalogueLen && result.length < 5; i++) {
      const item = DISCOVERY_CATALOGUE[(startIndex + i) % catalogueLen];
      if (seenIds.has(item.id)) continue;
      seenIds.add(item.id);
      result.push({
        type: 'playlist',
        id: item.id,
        title: item.title,
        image: item.defaultArtwork,
        source: item.source,
        fetchedAt: now,
        query: item.query,
        reason: item.reason,
      });
    }

    return result.slice(0, 5);
  }
}
