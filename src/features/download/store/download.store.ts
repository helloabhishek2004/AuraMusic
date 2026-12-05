import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { DownloadStore, DownloadedTrack, DownloadStatus, DownloadQueueItem, DownloadTask, DownloadState, WaitingReason } from '../types/download';
import type { PlayerTrack } from '../../player/types/player';

const scheduleQueueProcess = () => {
  import('../services/download-queue-manager').then(({ DownloadQueueManager }) => {
    DownloadQueueManager.scheduleProcessQueue();
  }).catch(() => {});
};

const clearRetryTimer = (trackId: string) => {
  import('../services/download-queue-manager').then(({ DownloadQueueManager }) => {
    DownloadQueueManager.clearRetryTimer(trackId);
  }).catch(() => {});
};

const pruneQueue = (queue: DownloadQueueItem[]): DownloadQueueItem[] => {
  const activeOrQueued = queue.filter(item => ['queued', 'preparing', 'downloading', 'verifying', 'paused'].includes(item.status));
  const completed = queue.filter(item => item.status === 'completed');
  const failed = queue.filter(item => item.status === 'failed');

  let newCompleted = [...completed];
  if (newCompleted.length > 500) {
    newCompleted.sort((a, b) => (a.completedAt || 0) - (b.completedAt || 0));
    newCompleted = newCompleted.slice(newCompleted.length - 500);
  }

  let newFailed = [...failed];
  if (newFailed.length > 100) {
    newFailed.sort((a, b) => (a.queuedAt || 0) - (b.queuedAt || 0));
    newFailed = newFailed.slice(newFailed.length - 100);
  }

  const finished = [...newCompleted, ...newFailed];
  if (finished.length > 500) {
    finished.sort((a, b) => {
      const timeA = a.completedAt || a.queuedAt;
      const timeB = b.completedAt || b.queuedAt;
      return timeA - timeB;
    });
    const prunedFinished = finished.slice(finished.length - 500);
    return [...activeOrQueued, ...prunedFinished];
  }

  return [...activeOrQueued, ...newCompleted, ...newFailed];
};

export const useDownloadStore = create<DownloadStore>()(
  persist(
    (set, get) => ({
      // State
      downloadedTracks: {},
      downloadQueue: [],
      activeTasks: {},
      queue: [],
      activeDownloads: 0,
      maxConcurrentDownloads: 3,
      isQueuePaused: false,
      notification: null,

      // Telemetry
      downloadsStarted: 0,
      downloadsCompleted: 0,
      downloadsFailed: 0,
      averageDownloadSpeed: 0,
      averageCompletionTime: 0,

      // Actions
      addDownload: (track: PlayerTrack) => {
        get().enqueueDownload(track, 'HIGH');
      },

      enqueueDownload: (track: PlayerTrack, priority: 'HIGH' | 'NORMAL' | 'LOW' = 'HIGH') => {
        const { downloadedTracks, queue } = get();

        // 0. Pre-enrich from hot cache if album is missing
        let enrichedTrack = { ...track };
        try {
          const { MetadataCache } = require('@/src/features/cache/services/metadata-cache.service');
          const hotCache = MetadataCache.getHotEntry(track);
          if (hotCache?.album && hotCache.album !== "Unknown Album") {
            enrichedTrack.album = hotCache.album;
            if (hotCache.albumId) enrichedTrack.albumId = hotCache.albumId;
            if (hotCache.artistId && !enrichedTrack.artistId) enrichedTrack.artistId = hotCache.artistId;
          }
        } catch {}

        if (!enrichedTrack.album || enrichedTrack.album === "Unknown Album" || enrichedTrack.album.trim().length === 0) {
          enrichedTrack.album = enrichedTrack.artist ? `Single — ${enrichedTrack.artist}` : "Single";
        }

        // Check duplicates: Queued, Preparing, Downloading, Verifying, or Completed
        const existingItem = queue.find(
          (item) =>
            (item.trackId === enrichedTrack.id || (item.downloadUrl && enrichedTrack.url && item.downloadUrl === enrichedTrack.url)) &&
            ['queued', 'preparing', 'downloading', 'verifying', 'completed'].includes(item.status)
        );

        if (existingItem) {
          return existingItem;
        }

        const isCompleted = !!downloadedTracks[enrichedTrack.id];
        if (isCompleted) {
          const completedItem = queue.find(item => item.trackId === enrichedTrack.id && item.status === 'completed');
          if (completedItem) return completedItem;
          
          // If in downloadedTracks but not in queue list, create completed item in queue
          const newItem: DownloadQueueItem = {
            id: enrichedTrack.id,
            trackId: enrichedTrack.id,
            title: enrichedTrack.title,
            artist: enrichedTrack.artist,
            artwork: enrichedTrack.art,
            status: 'completed',
            progress: 100,
            retryCount: 0,
            queuedAt: Date.now(),
            completedAt: Date.now(),
            priority,
            downloadUrl: enrichedTrack.url,
          };
          set((state) => ({
            queue: pruneQueue([...state.queue, newItem]),
          }));
          return newItem;
        }

        const newItem: DownloadQueueItem = {
          id: enrichedTrack.id,
          trackId: enrichedTrack.id,
          title: enrichedTrack.title,
          artist: enrichedTrack.artist,
          artwork: enrichedTrack.art,
          status: 'queued',
          progress: 0,
          retryCount: 0,
          queuedAt: Date.now(),
          priority,
          downloadUrl: enrichedTrack.url,
        };

        const newTask: DownloadTask = {
          track: enrichedTrack,
          status: 'queued',
          progress: 0,
          retryCount: 0,
        };

        set((state) => ({
          queue: pruneQueue([...state.queue, newItem]),
          // Keep backward compatibility in sync
          downloadQueue: [...state.downloadQueue, track.id],
          activeTasks: {
            ...state.activeTasks,
            [track.id]: newTask,
          },
        }));

        // Trigger scheduler
        scheduleQueueProcess();

        return newItem;
      },

      enqueueDownloads: (tracks: PlayerTrack[], priority: 'HIGH' | 'NORMAL' | 'LOW' = 'NORMAL') => {
        const { downloadedTracks, queue } = get();
        if (!tracks || tracks.length === 0) return [];

        const currentQueue = [...queue];
        const currentDownloadQueue = [...get().downloadQueue];
        const downloadQueueSet = new Set(currentDownloadQueue);
        const newActiveTasks: Record<string, DownloadTask> = { ...get().activeTasks };
        const resultItems: DownloadQueueItem[] = [];

        const activeOrCompletedIds = new Map<string, DownloadQueueItem>();
        const activeOrCompletedUrls = new Map<string, DownloadQueueItem>();
        const completedQueueById = new Map<string, DownloadQueueItem>();
        const activeStatuses = new Set(['queued', 'preparing', 'downloading', 'verifying', 'completed']);
        for (const item of currentQueue) {
          if (activeStatuses.has(item.status)) {
            if (!activeOrCompletedIds.has(item.trackId)) {
              activeOrCompletedIds.set(item.trackId, item);
            }
            if (item.downloadUrl && !activeOrCompletedUrls.has(item.downloadUrl)) {
              activeOrCompletedUrls.set(item.downloadUrl, item);
            }
          }
          if (item.status === 'completed') {
            completedQueueById.set(item.trackId, item);
          }
        }

        let MetadataCache: any = null;
        try {
          MetadataCache = require('@/src/features/cache/services/metadata-cache.service').MetadataCache;
        } catch {}

        const now = Date.now();
        for (const track of tracks) {
          if (!track?.id) continue;
          const enrichedTrack = { ...track };
          if (MetadataCache) {
            try {
              const hotCache = MetadataCache.getHotEntry(track);
              if (hotCache?.album && hotCache.album !== "Unknown Album") {
                enrichedTrack.album = hotCache.album;
                if (hotCache.albumId) enrichedTrack.albumId = hotCache.albumId;
                if (hotCache.artistId && !enrichedTrack.artistId) enrichedTrack.artistId = hotCache.artistId;
              }
            } catch {}
          }

          if (!enrichedTrack.album || enrichedTrack.album === "Unknown Album" || enrichedTrack.album.trim().length === 0) {
            enrichedTrack.album = enrichedTrack.artist ? `Single — ${enrichedTrack.artist}` : "Single";
          }

          const existingItem =
            activeOrCompletedIds.get(enrichedTrack.id) ||
            (enrichedTrack.url ? activeOrCompletedUrls.get(enrichedTrack.url) : undefined);

          if (existingItem) {
            resultItems.push(existingItem);
            continue;
          }

          const isCompleted = !!downloadedTracks[enrichedTrack.id];
          if (isCompleted) {
            const completedItem = completedQueueById.get(enrichedTrack.id);
            if (completedItem) {
              resultItems.push(completedItem);
              continue;
            }
            const newItem: DownloadQueueItem = {
              id: enrichedTrack.id,
              trackId: enrichedTrack.id,
              title: enrichedTrack.title,
              artist: enrichedTrack.artist,
              artwork: enrichedTrack.art,
              status: 'completed',
              progress: 100,
              retryCount: 0,
              queuedAt: now,
              completedAt: now,
              priority,
              downloadUrl: enrichedTrack.url,
            };
            currentQueue.push(newItem);
            activeOrCompletedIds.set(enrichedTrack.id, newItem);
            completedQueueById.set(enrichedTrack.id, newItem);
            resultItems.push(newItem);
            continue;
          }

          const newItem: DownloadQueueItem = {
            id: enrichedTrack.id,
            trackId: enrichedTrack.id,
            title: enrichedTrack.title,
            artist: enrichedTrack.artist,
            artwork: enrichedTrack.art,
            status: 'queued',
            progress: 0,
            retryCount: 0,
            queuedAt: now,
            priority,
            downloadUrl: enrichedTrack.url,
          };

          const newTask: DownloadTask = {
            track: enrichedTrack,
            status: 'queued',
            progress: 0,
            retryCount: 0,
          };

          currentQueue.push(newItem);
          activeOrCompletedIds.set(enrichedTrack.id, newItem);
          if (enrichedTrack.url) activeOrCompletedUrls.set(enrichedTrack.url, newItem);
          if (!downloadQueueSet.has(enrichedTrack.id)) {
            currentDownloadQueue.push(enrichedTrack.id);
            downloadQueueSet.add(enrichedTrack.id);
          }
          newActiveTasks[enrichedTrack.id] = newTask;
          resultItems.push(newItem);
        }

        set({
          queue: pruneQueue(currentQueue),
          downloadQueue: currentDownloadQueue,
          activeTasks: newActiveTasks,
        });

        // Trigger scheduler once for the batch
        scheduleQueueProcess();

        return resultItems;
      },

      enqueueAlbum: async (albumId: string) => {
        try {
          const { musicService } = await import('../../../services/api/music');
          const albumDetails = await musicService.getAlbumDetails(albumId);
          if (!albumDetails || !albumDetails.tracks) return;

          const playerTracks: PlayerTrack[] = albumDetails.tracks.map((track) => ({
            id: track.id,
            title: track.title,
            artist: track.artist,
            art: track.art || albumDetails.thumbnail,
            url: track.url || '',
            duration: typeof track.duration === 'number' ? track.duration : 0,
            albumId: albumDetails.id,
            album: albumDetails.title,
            artistId: albumDetails.artistId,
            source: track.source || 'ytmusic',
          }));

          get().enqueueDownloads(playerTracks, 'HIGH');
        } catch (error) {
          console.error('[DownloadStore] Failed to enqueue album:', error);
        }
      },

      enqueuePlaylist: async (playlistId: string) => {
        try {
          const { usePlaylistStore } = await import('../../playlist/store/playlist.store');
          const playlistTracks = usePlaylistStore.getState().resolveTracks(playlistId);
          if (!playlistTracks || playlistTracks.length === 0) return;

          get().enqueueDownloads(playlistTracks, 'HIGH');
        } catch (error) {
          console.error('[DownloadStore] Failed to enqueue playlist:', error);
        }
      },

      pauseDownload: (trackId: string) => {
        clearRetryTimer(trackId);
        import('../services/download.manager').then(({ DownloadManager }) => {
          DownloadManager.pauseDownload(trackId);
        }).catch(() => {});
      },

      resumeDownload: (trackId: string) => {
        clearRetryTimer(trackId);
        import('../services/download.manager').then(({ DownloadManager }) => {
          DownloadManager.resumeDownload(trackId);
        }).catch(() => {});
      },

      cancelDownload: (trackId: string) => {
        clearRetryTimer(trackId);
        import('../services/download.manager').then(({ DownloadManager }) => {
          DownloadManager.cancelDownload(trackId);
        }).catch(() => {
          get().cancelDownloadLocally(trackId);
        });
      },

      cancelDownloadLocally: (trackId: string) => {
        clearRetryTimer(trackId);
        set((state) => {
          const hadInQueue = state.queue.some((item) => item.trackId === trackId);
          const hadInDlQueue = state.downloadQueue.includes(trackId);
          const hadTask = !!state.activeTasks[trackId];
          if (!hadInQueue && !hadInDlQueue && !hadTask) return state;

          const newQueue = hadInQueue ? state.queue.filter((item) => item.trackId !== trackId) : state.queue;
          const newDownloadQueue = hadInDlQueue ? state.downloadQueue.filter((id) => id !== trackId) : state.downloadQueue;
          const newActiveTasks = hadTask ? { ...state.activeTasks } : state.activeTasks;
          if (hadTask) delete newActiveTasks[trackId];

          return {
            queue: newQueue,
            downloadQueue: newDownloadQueue,
            activeTasks: newActiveTasks,
          };
        });
        scheduleQueueProcess();
      },

      removeDownload: async (trackId: string) => {
        clearRetryTimer(trackId);
        const state = get();
        const isInQueue = state.queue.some(item => item.trackId === trackId && item.status !== 'completed' && item.status !== 'failed');

        if (isInQueue) {
          const { DownloadManager } = await import('../services/download.manager');
          await DownloadManager.cancelDownload(trackId);
        } else {
          const track = state.downloadedTracks[trackId];
          if (track) {
            const { StorageService } = await import('../services/storage.service');
            await StorageService.deleteFile(track.localAudioPath);
            if (track.localArtPath) {
              await StorageService.deleteFile(track.localArtPath);
            }
          }
          set((state) => {
            const newDownloadedTracks = { ...state.downloadedTracks };
            delete newDownloadedTracks[trackId];
            return {
              downloadedTracks: newDownloadedTracks,
              queue: state.queue.filter(item => item.trackId !== trackId),
            };
          });
        }
      },

      updateProgress: (
        trackId: string,
        progressRatio: number,
        downloadedBytes?: number,
        fileSize?: number,
        speedBytesPerSecond?: number,
        estimatedTimeRemaining?: number
      ) => {
        set((state) => {
          const pPercent = Math.max(0, Math.min(100, Math.round(progressRatio * 100)));
          const qIdx = state.queue.findIndex((item) => item.trackId === trackId);
          const task = state.activeTasks[trackId];

          let nextQueue = state.queue;
          let queueChanged = false;
          if (qIdx !== -1) {
            const prevItem = state.queue[qIdx];
            const fSize = fileSize !== undefined && fileSize > 0 ? fileSize : prevItem.fileSize;
            const dBytes = downloadedBytes !== undefined ? downloadedBytes : Math.round(progressRatio * (fSize || 0));
            const nextSpeed = speedBytesPerSecond !== undefined ? speedBytesPerSecond : prevItem.speedBytesPerSecond;
            const nextEta = estimatedTimeRemaining !== undefined ? estimatedTimeRemaining : prevItem.estimatedTimeRemaining;

            if (
              prevItem.progress !== pPercent ||
              prevItem.downloadedBytes !== dBytes ||
              prevItem.fileSize !== fSize ||
              prevItem.speedBytesPerSecond !== nextSpeed ||
              prevItem.estimatedTimeRemaining !== nextEta
            ) {
              nextQueue = state.queue.slice();
              nextQueue[qIdx] = {
                ...prevItem,
                progress: pPercent,
                downloadedBytes: dBytes,
                fileSize: fSize,
                speedBytesPerSecond: nextSpeed,
                estimatedTimeRemaining: nextEta,
                updatedAt: Date.now(),
              };
              queueChanged = true;
            }
          }

          let nextTasks = state.activeTasks;
          let tasksChanged = false;
          if (task && Math.round(task.progress * 100) !== pPercent) {
            nextTasks = {
              ...state.activeTasks,
              [trackId]: { ...task, progress: progressRatio },
            };
            tasksChanged = true;
          }

          if (!queueChanged && !tasksChanged) return state;
          return {
            ...(queueChanged ? { queue: nextQueue } : {}),
            ...(tasksChanged ? { activeTasks: nextTasks } : {}),
          };
        });
      },

      updateStatus: (trackId: string, status: DownloadStatus, error?: string, waitingReason?: WaitingReason) => {
        let shouldSchedule = false;
        set((state) => {
          const qIdx = state.queue.findIndex((item) => item.trackId === trackId);
          const task = state.activeTasks[trackId];
          const normalizedWaiting = waitingReason === undefined ? null : waitingReason;

          let nextQueue = state.queue;
          let queueChanged = false;
          if (qIdx !== -1) {
            const prevItem = state.queue[qIdx];
            const prevWaiting = prevItem.waitingReason ?? null;
            if (
              prevItem.status !== status ||
              prevItem.error !== error ||
              prevWaiting !== normalizedWaiting
            ) {
              const now = Date.now();
              const update: Partial<DownloadQueueItem> = {
                status,
                error,
                waitingReason: normalizedWaiting,
                updatedAt: now,
              };
              if (status === 'downloading') {
                update.startedAt = prevItem.startedAt || now;
              } else if (status === 'completed') {
                update.completedAt = now;
                update.progress = 100;
                update.waitingReason = null;
              }
              nextQueue = state.queue.slice();
              nextQueue[qIdx] = { ...prevItem, ...update };
              queueChanged = true;
            }
          }

          let nextTasks = state.activeTasks;
          let tasksChanged = false;
          if (task) {
            if (status === 'completed') {
              nextTasks = { ...state.activeTasks };
              delete nextTasks[trackId];
              tasksChanged = true;
            } else if (
              task.status !== status ||
              task.error !== error ||
              (task.waitingReason ?? null) !== normalizedWaiting
            ) {
              nextTasks = {
                ...state.activeTasks,
                [trackId]: { ...task, status, error, waitingReason: normalizedWaiting },
              };
              tasksChanged = true;
            }
          }

          const newDownloadQueue =
            status === 'completed' && state.downloadQueue.includes(trackId)
              ? state.downloadQueue.filter((id) => id !== trackId)
              : state.downloadQueue;

          if (!queueChanged && !tasksChanged && newDownloadQueue === state.downloadQueue) {
            return state;
          }

          if (status === 'queued' || status === 'completed' || status === 'failed') {
            shouldSchedule = true;
          }

          const finalQueue =
            queueChanged && (status === 'completed' || status === 'failed')
              ? pruneQueue(nextQueue)
              : nextQueue;

          return {
            queue: finalQueue,
            activeTasks: nextTasks,
            downloadQueue: newDownloadQueue,
          };
        });

        if (shouldSchedule) {
          scheduleQueueProcess();
        }

        if (status === 'completed') {
          import('@/src/services/library-health.service').then(({ LibraryHealthService }) => {
            LibraryHealthService.registerNewDownloadedTrack(trackId);
          }).catch(() => {});
        }
      },

      setDownloaded: (track: DownloadedTrack) => {
        const safeAlbum = (track.album && track.album.trim().length > 0 && track.album !== "Unknown Album" && track.album !== "Unknown")
          ? track.album
          : (track.artist ? `Single — ${track.artist}` : "Single");
        const safeTrack: DownloadedTrack = { ...track, album: safeAlbum };

        let becameCompleted = false;
        set((state) => {
          const prevDownloaded = state.downloadedTracks[safeTrack.id];
          const qIdx = state.queue.findIndex((item) => item.trackId === safeTrack.id);
          const prevQueueItem = qIdx !== -1 ? state.queue[qIdx] : undefined;
          const hadTask = !!state.activeTasks[safeTrack.id];
          const hadInDlQueue = state.downloadQueue.includes(safeTrack.id);

          if (
            prevDownloaded &&
            prevDownloaded.title === safeTrack.title &&
            prevDownloaded.art === safeTrack.art &&
            prevDownloaded.fileSize === safeTrack.fileSize &&
            (!prevQueueItem || prevQueueItem.status === 'completed') &&
            !hadTask &&
            !hadInDlQueue
          ) {
            return state;
          }

          becameCompleted = !prevQueueItem || prevQueueItem.status !== 'completed';

          let nextQueue = state.queue;
          if (qIdx !== -1 && prevQueueItem && prevQueueItem.status !== 'completed') {
            nextQueue = state.queue.slice();
            nextQueue[qIdx] = {
              ...prevQueueItem,
              status: 'completed' as const,
              progress: 100,
              completedAt: Date.now(),
              waitingReason: null,
              error: undefined,
            };
            nextQueue = pruneQueue(nextQueue);
          }

          const newActiveTasks = hadTask ? { ...state.activeTasks } : state.activeTasks;
          if (hadTask) delete newActiveTasks[safeTrack.id];

          return {
            downloadedTracks: {
              ...state.downloadedTracks,
              [safeTrack.id]: safeTrack,
            },
            queue: nextQueue,
            downloadQueue: hadInDlQueue ? state.downloadQueue.filter((id) => id !== safeTrack.id) : state.downloadQueue,
            activeTasks: newActiveTasks,
          };
        });

        if (becameCompleted) {
          scheduleQueueProcess();

          import('@/src/features/player/services/queue-repair.service').then(({ QueueRepairService }) => {
            QueueRepairService.repairQueue(true).catch(err => console.error(err));
          }).catch(err => console.warn(err));

          import('@/src/services/library-health.service').then(({ LibraryHealthService }) => {
            LibraryHealthService.registerNewDownloadedTrack(track.id);
          }).catch(() => {});
        }
      },

      clearCompleted: () => {
        set((state) => ({
          queue: state.queue.filter((item) => item.status !== 'completed'),
        }));
      },

      clearFailed: () => {
        set((state) => {
          const failedIds = state.queue.filter(item => item.status === 'failed').map(item => item.trackId);
          failedIds.forEach(clearRetryTimer);
          const newActiveTasks = { ...state.activeTasks };
          failedIds.forEach(id => {
            delete newActiveTasks[id];
          });
          return {
            queue: state.queue.filter((item) => item.status !== 'failed'),
            downloadQueue: state.downloadQueue.filter((id) => !failedIds.includes(id)),
            activeTasks: newActiveTasks,
          };
        });
      },

      retryDownload: (trackId: string) => {
        clearRetryTimer(trackId);
        set((state) => {
          const qIdx = state.queue.findIndex((item) => item.trackId === trackId);
          let nextQueue = state.queue;
          const item = qIdx !== -1 ? state.queue[qIdx] : undefined;
          if (qIdx !== -1 && item) {
            nextQueue = state.queue.slice();
            nextQueue[qIdx] = {
              ...item,
              status: 'queued' as const,
              error: undefined,
              retryCount: 0,
              progress: 0,
              waitingReason: null,
              updatedAt: Date.now(),
            };
          }
          const task = state.activeTasks[trackId];
          const updatedTasks = { ...state.activeTasks };
          if (task) {
            updatedTasks[trackId] = {
              ...task,
              status: 'queued' as const,
              error: undefined,
              retryCount: 0,
              progress: 0,
              waitingReason: null,
            };
          } else if (item) {
            updatedTasks[trackId] = {
              track: {
                id: item.trackId,
                title: item.title,
                artist: item.artist,
                art: item.artwork || '',
                url: item.downloadUrl || '',
                duration: 0,
              },
              status: 'queued',
              progress: 0,
              retryCount: 0,
              waitingReason: null,
            };
          }
          return {
            queue: nextQueue,
            activeTasks: updatedTasks,
            downloadQueue: state.downloadQueue.includes(trackId) ? state.downloadQueue : [...state.downloadQueue, trackId],
          };
        });

        scheduleQueueProcess();
      },

      setDownloadNotification: (notification) => {
        set({ notification });
      },

      pauseQueue: () => {
        set({ isQueuePaused: true });
        import('@/src/services/native-core').then(({ AuraDownload }) => {
          AuraDownload?.pauseAllDownloads?.().catch(() => {});
        }).catch(() => {});
      },

      resumeQueue: () => {
        set({ isQueuePaused: false });
        import('@/src/services/native-core').then(({ AuraDownload }) => {
          AuraDownload?.resumeAllDownloads?.().catch(() => {});
        }).catch(() => {});
        scheduleQueueProcess();
      },

      updateTelemetry: (type: 'started' | 'completed' | 'failed', speed?: number, completionTime?: number) => {
        set((state) => {
          const updates: Partial<DownloadState> = {};
          if (type === 'started') {
            updates.downloadsStarted = state.downloadsStarted + 1;
          } else if (type === 'completed') {
            updates.downloadsCompleted = state.downloadsCompleted + 1;
            if (speed !== undefined && speed > 0) {
              const N = updates.downloadsCompleted || (state.downloadsCompleted + 1);
              updates.averageDownloadSpeed = Math.round(((state.averageDownloadSpeed * (N - 1)) + speed) / N);
            }
            if (completionTime !== undefined && completionTime > 0) {
              const N = updates.downloadsCompleted || (state.downloadsCompleted + 1);
              updates.averageCompletionTime = parseFloat((((state.averageCompletionTime * (N - 1)) + completionTime) / N).toFixed(2));
            }
          } else if (type === 'failed') {
            updates.downloadsFailed = state.downloadsFailed + 1;
          }
          return updates;
        });
      },
    }),
    {
      name: 'aura-downloads',
      storage: createJSONStorage(() => AsyncStorage),
      partialize: (state) => ({
        downloadedTracks: state.downloadedTracks,
        queue: state.queue || [],
        maxConcurrentDownloads: state.maxConcurrentDownloads || 3,
        isQueuePaused: state.isQueuePaused || false,
        // Persist Telemetry
        downloadsStarted: state.downloadsStarted || 0,
        downloadsCompleted: state.downloadsCompleted || 0,
        downloadsFailed: state.downloadsFailed || 0,
        averageDownloadSpeed: state.averageDownloadSpeed || 0,
        averageCompletionTime: state.averageCompletionTime || 0,
      }),
    }
  )
);

