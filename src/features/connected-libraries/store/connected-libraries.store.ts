import { settleInterrupted } from '../utils/connection-state';
import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  CachedConnectedPlaylist,
  ConnectedProviderId,
  ConnectedServiceState,
  ExternalTrack,
  DevScenario,
  DisconnectResult,
  isYouTubeDataExpired,
  isYouTubeServiceExpired,
} from '../types/provider';
import { providerRegistry } from '../providers/registry';
import { getDevScenarioState } from '../providers/dev-mock.provider';
import { YouTubeDataCleanupService } from '../services/youtube-data-cleanup.service';
import {
  filterYouTubeLikedMusic,
  toImportedYouTubeTrack,
  YOUTUBE_LIKED_MUSIC_SOURCE,
  YOUTUBE_LIKED_MUSIC_TITLE,
} from '../services/youtube-api.service';


interface ConnectedLibrariesStoreState {
  services: Record<ConnectedProviderId, ConnectedServiceState>;
  devScenario: DevScenario;
  playlistCache: Record<string, CachedConnectedPlaylist>;
}

interface ConnectedLibrariesStoreActions {
  connectService: (providerId: ConnectedProviderId) => Promise<{ success: boolean; cancelled?: boolean; error?: string }>;
  disconnectService: (providerId: ConnectedProviderId) => Promise<DisconnectResult>;
  syncService: (providerId: ConnectedProviderId) => Promise<void>;
  refreshLikedCollection: (providerId: ConnectedProviderId) => Promise<boolean>;
  reconnectService: (providerId: ConnectedProviderId) => Promise<{ success: boolean; cancelled?: boolean; error?: string }>;
  /** Updates the apps whose last update could not get through. */
  retryFailedSyncs: () => void;
  setDevScenario: (scenario: DevScenario) => void;
  getActiveServicesCount: () => number;
  isAnySyncing: () => boolean;
  getExpiredService: () => ConnectedServiceState | null;
  getCachedPlaylist: (providerId: ConnectedProviderId, playlistId: string) => CachedConnectedPlaylist | null;
  setCachedPlaylist: (data: CachedConnectedPlaylist) => void;
  invalidatePlaylistCache: (providerId: ConnectedProviderId, playlistId: string) => void;
  invalidateProviderPlaylistCache: (providerId: ConnectedProviderId) => void;
}

const DEFAULT_SERVICES: Record<ConnectedProviderId, ConnectedServiceState> = {
  spotify: {
    providerId: 'spotify',
    status: 'not_connected',
    displayName: 'Spotify',
    playlists: [],
  },
  ytmusic: {
    providerId: 'ytmusic',
    status: 'not_connected',
    displayName: 'YouTube Music',
    playlists: [],
  },
  applemusic: {
    providerId: 'applemusic',
    status: 'not_connected',
    displayName: 'Apple Music',
    playlists: [],
  },
};

function migrateConnectedLibraries(persisted: unknown): ConnectedLibrariesStoreState {
  const state = persisted as ConnectedLibrariesStoreState;
  const service = state.services?.ytmusic;
  const likedCollection = service?.likedCollection;
  if (!likedCollection) return state;

  const cacheKey = `ytmusic:${likedCollection.externalId}`;
  const cached = state.playlistCache?.[cacheKey];
  const tracks = filterYouTubeLikedMusic(likedCollection.tracks ?? cached?.externalTracks ?? []);
  const coverUrl = tracks.find((track) => track.artworkUrl)?.artworkUrl || '';
  const musicCollection = {
    ...likedCollection,
    title: YOUTUBE_LIKED_MUSIC_TITLE,
    sourceLabel: YOUTUBE_LIKED_MUSIC_SOURCE,
    coverUrl,
    trackCount: tracks.length,
    tracks,
  };
  const playlistCache = { ...state.playlistCache };
  if (cached) {
    const musicIds = new Set(tracks.map((track) => track.externalId));
    playlistCache[cacheKey] = {
      ...cached,
      title: musicCollection.title,
      description: musicCollection.sourceLabel,
      coverUrl,
      trackCount: tracks.length,
      externalTracks: tracks,
      resolvedTracks: cached.resolvedTracks.filter((track) => musicIds.has(track.id)),
    };
  }

  return {
    ...state,
    services: { ...state.services, ytmusic: { ...service, likedCollection: musicCollection } },
    playlistCache,
  };
}

const likesCacheKey = (services: ConnectedLibrariesStoreState['services']) =>
  `ytmusic:${services?.ytmusic?.likedCollection?.externalId}`;

/**
 * Likes can run to thousands of tracks, and memory holds them three ways. Android cannot read back
 * a saved row over about 2 MB, so save one slim copy and rebuild the rest in `expandLikes`.
 */
function compactLikes<T extends Pick<ConnectedLibrariesStoreState, 'services' | 'playlistCache'>>(state: T): T {
  const key = likesCacheKey(state.services);
  const cached = state.playlistCache?.[key];
  const service = state.services?.ytmusic;
  if (!cached || !service?.likedCollection) return state;
  return {
    ...state,
    services: {
      ...state.services,
      ytmusic: { ...service, likedCollection: { ...service.likedCollection, tracks: undefined } },
    },
    playlistCache: {
      ...state.playlistCache,
      [key]: {
        ...cached,
        externalTracks: cached.externalTracks.map(
          ({ externalUrl, providerId, isAvailable, ...track }) => track as ExternalTrack
        ),
        resolvedTracks: cached.resolvedTracks.filter((track) => track.source !== 'ytmusic_imported'),
      },
    },
  };
}

function expandLikes<T extends Pick<ConnectedLibrariesStoreState, 'services' | 'playlistCache'>>(state: T): T {
  const key = likesCacheKey(state.services);
  const cached = state.playlistCache?.[key];
  const service = state.services?.ytmusic;
  if (!cached || !service?.likedCollection || service.likedCollection.tracks) return state;
  const tracks = (cached.externalTracks || []).map((track): ExternalTrack => ({
    ...track,
    providerId: 'ytmusic',
    externalUrl: `https://www.youtube.com/watch?v=${track.externalId}`,
    isAvailable: true,
  }));
  return {
    ...state,
    services: {
      ...state.services,
      ytmusic: { ...service, likedCollection: { ...service.likedCollection, tracks } },
    },
    playlistCache: {
      ...state.playlistCache,
      [key]: {
        ...cached,
        externalTracks: tracks,
        resolvedTracks: [
          ...tracks.map(toImportedYouTubeTrack).filter((track) => track !== null),
          ...(cached.resolvedTracks || []),
        ],
      },
    },
  };
}

export const useConnectedLibrariesStore = create<
  ConnectedLibrariesStoreState & ConnectedLibrariesStoreActions
>()(
  persist(
    (set, get) => ({
      services: DEFAULT_SERVICES,
      devScenario: 'REAL',
      playlistCache: {},

      connectService: async (providerId: ConnectedProviderId) => {
        const provider = providerRegistry.get(providerId);
        if (!provider) {
          return { success: false, error: 'Unknown provider' };
        }

        const before = get().services[providerId];
        // Set connecting status
        set((state) => ({
          services: {
            ...state.services,
            [providerId]: {
              ...state.services[providerId],
              status: 'connecting',
              error: undefined,
            },
          },
        }));

        const authResult = await provider.authenticate();

        if (authResult.cancelled) {
          set((state) => ({
            services: {
              ...state.services,
              [providerId]: {
                ...state.services[providerId],
                status: before.status === 'connecting' ? 'not_connected' : before.status,
                error: before.error,
              },
            },
          }));
          return { success: false, cancelled: true };
        }

        if (authResult.success) {
          set((state) => ({
            services: {
              ...state.services,
              [providerId]: {
                ...state.services[providerId],
                status: 'connected',
                accountName: authResult.accountName,
                error: undefined,
              },
            },
          }));

          // The library loads on its own; signing in is done
          void get().syncService(providerId);
          return { success: true };
        } else {
          // Authentication was not successful; revert to not_connected with error reported
          set((state) => ({
            services: {
              ...state.services,
              [providerId]: {
                ...state.services[providerId],
                status: before.status === 'connecting' ? 'not_connected' : before.status,
                error: authResult.error,
              },
            },
          }));
          return { success: false, error: authResult.error };
        }
      },

      disconnectService: async (providerId: ConnectedProviderId): Promise<DisconnectResult> => {
        const provider = providerRegistry.get(providerId);
        let disconnectResult: DisconnectResult = {
          success: true,
          remotelyRevoked: true,
          localSessionCleared: true,
        };

        if (provider) {
          try {
            disconnectResult = await provider.disconnect();
          } catch (err: any) {
            console.warn('[ConnectedLibrariesStore] Provider disconnect error:', err);
            disconnectResult = {
              success: false,
              remotelyRevoked: false,
              localSessionCleared: true,
              error: err?.message || 'Remote revocation could not be completed.',
            };
          }
        }

        if (providerId === 'ytmusic') {
          // Centralized authoritative purge for YouTube Authorized Data:
          // Purges playlists, playlistCache, and decouples downstream provenance
          YouTubeDataCleanupService.purgeAuthorizedData({ targetStatus: 'not_connected' });
        } else {
          // Clear only this provider's connection and cached playlists.
          // Local content and other providers are untouched.
          get().invalidateProviderPlaylistCache(providerId);

          set((state) => ({
            services: {
              ...state.services,
              [providerId]: {
                providerId,
                status: 'not_connected',
                displayName: state.services[providerId]?.displayName || providerId,
                playlists: [],
                lastSyncedAt: undefined,
                accountName: undefined,
                error: undefined,
              },
            },
          }));
        }

        return disconnectResult;
      },

      syncService: async (providerId: ConnectedProviderId) => {
        const provider = providerRegistry.get(providerId);
        if (!provider) return;

        set((state) => ({
          services: {
            ...state.services,
            [providerId]: {
              ...state.services[providerId],
              status: 'syncing',
            },
          },
        }));

        try {
          // One list that fails must not throw away the other
          let partialError: string | undefined;
          const [playlists, likedCollection] = await Promise.all([
            provider.syncLibrary(),
            provider.fetchLikedCollection
              ? provider.fetchLikedCollection().catch((error) => {
                  if (error?.message === 'AUTH_EXPIRED') throw error;
                  partialError = error?.message || 'Your likes could not be updated.';
                  return undefined;
                })
              : Promise.resolve(undefined),
          ]);

          const now = Date.now();
          let likedCacheEntry: CachedConnectedPlaylist | null = null;
          if (likedCollection?.tracks) {
            const { trackResolverService } = require('../services/track-resolver.service');
            const resolvedTracks = await trackResolverService.resolvePlaylistTracks(
              likedCollection.tracks
            );
            likedCacheEntry = {
              cacheKey: `${providerId}:${likedCollection.externalId}`,
              playlistId: likedCollection.externalId,
              providerId,
              title: likedCollection.title,
              description: likedCollection.sourceLabel,
              coverUrl: likedCollection.coverUrl,
              trackCount: likedCollection.trackCount,
              externalTracks: likedCollection.tracks,
              resolvedTracks,
              fetchedAt: now,
              lastHydratedAt: now,
            };
          }

          set((state) => ({
            services: {
              ...state.services,
              [providerId]: {
                ...state.services[providerId],
                status: 'connected',
                playlists,
                ...(likedCollection !== undefined ? { likedCollection } : {}),
                lastSyncedAt: now,
                error: partialError,
              },
            },
            playlistCache: likedCacheEntry
              ? {
                  ...(state.playlistCache || {}),
                  [likedCacheEntry.cacheKey]: likedCacheEntry,
                }
              : state.playlistCache,
          }));
        } catch (err: any) {
          const isAuthExpired = err?.message === 'AUTH_EXPIRED';
          if (isAuthExpired && providerId === 'ytmusic') {
            // Genuine Google OAuth revocation / session expiry:
            // Under YouTube API Services Developer Policies (Section III.D & II),
            // purge all YouTube Authorized Data immediately.
            YouTubeDataCleanupService.purgeAuthorizedData({
              targetStatus: 'auth_expired',
              error: 'Google authorization expired or was revoked. Reconnect to restore your YouTube Music library.',
            });
            return;
          }

          // Non-revocation failures (network offline, HTTP 429, 5xx server errors):
          // Preserve previously synced playlists and likedCollection; do NOT destructively purge.
          set((state) => ({
            services: {
              ...state.services,
              [providerId]: {
                ...state.services[providerId],
                status: isAuthExpired ? 'auth_expired' : 'connected',
                error: isAuthExpired
                  ? `${state.services[providerId]?.displayName || 'Session'} expired. Reconnect to restore imported playlists.`
                  : err?.message || 'Sync failed',
              },
            },
          }));
        }
      },

      refreshLikedCollection: async (providerId: ConnectedProviderId): Promise<boolean> => {
        const provider = providerRegistry.get(providerId);
        if (!provider || !provider.fetchLikedCollection) return false;

        try {
          const likedCollection = await provider.fetchLikedCollection();
          if (!likedCollection) return false;

          const now = Date.now();
          let likedCacheEntry: CachedConnectedPlaylist | null = null;
          if (likedCollection.tracks) {
            const { trackResolverService } = require('../services/track-resolver.service');
            const resolvedTracks = await trackResolverService.resolvePlaylistTracks(
              likedCollection.tracks
            );
            likedCacheEntry = {
              cacheKey: `${providerId}:${likedCollection.externalId}`,
              playlistId: likedCollection.externalId,
              providerId,
              title: likedCollection.title,
              description: likedCollection.sourceLabel,
              coverUrl: likedCollection.coverUrl,
              trackCount: likedCollection.trackCount,
              externalTracks: likedCollection.tracks,
              resolvedTracks,
              fetchedAt: now,
              lastHydratedAt: now,
            };
          }

          set((state) => ({
            services: {
              ...state.services,
              [providerId]: {
                ...state.services[providerId],
                status: 'connected',
                likedCollection,
                lastSyncedAt: now,
                error: undefined,
              },
            },
            playlistCache: likedCacheEntry
              ? {
                  ...(state.playlistCache || {}),
                  [likedCacheEntry.cacheKey]: likedCacheEntry,
                }
              : state.playlistCache,
          }));
          return true;
        } catch (err: any) {
          if (err?.message === 'AUTH_EXPIRED' && providerId === 'ytmusic') {
            YouTubeDataCleanupService.purgeAuthorizedData({
              targetStatus: 'auth_expired',
              error: 'Google authorization expired or was revoked. Reconnect to restore your YouTube Music library.',
            });
            return false;
          }
          set((state) => ({
            services: {
              ...state.services,
              [providerId]: {
                ...state.services[providerId],
                error: err?.message || 'Failed to refresh likes',
              },
            },
          }));
          return false;
        }
      },

      reconnectService: async (providerId: ConnectedProviderId) => {
        const provider = providerRegistry.get(providerId);
        if (!provider) {
          return { success: false, error: 'Unknown provider' };
        }

        let refreshResult = await provider.refreshAuthentication();
        // A session that has really ended can only be opened again by signing in
        if (!refreshResult.success && !refreshResult.unreachable) {
          refreshResult = await provider.authenticate();
          if (refreshResult.cancelled) return { success: false, cancelled: true };
        }
        if (refreshResult.success) {
          set((state) => ({
            services: {
              ...state.services,
              [providerId]: {
                ...state.services[providerId],
                status: 'connected',
                accountName: state.services[providerId]?.accountName || refreshResult.accountName,
                error: undefined,
              },
            },
          }));
          void get().syncService(providerId);
          return { success: true };
        } else {
          return { success: false, error: refreshResult.error };
        }
      },

      setDevScenario: (scenario: DevScenario) => {
        if (!__DEV__) return;

        if (scenario === 'REAL') {
          set({ devScenario: 'REAL' });
        } else {
          const mockServices = getDevScenarioState(scenario);
          set({
            devScenario: scenario,
            services: mockServices as Record<ConnectedProviderId, ConnectedServiceState>,
          });
        }
      },

      retryFailedSyncs: () => {
        const { services, syncService } = get();
        for (const service of Object.values(services)) {
          if (service.status === 'connected' && service.error) void syncService(service.providerId).catch(() => undefined);
        }
      },

      getActiveServicesCount: () => {
        const { services } = get();
        return Object.values(services).filter(
          (s) => s.status === 'connected' || s.status === 'syncing' || s.status === 'auth_expired'
        ).length;
      },

      isAnySyncing: () => {
        const { services } = get();
        return Object.values(services).some((s) => s.status === 'syncing');
      },

      getExpiredService: () => {
        const { services } = get();
        return Object.values(services).find((s) => s.status === 'auth_expired') || null;
      },

      getCachedPlaylist: (providerId: ConnectedProviderId, playlistId: string) => {
        const cacheKey = `${providerId}:${playlistId}`;
        const cached = get().playlistCache?.[cacheKey];
        if (providerId === 'ytmusic') {
          if (cached && isYouTubeDataExpired(cached)) {
            if (__DEV__) {
              console.log(`[ConnectedLibrariesStore] Cache entry expired under 30-day limit: ${cacheKey}`);
            }
            get().invalidatePlaylistCache(providerId, playlistId);
            return null;
          }
          const ytService = get().services?.ytmusic;
          if (ytService && isYouTubeServiceExpired(ytService)) {
            YouTubeDataCleanupService.pruneExpiredCacheEntries();
          }
        }
        return cached || null;
      },

      setCachedPlaylist: (data: CachedConnectedPlaylist) => {
        const cacheKey = data.cacheKey || `${data.providerId}:${data.playlistId}`;
        set((state) => {
          const service = state.services[data.providerId];
          const trackCount = data.trackCount || data.externalTracks?.length || 0;
          const updatedPlaylists =
            service?.playlists?.map((p) =>
              p.externalId === data.playlistId
                ? { ...p, trackCount: trackCount > 0 ? trackCount : p.trackCount }
                : p
            ) || [];
          const updatedLiked =
            service?.likedCollection?.externalId === data.playlistId
              ? {
                  ...service.likedCollection,
                  trackCount,
                  coverUrl: data.coverUrl,
                  tracks: data.externalTracks,
                  lastSyncedAt: data.lastHydratedAt || Date.now(),
                }
              : service?.likedCollection;

          return {
            services: service
              ? {
                  ...state.services,
                  [data.providerId]: {
                    ...service,
                    playlists: updatedPlaylists,
                    likedCollection: updatedLiked,
                  },
                }
              : state.services,
            playlistCache: {
              ...(state.playlistCache || {}),
              [cacheKey]: data,
            },
          };
        });
      },

      invalidatePlaylistCache: (providerId: ConnectedProviderId, playlistId: string) => {
        const cacheKey = `${providerId}:${playlistId}`;
        set((state) => {
          const nextCache = { ...(state.playlistCache || {}) };
          delete nextCache[cacheKey];
          return { playlistCache: nextCache };
        });
      },

      invalidateProviderPlaylistCache: (providerId: ConnectedProviderId) => {
        const prefix = `${providerId}:`;
        set((state) => {
          const nextCache: Record<string, CachedConnectedPlaylist> = {};
          for (const [key, val] of Object.entries(state.playlistCache || {})) {
            if (!key.startsWith(prefix)) {
              nextCache[key] = val;
            }
          }
          return { playlistCache: nextCache };
        });
      },
    }),
    {
      name: 'aura_connected_libraries_v1',
      version: 1,
      migrate: migrateConnectedLibraries,
      storage: createJSONStorage(() => AsyncStorage),
      // In dev mode, do not persist devScenario or mock overrides
      partialize: (state) => compactLikes({
        services: state.devScenario === 'REAL' ? state.services : DEFAULT_SERVICES,
        devScenario: 'REAL' as DevScenario,
        playlistCache: state.playlistCache || {},
      }),
      merge: (persisted, current) => {
        if (!persisted) return current;
        const saved = expandLikes(persisted as ConnectedLibrariesStoreState);
        const services = { ...current.services, ...saved.services };
        for (const id of Object.keys(services) as ConnectedProviderId[]) services[id] = settleInterrupted(services[id]);
        return { ...current, ...saved, services };
      },
      onRehydrateStorage: () => (state) => {
        if (state) {
          YouTubeDataCleanupService.pruneExpiredCacheEntries();
        }
      },
    }
  )
);
