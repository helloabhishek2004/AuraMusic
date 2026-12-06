import { AppState, type AppStateStatus } from "react-native";
import { useDownloadStore } from "../store/download.store";
import { DownloadManager } from "./download.manager";
import { StorageService } from "./storage.service";
import type { DownloadedTrack, DownloadQueueItem, DownloadTask } from "../types/download";
import type { NativeDownloadState } from "@/src/services/native-core";

const MAX_RETRIES = 3;
const RETRY_DELAYS_MS = [0, 5000, 15000, 30000];
const NON_TRANSIENT_ERROR_RE = /INVALID_ARGS|video unavailable|not playable|unsupported|404/i;

export class DownloadQueueManager {
  private static initialization: Promise<void> | null = null;
  private static watchdogInterval: ReturnType<typeof setInterval> | null = null;
  private static processScheduled = false;
  private static isProcessing = false;
  private static nativeSync: Promise<void> | null = null;
  private static pendingReprocess = false;
  private static retryTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private static offlineDeferredRetries = new Set<string>();
  private static lastAppState: AppStateStatus = AppState.currentState;
  private static isDeviceOffline = false;
  private static networkStoreRef: { getState: () => { status?: string } } | null = null;

  static stopWatchdog() {
    if (this.watchdogInterval) {
      clearInterval(this.watchdogInterval);
      this.watchdogInterval = null;
    }
    for (const timer of this.retryTimers.values()) {
      clearTimeout(timer);
    }
    this.retryTimers.clear();
    this.offlineDeferredRetries.clear();
  }

  static clearRetryTimer(trackId: string) {
    const timer = this.retryTimers.get(trackId);
    if (timer) {
      clearTimeout(timer);
      this.retryTimers.delete(trackId);
    }
    this.offlineDeferredRetries.delete(trackId);
  }

  static scheduleProcessQueue() {
    if (this.processScheduled) return;
    this.processScheduled = true;
    Promise.resolve().then(() => {
      this.processScheduled = false;
      this.processQueue().catch((error) => console.warn("[DownloadQueueManager] Could not start the queue:", error));
    });
  }

  private static async waitForStoreHydration() {
    try {
      const persistApi = (useDownloadStore as any).persist;
      if (persistApi && typeof persistApi.hasHydrated === "function" && !persistApi.hasHydrated()) {
        await new Promise<void>((resolve) => {
          const unsub = persistApi.onFinishHydration(() => {
            unsub?.();
            resolve();
          });
          setTimeout(resolve, 1500);
        });
      }
    } catch {
      // Proceed if persist metadata is unavailable
    }
  }

  private static mapNativeWaitingReason(nativeState: NativeDownloadState): "wifi" | "network" | null {
    if (nativeState.stateName === "WAITING_FOR_WIFI") return "wifi";
    if (nativeState.stateName === "WAITING_FOR_NETWORK") return "network";
    const notMet = nativeState.notMetRequirements ?? 0;
    if ((notMet & 2) !== 0) return "wifi"; // Requirements.NETWORK_UNMETERED = 2
    if ((notMet & 1) !== 0) return "network"; // Requirements.NETWORK = 1
    return null;
  }

  static initialize(): Promise<void> {
    if (!this.initialization) {
      this.initialization = this.initializeOnce().catch((error) => {
        this.initialization = null;
        throw error;
      });
    }
    return this.initialization;
  }

  private static async initializeOnce() {
    await StorageService.initialize();
    await this.waitForStoreHydration();

    const { AuraDownload, onDownloadProgress, onDownloadStateChanged } = await import("@/src/services/native-core");
    if (AuraDownload) {
      onDownloadProgress((progress) => {
        useDownloadStore.getState().updateProgress(
          progress.trackId,
          progress.percentage / 100,
          progress.bytesDownloaded,
          progress.totalBytes,
          progress.speedBytesPerSecond,
          progress.etaSeconds
        );
      });

      onDownloadStateChanged(async (state) => {
        const s = useDownloadStore.getState();
        if (state.stateName === "COMPLETED" || state.isDownloaded) {
          this.clearRetryTimer(state.trackId);
          const alreadyCompleted =
            !!s.downloadedTracks[state.trackId] &&
            !s.activeTasks[state.trackId] &&
            s.queue.find((q) => q.trackId === state.trackId)?.status === "completed";
          if (alreadyCompleted) {
            return;
          }

          const task = s.activeTasks[state.trackId];
          const queueItem = s.queue.find((q) => q.trackId === state.trackId);
          const existingDownloaded = s.downloadedTracks[state.trackId];
          const stateAny = state as any;

          const title = (stateAny.title && stateAny.title !== "Unknown Title" && stateAny.title !== "Unknown")
            ? stateAny.title
            : (task?.track?.title || queueItem?.title || existingDownloaded?.title || "Unknown");

          const artist = (stateAny.artist && stateAny.artist !== "Unknown Artist" && stateAny.artist !== "Unknown")
            ? stateAny.artist
            : (task?.track?.artist || queueItem?.artist || existingDownloaded?.artist || "Unknown");

          const album = stateAny.album || task?.track?.album || existingDownloaded?.album || undefined;
          const albumId = stateAny.albumId || (task?.track as any)?.albumId || existingDownloaded?.albumId || undefined;
          const artistId = stateAny.artistId || (task?.track as any)?.artistId || existingDownloaded?.artistId || undefined;
          const art = stateAny.artworkUrl || task?.track?.art || (task?.track as any)?.artworkUrl || queueItem?.artwork || existingDownloaded?.art || "";
          const duration = (typeof stateAny.duration === "number" && stateAny.duration > 0)
            ? stateAny.duration
            : (typeof task?.track?.duration === "number" && task.track.duration > 0
                ? task.track.duration
                : (typeof existingDownloaded?.duration === "number" ? existingDownloaded.duration : undefined));

          const startedAt = queueItem?.startedAt || queueItem?.queuedAt;
          const elapsedSec = startedAt ? Math.max(0.1, (Date.now() - startedAt) / 1000) : undefined;
          const fileSize = state.contentLength || state.bytesDownloaded || existingDownloaded?.fileSize || 0;
          const speed = elapsedSec && fileSize > 0 ? fileSize / elapsedSec : undefined;

          s.setDownloaded({
            id: state.trackId,
            url: (task?.track as any)?.url || existingDownloaded?.url || `auramusic://track/${state.trackId}`,
            title,
            artist,
            art,
            localAudioPath: existingDownloaded?.localAudioPath || `auramusic://track/${state.trackId}`,
            localArtPath: art,
            fileSize,
            downloadedAt: existingDownloaded?.downloadedAt || Date.now(),
            album,
            albumId,
            artistId,
            duration,
          });
          s.updateTelemetry("completed", speed, elapsedSec);

          if (!stateAny.title || stateAny.title === "Unknown Title" || !stateAny.artworkUrl) {
            await DownloadQueueManager.syncFromNative();
          }
        } else if (state.stateName === "DOWNLOADING") {
          this.clearRetryTimer(state.trackId);
          s.updateStatus(state.trackId, "downloading", undefined, null);
        } else if (state.stateName === "QUEUED") {
          this.clearRetryTimer(state.trackId);
          // Native Media3 owns this request now; keep it as preparing so processQueue does not re-enqueue it
          s.updateStatus(state.trackId, "preparing", undefined, null);
        } else if (state.stateName === "WAITING_FOR_WIFI") {
          s.updateStatus(state.trackId, "preparing", undefined, "wifi");
        } else if (state.stateName === "WAITING_FOR_NETWORK") {
          s.updateStatus(state.trackId, "preparing", undefined, "network");
        } else if (state.stateName === "PAUSED") {
          this.clearRetryTimer(state.trackId);
          s.updateStatus(state.trackId, "paused", undefined, null);
        } else if (state.stateName === "FAILED") {
          this.handleDownloadFailure(state.trackId, state.error || "Download failed");
        } else if (state.stateName === "REMOVING" || state.stateName === "REMOVED") {
          this.clearRetryTimer(state.trackId);
          s.cancelDownloadLocally(state.trackId);
          if (s.downloadedTracks[state.trackId]) {
            useDownloadStore.setState((prev) => {
              const nextDownloaded = { ...prev.downloadedTracks };
              delete nextDownloaded[state.trackId];
              return { downloadedTracks: nextDownloaded };
            });
          }
        }
      });

      try {
        await AuraDownload.reconcileDownloads();
        await this.syncFromNative();
        await this.reconcileWithNative();
        this.triggerHydration();
      } catch (e) {
        console.warn("[DownloadQueueManager] Failed to sync native downloaded tracks:", e);
      }
    } else {
      await this.reconcileFallbackNonNative();
    }

    // Reconcile when network reconnects
    try {
      const { useNetworkStore } = await import("@/src/features/network/store/network.store");
      this.networkStoreRef = useNetworkStore;
      this.isDeviceOffline = useNetworkStore.getState().status === "offline";
      if (typeof (useNetworkStore as any).subscribe === "function") {
        (useNetworkStore as any).subscribe((ns: any) => {
          this.isDeviceOffline = ns?.status === "offline";
        });
      }
    } catch {}
    try {
      const { networkConnectivityService } = await import("@/src/features/network/services/network-connectivity.service");
      networkConnectivityService.onReconnected(async () => {
        this.isDeviceOffline = false;
        await this.reconcileWithNative();
        this.flushOfflineDeferredRetries();
        this.triggerHydration();
        this.scheduleProcessQueue();
      });
    } catch {
      try {
        const NetInfo = require("@react-native-community/netinfo");
        NetInfo.addEventListener((netState: any) => {
          if (netState.isConnected && netState.isInternetReachable !== false) {
            this.reconcileWithNative();
            this.flushOfflineDeferredRetries();
            this.triggerHydration();
            this.scheduleProcessQueue();
          }
        });
      } catch {}
    }

    // Reconcile when app returns to foreground (catches background service completions/removals)
    AppState.addEventListener("change", (nextState) => {
      if (this.lastAppState !== "active" && nextState === "active") {
        this.reconcileWithNative().then(() => this.scheduleProcessQueue()).catch(() => {});
      }
      this.lastAppState = nextState;
    });

    // Trigger scheduler when new queued items arrive or queue resumes
    useDownloadStore.subscribe((state, prevState) => {
      const queuedCount = (state.queue || []).filter((item) => item.status === "queued").length;
      const prevQueuedCount = (prevState.queue || []).filter((item) => item.status === "queued").length;
      if (
        queuedCount > prevQueuedCount ||
        (!state.isQueuePaused && prevState.isQueuePaused)
      ) {
        this.scheduleProcessQueue();
      }
    });

    // Start watchdog to recover stuck downloads (skipping paused and requirement-waiting items)
    if (!this.watchdogInterval) {
      this.watchdogInterval = setInterval(() => {
        this.runWatchdog();
      }, 15000);
    }

    this.scheduleProcessQueue();
  }

  private static async reconcileFallbackNonNative() {
    const store = useDownloadStore.getState();
    const downloadedTracks = { ...store.downloadedTracks };
    let hasChanges = false;
    for (const trackId of Object.keys(downloadedTracks)) {
      const track = downloadedTracks[trackId];
      if (track.localAudioPath?.startsWith("auramusic://")) continue;
      const audioExists = await StorageService.fileExists(track.localAudioPath);
      if (!audioExists) {
        delete downloadedTracks[trackId];
        hasChanges = true;
      }
    }

    const recoveredQueue = (store.queue || []).map((item) => {
      if (item.status === "downloading" || item.status === "preparing" || item.status === "verifying" || item.status === "queued") {
        return {
          ...item,
          status: "queued" as const,
          progress: 0,
          waitingReason: null,
          speedBytesPerSecond: undefined,
          estimatedTimeRemaining: undefined,
        };
      }
      return item;
    });

    const activeTasks = { ...store.activeTasks };
    const downloadQueue: string[] = [];
    Object.keys(activeTasks).forEach((id) => {
      const item = recoveredQueue.find((q) => q.trackId === id);
      if (!item) {
        delete activeTasks[id];
      } else if (item.status === "queued") {
        activeTasks[id] = { ...activeTasks[id], status: "queued", progress: 0, waitingReason: null };
        downloadQueue.push(id);
      }
    });

    useDownloadStore.setState({
      ...(hasChanges ? { downloadedTracks } : {}),
      queue: recoveredQueue,
      activeTasks,
      downloadQueue,
      activeDownloads: 0,
    });
  }

  static async reconcileWithNative() {
    const { AuraDownload } = await import("@/src/services/native-core");
    if (!AuraDownload || typeof AuraDownload.getAllDownloadsState !== "function") {
      return;
    }

    try {
      const snapshot = await AuraDownload.getAllDownloadsState();
      const nativeById = new Map<string, NativeDownloadState>();
      for (const dl of snapshot.downloads || []) {
        nativeById.set(dl.trackId, dl);
      }

      const store = useDownloadStore.getState();
      const now = Date.now();
      const updatedQueue: DownloadQueueItem[] = [];
      const activeTasks: Record<string, DownloadTask> = { ...store.activeTasks };
      const downloadQueueSet = new Set<string>();
      const pendingFailures: Array<{ trackId: string; error: string }> = [];
      let changed = false;

      for (const item of store.queue || []) {
        const native = nativeById.get(item.trackId);
        if (native) {
          if (native.stateName === "COMPLETED" || native.isDownloaded) {
            if (item.status !== "completed") {
              changed = true;
            }
            updatedQueue.push({
              ...item,
              status: "completed",
              progress: 100,
              completedAt: item.completedAt || now,
              waitingReason: null,
              error: undefined,
            });
            delete activeTasks[item.trackId];
          } else if (native.stateName === "DOWNLOADING") {
            const pct = Math.max(0, Math.min(100, Math.round(native.percentage || 0)));
            if (item.status !== "downloading" || item.progress !== pct || item.waitingReason) {
              changed = true;
            }
            updatedQueue.push({
              ...item,
              status: "downloading",
              progress: pct,
              downloadedBytes: native.bytesDownloaded ?? item.downloadedBytes,
              fileSize: native.contentLength && native.contentLength > 0 ? native.contentLength : item.fileSize,
              waitingReason: null,
              error: undefined,
              updatedAt: now,
            });
            downloadQueueSet.add(item.trackId);
            activeTasks[item.trackId] = this.ensureTask(activeTasks[item.trackId], item, "downloading", pct / 100, null);
          } else if (
            native.stateName === "QUEUED" ||
            native.stateName === "WAITING_FOR_WIFI" ||
            native.stateName === "WAITING_FOR_NETWORK" ||
            native.stateName === "RESTARTING"
          ) {
            const waitingReason = this.mapNativeWaitingReason(native);
            if (item.status !== "preparing" || (item.waitingReason ?? null) !== waitingReason) {
              changed = true;
            }
            updatedQueue.push({
              ...item,
              status: "preparing",
              waitingReason,
              error: undefined,
              updatedAt: now,
            });
            downloadQueueSet.add(item.trackId);
            activeTasks[item.trackId] = this.ensureTask(activeTasks[item.trackId], item, "preparing", item.progress / 100, waitingReason);
          } else if (native.stateName === "PAUSED") {
            if (item.status !== "paused") changed = true;
            updatedQueue.push({
              ...item,
              status: "paused",
              waitingReason: null,
              updatedAt: now,
            });
            downloadQueueSet.add(item.trackId);
            activeTasks[item.trackId] = this.ensureTask(activeTasks[item.trackId], item, "paused", item.progress / 100, null);
          } else if (native.stateName === "FAILED") {
            updatedQueue.push(item);
            if (item.status === "preparing" || item.status === "downloading" || item.status === "verifying") {
              pendingFailures.push({ trackId: item.trackId, error: native.error || "Download failed" });
            }
          } else if (native.stateName === "REMOVING" || native.stateName === "REMOVED") {
            changed = true;
            delete activeTasks[item.trackId];
          } else {
            updatedQueue.push(item);
          }
        } else {
          // Not present in Media3 DownloadIndex
          if (store.downloadedTracks[item.trackId]) {
            if (item.status !== "completed") changed = true;
            updatedQueue.push({ ...item, status: "completed", progress: 100, waitingReason: null });
            delete activeTasks[item.trackId];
          } else if (item.status === "downloading" || item.status === "preparing" || item.status === "verifying") {
            // Crashed before Media3 registered it -> recover to queued
            changed = true;
            updatedQueue.push({
              ...item,
              status: "queued",
              progress: 0,
              waitingReason: null,
              speedBytesPerSecond: undefined,
              estimatedTimeRemaining: undefined,
              updatedAt: now,
            });
            downloadQueueSet.add(item.trackId);
            activeTasks[item.trackId] = this.ensureTask(activeTasks[item.trackId], item, "queued", 0, null);
          } else if (item.status === "queued") {
            updatedQueue.push(item);
            downloadQueueSet.add(item.trackId);
            activeTasks[item.trackId] = this.ensureTask(activeTasks[item.trackId], item, "queued", 0, null);
          } else if (item.status === "paused") {
            updatedQueue.push(item);
            downloadQueueSet.add(item.trackId);
            activeTasks[item.trackId] = this.ensureTask(activeTasks[item.trackId], item, "paused", item.progress / 100, null);
          } else {
            // Reschedule pending persisted retry if within window
            if (item.status === "failed" && item.retryCount > 0 && item.retryCount <= MAX_RETRIES && item.lastAttemptAt) {
              const delay = RETRY_DELAYS_MS[item.retryCount] || 5000;
              const targetTime = item.lastAttemptAt + delay;
              if (now >= targetTime) {
                changed = true;
                updatedQueue.push({ ...item, status: "queued", error: undefined, waitingReason: null });
                downloadQueueSet.add(item.trackId);
                activeTasks[item.trackId] = this.ensureTask(activeTasks[item.trackId], item, "queued", 0, null);
                continue;
              } else if (!this.retryTimers.has(item.trackId)) {
                const remaining = targetTime - now;
                const expectedRetry = item.retryCount;
                const timer = setTimeout(() => {
                  this.retryTimers.delete(item.trackId);
                  const cur = useDownloadStore.getState();
                  const curItem = cur.queue.find((q) => q.trackId === item.trackId);
                  if (curItem && curItem.status === "failed" && curItem.retryCount === expectedRetry) {
                    cur.updateStatus(item.trackId, "queued", undefined, null);
                  }
                }, remaining);
                this.retryTimers.set(item.trackId, timer);
              }
            }
            updatedQueue.push(item);
          }
        }
      }

      const prevQueueIds = store.downloadQueue || [];
      const queueIdsDiffer =
        downloadQueueSet.size !== prevQueueIds.length ||
        prevQueueIds.some((id) => !downloadQueueSet.has(id));
      const activeTasksDiffer =
        Object.keys(activeTasks).length !== Object.keys(store.activeTasks || {}).length;

      if (changed || queueIdsDiffer || activeTasksDiffer) {
        const activeCount = updatedQueue.filter((q) =>
          q.status === "preparing" || q.status === "downloading" || q.status === "verifying"
        ).length;
        useDownloadStore.setState({
          queue: updatedQueue,
          activeTasks,
          downloadQueue: Array.from(downloadQueueSet),
          activeDownloads: activeCount,
        });
      }

      for (const f of pendingFailures) {
        this.handleDownloadFailure(f.trackId, f.error);
      }

      await this.syncFromNative();
    } catch (e) {
      console.warn("[DownloadQueueManager] reconcileWithNative failed:", e);
    }
  }

  private static ensureTask(
    existing: DownloadTask | undefined,
    item: DownloadQueueItem,
    status: DownloadTask["status"],
    progress: number,
    waitingReason: "wifi" | "network" | null
  ): DownloadTask {
    if (existing) {
      return { ...existing, status, progress, waitingReason };
    }
    return {
      track: {
        id: item.trackId,
        title: item.title,
        artist: item.artist,
        art: item.artwork || "",
        url: item.downloadUrl || "",
        duration: 0,
      },
      status,
      progress,
      retryCount: item.retryCount,
      waitingReason,
    };
  }

  private static flushOfflineDeferredRetries() {
    if (this.offlineDeferredRetries.size === 0) return;
    const ids = Array.from(this.offlineDeferredRetries);
    this.offlineDeferredRetries.clear();
    const store = useDownloadStore.getState();
    for (const trackId of ids) {
      const item = store.queue.find((q) => q.trackId === trackId);
      if (item && item.status === "failed" && item.retryCount <= MAX_RETRIES) {
        store.updateStatus(trackId, "queued", undefined, null);
      }
    }
  }

  static async runWatchdog() {
    const store = useDownloadStore.getState();
    const now = Date.now();
    const TIMEOUT_MS = 60000;

    const stuckItems = store.queue.filter((item) => {
      if (item.status !== "preparing" && item.status !== "downloading" && item.status !== "verifying") {
        return false;
      }
      if (item.waitingReason === "wifi" || item.waitingReason === "network") {
        return false;
      }
      const lastActivity = item.updatedAt || item.startedAt || item.queuedAt;
      return now - lastActivity > TIMEOUT_MS;
    });

    if (stuckItems.length === 0) return;

    const { AuraDownload } = await import("@/src/services/native-core");
    for (const item of stuckItems) {
      if (AuraDownload && typeof AuraDownload.getDownloadState === "function") {
        try {
          const native = await AuraDownload.getDownloadState(item.trackId);
          if (native.stateName === "DOWNLOADING") {
            store.updateProgress(
              item.trackId,
              (native.percentage || 0) / 100,
              native.bytesDownloaded,
              native.contentLength
            );
            continue;
          }
          if (native.stateName === "WAITING_FOR_WIFI" || native.stateName === "WAITING_FOR_NETWORK") {
            store.updateStatus(item.trackId, "preparing", undefined, this.mapNativeWaitingReason(native));
            continue;
          }
          if (native.stateName === "COMPLETED" || native.isDownloaded) {
            await this.reconcileWithNative();
            continue;
          }
          if (native.stateName === "PAUSED") {
            store.updateStatus(item.trackId, "paused", undefined, null);
            continue;
          }
        } catch {}
      }

      console.warn(`[QueueManager][Watchdog] Track ${item.trackId} stuck in '${item.status}' for >60s. Recovering...`);
      this.handleDownloadFailure(item.trackId, "Download timed out / connection stalled");
    }
  }

  static async processQueue() {
    await this.initialize();
    if (this.isProcessing) {
      this.pendingReprocess = true;
      return;
    }
    this.isProcessing = true;

    try {
      const store = useDownloadStore.getState();
      if (store.isQueuePaused) return;

      const queuedItems = store.queue.filter((item) => item.status === "queued");
      const activeItems = store.queue.filter(
        (item) => item.status === "preparing" || item.status === "downloading" || item.status === "verifying"
      );
      const currentActive = activeItems.length;

      (DownloadManager as any).activeDownloadCount = currentActive;
      if (store.activeDownloads !== currentActive) {
        useDownloadStore.setState({ activeDownloads: currentActive });
      }

      if (queuedItems.length === 0) return;

      // If existing native items are blocked on network/Wi-Fi requirements, hold starting new items
      if (activeItems.some((item) => item.waitingReason === "wifi" || item.waitingReason === "network")) {
        return;
      }

      const maxConcurrent = store.maxConcurrentDownloads || 3;
      if (currentActive >= maxConcurrent) return;

      const slotsAvailable = maxConcurrent - currentActive;

      const priorityWeights = { HIGH: 3, NORMAL: 2, LOW: 1 };
      const sortedQueuedItems = [...queuedItems].sort((a, b) => {
        const weightA = priorityWeights[a.priority || "NORMAL"] || 2;
        const weightB = priorityWeights[b.priority || "NORMAL"] || 2;
        if (weightA !== weightB) return weightB - weightA;
        return a.queuedAt - b.queuedAt;
      });

      const itemsToStart = sortedQueuedItems.slice(0, slotsAvailable);
      if (itemsToStart.length === 0) return;

      const startPromises = itemsToStart.map(async (item) => {
        const latestStore = useDownloadStore.getState();
        latestStore.updateStatus(item.trackId, "preparing", undefined, null);

        const task: DownloadTask = latestStore.activeTasks[item.trackId] || {
          track: {
            id: item.trackId,
            title: item.title,
            artist: item.artist,
            art: item.artwork || "",
            url: item.downloadUrl || "",
            duration: 0,
          },
          status: "preparing",
          progress: 0,
          retryCount: item.retryCount,
        };

        try {
          await DownloadManager.startDownload({
            ...task,
            status: "preparing",
          });
        } catch (err: any) {
          console.error(`[QueueManager] Error starting download for ${item.trackId}:`, err);
          this.handleDownloadFailure(item.trackId, err?.message || "Failed to start download");
        }
      });

      await Promise.allSettled(startPromises);
    } finally {
      this.isProcessing = false;
      if (this.pendingReprocess) {
        this.pendingReprocess = false;
        this.scheduleProcessQueue();
      }
    }
  }

  static handleDownloadFailure(trackId: string, errorMsg: string) {
    const store = useDownloadStore.getState();
    const item = store.queue.find((q) => q.trackId === trackId);
    if (!item) return;

    if (item.status === "paused" || item.status === "completed") {
      return;
    }

    if (this.retryTimers.has(trackId) || this.offlineDeferredRetries.has(trackId)) {
      return;
    }

    const isNonTransient = NON_TRANSIENT_ERROR_RE.test(errorMsg);
    const newRetryCount = isNonTransient ? MAX_RETRIES + 1 : item.retryCount + 1;

    useDownloadStore.setState((state) => {
      const qIdx = state.queue.findIndex((q) => q.trackId === trackId);
      let nextQueue = state.queue;
      if (qIdx !== -1) {
        nextQueue = state.queue.slice();
        nextQueue[qIdx] = {
          ...state.queue[qIdx],
          status: "failed",
          error: errorMsg,
          waitingReason: null,
          retryCount: newRetryCount,
          lastError: errorMsg,
          lastAttemptAt: Date.now(),
          updatedAt: Date.now(),
        };
      }
      const existingTask = state.activeTasks[trackId];
      const nextTasks = existingTask
        ? {
            ...state.activeTasks,
            [trackId]: {
              ...existingTask,
              status: "failed" as const,
              retryCount: newRetryCount,
              error: errorMsg,
              waitingReason: null,
            },
          }
        : state.activeTasks;

      return {
        queue: nextQueue,
        activeTasks: nextTasks,
      };
    });

    if (newRetryCount <= MAX_RETRIES) {
      let isOffline = this.isDeviceOffline;
      try {
        if (this.networkStoreRef) {
          isOffline = this.networkStoreRef.getState().status === "offline";
        }
      } catch {}

      if (isOffline) {
        console.log(`[QueueManager] Offline during failure for ${trackId}; deferring retry #${newRetryCount} until reconnect`);
        this.offlineDeferredRetries.add(trackId);
      } else {
        const delay = RETRY_DELAYS_MS[newRetryCount] || 5000;
        console.log(`[QueueManager] Auto-retry #${newRetryCount} scheduled for ${trackId} in ${delay}ms`);
        const timer = setTimeout(() => {
          this.retryTimers.delete(trackId);
          const currentStore = useDownloadStore.getState();
          const currentItem = currentStore.queue.find((q) => q.trackId === trackId);
          if (currentItem && currentItem.status === "failed" && currentItem.retryCount === newRetryCount) {
            currentStore.updateStatus(trackId, "queued", undefined, null);
          }
        }, delay);
        this.retryTimers.set(trackId, timer);
      }
    } else {
      console.log(`[QueueManager] Track ${trackId} failed permanently (${isNonTransient ? "non-transient" : `after ${MAX_RETRIES} attempts`}).`);
      store.updateTelemetry("failed");
    }

    this.scheduleProcessQueue();
  }

  static syncFromNative(): Promise<void> {
    if (!this.nativeSync) {
      this.nativeSync = this.readNativeDownloads().finally(() => {
        this.nativeSync = null;
      });
    }
    return this.nativeSync;
  }

  private static async readNativeDownloads() {
    const { AuraDownload } = await import("@/src/services/native-core");
    if (!AuraDownload) return;
    try {
      const nativeTracks = await AuraDownload.getDownloadedTracks();
      const currentStore = useDownloadStore.getState();
      const downloadedMap: Record<string, DownloadedTrack> = { ...currentStore.downloadedTracks };
      let changed = false;

      nativeTracks.forEach((t) => {
        const nativeAny = t as any;
        const prev = downloadedMap[t.id];

        const isNativeTitleValid = t.title && t.title !== "Unknown Title" && t.title !== "Unknown";
        const isPrevTitleValid = prev?.title && prev.title !== "Unknown Title" && prev.title !== "Unknown";
        const title = isNativeTitleValid ? t.title : (isPrevTitleValid ? prev.title : t.title);

        const isNativeArtistValid = t.artist && t.artist !== "Unknown Artist" && t.artist !== "Unknown";
        const isPrevArtistValid = prev?.artist && prev.artist !== "Unknown Artist" && prev.artist !== "Unknown";
        const artist = isNativeArtistValid ? t.artist : (isPrevArtistValid ? prev.artist : t.artist);

        const nextEntry: DownloadedTrack = {
          id: t.id,
          url: prev?.url || `auramusic://track/${t.id}`,
          title,
          artist,
          art: t.artworkUrl || prev?.art || "",
          localAudioPath: prev?.localAudioPath || `auramusic://track/${t.id}`,
          localArtPath: t.artworkUrl || prev?.localArtPath || "",
          fileSize: t.contentLength || prev?.fileSize || 0,
          downloadedAt: t.downloadedAt || prev?.downloadedAt || Date.now(),
          album: (t.album && t.album !== "Single — Unknown") ? t.album : (prev?.album || t.album || undefined),
          albumId: nativeAny.albumId || prev?.albumId || undefined,
          artistId: nativeAny.artistId || prev?.artistId || undefined,
          duration: (typeof t.duration === "number" && t.duration > 0) ? t.duration : (prev?.duration || undefined),
          isLocal: true,
        };

        if (
          !prev ||
          prev.title !== nextEntry.title ||
          prev.artist !== nextEntry.artist ||
          prev.art !== nextEntry.art ||
          prev.fileSize !== nextEntry.fileSize ||
          prev.album !== nextEntry.album
        ) {
          downloadedMap[t.id] = nextEntry;
          changed = true;
        }
      });

      if (changed) {
        useDownloadStore.setState({ downloadedTracks: downloadedMap });
      }
    } catch (e) {
      console.warn("[DownloadQueueManager] Failed to sync from native:", e);
    }
  }

  static async triggerHydration() {
    const { AuraDownload } = await import("@/src/services/native-core");
    if (!AuraDownload) return;
    try {
      const report = await AuraDownload.hydrateDownloads();
      if (report && (report.artworkHydrated > 0 || report.metadataHydrated > 0 || report.repairedTracks > 0)) {
        await this.syncFromNative();
      }
    } catch (e) {
      console.warn("[DownloadQueueManager] Hydration trigger error:", e);
    }
  }
}
