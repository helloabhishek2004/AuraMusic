import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { AppState } from 'react-native';
import { cancelIdleTask, requestIdleTask } from '@/src/utils/idle-task';
import { useAnalyticsStore, splitArtistNames } from '../../analytics/store/analytics.store';
import {
  calculateRecommendationReadiness,
  RecommendationReadinessResult
} from '../services/recommendation-readiness';
import {
  RecommendationSeed,
  generateBecauseYouLike,
  generateRediscover,
  generateRecentlyLoved,
  generateMadeForYou,
  generateOnRepeat,
  generateRepeatRewind,
  generateDiscoverWeekly,
  generateDeepCuts,
  generateContextualTimeMix,
  buildTasteClusters,
  generateHiddenGems,
  generateForgottenFavorites,
} from '../services/recommendation-engine';
import {
  ListeningDNA,
  calculateListeningDNA
} from '../services/listening-dna';
import {
  TasteSnapshot,
  TasteDriftLevel,
  FatigueRecord,
  createTasteSnapshot,
  detectTasteDrift,
  isSeedFatigued,
  handleFatigueInteraction
} from '../services/taste-evolution';

import { HistoryEntry } from '../../analytics/store/analytics.store';
import { PlayerTrack } from '../../player/types/player';

import { resolveArtwork } from '../../player/utils/artwork-resolver';
import { DailyFeedEvolutionService, getTodayDateString } from '../services/daily-feed-evolution.service';
import { buildDynamicHomeCategories, HomeSeedWithMeta, SimilarArtistGroup } from '../services/home-categories.service';
import { forgetFailedSongs, fetchLiveSongs, toLiveTracks } from '../services/live-songs.service';
import { buildTasteMixSet, localDay, TasteMixSet } from '../services/taste-engine.service';
import { primaryArtist } from '../utils/song-identity';
import { isShelfUnlocked, listeningSignal, rotateShelf } from '../services/home-feed';
import {
  isMusicOnlyCandidate,
  isStaticDefaultArtwork,
  pickDynamicSeedArtwork,
} from '../utils/music-only-filter';

let preloadSubscriptionInitialized = false;
let activityDebounceTimer: ReturnType<typeof setTimeout> | null = null;
let lastAutoBuildTimestamp = 0;
let songRetryTimer: ReturnType<typeof setTimeout> | null = null;

/** How long to wait before filling an empty Home again. */
const SONG_RETRY_MS = [15_000, 45_000, 120_000, 300_000];
const hasLiveSongs = (seeds?: TrendingSeed[]) => !!seeds?.some((seed) => seed.fetchedAt);

function isOnlineNow(): boolean {
  const { useNetworkStore } = require('../../network/store/network.store');
  return useNetworkStore.getState().isOnline;
}

/** Mixes stay put while someone listens to them; a new listener's grow quickly. */
const mixLifetime = (plays: number) => (plays < 30 ? 15 * 60 * 1000 : 6 * 60 * 60 * 1000);

/** Gives the "Similar to" cards the songs chosen for them. */
function withSimilarSongs(groups: SimilarArtistGroup[], set: TasteMixSet): SimilarArtistGroup[] {
  return groups.map((group) => {
    const mixes = set.similar.get(primaryArtist(group.artistName));
    if (!mixes) return group;
    return {
      ...group,
      items: group.items.map((item) => {
        const tracks = item.id.includes('-radio-') ? mixes.radio : item.id.includes('-deep-') ? mixes.vibes : [];
        if (tracks.length < 8) return item;
        return {
          ...item, tracks, live: false, built: true,
          trackIds: tracks.map((track) => track.id),
          image: tracks.find((track) => track.art)?.art || item.image,
        };
      }),
    };
  });
}

/** Until fresh songs arrive, a live card keeps what it showed last. */
function keepLastLive<T extends RecommendationSeed>(seeds: T[], previous: RecommendationSeed[] = []): T[] {
  return seeds.map((seed) => {
    const last = !!(seed as HomeSeedWithMeta).live && previous.find((item) => item.id === seed.id);
    return last && last.tracks?.length
      ? { ...seed, image: last.image, tracks: last.tracks, trackIds: last.trackIds,
          ...(last.built ? { built: true, live: false } : null) }
      : seed;
  });
}

async function resolveSeedArtworkAsync(
  seed: RecommendationSeed,
  history: HistoryEntry[],
  artistCache: Record<string, { id: string; image: string }>,
  rotationOffset: number = 0,
  previousImage?: string | null,
  force: boolean = false
): Promise<RecommendationSeed> {
  const live = (seed as HomeSeedWithMeta).live && seed.query && isOnlineNow()
    ? await fetchLiveSongs(seed.query, { force })
    : [];
  if (live.length) {
    return {
      ...seed,
      tracks: live,
      trackIds: live.map((track) => track.id),
      image: pickDynamicSeedArtwork({ tracks: live, rotationSeed: rotationOffset, previousImage, size: 'album' }) || seed.image,
    };
  }

  // 0. If it's a single track seed with valid non-static artwork, keep it
  if (seed.type === 'track') {
    const url = seed.image;
    if (url && !isStaticDefaultArtwork(url)) {
      return seed;
    }
  }

  // 1. Dynamic rotation over constituent tracks + non-static fallbacks
  const trackPicked = pickDynamicSeedArtwork({
    tracks: seed.tracks || [],
    rotationSeed: rotationOffset,
    previousImage,
    size: 'album',
  });
  if (trackPicked) {
    return { ...seed, image: trackPicked };
  }

  // 2. Check local metadata in history matching seed trackIds (rotated so covers update across builds)
  if (seed.trackIds && seed.trackIds.length > 0) {
    const matchedTracks = seed.trackIds
      .map((id) => history.find((h) => h.id === id))
      .filter(Boolean);
    const histPicked = pickDynamicSeedArtwork({
      tracks: matchedTracks,
      rotationSeed: rotationOffset,
      previousImage,
      size: 'album',
    });
    if (histPicked) {
      return { ...seed, image: histPicked };
    }
  }

  // 3. Check history matching seed artists
  if (seed.seedArtists && seed.seedArtists.length > 0) {
    const cleanSet = new Set(seed.seedArtists.map((n) => n.toLowerCase().trim()));
    const artistMatches = history.filter((h) =>
      splitArtistNames(h.artist).some((an) => cleanSet.has(an.toLowerCase().trim()))
    );
    const artistHistPicked = pickDynamicSeedArtwork({
      tracks: artistMatches,
      fallbackUrls: seed.seedArtists.map((n) => artistCache[n]?.image),
      rotationSeed: rotationOffset,
      previousImage,
      size: 'album',
    });
    if (artistHistPicked) {
      return { ...seed, image: artistHistPicked };
    }
  }

  // 4. Online hydration fallback: fetch real music-only songs to populate thin seeds AND live artwork
  if (seed.type === 'playlist' || seed.type === 'artist' || seed.type === 'radio') {
    try {
      if (isOnlineNow()) {
        const searchQuery =
          seed.query ||
          (seed.seedArtists && seed.seedArtists.length > 0 ? seed.seedArtists[0] : '') ||
          seed.title.replace(/^Because You Like\s+/i, '');
        if (searchQuery) {
          const musicSongs = await fetchLiveSongs(searchQuery, { force });
          const picked = pickDynamicSeedArtwork({
            tracks: musicSongs,
            rotationSeed: rotationOffset,
            previousImage,
            size: 'album',
          });
          if (picked) {
            if (seed.seedArtists?.[0] && !artistCache[seed.seedArtists[0]]?.image) {
              try {
                useAnalyticsStore.getState().cacheArtistDetails(seed.seedArtists[0], {
                  id: seed.seedArtists[0],
                  image: picked,
                });
              } catch {}
            }
            const populatedTracks = (!seed.tracks || seed.tracks.length < 5)
              ? musicSongs.slice(0, 15).map((s: any) => ({
                  id: s.id,
                  title: s.title,
                  artist: s.artist || seed.seedArtists?.[0] || 'Unknown Artist',
                  art: s.art || picked,
                  duration: 240,
                  url: '',
                  source: 'ytmusic' as any,
                }))
              : seed.tracks;
            return {
              ...seed,
              image: picked,
              tracks: populatedTracks,
              trackIds: populatedTracks.map((t: any) => t.id),
            };
          }
        }
      }
    } catch {
      // ignore offline or search errors
    }
  }

  // 5. Existing seed image if valid & non-static
  if (seed.image && !isStaticDefaultArtwork(seed.image)) {
    return seed;
  }

  // Absolute fallback
  return { ...seed, image: resolveArtwork(seed, 'album') };
}

async function resolveTrendingSeedLiveAsync(
  seed: TrendingSeed,
  history: HistoryEntry[],
  artistCache: Record<string, { id: string; image: string }>,
  rotationOffset: number = 0,
  previousImage?: string | null,
  force: boolean = false
): Promise<TrendingSeed> {
  try {
    if (isOnlineNow()) {
      const { musicService } = require('../../../services/api/music');
      const query = seed.query || seed.title;
      const chart = seed.id === 'trending-global' || seed.id === 'trending-india'
        ? await musicService.getCharts(seed.id === 'trending-india' ? 'IN' : undefined)
        : null;
      const musicSongs = chart?.songs.length ? toLiveTracks(chart.songs) : await fetchLiveSongs(query, { force });
      const picked = pickDynamicSeedArtwork({
        tracks: musicSongs,
        rotationSeed: rotationOffset,
        previousImage,
        size: 'card',
      });
      if (picked) {
        return {
          ...seed,
          image: picked,
          tracks: musicSongs.slice(0, 15),
          fetchedAt: Date.now(),
        };
      }
    }
  } catch {
    // ignore offline/network errors
  }

  // Offline / fallback: prefer real history or artist cache art before static fallback
  const localPicked = pickDynamicSeedArtwork({
    tracks: history.slice(0, 20),
    fallbackUrls: Object.values(artistCache || {}).map((a) => a.image),
    rotationSeed: rotationOffset,
    previousImage,
    size: 'card',
  });
  if (localPicked && isStaticDefaultArtwork(seed.image)) {
    return { ...seed, image: localPicked };
  }

  return {
    ...seed,
    image: !isStaticDefaultArtwork(seed.image)
      ? seed.image
      : seed.image || resolveArtwork({ type: 'playlist', id: seed.id, title: seed.title }, 'card'),
  };
}

export interface TrendingSeed {
  type: 'playlist';
  id: string; // "trending-global", "trending-india"
  title: string;
  image: string;
  source: 'global' | 'india';
  fetchedAt: number;
  query?: string;
  reason?: string;
  tracks?: PlayerTrack[];
}

export interface DiscoveryPoolItem {
  id: string;
  title: string;
  query: string;
  source: 'global' | 'india';
  defaultArtwork: string;
  reason?: string;
}

export const DISCOVERY_CATALOGUE: DiscoveryPoolItem[] = [
  {
    id: 'trending-global',
    title: 'Global Top Hits',
    query: 'Top Global Hits',
    source: 'global',
    defaultArtwork: '',
    reason: 'The hottest tracks trending worldwide right now',
  },
  {
    id: 'trending-india',
    title: 'Trending in India',
    query: 'Top Hindi Songs',
    source: 'india',
    defaultArtwork: 'https://i.ytimg.com/vi/kJQP7kiw5Fk/hqdefault.jpg',
    reason: 'Chartbusters and popular hits in India',
  },
  {
    id: 'trending-synthwave',
    title: 'Synthwave & Chill',
    query: 'Synthwave Retrowave Chill Electro',
    source: 'global',
    defaultArtwork: 'https://i.ytimg.com/vi/4xDzrJKXOOY/hqdefault.jpg',
    reason: 'Neon retro synth and chill electronic vibes',
  },
  {
    id: 'trending-lofi',
    title: 'Lo-Fi Chill Beats',
    query: 'Lofi Hip Hop Chill Beats to Relax Study',
    source: 'global',
    defaultArtwork: 'https://i.ytimg.com/vi/5qap5aO4i9A/hqdefault.jpg',
    reason: 'Mellow lofi beats for relaxing and focus',
  },
  {
    id: 'trending-acoustic',
    title: 'Acoustic Coffeehouse',
    query: 'Acoustic Pop Chill Coffeehouse',
    source: 'global',
    defaultArtwork: 'https://i.ytimg.com/vi/kOCkne-Bku4/hqdefault.jpg',
    reason: 'Intimate acoustic sessions and melodic calm',
  },
  {
    id: 'trending-electronic',
    title: 'EDM & Club Energy',
    query: 'Dance EDM Electronic Festival Hits',
    source: 'global',
    defaultArtwork: 'https://i.ytimg.com/vi/fB8TyLTD7EE/hqdefault.jpg',
    reason: 'High energy dance and festival anthems',
  },
  {
    id: 'trending-hiphop',
    title: 'Hip-Hop & R&B Hits',
    query: 'Hip Hop Rap RnB Top Hits',
    source: 'global',
    defaultArtwork: 'https://i.ytimg.com/vi/JGwWNGJdvx8/hqdefault.jpg',
    reason: 'Fresh flow, beats and urban hits',
  },
  {
    id: 'trending-nightdrive',
    title: 'Late Night Drive',
    query: 'Late Night Drive Chill Vibes',
    source: 'global',
    defaultArtwork: 'https://i.ytimg.com/vi/21X5lGlDOfg/hqdefault.jpg',
    reason: 'Atmospheric rhythms for midnight cruising',
  },
  {
    id: 'trending-indie',
    title: 'Indie & Alternative',
    query: 'Indie Rock Alternative Hits',
    source: 'global',
    defaultArtwork: 'https://i.ytimg.com/vi/YVkUvmDQ3HY/hqdefault.jpg',
    reason: 'Indie anthems and alternative discoveries',
  },
  {
    id: 'trending-workout',
    title: 'Beast Mode Workout',
    query: 'Workout Motivation Gym Music',
    source: 'global',
    defaultArtwork: 'https://i.ytimg.com/vi/kJQP7kiw5Fk/hqdefault.jpg',
    reason: 'High intensity adrenaline for your sessions',
  },
];

export function getDiscoverySlice(startIndex: number, count: number = 4): DiscoveryPoolItem[] {
  const result: DiscoveryPoolItem[] = [];
  const len = DISCOVERY_CATALOGUE.length;
  for (let i = 0; i < count; i++) {
    result.push(DISCOVERY_CATALOGUE[(startIndex + i) % len]);
  }
  return result;
}

export interface RecommendationsState {
  featuredHeroMix: RecommendationSeed | null;
  onRepeat: RecommendationSeed | null;
  repeatRewind: RecommendationSeed | null;
  discoverWeekly: RecommendationSeed | null;
  deepCuts: RecommendationSeed | null;
  timeMix: RecommendationSeed | null;
  dailyMixes: RecommendationSeed[];
  madeForYou: RecommendationSeed[];
  rediscover: RecommendationSeed[];
  becauseYouLike: RecommendationSeed[];
  recentlyLoved: RecommendationSeed[];
  discoveryRotationIndex: number;
  feedRotationCount: number;
  /** When the listener's mixes were last built, and for which day and refresh. */
  mixesBuiltAt: number;
  mixesBuiltFor: string;
  previousCoverMap: Record<string, string>;
  trendingSeeds: TrendingSeed[];
  trendingForYou: RecommendationSeed | null;
  topSongs: RecommendationSeed[];
  topArtists: RecommendationSeed[];
  hiddenGems: RecommendationSeed[];
  forgottenFavorites: RecommendationSeed[];
  forgottenFavoritesShownAt: Record<string, number>;
  songMixes: RecommendationSeed[];
  moodAndVibeMixes: RecommendationSeed[];
  newReleases: RecommendationSeed[];
  hitsAndFormats: RecommendationSeed[];
  similarArtistGroups: SimilarArtistGroup[];
  
  readiness: RecommendationReadinessResult | null;
  listeningDNA: ListeningDNA | null;
  tasteSnapshots: TasteSnapshot[];
  tasteDriftLevel: TasteDriftLevel;
  tasteDriftDetected: boolean;
  fatigueTracker: Record<string, FatigueRecord>;
  listeningEventsCountSinceBuild: number;

  generatedAt: number | null;
  lastRecommendationBuild: number | null;
  lastEvolvedDate: string | null;
  lastEvolvedSeed: number | null;
  analyticsVersion: number;
  
  isHydrated: boolean;
}

export interface RecommendationsActions {
  generateRecommendations: (options?: { forceRotation?: boolean }) => Promise<void>;
  evolveDailyFeedIfNeeded: (force?: boolean) => Promise<boolean>;
  notifyListeningActivity: () => void;
  resetRecommendations: () => void;
  refreshTrendingIfNeeded: () => Promise<void>;
  refreshDiscover: (forceNext?: boolean) => Promise<void>;
  refreshAfterReconnect: () => Promise<void>;
  startPeriodicPreload: () => void;
  registerRecommendationShown: (seedId: string) => void;
  registerRecommendationClick: (seedId: string, action?: 'play' | 'like' | 'complete') => void;
  incrementListeningEvent: () => void;
  
  // Playback Intelligence Architecture Hooks
  getArtistSkipRate: (artist: string) => number;
  getTrackSkipRate: (trackId: string) => number;
}

export const useRecommendationsStore = create<RecommendationsState & RecommendationsActions>()(
  persist(
    (set, get) => ({
      // State
      featuredHeroMix: null,
      onRepeat: null,
      repeatRewind: null,
      discoverWeekly: null,
      deepCuts: null,
      timeMix: null,
      dailyMixes: [],
      madeForYou: [],
      rediscover: [],
      becauseYouLike: [],
      recentlyLoved: [],
      discoveryRotationIndex: 0,
      feedRotationCount: 0,
      mixesBuiltAt: 0,
      mixesBuiltFor: '',
      previousCoverMap: {},
      trendingSeeds: getDiscoverySlice(0, 4).map(item => ({
        type: 'playlist',
        id: item.id,
        title: item.title,
        image: item.defaultArtwork,
        source: item.source,
        fetchedAt: Date.now(),
        query: item.query,
        reason: item.reason,
      })),
      trendingForYou: null,
      topSongs: [],
      topArtists: [],
      hiddenGems: [],
      forgottenFavorites: [],
      forgottenFavoritesShownAt: {},
      songMixes: [],
      moodAndVibeMixes: [],
      newReleases: [],
      hitsAndFormats: [],
      similarArtistGroups: [],
      
      readiness: null,
      listeningDNA: null,
      tasteSnapshots: [],
      tasteDriftLevel: 'none',
      tasteDriftDetected: false,
      fatigueTracker: {},
      listeningEventsCountSinceBuild: 0,

      generatedAt: null,
      lastRecommendationBuild: null,
      lastEvolvedDate: null,
      lastEvolvedSeed: null,
      analyticsVersion: 0,
      
      isHydrated: true,

      // Actions
      generateRecommendations: async (options?: { forceRotation?: boolean }) => {
        const analytics = useAnalyticsStore.getState();
        const { artistAffinities, trackAffinities, history, analyticsVersion, artistCache } = analytics;
        const state = get();
        const rotationOffset = (state.feedRotationCount || 0) + (options?.forceRotation ? 1 : 0);
        const prevCovers = state.previousCoverMap || {};

        const historyLength = history.length;

        try {
          // Initialize daily evolution context and personalized signals
          const context = DailyFeedEvolutionService.getContext();
          const signals = DailyFeedEvolutionService.collectPersonalizedSignals(context);
          const cleanHistory = signals.history;

          // 1. Build Taste Clusters with boosted affinities (incorporating likes, YT likes, downloads & favorite artists)
          const clusters = buildTasteClusters(signals.boostedArtistAffinities, cleanHistory, artistCache);
          const primaryCluster = clusters[0]?.name || 'My Favorites';
          const secondaryCluster = clusters[1]?.name || null;

          // 2. Compute Listening DNA
          const listeningDNA = calculateListeningDNA(
            history,
            artistAffinities,
            primaryCluster,
            secondaryCluster
          );

          // 3. Tiers & Taste Snapshots (Tier 4 / history.length > 100 only)
          let updatedSnapshots = [...(state.tasteSnapshots || [])];
          let tasteDriftLevel: TasteDriftLevel = 'none';
          let tasteDriftDetected = false;

          const sortedTopArtists = Object.keys(artistAffinities)
            .map((key) => ({ name: key, score: artistAffinities[key].score }))
            .sort((a, b) => b.score - a.score)
            .slice(0, 5)
            .map(a => a.name);

          if (historyLength > 100) {
            const oneWeekMs = 7 * 24 * 60 * 60 * 1000;
            const lastSnapshot = updatedSnapshots[updatedSnapshots.length - 1];
            
            const sortedTopAlbums = Object.keys(analytics.albumAffinities)
              .map((key) => ({ name: key, score: analytics.albumAffinities[key].score }))
              .sort((a, b) => b.score - a.score)
              .slice(0, 5)
              .map(a => a.name);

            const sortedTopTracks = Object.keys(trackAffinities)
              .map((key) => ({ name: key, score: trackAffinities[key].score }))
              .sort((a, b) => b.score - a.score)
              .slice(0, 5)
              .map(a => a.name);

            if (!lastSnapshot || Date.now() - lastSnapshot.timestamp > oneWeekMs) {
              const snapshot = createTasteSnapshot(
                sortedTopArtists,
                sortedTopAlbums,
                sortedTopTracks,
                primaryCluster,
                listeningDNA.completionRate,
                listeningDNA.skipRate
              );
              updatedSnapshots.push(snapshot);
              if (updatedSnapshots.length > 12) {
                updatedSnapshots = updatedSnapshots.slice(updatedSnapshots.length - 12);
              }
            }

            // Detect Taste Drift
            tasteDriftLevel = detectTasteDrift(sortedTopArtists, updatedSnapshots);
            tasteDriftDetected = tasteDriftLevel !== 'none' && tasteDriftLevel !== 'minor';
          }

          let dailyMixes: RecommendationSeed[] = [];
          let becauseYouLike: RecommendationSeed[] = [];
          let rediscover: RecommendationSeed[] = [];
          let recentlyLoved: RecommendationSeed[] = [];
          let madeForYou: RecommendationSeed[] = [];
          let trendingForYou: RecommendationSeed | null = null;
          let topSongs: RecommendationSeed[] = [];
          let topArtists: RecommendationSeed[] = [];
          let hiddenGems: RecommendationSeed[] = [];
          let forgottenFavorites: RecommendationSeed[] = [];

          // Deduplication Pools
          const globalTrackPool = new Set<string>();
          const globalArtistPool = new Set<string>();

          // Authoritative recommendation readiness calculation
          const readiness = calculateRecommendationReadiness(analytics);
          const hasStarterPersonalSignals =
            cleanHistory.length >= 2 ||
            signals.likedTracks.length >= 2 ||
            signals.libraryPool.length >= 2 ||
            Object.keys(signals.boostedArtistAffinities).length >= 2;

          if (!readiness.isReady && !hasStarterPersonalSignals) {
            // Cold Start with minimal signals: dynamically build and hydrate discovery seeds
            dailyMixes = [];
            trendingForYou = null;
            madeForYou = [];
            rediscover = [];
            becauseYouLike = [];
            recentlyLoved = [];
            hiddenGems = [];
            forgottenFavorites = [];

            topSongs = [];
            topArtists = [];
          } else {
            // Personalized Mix Generation (Starter personalization from early signals + full suite once ready)
            console.log(`[RecommendationsStore] Generating dynamic personalized music feed (ready=${readiness.isReady}, rotation=${rotationOffset}).`);

            // Generate Top Songs (Top 25) from trackAffinities or history fallback
            const rankedTrackEntries = Object.keys(trackAffinities)
              .map((id) => {
                const aff = trackAffinities[id];
                const match = cleanHistory.find(h => h.id === id);
                if (match && !isMusicOnlyCandidate(match)) return null;
                const score = aff.playCount + (aff.completionCount * 2) + (aff.totalListenMs / 600000) + ((aff.likedCount || 0) * 3) - aff.skipCount;
                return { id, score, match };
              })
              .filter((item): item is { id: string; score: number; match: HistoryEntry | undefined } => !!item && item.score > 0)
              .sort((a, b) => b.score - a.score)
              .slice(0, 25);

            topSongs = rankedTrackEntries.map(({ id, score, match }) => ({
              type: 'track',
              id,
              title: match?.title || id,
              artistName: match?.artist || 'Unknown Artist',
              image: match?.art || undefined,
              score,
              reason: `Your top track. Played ${trackAffinities[id].playCount} times recently with ${trackAffinities[id].completionCount} completions.`,
              confidence: 99
            }));

            topSongs.forEach(s => globalTrackPool.add(s.id));

            // Top Artists This Month (last 30 days of music history + affinity boosts)
            const thirtyDaysAgo = Date.now() - 30 * 24 * 60 * 60 * 1000;
            const monthlyHistory = cleanHistory.filter(h => h.playedAt >= thirtyDaysAgo);

            const monthlyArtistPlays = new Map<string, { playCount: number; completionCount: number; listenTimeMs: number }>();
            monthlyHistory.forEach(h => {
              const names = splitArtistNames(h.artist);
              names.forEach(name => {
                const current = monthlyArtistPlays.get(name) || { playCount: 0, completionCount: 0, listenTimeMs: 0 };
                current.playCount += 1;
                if (h.completionRatio >= 0.85 || !h.skipped) {
                  current.completionCount += 1;
                }
                current.listenTimeMs += h.positionMs || 0;
                monthlyArtistPlays.set(name, current);
              });
            });

            const rankedArtists = Array.from(monthlyArtistPlays.entries())
              .map(([name, data]) => {
                const score = data.playCount + (data.completionCount * 2) + (data.listenTimeMs / 600000);
                return { name, score };
              })
              .sort((a, b) => b.score - a.score)
              .slice(0, 10);

            topArtists = rankedArtists.map(({ name, score }) => {
              const match = cleanHistory.find(h => splitArtistNames(h.artist).includes(name));
              return {
                type: 'artist',
                id: artistCache[name]?.id || match?.artistId || name,
                title: name,
                image: artistCache[name]?.image || match?.art || undefined,
                score,
                reason: `Top artist this month. Play score of ${score.toFixed(1)}.`,
                confidence: 95
              };
            });

            // 1. Daily Evolved Mixes (listening history, YT likes, downloads, language spotlight & rotating covers)
            const personalDaily = DailyFeedEvolutionService.generateEvolvedDailyMixes(
              context,
              signals,
              clusters,
              globalTrackPool,
              rotationOffset,
              prevCovers
            );
            dailyMixes = personalDaily;

            const firstDaily = personalDaily[0];
            if (firstDaily && firstDaily.seedArtists) {
              firstDaily.seedArtists.forEach(art => globalArtistPool.add(art.toLowerCase().trim()));
            }

            const rawBYL = generateBecauseYouLike(
              signals.boostedArtistAffinities,
              cleanHistory,
              artistCache,
              topSongs,
              rotationOffset
            );
            becauseYouLike = rawBYL.filter(s => {
              const artName = s.title.toLowerCase().trim();
              if (globalArtistPool.has(artName)) return false;
              globalArtistPool.add(artName);
              return true;
            });

            // Specialized Recommendation Models
            const extraPool = [...signals.likedTracks, ...signals.libraryPool];
            const madeForYouSeed = generateMadeForYou(trackAffinities, cleanHistory, signals.boostedArtistAffinities, artistCache);
            const onRepeatSeed = generateOnRepeat(cleanHistory, trackAffinities);
            const repeatRewindSeed = generateRepeatRewind(cleanHistory, trackAffinities);
            const discoverWeeklySeed = generateDiscoverWeekly(cleanHistory, signals.boostedArtistAffinities, extraPool, rotationOffset);
            const deepCutsSeed = generateDeepCuts(cleanHistory, signals.boostedArtistAffinities, artistCache, extraPool, rotationOffset);
            const timeMixSeed = generateContextualTimeMix(cleanHistory, analytics.activeHoursMap, extraPool, rotationOffset);

            madeForYou = [
              ...(madeForYouSeed.tracks && madeForYouSeed.tracks.length > 0 ? [madeForYouSeed] : []),
              ...(onRepeatSeed ? [onRepeatSeed] : []),
              ...(repeatRewindSeed ? [repeatRewindSeed] : []),
              discoverWeeklySeed,
              deepCutsSeed,
              timeMixSeed,
            ];

            // Track Deduplication Loops protection
            const rawRecentlyLoved = generateRecentlyLoved(cleanHistory, trackAffinities);
            recentlyLoved = rawRecentlyLoved.filter(s => {
              if (globalTrackPool.has(s.id)) return false;
              globalTrackPool.add(s.id);
              return true;
            });

            const rawRediscover = generateRediscover(cleanHistory);
            rediscover = rawRediscover.filter(s => !globalTrackPool.has(s.id));

            // Hidden Gems & Forgotten Favorites
            const excludeTrackIds = new Set<string>();
            topSongs.forEach(s => excludeTrackIds.add(s.id));
            recentlyLoved.forEach(s => excludeTrackIds.add(s.id));
            rediscover.forEach(s => excludeTrackIds.add(s.id));

            hiddenGems = generateHiddenGems(trackAffinities, cleanHistory, excludeTrackIds);
            forgottenFavorites = generateForgottenFavorites(trackAffinities, cleanHistory, state.forgottenFavoritesShownAt || {});
          }

          // 3. Build rich dynamic music categories (Song Mixes, Moods, New Releases, Hits/Long Listen, Similar to Artist #1/#2)
          const signal = listeningSignal(
            analytics.totalHistoryCount || historyLength,
            signals.likedTracks.length + signals.libraryPool.length
          );
          const allCategories = buildDynamicHomeCategories({
            history: cleanHistory,
            trackAffinities,
            boostedArtistAffinities: signals.boostedArtistAffinities,
            artistCache,
            likedTracks: signals.likedTracks,
            libraryPool: signals.libraryPool,
            preferredLanguages: signals.preferredLanguages,
            preferredGenres: signals.preferredGenres,
            onboardingArtists: signals.onboardingArtists,
            clusters,
            rotationOffset,
            daySeed: context.daySeed,
            previousCovers: prevCovers,
          });
          // Shelves that Home does not show yet are not worth a search.
          const shelfFor = (shelf: string, seeds: HomeSeedWithMeta[], count: number, previous: RecommendationSeed[]) =>
            isShelfUnlocked(shelf, signal)
              ? keepLastLive(rotateShelf(seeds, count, context.daySeed + rotationOffset), previous)
              : [];
          const dynamicCategories = {
            songMixes: shelfFor('song_mixes', allCategories.songMixes, 4, state.songMixes),
            moodAndVibeMixes: shelfFor('mood_mixes', allCategories.moodAndVibeMixes, 5, state.moodAndVibeMixes),
            newReleases: shelfFor('new_releases', allCategories.newReleases, 4, state.newReleases),
            hitsAndFormats: shelfFor('hits_and_formats', allCategories.hitsAndFormats, 4, state.hitsAndFormats),
            similarArtistGroups: allCategories.similarArtistGroups
              .filter((_, index) => isShelfUnlocked(`similar_${index + 1}`, signal))
              .map((group) => ({
                ...group,
                items: keepLastLive(
                  group.items,
                  state.similarArtistGroups?.find((last) => last.id === group.id)?.items
                ),
              })),
          };

          // 4. Rotate Discovery Seeds using history artists + languages + genres + moods
          const topArtistNamesForDiscover = Object.keys(signals.boostedArtistAffinities || {})
            .sort((a, b) => (signals.boostedArtistAffinities[b]?.score || 0) - (signals.boostedArtistAffinities[a]?.score || 0))
            .slice(0, 5);
          const rawTrendingSeeds: TrendingSeed[] = DailyFeedEvolutionService.rotateDailyDiscovery(
            context,
            signals.preferredLanguages,
            state.discoveryRotationIndex + rotationOffset,
            topArtistNamesForDiscover,
            signals.preferredGenres
          );

          let rawHeroMix = DailyFeedEvolutionService.generateDailyHero(
            context,
            signals,
            clusters,
            globalTrackPool,
            rotationOffset,
            options?.forceRotation ? (state.featuredHeroMix?.image || prevCovers[state.featuredHeroMix?.id || '']) : null
          );

          // The mixes on screen stay until better ones are ready.
          const isWeekly = (seed: RecommendationSeed) => seed.id === 'mix-discover-weekly';
          const lastDiscovery = state.madeForYou?.find((seed) => isWeekly(seed) && seed.built) || null;
          const applyMixes = (
            daily: RecommendationSeed[], liked: RecommendationSeed[], hero: RecommendationSeed | null, weekly: RecommendationSeed | null
          ) => {
            if (daily.length) dailyMixes = daily;
            if (liked.length) becauseYouLike = liked;
            if (hero) {
              rawHeroMix = hero as typeof rawHeroMix;
              dynamicCategories.songMixes = dynamicCategories.songMixes.filter((seed) => seed.id !== 'song-mix-supermix');
            }
            madeForYou = [...(weekly ? [weekly] : []), ...madeForYou.filter((seed) => !isWeekly(seed))];
          };
          const lastHero = state.featuredHeroMix?.built ? state.featuredHeroMix : null;
          const hasMixes = !!lastHero || !!state.dailyMixes?.[0]?.built;
          if (hasMixes) {
            applyMixes(
              state.dailyMixes.filter((seed) => seed.built),
              state.becauseYouLike.filter((seed) => seed.built),
              lastHero,
              lastDiscovery
            );
          }

          // Fatigue Filter & Immediate Phase 1 Commit (zero network wait for fast 0ms Home rendering)
          const currentTracker = state.fatigueTracker || {};
          const filterFatigue = (seed: RecommendationSeed) => {
            const record = currentTracker[seed.id];
            return !record || !isSeedFatigued(record);
          };

          const builtAtImmediate = Date.now();
          lastAutoBuildTimestamp = builtAtImmediate;

          set({
            featuredHeroMix: rawHeroMix,
            onRepeat: madeForYou.find(s => s.id === 'mix-on-repeat') || null,
            repeatRewind: madeForYou.find(s => s.id === 'mix-repeat-rewind') || null,
            discoverWeekly: madeForYou.find(s => s.id === 'mix-discover-weekly') || null,
            deepCuts: madeForYou.find(s => s.id === 'mix-deep-cuts') || null,
            timeMix: madeForYou.find(s => s.id.startsWith('time-')) || null,
            dailyMixes: dailyMixes.filter(filterFatigue),
            madeForYou: madeForYou.filter(filterFatigue),
            becauseYouLike: becauseYouLike.filter(filterFatigue),
            rediscover: rediscover.filter(filterFatigue),
            recentlyLoved: recentlyLoved.filter(filterFatigue),
            hiddenGems: hiddenGems.filter(filterFatigue),
            forgottenFavorites: forgottenFavorites.filter(filterFatigue),
            songMixes: dynamicCategories.songMixes.filter(filterFatigue),
            moodAndVibeMixes: dynamicCategories.moodAndVibeMixes.filter(filterFatigue),
            newReleases: dynamicCategories.newReleases.filter(filterFatigue),
            hitsAndFormats: dynamicCategories.hitsAndFormats.filter(filterFatigue),
            similarArtistGroups: dynamicCategories.similarArtistGroups,
            trendingSeeds: rawTrendingSeeds,
            trendingForYou,
            topSongs,
            topArtists,
            readiness,
            listeningDNA,
            tasteSnapshots: updatedSnapshots,
            tasteDriftLevel,
            tasteDriftDetected,
            generatedAt: builtAtImmediate,
            lastRecommendationBuild: builtAtImmediate,
            lastEvolvedDate: context.dateString,
            lastEvolvedSeed: context.daySeed,
            analyticsVersion,
          });

          const plays = analytics.totalHistoryCount || historyLength;
          const mixesFor = `${localDay()}-${rotationOffset}`;
          let mixesBuiltAt = state.mixesBuiltAt || 0;
          let mixesBuiltFor = state.mixesBuiltFor || '';
          if (!hasMixes || mixesFor !== mixesBuiltFor || Date.now() - mixesBuiltAt > mixLifetime(plays)) {
            const mixes = await buildTasteMixSet({
              taste: {
                history: history.filter(isMusicOnlyCandidate),
                liked: signals.likedTracks,
                saved: signals.libraryPool,
              },
              chosenArtists: signals.onboardingArtists.map((artist) => artist.name),
              online: isOnlineNow(),
              rotation: rotationOffset,
              previousDiscovery: lastDiscovery,
            }).catch((error) => {
              console.warn('[RecommendationsStore] Mixes could not be built:', error);
              return null;
            });
            if (mixes) {
              applyMixes(mixes.dailyMixes, mixes.becauseYouLike, mixes.hero, mixes.discoverWeekly);
              dynamicCategories.similarArtistGroups = withSimilarSongs(dynamicCategories.similarArtistGroups, mixes);
              mixesBuiltAt = Date.now();
              mixesBuiltFor = mixesFor;
              set({
                featuredHeroMix: rawHeroMix,
                dailyMixes,
                becauseYouLike,
                madeForYou,
                songMixes: dynamicCategories.songMixes,
                similarArtistGroups: dynamicCategories.similarArtistGroups,
                discoverWeekly: madeForYou.find(isWeekly) || null,
                feedRotationCount: rotationOffset,
                mixesBuiltAt,
                mixesBuiltFor,
              });
            }
          }

          // Phase 2: Background live artwork resolution & cover rotation
          const resolveListArtworks = async (list: RecommendationSeed[], idxSeed: number = 0) => {
            const result: RecommendationSeed[] = [];
            for (let i = 0; i < list.length; i++) {
              const seed = list[i];
              const resolvedSeed = await resolveSeedArtworkAsync(
                seed,
                cleanHistory,
                artistCache,
                rotationOffset + idxSeed + i,
                options?.forceRotation ? prevCovers[seed.id] : null,
                options?.forceRotation
              );
              result.push(resolvedSeed);
            }
            return result;
          };

          const [
            resolvedDailyMixes,
            resolvedBecauseYouLike,
            resolvedRediscover,
            resolvedRecentlyLoved,
            resolvedMadeForYou,
            resolvedTopSongs,
            resolvedTopArtists,
            resolvedHiddenGems,
            resolvedForgottenFavorites,
            resolvedSongMixes,
            resolvedMoodMixes,
            resolvedNewReleases,
            resolvedHitsAndFormats,
            resolvedSimilarGroups,
            resolvedTrendingSeeds,
            heroMix,
          ] = await Promise.all([
            resolveListArtworks(dailyMixes, 1),
            resolveListArtworks(becauseYouLike, 3),
            resolveListArtworks(rediscover, 5),
            resolveListArtworks(recentlyLoved, 7),
            resolveListArtworks(madeForYou, 9),
            resolveListArtworks(topSongs, 11),
            resolveListArtworks(topArtists, 13),
            resolveListArtworks(hiddenGems, 15),
            resolveListArtworks(forgottenFavorites, 17),
            resolveListArtworks(dynamicCategories.songMixes, 19),
            resolveListArtworks(dynamicCategories.moodAndVibeMixes, 21),
            resolveListArtworks(dynamicCategories.newReleases, 23),
            resolveListArtworks(dynamicCategories.hitsAndFormats, 25),
            Promise.all(
              dynamicCategories.similarArtistGroups.map(async (grp, gIdx) => ({
                ...grp,
                items: await resolveListArtworks(grp.items, 30 + gIdx * 4),
              }))
            ),
            Promise.all(
              rawTrendingSeeds.map((seed, idx) =>
                resolveTrendingSeedLiveAsync(
                  seed,
                  cleanHistory,
                  artistCache,
                  rotationOffset + idx,
                  options?.forceRotation ? prevCovers[seed.id] : null,
                  options?.forceRotation
                )
              )
            ),
            resolveSeedArtworkAsync(
              rawHeroMix,
              cleanHistory,
              artistCache,
              rotationOffset,
              options?.forceRotation ? (state.featuredHeroMix?.image || prevCovers[rawHeroMix.id]) : null
            ),
          ]);

          dailyMixes = resolvedDailyMixes;
          becauseYouLike = resolvedBecauseYouLike;
          rediscover = resolvedRediscover;
          recentlyLoved = resolvedRecentlyLoved;
          madeForYou = resolvedMadeForYou;
          topSongs = resolvedTopSongs;
          topArtists = resolvedTopArtists;
          hiddenGems = resolvedHiddenGems;
          forgottenFavorites = resolvedForgottenFavorites;
          const trendingSeeds = resolvedTrendingSeeds;

          const onRepeatSeed = madeForYou.find(s => s.id === 'mix-on-repeat') || null;
          const repeatRewindSeed = madeForYou.find(s => s.id === 'mix-repeat-rewind') || null;
          const discoverWeeklySeed = madeForYou.find(s => s.id === 'mix-discover-weekly') || null;
          const deepCutsSeed = madeForYou.find(s => s.id === 'mix-deep-cuts') || null;
          const timeMixSeed = madeForYou.find(s => s.id.startsWith('time-')) || null;

          // Record new cover history for future non-repeating rotations
          const nextCoverMap: Record<string, string> = { ...prevCovers };
          if (heroMix.image) nextCoverMap[heroMix.id] = heroMix.image;
          for (const seed of [
            ...dailyMixes,
            ...madeForYou,
            ...becauseYouLike,
            ...trendingSeeds,
            ...resolvedSongMixes,
            ...resolvedMoodMixes,
            ...resolvedNewReleases,
            ...resolvedHitsAndFormats,
          ]) {
            if (seed?.id && seed?.image) {
              nextCoverMap[seed.id] = seed.image;
            }
          }

          const builtAt = Date.now();
          lastAutoBuildTimestamp = builtAt;

          set({
            featuredHeroMix: heroMix,
            onRepeat: onRepeatSeed,
            repeatRewind: repeatRewindSeed,
            discoverWeekly: discoverWeeklySeed,
            deepCuts: deepCutsSeed,
            timeMix: timeMixSeed,
            dailyMixes: dailyMixes.filter(filterFatigue),
            madeForYou: madeForYou.filter(filterFatigue),
            becauseYouLike: becauseYouLike.filter(filterFatigue),
            rediscover: rediscover.filter(filterFatigue),
            recentlyLoved: recentlyLoved.filter(filterFatigue),
            hiddenGems: hiddenGems.filter(filterFatigue),
            forgottenFavorites: forgottenFavorites.filter(filterFatigue),
            songMixes: resolvedSongMixes.filter(filterFatigue),
            moodAndVibeMixes: resolvedMoodMixes.filter(filterFatigue),
            newReleases: resolvedNewReleases.filter(filterFatigue),
            hitsAndFormats: resolvedHitsAndFormats.filter(filterFatigue),
            similarArtistGroups: resolvedSimilarGroups,
            trendingSeeds,
            trendingForYou,
            topSongs,
            topArtists,

            feedRotationCount: rotationOffset,
            previousCoverMap: nextCoverMap,
            readiness,
            listeningDNA,
            tasteSnapshots: updatedSnapshots,
            tasteDriftLevel,
            tasteDriftDetected,
            listeningEventsCountSinceBuild: 0,
            generatedAt: builtAt,
            lastRecommendationBuild: builtAt,
            lastEvolvedDate: context.dateString,
            lastEvolvedSeed: context.daySeed,
            analyticsVersion: analyticsVersion,
          });
        } catch (error) {
          console.error('[RecommendationsStore] Error generating telemetry recommendations:', error);
        }
      },

      evolveDailyFeedIfNeeded: async (force: boolean = false) => {
        const state = get();
        const currentAnalyticsVersion = useAnalyticsStore.getState().analyticsVersion || 0;
        const todayKey = getTodayDateString();
        const isDateChanged = state.lastEvolvedDate !== todayKey;
        const isStale = !state.generatedAt || Date.now() - (state.generatedAt || 0) > 30 * 60 * 1000;
        const isCold = !state.trendingSeeds || state.trendingSeeds.length === 0;
        const hasNewActivity = currentAnalyticsVersion !== (state.analyticsVersion || 0);

        if (force || isDateChanged || isStale || isCold || hasNewActivity) {
          console.info(
            `[RecommendationsStore] Evolving feed (dateChanged=${isDateChanged}, isStale=${isStale}, isCold=${isCold}, hasNewActivity=${hasNewActivity}, force=${force})`
          );
          await state.generateRecommendations({ forceRotation: force });
          return true;
        }
        return false;
      },

      notifyListeningActivity: () => {
        set((state) => ({
          listeningEventsCountSinceBuild: state.listeningEventsCountSinceBuild + 1,
        }));

        if (activityDebounceTimer) {
          clearTimeout(activityDebounceTimer);
        }
        // Home is rebuilt when the app is opened again, not behind a locked screen.
        if (AppState.currentState !== 'active') return;
        activityDebounceTimer = setTimeout(() => {
          activityDebounceTimer = null;
          if (AppState.currentState !== 'active' || Date.now() - lastAutoBuildTimestamp < 4000) {
            return;
          }
          void get().evolveDailyFeedIfNeeded(false).catch(() => {});
        }, 1200);
      },

      resetRecommendations: () => {
        set({
          featuredHeroMix: null,
          onRepeat: null,
          repeatRewind: null,
          discoverWeekly: null,
          deepCuts: null,
          timeMix: null,
          dailyMixes: [],
          madeForYou: [],
          rediscover: [],
          becauseYouLike: [],
          recentlyLoved: [],
          trendingSeeds: [],
          trendingForYou: null,
          topSongs: [],
          topArtists: [],
          hiddenGems: [],
          forgottenFavorites: [],
          forgottenFavoritesShownAt: {},
          songMixes: [],
          moodAndVibeMixes: [],
          newReleases: [],
          hitsAndFormats: [],
          similarArtistGroups: [],
          mixesBuiltAt: 0,
          mixesBuiltFor: '',
          readiness: null,
          listeningDNA: null,
          tasteSnapshots: [],
          tasteDriftLevel: 'none',
          tasteDriftDetected: false,
          fatigueTracker: {},
          listeningEventsCountSinceBuild: 0,
          generatedAt: null,
          lastRecommendationBuild: null,
        });
      },

      registerRecommendationShown: (seedId: string) => {
        // Increment shown count in analytics store
        useAnalyticsStore.getState().incrementShownRecommendations(1);

        set((state) => {
          const fatigue = { ...(state.fatigueTracker || {}) };
          const record = fatigue[seedId] || {
            seedId,
            recommendedCount: 0,
            ignoredCount: 0,
            lastShownAt: 0
          };
          
          const recommendedCount = record.recommendedCount + 1;
          let ignoredCount = record.ignoredCount;
          let lastShownAt = record.lastShownAt;

          // If shown 5 times without being clicked, increment ignored count and decay lock it
          if (recommendedCount >= 5) {
            ignoredCount++;
            lastShownAt = Date.now();
            console.log(`[FatigueTracker] Seed ${seedId} ignored ${ignoredCount} times. Applying decay locking.`);
          }

          fatigue[seedId] = {
            ...record,
            recommendedCount: recommendedCount >= 5 ? 0 : recommendedCount,
            ignoredCount,
            lastShownAt
          };

          // Cap fatigue tracker at 500 records: remove oldest records using lastShownAt
          const keys = Object.keys(fatigue);
          if (keys.length > 500) {
            let oldestKey = '';
            let oldestTime = Infinity;
            for (const key of keys) {
              if (fatigue[key].lastShownAt < oldestTime) {
                oldestTime = fatigue[key].lastShownAt;
                oldestKey = key;
              }
            }
            if (oldestKey) {
              delete fatigue[oldestKey];
            }
          }

          const shownAt = { ...(state.forgottenFavoritesShownAt || {}) };
          const isForgottenFavorite = state.forgottenFavorites?.some((s) => s.id === seedId);
          if (isForgottenFavorite) {
            shownAt[seedId] = Date.now();
          }

          return {
            fatigueTracker: fatigue,
            forgottenFavoritesShownAt: shownAt,
          };
        });
      },

      registerRecommendationClick: (seedId: string, action: 'play' | 'like' | 'complete' = 'play') => {
        // Increment clicked or completed recommendations in analytics store
        if (action === 'play' || action === 'like') {
          useAnalyticsStore.getState().incrementClickedRecommendations();
        } else if (action === 'complete') {
          useAnalyticsStore.getState().incrementCompletedRecommendations();
        }

        set((state) => {
          const fatigue = { ...(state.fatigueTracker || {}) };
          const record = fatigue[seedId];
          if (!record) return {};

          fatigue[seedId] = handleFatigueInteraction(record, action);
          console.log(`[FatigueTracker] Fatigue reset action: ${action} on seed ${seedId}.`);
          return { fatigueTracker: fatigue };
        });
      },

      incrementListeningEvent: () => {
        set((state) => ({
          listeningEventsCountSinceBuild: state.listeningEventsCountSinceBuild + 1
        }));
      },

      getArtistSkipRate: (artist: string) => {
        const affinities = useAnalyticsStore.getState().artistAffinities;
        const aff = affinities[artist];
        if (!aff || aff.playCount === 0) return 0;
        return aff.skipCount / aff.playCount;
      },

      getTrackSkipRate: (trackId: string) => {
        const affinities = useAnalyticsStore.getState().trackAffinities;
        const aff = affinities[trackId];
        if (!aff || aff.playCount === 0) return 0;
        return aff.skipCount / aff.playCount;
      },

      refreshDiscover: async (forceNext: boolean = false) => {
        const state = get();
        const analytics = useAnalyticsStore.getState();
        const context = DailyFeedEvolutionService.getContext();
        const signals = DailyFeedEvolutionService.collectPersonalizedSignals(context);
        const nextIndex = forceNext
          ? ((state.discoveryRotationIndex || 0) + 1)
          : (state.discoveryRotationIndex || 0);

        const topArtistNames = Object.keys(signals.boostedArtistAffinities || {})
          .sort((a, b) => (signals.boostedArtistAffinities[b]?.score || 0) - (signals.boostedArtistAffinities[a]?.score || 0))
          .slice(0, 6);

        const selectedSeeds = DailyFeedEvolutionService.rotateDailyDiscovery(
          context,
          signals.preferredLanguages,
          nextIndex,
          topArtistNames,
          signals.preferredGenres
        );

        const prevCovers = state.previousCoverMap || {};

        try {
          const updatedSeeds: TrendingSeed[] = await Promise.all(
            selectedSeeds.map(async (item, idx) => {
              const prevMatch = state.trendingSeeds?.find((s) => s.id === item.id);
              const previousImg = forceNext ? (prevMatch?.image || prevCovers[item.id] || null) : null;
              return resolveTrendingSeedLiveAsync(
                item,
                signals.history,
                analytics.artistCache || {},
                nextIndex + idx,
                previousImg,
                forceNext
              );
            })
          );

          const nextCoverMap = { ...prevCovers };
          for (const seed of updatedSeeds) {
            if (seed?.id && seed?.image) {
              nextCoverMap[seed.id] = seed.image;
            }
          }

          set({
            discoveryRotationIndex: nextIndex,
            previousCoverMap: nextCoverMap,
            trendingSeeds: updatedSeeds,
          });
        } catch (e) {
          console.warn('[RecommendationsStore] Error in refreshDiscover:', e);
        }
      },

      refreshTrendingIfNeeded: async () => {
        const state = get();
        const currentTrending = state.trendingSeeds || [];
        const oneHourMs = 60 * 60 * 1000;
        const lastFetched = currentTrending[0]?.fetchedAt || 0;
        const hasDynamicImages =
          currentTrending.length >= 3 &&
          currentTrending.every((s) => s.image && !isStaticDefaultArtwork(s.image));
        if (Date.now() - lastFetched < oneHourMs && hasDynamicImages) {
          return;
        }
        await get().refreshDiscover(false);
      },

      refreshAfterReconnect: async () => {
        forgetFailedSongs();
        const { trendingSeeds, mixesBuiltAt } = get();
        if (!hasLiveSongs(trendingSeeds) || !mixesBuiltAt) await get().generateRecommendations({ forceRotation: false });
        else await get().refreshTrendingIfNeeded();
      },

      startPeriodicPreload: () => {
        if (preloadSubscriptionInitialized) return;
        preloadSubscriptionInitialized = true;

        let pendingPreload: number | undefined;
        let isPreloading = false;
        let retries = 0;
        // A new install has nothing saved to show, so it keeps trying until songs arrive
        const retryIfEmpty = () => {
          if (songRetryTimer) clearTimeout(songRetryTimer);
          songRetryTimer = null;
          if (hasLiveSongs(get().trendingSeeds)) {
            retries = 0;
            return;
          }
          if (retries >= SONG_RETRY_MS.length) return;
          songRetryTimer = setTimeout(() => {
            songRetryTimer = null;
            if (hasLiveSongs(get().trendingSeeds)) return;
            if (AppState.currentState && AppState.currentState !== "active") return;
            forgetFailedSongs();
            void checkAndPreload(true);
          }, SONG_RETRY_MS[retries++]);
        };
        const checkAndPreload = async (always = false) => {
          if (isPreloading || (AppState.currentState && AppState.currentState !== "active")) return;
          const state = get();
          const currentAnalyticsVersion = useAnalyticsStore.getState().analyticsVersion || 0;
          const isColdOrEmpty = always || !state.generatedAt || !hasLiveSongs(state.trendingSeeds);
          const isStale = Date.now() - (state.lastRecommendationBuild || 0) > 10 * 60 * 1000;
          const hasActivity = currentAnalyticsVersion !== (state.analyticsVersion || 0);
          if (!isColdOrEmpty && !isStale && !hasActivity) return;

          isPreloading = true;
          try {
            await state.generateRecommendations({ forceRotation: false });
            await state.refreshTrendingIfNeeded();
          } catch (error) {
            console.warn("[RecommendationsStore] Preload failed:", error);
          } finally {
            isPreloading = false;
            retryIfEmpty();
          }
        };

        const schedulePreload = () => {
          if (pendingPreload !== undefined || isPreloading) return;
          pendingPreload = requestIdleTask(() => {
            pendingPreload = undefined;
            void checkAndPreload();
          });
        };

        AppState.addEventListener("change", (nextState) => {
          if (nextState === "active") {
            schedulePreload();
          } else if (pendingPreload !== undefined) {
            cancelIdleTask(pendingPreload);
            pendingPreload = undefined;
          }
        });
        schedulePreload();
      }
    }),
    {
      name: 'aura-recommendations-s12',
      storage: createJSONStorage(() => AsyncStorage),
      partialize: (state) => ({
        listeningDNA: state.listeningDNA,
        tasteSnapshots: state.tasteSnapshots,
        tasteDriftLevel: state.tasteDriftLevel,
        tasteDriftDetected: state.tasteDriftDetected,
        fatigueTracker: state.fatigueTracker,
        listeningEventsCountSinceBuild: state.listeningEventsCountSinceBuild,
        generatedAt: state.generatedAt,
        lastRecommendationBuild: state.lastRecommendationBuild,
        lastEvolvedDate: state.lastEvolvedDate,
        lastEvolvedSeed: state.lastEvolvedSeed,
        analyticsVersion: state.analyticsVersion,
        discoveryRotationIndex: state.discoveryRotationIndex,
        feedRotationCount: state.feedRotationCount,
        mixesBuiltAt: state.mixesBuiltAt,
        mixesBuiltFor: state.mixesBuiltFor,
        previousCoverMap: state.previousCoverMap,
        trendingSeeds: state.trendingSeeds,
        featuredHeroMix: state.featuredHeroMix,
        dailyMixes: state.dailyMixes,
        madeForYou: state.madeForYou,
        becauseYouLike: state.becauseYouLike,
        songMixes: state.songMixes,
        moodAndVibeMixes: state.moodAndVibeMixes,
        newReleases: state.newReleases,
        hitsAndFormats: state.hitsAndFormats,
        similarArtistGroups: state.similarArtistGroups,
        topSongs: state.topSongs,
        topArtists: state.topArtists,
      }),
      onRehydrateStorage: () => (state) => {
        if (state) {
          state.isHydrated = true;

          // Cleanse legacy aura:// placeholders from trendingSeeds
          if (Array.isArray(state.trendingSeeds)) {
            state.trendingSeeds = state.trendingSeeds.map((s) => {
              if (!s.image || s.image.startsWith('aura://')) {
                const catItem = DISCOVERY_CATALOGUE.find(d => d.id === s.id);
                return { ...s, image: catItem?.defaultArtwork || '' };
              }
              return s;
            });
          }

          // Cleanse legacy aura:// placeholders from dailyMixes and madeForYou
          const cleanseList = (list: any[]) => (list || []).map((seed: any) => {
            if (seed.image && isStaticDefaultArtwork(seed.image)) {
              const dynamic = pickDynamicSeedArtwork({ tracks: seed.tracks || [], size: 'card' });
              if (dynamic) {
                return { ...seed, image: dynamic };
              }
            }
            return seed;
          });
          state.dailyMixes = cleanseList(state.dailyMixes);
          state.madeForYou = cleanseList(state.madeForYou);
        }
      },
    }
  )
);
