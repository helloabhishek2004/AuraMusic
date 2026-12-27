import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { createCoalescedStorage } from '../../../utils/coalesced-storage';
import { PlayerTrack } from '../../player/types/player';
import { catalogTracks, catalogAlbums, catalogArtists } from '../../../data/music-catalog';
import { extractRawArtworkUrl } from '../../player/utils/track-identity';

export function splitArtistNames(artistStr: string): string[] {
  if (!artistStr) return [];
  const normalized = artistStr
    .replace(/\s+feat\.\s+/gi, ',')
    .replace(/\s+ft\.\s+/gi, ',')
    .replace(/\s+&\s+/g, ',')
    .replace(/\s+vs\.\s+/gi, ',')
    .replace(/\s*\/\s*/g, ',');
  
  return normalized
    .split(',')
    .map(name => name.trim())
    .filter(name => name.length > 0);
}

export interface HistoryEntry {
  id: string;
  title: string;
  artist: string;
  artistId: string | null;
  album: string | null;
  albumId: string | null;
  art: string | null;
  artwork?: string | null;
  duration?: number;
  position?: number;
  lastPlayed?: number;
  playedAt: number;
  positionMs: number;
  durationMs: number;
  completionRatio: number;
  skipped: boolean;
  trackSnapshot?: PlayerTrack;
  sourceContext?: {
    type?: 'album' | 'playlist' | 'search' | 'radio' | 'home' | 'local' | 'downloads' | 'queue' | 'artist' | 'autoplay';
    id?: string;
    title?: string;
  };
}


export interface AffinityMetric {
  playCount: number;
  completionCount: number;
  skipCount: number;
  totalListenMs: number;
  score: number;
  uniqueTracks?: string[];
  uniqueAlbums?: string[];
  firstPlayedAt?: number;
  lastPlayedAt?: number;
  skip15sCount?: number;
  abandonedCount?: number;
  likedCount?: number;
  playlistAddCount?: number;
  repeatCount?: number;
  shareCount?: number;
  downloadedCount?: number;
  averageListeningDuration?: number;
  listeningDurationRatio?: number;
  playbackHours?: Record<number, number>;
  playbackDays?: Record<number, number>;
  listeningStreak?: number;
}

export interface ArtistProfile {
  browseId: string;
  name: string;
  image: string;
  subscriberCount?: string | number;
  lastResolvedAt: number;
}

export interface UserTasteProfile {
  favoriteArtists: string[];
  favoriteAlbums: string[];
  activeHours: number[];
  completionRate: number;
  skipRate: number;
  explorationScore: number;
}

export interface AnalyticsState {
  history: HistoryEntry[];
  artistAffinities: Record<string, AffinityMetric>;
  albumAffinities: Record<string, AffinityMetric>;
  trackAffinities: Record<string, AffinityMetric>;
  artistCache: Record<string, { id: string; image: string }>;
  artistProfileCache?: Record<string, ArtistProfile>;
  albumCache?: Record<string, { id: string; image: string; artist?: string }>;
  userTasteProfile?: UserTasteProfile | null;
  currentSession: {
    trackId: string;
    startedAt: number;
    startPosition: number;
  } | null;
  
  // Incremental counters for taste profile
  totalHistoryCount: number;
  totalCompletedCount: number;
  totalSkippedCount: number;
  activeHoursMap: Record<number, number>;

  // Recommendation CTR & Analytics counters
  shownRecommendationsCount: number;
  clickedRecommendationsCount: number;
  completedRecommendationsCount: number;
  newSongsRecommendedCount: number;
  newSongsCompletedCount: number;

  analyticsVersion: number;
  isHydrated: boolean;

  // Push-based Computed Collections (Stable References)
  computed: {
    continueListening: HistoryEntry[];
    recentlyPlayed: HistoryEntry[];
    topArtists: (AffinityMetric & { name: string })[];
    topAlbums: (AffinityMetric & { name: string; title: string; image?: string; art?: string; artist?: string; id?: string })[];
    topTracks: (AffinityMetric & { name: string })[];
  };
}

export interface AnalyticsActions {
  addHistoryEntry: (entry: Omit<HistoryEntry, 'playedAt'>) => void;
  removeHistoryEntry: (id: string, playedAt: number) => void;
  clearHistory: () => void;
  incrementArtistAffinity: (
    key: string,
    partial: Partial<AffinityMetric> & { trackId?: string; albumName?: string; skipWithin15s?: boolean; abandoned?: boolean }
  ) => void;
  incrementAlbumAffinity: (key: string, partial: Partial<AffinityMetric> & { skipWithin15s?: boolean }) => void;
  incrementTrackAffinity: (key: string, partial: Partial<AffinityMetric> & { skipWithin15s?: boolean }) => void;
  cacheArtistDetails: (name: string, details: { id: string; image: string }) => void;
  cacheArtistProfile: (profile: ArtistProfile) => void;
  cacheAlbumDetails: (title: string, details: { id: string; image: string; artist?: string }) => void;
  rebuildTasteProfile: (force?: boolean) => void;
  rebuildComputedCollections: () => void;
  resetAnalytics: () => void;
  /** Loads listening history from the phone's database. `force` loads it again after a restore. */
  initialize: (options?: { force?: boolean }) => Promise<void>;
  setCurrentSession: (session: { trackId: string; startedAt: number; startPosition: number } | null) => void;
  setHydrated: (hydrated: boolean) => void;

  // Counter Increments
  incrementShownRecommendations: (count?: number) => void;
  incrementClickedRecommendations: () => void;
  incrementCompletedRecommendations: () => void;
  incrementNewSongsRecommended: () => void;
  incrementNewSongsCompleted: () => void;

  // Feedback Actions
  trackLiked: (trackId: string, track?: Partial<PlayerTrack>) => void;
  trackUnliked: (trackId: string, track?: Partial<PlayerTrack>) => void;
  trackAddedToPlaylist: (trackId: string, track?: Partial<PlayerTrack>) => void;
  trackRepeated: (trackId: string, track?: Partial<PlayerTrack>) => void;
  trackShared: (trackId: string, track?: Partial<PlayerTrack>) => void;
}

let isAnalyticsInitializing = false;
/** While saved history is loading, lists built from it wait until it is all there. */
let isLoadingHistory = false;

type Feedback = Partial<Pick<AffinityMetric, 'likedCount' | 'playlistAddCount' | 'repeatCount' | 'shareCount'>>;

/** Counts a like, playlist add, repeat or share towards the song, its artists and its album. */
function noteFeedback(trackId: string, feedback: Feedback, given?: Partial<PlayerTrack>) {
  const analytics = useAnalyticsStore.getState();
  let track = given?.title ? given : analytics.history.find((entry) => entry.id === trackId);
  if (!track) {
    try {
      const { queue, currentTrack } = require('../../player/store/player.store').usePlayerStore.getState();
      track = [...queue, currentTrack].find((item: any) => item?.id === trackId);
    } catch {
      // The player may not be loaded yet.
    }
  }
  if (!track) return;
  analytics.incrementTrackAffinity(trackId, feedback);
  if (track.artist) analytics.incrementArtistAffinity(track.artist, { ...feedback, trackId });
  if (track.album) analytics.incrementAlbumAffinity(track.album, feedback);
}

export const useAnalyticsStore = create<AnalyticsState & AnalyticsActions>()(
  persist(
    (set, get) => ({
      // State
      history: [],
      artistAffinities: {},
      albumAffinities: {},
      trackAffinities: {},
      artistCache: {},
      artistProfileCache: {},
      albumCache: {},
      userTasteProfile: null,
      currentSession: null,

      totalHistoryCount: 0,
      totalCompletedCount: 0,
      totalSkippedCount: 0,
      activeHoursMap: {},

      shownRecommendationsCount: 0,
      clickedRecommendationsCount: 0,
      completedRecommendationsCount: 0,
      newSongsRecommendedCount: 0,
      newSongsCompletedCount: 0,

      analyticsVersion: 0,
      isHydrated: false,

      computed: {
        continueListening: [],
        recentlyPlayed: [],
        topArtists: [],
        topAlbums: [],
        topTracks: [],
      },

      // Actions
      setHydrated: (hydrated) => set({ isHydrated: hydrated }),
      addHistoryEntry: (entry) => {
        set((state) => {
          let { newSongsRecommendedCount, newSongsCompletedCount, totalHistoryCount, totalCompletedCount, totalSkippedCount, activeHoursMap } = state;
          newSongsRecommendedCount = newSongsRecommendedCount || 0;
          newSongsCompletedCount = newSongsCompletedCount || 0;

          const isRecommendationContext = entry.sourceContext?.id && (
            entry.sourceContext.id.startsWith('daily-mix-') ||
            entry.sourceContext.id.startsWith('trending-') ||
            entry.sourceContext.id.startsWith('mix-') ||
            entry.sourceContext.id === 'rediscover' ||
            entry.sourceContext.id === 'recently-loved'
          );

          if (isRecommendationContext) {
            const isNewTrack = !state.history.some(h => h.id === entry.id);
            if (isNewTrack) {
              newSongsRecommendedCount += 1;
              if (entry.completionRatio >= 0.95 || !entry.skipped) {
                newSongsCompletedCount += 1;
              }
            }
          }

          const playedAt = Date.now();
          const hour = new Date(playedAt).getHours();
          const nextActiveHoursMap = { ...activeHoursMap, [hour]: (activeHoursMap[hour] || 0) + 1 };

          const last = state.history[0];
          if (last && last.id === entry.id) {
            // Update top entry: playedAt, positionMs, durationMs, completionRatio, skipped, and changed metadata
            const updated = [...state.history];
            
            // Adjust incremental counters if completion/skipped state changed
            const wasCompleted = last.completionRatio >= 0.9 || !last.skipped;
            const isCompleted = entry.completionRatio >= 0.9 || !entry.skipped;
            if (!wasCompleted && isCompleted) totalCompletedCount++;
            else if (wasCompleted && !isCompleted) totalCompletedCount--;

            if (!last.skipped && entry.skipped) totalSkippedCount++;
            else if (last.skipped && !entry.skipped) totalSkippedCount--;

            // PRUNE SNAPSHOT: Only store essential fields to reduce memory growth
            const rawArt = extractRawArtworkUrl(entry) || extractRawArtworkUrl(entry.trackSnapshot) || last.art || last.artwork || null;
            const posMs = entry.positionMs ?? entry.position ?? last.positionMs ?? 0;
            const durMs = entry.durationMs ?? entry.duration ?? last.durationMs ?? 0;

            const prunedSnapshot = entry.trackSnapshot ? {
              id: entry.trackSnapshot.id,
              title: entry.trackSnapshot.title,
              artist: entry.trackSnapshot.artist,
              art: rawArt || entry.trackSnapshot.art || (entry.trackSnapshot as any).artwork,
              artwork: rawArt || (entry.trackSnapshot as any).artwork || entry.trackSnapshot.art,
              album: entry.trackSnapshot.album,
              isLocal: entry.trackSnapshot.isLocal,
              source: entry.trackSnapshot.source,
            } as any : (last.trackSnapshot ? {
              ...last.trackSnapshot,
              art: rawArt || last.trackSnapshot.art,
              artwork: rawArt || (last.trackSnapshot as any).artwork,
            } : undefined);

            updated[0] = {
              ...last,
              ...entry,
              art: rawArt,
              artwork: rawArt,
              positionMs: posMs,
              position: posMs,
              durationMs: durMs,
              duration: durMs,
              playedAt,
              lastPlayed: playedAt,
              trackSnapshot: prunedSnapshot,
            };
            return { 
              history: updated, 
              newSongsRecommendedCount,
              newSongsCompletedCount,
              totalCompletedCount,
              totalSkippedCount,
              activeHoursMap: nextActiveHoursMap,
              analyticsVersion: state.analyticsVersion + 1 
            };
          }

          // New history entry
          totalHistoryCount++;
          if (entry.completionRatio >= 0.9 || !entry.skipped) totalCompletedCount++;
          if (entry.skipped) totalSkippedCount++;

          const rawArt = extractRawArtworkUrl(entry) || extractRawArtworkUrl(entry.trackSnapshot) || null;
          const posMs = entry.positionMs ?? entry.position ?? 0;
          const durMs = entry.durationMs ?? entry.duration ?? 0;

          // PRUNE SNAPSHOT: Only store essential fields to reduce memory growth
          const prunedSnapshot = entry.trackSnapshot ? {
            id: entry.trackSnapshot.id,
            title: entry.trackSnapshot.title,
            artist: entry.trackSnapshot.artist,
            art: rawArt || entry.trackSnapshot.art || (entry.trackSnapshot as any).artwork,
            artwork: rawArt || (entry.trackSnapshot as any).artwork || entry.trackSnapshot.art,
            album: entry.trackSnapshot.album,
            isLocal: entry.trackSnapshot.isLocal,
            source: entry.trackSnapshot.source,
          } as any : undefined;

          const newEntry: HistoryEntry = {
            ...entry,
            art: rawArt,
            artwork: rawArt,
            positionMs: posMs,
            position: posMs,
            durationMs: durMs,
            duration: durMs,
            playedAt,
            lastPlayed: playedAt,
            trackSnapshot: prunedSnapshot,
          };
          const newHistory = [newEntry, ...state.history].slice(0, 1000);
          
          return { 
            history: newHistory, 
            newSongsRecommendedCount,
            newSongsCompletedCount,
            totalHistoryCount,
            totalCompletedCount,
            totalSkippedCount,
            activeHoursMap: nextActiveHoursMap,
            analyticsVersion: state.analyticsVersion + 1 
          };
        });
        
        // Push architecture: Rebuild collections when history changes
        get().rebuildComputedCollections();

        if (get().history.length % 5 === 0) {
            get().rebuildTasteProfile();
        }
      },

      removeHistoryEntry: (id, playedAt) => {
        set((state) => {
            const entry = state.history.find(e => e.id === id && e.playedAt === playedAt);
            if (!entry) return state;

            let { totalHistoryCount, totalCompletedCount, totalSkippedCount, activeHoursMap } = state;
            totalHistoryCount = Math.max(0, totalHistoryCount - 1);
            if (entry.completionRatio >= 0.9 || !entry.skipped) totalCompletedCount = Math.max(0, totalCompletedCount - 1);
            if (entry.skipped) totalSkippedCount = Math.max(0, totalSkippedCount - 1);
            
            const hour = new Date(entry.playedAt).getHours();
            const nextActiveHoursMap = { ...activeHoursMap, [hour]: Math.max(0, (activeHoursMap[hour] || 0) - 1) };

            return {
                history: state.history.filter((e) => !(e.id === id && e.playedAt === playedAt)),
                totalHistoryCount,
                totalCompletedCount,
                totalSkippedCount,
                activeHoursMap: nextActiveHoursMap,
                analyticsVersion: state.analyticsVersion + 1
            };
        });
        get().rebuildComputedCollections();
        get().rebuildTasteProfile(true);
      },

      clearHistory: () => {
        set((state) => ({ 
          history: [], 
          totalHistoryCount: 0,
          totalCompletedCount: 0,
          totalSkippedCount: 0,
          activeHoursMap: {},
          analyticsVersion: state.analyticsVersion + 1 
        }));
        get().rebuildComputedCollections();
        get().rebuildTasteProfile(true);
      },

      incrementArtistAffinity: (key, partial) => {
        set((state) => {
          const artists = splitArtistNames(key);
          const nextAffinities = { ...state.artistAffinities };

          for (const artist of artists) {
            const existing = nextAffinities[artist] || {
              playCount: 0,
              completionCount: 0,
              skipCount: 0,
              totalListenMs: 0,
              score: 0,
              uniqueTracks: [],
              uniqueAlbums: [],
              firstPlayedAt: Date.now(),
              lastPlayedAt: Date.now(),
              skip15sCount: 0,
              abandonedCount: 0,
              likedCount: 0,
              playlistAddCount: 0,
              repeatCount: 0,
              shareCount: 0,
            };

            const uniqueTracks = [...(existing.uniqueTracks || [])];
            if (partial.trackId && !uniqueTracks.includes(partial.trackId)) {
              uniqueTracks.push(partial.trackId);
            }

            const uniqueAlbums = [...(existing.uniqueAlbums || [])];
            if (partial.albumName && !uniqueAlbums.includes(partial.albumName)) {
              uniqueAlbums.push(partial.albumName);
            }

            const playCount = existing.playCount + (partial.playCount || 0);
            const completionCount = existing.completionCount + (partial.completionCount || 0);
            const skipCount = existing.skipCount + (partial.skipCount || 0);
            const totalListenMs = existing.totalListenMs + (partial.totalListenMs || 0);
            const skip15sCount = (existing.skip15sCount || 0) + (partial.skipWithin15s ? 1 : 0);
            const abandonedCount = (existing.abandonedCount || 0) + (partial.abandoned ? 1 : 0);
            const likedCount = Math.max(0, (existing.likedCount || 0) + (partial.likedCount || 0));
            const playlistAddCount = (existing.playlistAddCount || 0) + (partial.playlistAddCount || 0);
            const repeatCount = (existing.repeatCount || 0) + (partial.repeatCount || 0);
            const shareCount = (existing.shareCount || 0) + (partial.shareCount || 0);

            const firstPlayedAt = existing.firstPlayedAt || Date.now();
            const lastPlayedAt = partial.playCount
              ? Math.max(partial.lastPlayedAt ?? Date.now(), existing.playCount ? existing.lastPlayedAt || 0 : 0)
              : (existing.lastPlayedAt || Date.now());

            // Compute consecutive skips for same artist - only look at recent history for performance
            let consecutiveSkips = 0;
            const recentHistory = state.history.slice(0, 20);
            for (const entry of recentHistory) {
              const names = splitArtistNames(entry.artist);
              if (names.includes(artist)) {
                if (entry.skipped) {
                  consecutiveSkips++;
                } else {
                  break;
                }
              }
            }

            // Depth-based scoring components
            const playScore = playCount * 1.0;
            const listenTimeScore = (totalListenMs / 600000) * 0.5;
            const uniqueTrackBonus = uniqueTracks.length * 3.0;
            const uniqueAlbumBonus = uniqueAlbums.length * 5.0;

            const daysSinceLastPlay = (Date.now() - lastPlayedAt) / (24 * 60 * 60 * 1000);
            const recencyBonus = daysSinceLastPlay <= 1 ? 10 : daysSinceLastPlay <= 3 ? 5 : daysSinceLastPlay <= 7 ? 2 : 0;

            // Strict skip penalties and recommendation feedback signals
            const skipPenalty = (skipCount * 5.0) + (skip15sCount * 10.0) + (consecutiveSkips * 2.0) + (abandonedCount * 4.0);
            const feedbackBonuses = (likedCount * 10.0) + (playlistAddCount * 15.0) + (repeatCount * 8.0);

            const score = playScore + (completionCount * 5.0) + listenTimeScore + uniqueTrackBonus + uniqueAlbumBonus + recencyBonus + feedbackBonuses - skipPenalty;

            nextAffinities[artist] = {
              playCount,
              completionCount,
              skipCount,
              totalListenMs,
              score: Math.max(-50, score),
              uniqueTracks,
              uniqueAlbums,
              firstPlayedAt,
              lastPlayedAt,
              skip15sCount,
              abandonedCount,
              likedCount,
              playlistAddCount,
              repeatCount,
              shareCount,
            };
          }

          return {
            artistAffinities: nextAffinities,
            analyticsVersion: state.analyticsVersion + 1
          };
        });
        get().rebuildComputedCollections();
      },

      incrementAlbumAffinity: (key, partial) => {
        set((state) => {
          const existing = state.albumAffinities[key] || {
            playCount: 0,
            completionCount: 0,
            skipCount: 0,
            totalListenMs: 0,
            score: 0,
          };
          
          const playCount = existing.playCount + (partial.playCount || 0);
          const completionCount = existing.completionCount + (partial.completionCount || 0);
          const skipCount = existing.skipCount + (partial.skipCount || 0);
          const totalListenMs = existing.totalListenMs + (partial.totalListenMs || 0);
          const skip15sCount = (existing.skip15sCount || 0) + (partial.skip15sCount || (partial.skipWithin15s ? 1 : 0));
          const likedCount = Math.max(0, (existing.likedCount || 0) + (partial.likedCount || 0));
          const playlistAddCount = (existing.playlistAddCount || 0) + (partial.playlistAddCount || 0);
          const repeatCount = (existing.repeatCount || 0) + (partial.repeatCount || 0);
          const shareCount = (existing.shareCount || 0) + (partial.shareCount || 0);

          const score =
            playCount * 1.0 +
            (completionCount * 5.0) +
            (totalListenMs / 600000) * 0.5 -
            (skipCount * 5.0) -
            (skip15sCount * 10.0) +
            (likedCount * 10.0) +
            (playlistAddCount * 15.0) +
            (repeatCount * 8.0);

          const updated: AffinityMetric = {
            playCount,
            completionCount,
            skipCount,
            totalListenMs,
            score: Math.max(-50, score),
            likedCount,
            playlistAddCount,
            repeatCount,
            shareCount,
            skip15sCount,
          };

          return {
            albumAffinities: {
              ...state.albumAffinities,
              [key]: updated,
            },
            analyticsVersion: state.analyticsVersion + 1
          };
        });
        get().rebuildComputedCollections();
      },

      incrementTrackAffinity: (key, partial) => {
        set((state) => {
          const existing = state.trackAffinities[key] || {
            playCount: 0,
            completionCount: 0,
            skipCount: 0,
            totalListenMs: 0,
            score: 0,
          };
          
          const playCount = existing.playCount + (partial.playCount || 0);
          const completionCount = existing.completionCount + (partial.completionCount || 0);
          const skipCount = existing.skipCount + (partial.skipCount || 0);
          const totalListenMs = existing.totalListenMs + (partial.totalListenMs || 0);
          const skip15sCount = (existing.skip15sCount || 0) + (partial.skip15sCount || (partial.skipWithin15s ? 1 : 0));
          const likedCount = Math.max(0, (existing.likedCount || 0) + (partial.likedCount || 0));
          const playlistAddCount = (existing.playlistAddCount || 0) + (partial.playlistAddCount || 0);
          const repeatCount = (existing.repeatCount || 0) + (partial.repeatCount || 0);
          const shareCount = (existing.shareCount || 0) + (partial.shareCount || 0);
          const downloadedCount = (existing.downloadedCount || 0) + (partial.downloadedCount || 0);

          const now = Date.now();
          const firstPlayedAt = existing.firstPlayedAt || now;
          const lastPlayedAt = partial.playCount
            ? Math.max(partial.lastPlayedAt ?? now, existing.playCount ? existing.lastPlayedAt || 0 : 0)
            : (existing.lastPlayedAt || now);
          
          const hour = new Date(now).getHours();
          const day = new Date(now).getDay();
          const playbackHours = { ...(existing.playbackHours || {}), [hour]: ((existing.playbackHours || {})[hour] || 0) + 1 };
          const playbackDays = { ...(existing.playbackDays || {}), [day]: ((existing.playbackDays || {})[day] || 0) + 1 };

          // Duration Ratio (0.0 to 1.0)
          const durationRatio = playCount > 0 ? Math.min(1.0, totalListenMs / (playCount * 200000)) : 0;
          
          // Recency Score (0 to 1.0)
          const daysSinceLastPlay = (now - lastPlayedAt) / (24 * 60 * 60 * 1000);
          const recencyScore = daysSinceLastPlay <= 1 ? 1.0 : daysSinceLastPlay <= 3 ? 0.75 : daysSinceLastPlay <= 7 ? 0.5 : daysSinceLastPlay <= 14 ? 0.25 : 0;

          // User's exact mathematical scoring formula:
          // score = (playCount * 4) + (completedPlays * 5) + (listeningDurationPercent * 6) + (liked ? 15 : 0) + (downloaded ? 8 : 0) + (playlistAdds * 7) + (repeatCount * 5) + (recencyScore * 8) - (skipCount * 10)
          const score =
            (playCount * 4) +
            (completionCount * 5) +
            (durationRatio * 6) +
            (likedCount > 0 ? 15 : 0) +
            (downloadedCount > 0 ? 8 : 0) +
            (playlistAddCount * 7) +
            (repeatCount * 5) +
            (recencyScore * 8) -
            (skipCount * 10) -
            (skip15sCount * 5);

          const updated: AffinityMetric = {
            playCount,
            completionCount,
            skipCount,
            totalListenMs,
            score: Math.max(-50, score),
            likedCount,
            playlistAddCount,
            repeatCount,
            shareCount,
            downloadedCount,
            skip15sCount,
            firstPlayedAt,
            lastPlayedAt,
            listeningDurationRatio: durationRatio,
            playbackHours,
            playbackDays,
          };

          return {
            trackAffinities: {
              ...state.trackAffinities,
              [key]: updated,
            },
            analyticsVersion: state.analyticsVersion + 1
          };
        });
        get().rebuildComputedCollections();
      },

      cacheArtistDetails: (name, details) => {
        set((state) => {
          const profile: ArtistProfile = {
            browseId: details.id,
            name: name,
            image: details.image,
            lastResolvedAt: Date.now(),
          };
          return {
            artistCache: {
              ...(state.artistCache || {}),
              [name]: details,
            },
            artistProfileCache: {
              ...(state.artistProfileCache || {}),
              [name]: profile,
            },
            analyticsVersion: state.analyticsVersion + 1,
          };
        });
      },

      cacheArtistProfile: (profile) => {
        set((state) => {
          const name = profile.name;
          const details = { id: profile.browseId, image: profile.image };
          return {
            artistCache: {
              ...(state.artistCache || {}),
              [name]: details,
            },
            artistProfileCache: {
              ...(state.artistProfileCache || {}),
              [name]: profile,
            },
            analyticsVersion: state.analyticsVersion + 1,
          };
        });
      },

      cacheAlbumDetails: (title, details) => {
        set((state) => {
          return {
            albumCache: {
              ...(state.albumCache || {}),
              [title]: details,
            },
            analyticsVersion: state.analyticsVersion + 1,
          };
        });
      },

      rebuildTasteProfile: (force = false) => {
        const state = get();
        if (!force && state.history.length === 0) return;

        // Perform sorting and derivation outside of state if possible
        const sortedArtists = Object.keys(state.artistAffinities)
            .map((key) => ({ name: key, score: state.artistAffinities[key].score }))
            .sort((a, b) => b.score - a.score)
            .slice(0, 5)
            .map(a => a.name);

        const sortedAlbums = Object.keys(state.albumAffinities)
            .map((key) => ({ name: key, score: state.albumAffinities[key].score }))
            .sort((a, b) => b.score - a.score)
            .slice(0, 5)
            .map(a => a.name);

        const completionRate = state.totalHistoryCount > 0 ? state.totalCompletedCount / state.totalHistoryCount : 0;
        const skipRate = state.totalHistoryCount > 0 ? state.totalSkippedCount / state.totalHistoryCount : 0;

        const activeHours = Object.keys(state.activeHoursMap)
            .map(Number)
            .sort((a, b) => state.activeHoursMap[b] - state.activeHoursMap[a])
            .slice(0, 4);

        // Approximate exploration score without full-history iteration
        const uniqueArtistsCount = Object.keys(state.artistAffinities).length;
        const explorationScore = state.totalHistoryCount > 0 
            ? Math.min(100, Math.round((uniqueArtistsCount / state.totalHistoryCount) * 100))
            : 50;

        const userTasteProfile: UserTasteProfile = {
            favoriteArtists: sortedArtists,
            favoriteAlbums: sortedAlbums,
            activeHours,
            completionRate,
            skipRate,
            explorationScore,
        };

        set({ userTasteProfile });
      },

      rebuildComputedCollections: () => {
        if (isLoadingHistory) return;
        const state = get();
        
        // 1. Continue Listening
        const seenCL = new Set<string>();
        const continueListening = state.history
          .filter((e) => ((e.positionMs || e.position || 0) >= 30000) && e.completionRatio < 0.95 && !e.skipped)
          .sort((a, b) => (b.playedAt || b.lastPlayed || 0) - (a.playedAt || a.lastPlayed || 0))
          .filter((e) => {
            if (seenCL.has(e.id)) return false;
            seenCL.add(e.id);
            return true;
          })
          .slice(0, 10)
          .map((e) => {
            const artUrl = extractRawArtworkUrl(e) || extractRawArtworkUrl(e.trackSnapshot);
            if (artUrl && (!e.art || !e.artwork)) {
              return { ...e, art: artUrl, artwork: artUrl };
            }
            return e;
          });

        // 2. Recently Played
        const seenRP = new Set<string>();
        const recentlyPlayed = state.history
          .filter((e) => {
            if (!e.trackSnapshot && !e.title) return false;
            const durationMs = e.positionMs || e.position || 0;
            return durationMs >= 15000 && e.completionRatio >= 0.05 && !e.skipped;
          })
          .sort((a, b) => (b.playedAt || b.lastPlayed || 0) - (a.playedAt || a.lastPlayed || 0))
          .filter((e) => {
            if (seenRP.has(e.id)) return false;
            seenRP.add(e.id);
            return true;
          })
          .slice(0, 20)
          .map((e) => {
            const artUrl = extractRawArtworkUrl(e) || extractRawArtworkUrl(e.trackSnapshot);
            if (artUrl && (!e.art || !e.artwork)) {
              return { ...e, art: artUrl, artwork: artUrl };
            }
            return e;
          });


        // 3. Top Artists
        const topArtists = Object.keys(state.artistAffinities)
          .map((key) => {
            const affinity = state.artistAffinities[key];
            const cached = state.artistCache?.[key] || state.artistProfileCache?.[key];
            const histMatch = state.history.find(h => 
              h.artist?.toLowerCase().includes(key.toLowerCase()) || 
              key.toLowerCase().includes(h.artist?.toLowerCase())
            );
            const catArtist = catalogArtists.find(a => a.name.toLowerCase() === key.toLowerCase());
            const catTrack = catalogTracks.find(t => t.artist.toLowerCase() === key.toLowerCase());

            const id = cached?.id || (cached as any)?.browseId || catArtist?.id || histMatch?.artistId || key;
            const image = cached?.image || catArtist?.image || histMatch?.art || histMatch?.artwork || catTrack?.art || '';

            return {
              id,
              name: key,
              image,
              art: image,
              ...affinity,
            };
          })
          .sort((a, b) => (b.score !== a.score ? b.score - a.score : b.playCount - a.playCount))
          .slice(0, 30);

        // 4. Top Albums
        const topAlbums = Object.keys(state.albumAffinities)
          .map((key) => {
            const affinity = state.albumAffinities[key];
            const cleanKey = key.toLowerCase().trim();

            const cached = state.albumCache?.[key];
            const catAlbum = catalogAlbums.find(a => a.title.toLowerCase().trim() === cleanKey || a.id === key);
            
            // Find any played track in history containing this album to grab its song cover
            const histMatch = state.history.find(h => 
              (h.album && h.album.toLowerCase().trim() === cleanKey) ||
              (h.trackSnapshot?.album && h.trackSnapshot.album.toLowerCase().trim() === cleanKey) ||
              (h.title && h.title.toLowerCase().trim() === cleanKey)
            );
            const histArt = histMatch?.art || histMatch?.artwork || histMatch?.trackSnapshot?.art;

            const catTrack = catalogTracks.find(t => 
              (catAlbum && t.albumId === catAlbum.id)
            );

            const id = cached?.id || catAlbum?.id || histMatch?.albumId || histMatch?.id || key;
            const image = cached?.image || (histArt && !histArt.includes('placeholder') ? histArt : '') || catAlbum?.image || catTrack?.art || '';
            const artist = cached?.artist || catAlbum?.artist || histMatch?.artist || catTrack?.artist || 'Various Artists';

            return {
              id,
              title: key,
              name: key,
              artist,
              image,
              art: image,
              ...affinity,
            };
          })
          .sort((a, b) => (b.score !== a.score ? b.score - a.score : b.playCount - a.playCount))
          .slice(0, 30);

        // 5. Top Tracks
        const topTracks = Object.keys(state.trackAffinities)
          .map((key) => {
            const affinity = state.trackAffinities[key];
            const playCount = affinity.playCount || 0;
            const completionRate = playCount > 0 ? (affinity.completionCount || 0) / playCount : 0;
            const skipRate = playCount > 0 ? (affinity.skipCount || 0) / playCount : 0;

            // Try to find in history to get full metadata
            const historyMatch = state.history.find(h => h.id === key);
            // Try to find in catalog
            const catalogMatch = catalogTracks.find(t => t.id === key);
            
            const albumMatch = catalogMatch?.albumId ? catalogAlbums.find(a => a.id === catalogMatch.albumId) : null;
            const metadata = historyMatch ? {
              id: historyMatch.id,
              title: historyMatch.title,
              artist: historyMatch.artist,
              art: historyMatch.art,
              album: historyMatch.album,
              artistId: historyMatch.artistId,
              albumId: historyMatch.albumId,
              url: historyMatch.trackSnapshot?.url || '',
            } : catalogMatch ? {
              id: catalogMatch.id,
              title: catalogMatch.title,
              artist: catalogMatch.artist,
              art: catalogMatch.art,
              album: albumMatch ? albumMatch.title : null,
              artistId: catalogMatch.artistId,
              albumId: catalogMatch.albumId || null,
              url: '',
            } : {
              id: key,
              title: key,
              artist: 'Unknown Artist',
              art: null,
              album: null,
              artistId: null,
              albumId: null,
              url: '',
            };

            return {
              ...metadata,
              ...affinity,
              completionRate,
              skipRate,
              name: key,
            };
          })
          .sort((a, b) => (b.score !== a.score ? b.score - a.score : b.playCount - a.playCount))
          .slice(0, 30);

        set({
          computed: {
            continueListening,
            recentlyPlayed,
            topArtists,
            topAlbums,
            topTracks,
          }
        });

        // Background healing for artist avatars and album covers
        setTimeout(async () => {
          try {
            const { musicService } = require('../../../services/api/music');
            const artistsToHeal = topArtists.slice(0, 10);
            for (const item of artistsToHeal) {
              const currentCached = get().artistCache?.[item.name];
              if (!currentCached?.image) {
                const res = await musicService.lookupArtistByName(item.name);
                if (res?.art && res?.id) {
                  get().cacheArtistDetails(item.name, { id: res.id, image: res.art });
                }
              }
            }

            const albumsToHeal = topAlbums.slice(0, 10);
            for (const item of albumsToHeal) {
              const currentCached = get().albumCache?.[item.title];
              if (!currentCached?.image) {
                const query = item.artist && item.artist !== 'Various Artists' ? `${item.title} ${item.artist}` : item.title;
                let res = await musicService.lookupAlbumByName(query);
                if (!res?.art || res.art.includes('placeholder')) {
                  const songs = await musicService.searchSongs(query);
                  if (songs && songs[0]?.art) {
                    res = { id: songs[0].albumId || songs[0].id, art: songs[0].art, artist: songs[0].artist } as any;
                  }
                }
                if (res?.art && res?.id) {
                  get().cacheAlbumDetails(item.title, { id: res.id, image: res.art, artist: res.artist || item.artist });
                }
              }
            }
          } catch (e) {}
        }, 1000);
      },

      resetAnalytics: () => {
        set({
          history: [],
          artistAffinities: {},
          albumAffinities: {},
          trackAffinities: {},
          artistCache: {},
          artistProfileCache: {},
          userTasteProfile: null,
          currentSession: null,
          totalHistoryCount: 0,
          totalCompletedCount: 0,
          totalSkippedCount: 0,
          activeHoursMap: {},
          shownRecommendationsCount: 0,
          clickedRecommendationsCount: 0,
          completedRecommendationsCount: 0,
          newSongsRecommendedCount: 0,
          newSongsCompletedCount: 0,
          analyticsVersion: 0,
          computed: {
            continueListening: [],
            recentlyPlayed: [],
            topArtists: [],
            topAlbums: [],
            topTracks: [],
          },
        });
      },
      setCurrentSession: (currentSession) => {
        set({ currentSession });
      },
      initialize: async ({ force = false } = {}) => {
        if ((get().isHydrated && !force) || isAnalyticsInitializing) return;
        isAnalyticsInitializing = true;
        try {
          const { isNativeCoreAvailable, AuraHistory } = require('../../../services/native-core');
          if (isNativeCoreAvailable() && AuraHistory && typeof AuraHistory.getHistory === 'function') {
            const rawRoomHistory = await AuraHistory.getHistory();
            if (Array.isArray(rawRoomHistory) && rawRoomHistory.length > 0) {
              const currentHistory = get().history || [];
              const existingKeys = new Set(
                currentHistory.map((h) => `${h.id}_${Math.floor((h.playedAt || 0) / 1000)}`)
              );

              let added = 0;
              let completedCount = 0;
              let skippedCount = 0;
              isLoadingHistory = true;
              const mergedHistory = [...currentHistory];

              for (const entry of rawRoomHistory) {
                if (!entry || !entry.trackId) continue;
                const timestamp = entry.timestamp || Date.now();
                const key = `${entry.trackId}_${Math.floor(timestamp / 1000)}`;

                // JS and Room log the same listen milliseconds apart, which can straddle a second.
                const second = Math.floor(timestamp / 1000);
                const isKnown = [second - 1, second, second + 1]
                  .some((value) => existingKeys.has(`${entry.trackId}_${value}`));

                if (!isKnown) {
                  existingKeys.add(key);
                  added += 1;
                  if (added % 40 === 0) await new Promise((resolve) => setTimeout(resolve, 0));

                  const durationSec = entry.duration || 0;
                  const durationMs = durationSec > 0 ? durationSec * 1000 : (entry.listenDuration || 240000);
                  const positionMs = entry.listenDuration || 0;
                  const completed = !!entry.completed;
                  const skipped = !!entry.skipped;
                  if (completed) completedCount += 1;
                  if (skipped) skippedCount += 1;
                  const completionRatio = durationMs > 0 ? Math.min(1, positionMs / durationMs) : (completed ? 1 : 0);

                  mergedHistory.push({
                    id: entry.trackId,
                    title: entry.title || 'Unknown Title',
                    artist: entry.artist || 'Unknown Artist',
                    artistId: null,
                    album: entry.album || null,
                    albumId: null,
                    art: entry.artworkUrl || null,
                    artwork: entry.artworkUrl || null,
                    playedAt: timestamp,
                    durationMs,
                    positionMs,
                    skipped,
                    completionRatio,
                    trackSnapshot: {
                      id: entry.trackId,
                      title: entry.title || 'Unknown Title',
                      artist: entry.artist || 'Unknown Artist',
                      album: entry.album || undefined,
                      art: entry.artworkUrl || undefined,
                      duration: durationSec || Math.round(durationMs / 1000),
                      url: '',
                    }
                  });

                  // Increment track and artist affinity for Room historical record
                  get().incrementTrackAffinity(entry.trackId, {
                    playCount: 1,
                    completionCount: completed ? 1 : 0,
                    skipCount: skipped ? 1 : 0,
                    totalListenMs: positionMs,
                    lastPlayedAt: timestamp,
                  });

                  if (entry.artist) {
                    get().incrementArtistAffinity(entry.artist, {
                      playCount: 1,
                      completionCount: completed ? 1 : 0,
                      skipCount: skipped ? 1 : 0,
                      totalListenMs: positionMs,
                      lastPlayedAt: timestamp,
                      trackId: entry.trackId,
                    });
                  }

                  if (entry.album) {
                    get().incrementAlbumAffinity(entry.album, {
                      playCount: 1,
                      completionCount: completed ? 1 : 0,
                      skipCount: skipped ? 1 : 0,
                      totalListenMs: positionMs,
                      lastPlayedAt: timestamp,
                    });
                  }
                }
              }

              if (added) {
                mergedHistory.sort((a, b) => b.playedAt - a.playedAt);
                set((state) => ({
                  // Songs played while this was loading are newer than all of it.
                  history: [...state.history.filter((h) => !currentHistory.includes(h)), ...mergedHistory].slice(0, 1000),
                  totalHistoryCount: (state.totalHistoryCount || 0) + added,
                  totalCompletedCount: (state.totalCompletedCount || 0) + completedCount,
                  totalSkippedCount: (state.totalSkippedCount || 0) + skippedCount,
                }));
              }
            }
          }
        } catch (e) {
          console.warn('[AnalyticsStore] Failed to synchronize history from native Room DB:', e);
        } finally {
          isAnalyticsInitializing = false;
          isLoadingHistory = false;
        }

        // Deferred heavy re-computations
        if (get().history.length > 0) {
          get().rebuildComputedCollections();
          get().rebuildTasteProfile(true);
        }
        set({ isHydrated: true });
      },
      incrementShownRecommendations: (count = 1) => {
        set((state) => ({ shownRecommendationsCount: (state.shownRecommendationsCount || 0) + count }));
      },
      incrementClickedRecommendations: () => {
        set((state) => ({ clickedRecommendationsCount: (state.clickedRecommendationsCount || 0) + 1 }));
      },
      incrementCompletedRecommendations: () => {
        set((state) => ({ completedRecommendationsCount: (state.completedRecommendationsCount || 0) + 1 }));
      },
      incrementNewSongsRecommended: () => {
        set((state) => ({ newSongsRecommendedCount: (state.newSongsRecommendedCount || 0) + 1 }));
      },
      incrementNewSongsCompleted: () => {
        set((state) => ({ newSongsCompletedCount: (state.newSongsCompletedCount || 0) + 1 }));
      },
      trackLiked: (trackId, track) => noteFeedback(trackId, { likedCount: 1 }, track),
      trackUnliked: (trackId, track) => noteFeedback(trackId, { likedCount: -1 }, track),
      trackAddedToPlaylist: (trackId, track) => noteFeedback(trackId, { playlistAddCount: 1 }, track),
      trackRepeated: (trackId, track) => noteFeedback(trackId, { repeatCount: 1 }, track),
      trackShared: (trackId, track) => noteFeedback(trackId, { shareCount: 1 }, track),
    }),
    {
      name: 'aura-analytics',
      storage: createCoalescedStorage(),
      partialize: (state) => ({
        history: state.history,
        artistAffinities: state.artistAffinities,
        albumAffinities: state.albumAffinities,
        trackAffinities: state.trackAffinities,
        artistCache: state.artistCache || {},
        artistProfileCache: state.artistProfileCache || {},
        albumCache: state.albumCache || {},
        userTasteProfile: state.userTasteProfile || null,
        totalHistoryCount: state.totalHistoryCount || 0,
        totalCompletedCount: state.totalCompletedCount || 0,
        totalSkippedCount: state.totalSkippedCount || 0,
        activeHoursMap: state.activeHoursMap || {},
        shownRecommendationsCount: state.shownRecommendationsCount || 0,
        clickedRecommendationsCount: state.clickedRecommendationsCount || 0,
        completedRecommendationsCount: state.completedRecommendationsCount || 0,
        newSongsRecommendedCount: state.newSongsRecommendedCount || 0,
        newSongsCompletedCount: state.newSongsCompletedCount || 0,
      }),
      onRehydrateStorage: (state) => {
        return (hydratedState, error) => {
          if (!error && hydratedState) {
            // 1. Data Migration & Rehydration for existing stored history
            if (Array.isArray(hydratedState.history) && hydratedState.history.length > 0) {
              const migratedHistory = hydratedState.history.map((entry) => {
                let artworkUrl = extractRawArtworkUrl(entry) || extractRawArtworkUrl(entry.trackSnapshot);
                if (!artworkUrl && entry.id) {
                  try {
                    const { useMediaCacheStore } = require('../../cache/store/media-cache.store');
                    const cached = useMediaCacheStore.getState().getCachedTrack(entry.id);
                    if (cached?.track) {
                      artworkUrl = extractRawArtworkUrl(cached.track);
                    }
                  } catch (e) {}
                  if (!artworkUrl) {
                    const catTrack = catalogTracks.find((t: any) => t.id === entry.id);
                    if (catTrack) {
                      artworkUrl = extractRawArtworkUrl(catTrack);
                    }
                  }
                }

                const resolvedArt = artworkUrl || entry.art || entry.artwork || null;
                const pos = entry.positionMs ?? entry.position ?? 0;
                const dur = entry.durationMs ?? entry.duration ?? 0;
                const played = entry.playedAt ?? entry.lastPlayed ?? Date.now();

                return {
                  ...entry,
                  art: resolvedArt,
                  artwork: resolvedArt,
                  positionMs: pos,
                  position: pos,
                  durationMs: dur,
                  duration: dur,
                  playedAt: played,
                  lastPlayed: played,
                  trackSnapshot: entry.trackSnapshot ? {
                    ...entry.trackSnapshot,
                    art: resolvedArt || entry.trackSnapshot.art,
                    artwork: resolvedArt || (entry.trackSnapshot as any).artwork,
                  } : undefined,
                };
              });

              hydratedState.history = migratedHistory;
            }

            // 2. Rebuild computed collections once hydrated
            hydratedState.rebuildComputedCollections();

            // 3. Background Artwork Healing for Continue Listening items missing remote artwork
            setTimeout(async () => {
              try {
                const currentHistory = hydratedState.history;
                const missingArtItems = currentHistory
                  .filter(h => (!h.art && !h.artwork) || h.art === 'undefined' || h.art === 'null')
                  .slice(0, 10);

                if (missingArtItems.length === 0) return;

                const { musicService } = require('../../../services/api/music');
                let hasUpdates = false;
                const updatedHistory = [...currentHistory];

                for (const item of missingArtItems) {
                  try {
                    let fetchedArt: string | null = null;
                    if (item.title && item.artist) {
                      const searchResults = await musicService.searchSongs(`${item.title} ${item.artist}`);
                      const matched = searchResults.find((s: any) => s.id === item.id || (s.title && s.title.toLowerCase() === item.title.toLowerCase()));
                      if (matched && (matched.art || matched.thumbnail)) {
                        fetchedArt = extractRawArtworkUrl(matched);
                      }
                    }
                    if (fetchedArt) {
                      hasUpdates = true;
                      const targetIdx = updatedHistory.findIndex(h => h.id === item.id);
                      if (targetIdx !== -1) {
                        updatedHistory[targetIdx] = {
                          ...updatedHistory[targetIdx],
                          art: fetchedArt,
                          artwork: fetchedArt,
                        };
                      }
                      // Also cache in media cache store
                      try {
                        const { useMediaCacheStore } = require('../../cache/store/media-cache.store');
                        useMediaCacheStore.getState().cacheTrack({
                          id: item.id,
                          title: item.title,
                          artist: item.artist,
                          art: fetchedArt,
                          url: '',
                        });
                      } catch (e) {}
                    }
                  } catch (err) {}
                }

                if (hasUpdates) {
                  useAnalyticsStore.setState({ history: updatedHistory });
                  useAnalyticsStore.getState().rebuildComputedCollections();
                }
              } catch (e) {}
            }, 1000);
          }
        };
      },

    }
  )
);



