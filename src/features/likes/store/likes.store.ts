import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { PlayerTrack } from '../../player/types/player';

interface LikesState {
  likedTrackIds: Record<string, boolean>;
  likedAt: Record<string, number>;
  // We store a small snapshot of metadata for the "Liked Songs" list 
  // to support offline/cold-start viewing without needing to resolve everything immediately.
  // However, the source of truth for the ID set is likedTrackIds.
  trackMetadata: Record<string, Partial<PlayerTrack>>;
  latestLikedTrackId: string | null;
}

interface LikesActions {
  toggleLike: (track: PlayerTrack) => void;
  likeTrack: (track: PlayerTrack) => void;
  unlikeTrack: (trackId: string) => void;
  isLiked: (trackId: string) => boolean;
  getLikedIds: () => string[];
  clearLikes: () => void;
  restoreLikes: (likedTrackIds: Record<string, boolean>, likedAt: Record<string, number>, trackMetadata: Record<string, Partial<PlayerTrack>>) => void;
  backfillAutoDownloads: () => Promise<void>;
}

export const useLikesStore = create<LikesState & LikesActions>()(
  persist(
    (set, get) => ({
      likedTrackIds: {},
      likedAt: {},
      trackMetadata: {},
      latestLikedTrackId: null,

      toggleLike: (track: PlayerTrack) => {
        const { likedTrackIds } = get();
        if (likedTrackIds[track.id]) {
          get().unlikeTrack(track.id);
        } else {
          get().likeTrack(track);
        }
      },

      likeTrack: (track: PlayerTrack) => {
        try {
          const { useAnalyticsStore } = require('../../analytics/store/analytics.store');
          useAnalyticsStore.getState().trackLiked(track.id, track);
        } catch (e) {}

        set((state) => ({
          likedTrackIds: { ...state.likedTrackIds, [track.id]: true },
          likedAt: { ...state.likedAt, [track.id]: Date.now() },
          trackMetadata: {
            ...state.trackMetadata,
            [track.id]: {
              id: track.id,
              title: track.title,
              artist: track.artist,
              art: track.art,
              duration: track.duration,
              isLocal: track.isLocal,
              source: track.source,
              album: track.album,
              albumId: track.albumId,
              artistId: track.artistId,
            },
          },
          latestLikedTrackId: track.id,
        }));

        // Trigger Auto-Download if enabled
        const { useSettingsStore } = require('../../settings/store/settings.store');
        if (useSettingsStore.getState().autoDownloadLikedSongs) {
          const { useDownloadStore } = require('../../download/store/download.store');
          useDownloadStore.getState().addDownload(track);
        }

        try {
          const { useRecommendationsStore } = require('../../recommendations/store/recommendations.store');
          useRecommendationsStore.getState().notifyListeningActivity?.();
        } catch (e) {}
      },

      unlikeTrack: (trackId: string) => {
        if (!get().likedTrackIds[trackId]) return;
        try {
          const { useAnalyticsStore } = require('../../analytics/store/analytics.store');
          useAnalyticsStore.getState().trackUnliked(trackId, get().trackMetadata[trackId]);
        } catch (e) {}

        set((state) => {
          const newIds = { ...state.likedTrackIds };
          const newTimes = { ...state.likedAt };
          const newMeta = { ...state.trackMetadata };
          delete newIds[trackId];
          delete newTimes[trackId];
          delete newMeta[trackId];

          let newLatestId = state.latestLikedTrackId;
          if (state.latestLikedTrackId === trackId) {
            const remainingIds = Object.keys(newIds);
            if (remainingIds.length > 0) {
              remainingIds.sort((a, b) => (newTimes[b] || 0) - (newTimes[a] || 0));
              newLatestId = remainingIds[0];
            } else {
              newLatestId = null;
            }
          }

          return {
            likedTrackIds: newIds,
            likedAt: newTimes,
            trackMetadata: newMeta,
            latestLikedTrackId: newLatestId,
          };
        });

        try {
          const { useRecommendationsStore } = require('../../recommendations/store/recommendations.store');
          useRecommendationsStore.getState().notifyListeningActivity?.();
        } catch (e) {}
      },

      isLiked: (trackId: string) => {
        return !!get().likedTrackIds[trackId];
      },

      getLikedIds: () => {
        return Object.keys(get().likedTrackIds).sort(
          (a, b) => (get().likedAt[b] || 0) - (get().likedAt[a] || 0)
        );
      },

      clearLikes: () => {
        set({ likedTrackIds: {}, likedAt: {}, trackMetadata: {}, latestLikedTrackId: null });
      },

      restoreLikes: (likedTrackIds, likedAt, trackMetadata) => {
        // Songs liked since the backup was made stay liked.
        const now = get();
        const ids = { ...now.likedTrackIds };
        for (const [id, liked] of Object.entries(likedTrackIds || {})) if (liked) ids[id] = true;
        const times = { ...(likedAt || {}), ...now.likedAt };
        const latest = Object.keys(ids).reduce<string | null>(
          (best, id) => (best === null || (times[id] || 0) > (times[best] || 0) ? id : best), null);
        set({
          likedTrackIds: ids,
          likedAt: times,
          trackMetadata: { ...(trackMetadata || {}), ...now.trackMetadata },
          latestLikedTrackId: latest,
        });
      },

      backfillAutoDownloads: async () => {
        const { likedTrackIds, trackMetadata } = get();
        const { useDownloadStore } = require('../../download/store/download.store');
        const downloadStore = useDownloadStore.getState();
        const downloadedMap = downloadStore.downloadedTracks;

        for (const trackId of Object.keys(likedTrackIds)) {
          if (!downloadedMap[trackId]) {
            const meta = trackMetadata[trackId];
            if (meta && meta.title && meta.artist) {
              const fullTrack: PlayerTrack = {
                id: meta.id || trackId,
                title: meta.title,
                artist: meta.artist,
                art: meta.art || '',
                url: meta.url || '',
                duration: meta.duration || 0,
                isLocal: meta.isLocal,
                source: meta.source,
              };
              downloadStore.addDownload(fullTrack);
            }
          }
        }
      },
    }),
    {
      name: 'aura-liked-tracks',
      storage: createJSONStorage(() => AsyncStorage),
    }
  )
);
