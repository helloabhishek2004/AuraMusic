import { AppState, AppStateStatus } from 'react-native';
import { AuraRestore } from '@/src/services/native-core';
import { ensureSettingsHydrated, useSettingsStore } from '@/src/features/settings/store/settings.store';
import { useLikesStore } from '@/src/features/likes/store/likes.store';
import { usePlaylistStore } from '@/src/features/playlist/store/playlist.store';
import { useAnalyticsStore } from '@/src/features/analytics/store/analytics.store';
import { useTasteProfileStore } from '@/src/features/taste-profile/store/taste-profile.store';

export interface LocalBackupMetadata {
  exists: boolean;
  schemaVersion?: number;
  exportedAt?: string;
  timestamp?: number;
  appVersion?: string;
  songCount?: number;
  playlistCount?: number;
  historyCount?: number;
  hasSettings?: boolean;
  fileSize?: number;
  checksumValid?: boolean;
  uriString?: string;
  permissionRequired?: boolean;
}

export interface LocalBackupExportResult {
  success: boolean;
  exportedAt: string;
  timestamp: number;
  songCount: number;
  playlistCount: number;
  historyCount: number;
  fileSize: number;
  checksumValid: boolean;
}

export interface LocalBackupStatus {
  isHydrated: boolean;
  isExporting: boolean;
  hasPendingExport: boolean;
  lastSuccessfulBackupAt: number | null;
  lastError: string | null;
  lastMetadata: LocalBackupMetadata | null;
}

const SENSITIVE_KEY_PATTERN = /token|secret|password|cookie|credential|oauth|auth/i;

function waitForPersistHydration(store: any, timeoutMs = 4000): Promise<void> {
  const persist = store?.persist;
  if (!persist || typeof persist.hasHydrated !== 'function') {
    return Promise.resolve();
  }
  if (persist.hasHydrated()) {
    return Promise.resolve();
  }
  return new Promise<void>((resolve) => {
    let settled = false;
    let unsub: (() => void) | undefined;
    const done = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        unsub?.();
      } catch (_) {}
      resolve();
    };
    const timer = setTimeout(done, timeoutMs);
    if (typeof persist.onFinishHydration === 'function') {
      unsub = persist.onFinishHydration(() => done());
    } else {
      done();
    }
  });
}

function sanitizeLikedMetadata(raw: Record<string, any> | undefined): Record<string, any> {
  const safe: Record<string, any> = {};
  if (!raw || typeof raw !== 'object') return safe;
  for (const [trackId, entry] of Object.entries(raw)) {
    if (!entry || typeof entry !== 'object') continue;
    safe[trackId] = {
      id: entry.id || trackId,
      title: entry.title,
      artist: entry.artist,
      art: entry.art,
      duration: entry.duration,
      isLocal: entry.isLocal,
      source: entry.source,
      album: entry.album,
      albumId: entry.albumId,
      artistId: entry.artistId,
    };
  }
  return safe;
}

function stripSensitiveKeys(value: any): any {
  if (Array.isArray(value)) {
    return value.map((item) => stripSensitiveKeys(item));
  }
  if (value && typeof value === 'object') {
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(value)) {
      if (SENSITIVE_KEY_PATTERN.test(k)) continue;
      out[k] = stripSensitiveKeys(v);
    }
    return out;
  }
  return value;
}

/**
 * Service orchestrating automatic and manual local Scoped Storage backups
 * to Documents/AuraMusic/backup.json.
 */
export class LocalBackupService {
  private static isInitialized = false;
  private static isHydrated = false;
  private static debounceTimer: ReturnType<typeof setTimeout> | null = null;
  private static isExporting = false;
  private static activeExportPromise: Promise<LocalBackupExportResult | null> | null = null;
  private static pendingAutoFollowUp = false;
  private static lastObservedSignature: string | null = null;
  private static lastSuccessfulBackupAt: number | null = null;
  private static lastError: string | null = null;
  private static lastMetadata: LocalBackupMetadata | null = null;
  private static statusListeners = new Set<(status: LocalBackupStatus) => void>();
  private static unsubscribers: Array<() => void> = [];
  private static appStateSub: { remove?: () => void } | null = null;
  private static DEBOUNCE_MS = 6000; // 6 second debounce for database entity changes

  static getStatus(): LocalBackupStatus {
    return {
      isHydrated: this.isHydrated,
      isExporting: this.isExporting,
      hasPendingExport: this.pendingAutoFollowUp || this.debounceTimer !== null,
      lastSuccessfulBackupAt:
        this.lastSuccessfulBackupAt ?? useSettingsStore.getState().lastLocalBackupAt ?? null,
      lastError: this.lastError,
      lastMetadata: this.lastMetadata,
    };
  }

  static subscribeStatus(listener: (status: LocalBackupStatus) => void): () => void {
    this.statusListeners.add(listener);
    listener(this.getStatus());
    return () => {
      this.statusListeners.delete(listener);
    };
  }

  private static notifyStatusListeners() {
    const snapshot = this.getStatus();
    this.statusListeners.forEach((listener) => {
      try {
        listener(snapshot);
      } catch (_) {}
    });
  }

  private static canAutoBackup(): boolean {
    // Preserve the previous installation's backup while setup or restore is pending.
    return useSettingsStore.getState().localAutoBackupEnabled &&
      useTasteProfileStore.getState().onboardingCompleted;
  }

  /**
   * Initializes listeners for auto-backup strictly after store hydration:
   * 1. Waits for durable Zustand stores to finish AsyncStorage rehydration.
   * 2. Subscribes to AppState transitions (background / inactive flush).
   * 3. Subscribes to durable Likes, Playlist, Settings, Taste Profile, and Analytics changes.
   */
  static async initialize(): Promise<void> {
    if (this.isInitialized) return;
    this.isInitialized = true;

    await Promise.all([
      ensureSettingsHydrated(),
      waitForPersistHydration(useLikesStore),
      waitForPersistHydration(usePlaylistStore),
      waitForPersistHydration(useTasteProfileStore),
      waitForPersistHydration(useAnalyticsStore),
    ]);

    if (!this.isInitialized) return;

    this.isHydrated = true;
    this.lastObservedSignature = this.buildDurableSignature();
    const persistedBackupAt = useSettingsStore.getState().lastLocalBackupAt ?? null;
    if (persistedBackupAt && !this.lastSuccessfulBackupAt) {
      this.lastSuccessfulBackupAt = persistedBackupAt;
    }

    // 1. App background lifecycle transition
    this.appStateSub = AppState.addEventListener('change', (nextState: AppStateStatus) => {
      if (nextState === 'background' || nextState === 'inactive') {
        if (this.canAutoBackup()) {
          console.info('[LocalBackupService] App transitioning to background -> flushing auto-backup');
          this.triggerAutoBackup(true);
        }
      }
    });

    // 2. Debounced store subscriptions over durable fields only
    const onStoreChange = () => {
      if (!this.isHydrated) return;
      const nextSignature = this.buildDurableSignature();
      if (nextSignature === this.lastObservedSignature) {
        return;
      }
      this.lastObservedSignature = nextSignature;

      if (!this.canAutoBackup()) {
        return;
      }
      this.handleDurableMutation();
    };

    this.unsubscribers = [
      useLikesStore.subscribe(onStoreChange),
      usePlaylistStore.subscribe(onStoreChange),
      useSettingsStore.subscribe(onStoreChange),
      useTasteProfileStore.subscribe(onStoreChange),
      useAnalyticsStore.subscribe(onStoreChange),
    ];

    this.notifyStatusListeners();
    console.info('[LocalBackupService] Local backup engine initialized after hydration');
  }

  private static buildDurableSignature(): string {
    const client = this.gatherClientPayload();
    const playlists = usePlaylistStore.getState();
    const analytics = useAnalyticsStore.getState();

    const playlistSignature = (playlists.playlistOrder || []).map((id) => {
      const p = playlists.playlists?.[id];
      return p ? `${id}:${p.updatedAt || 0}:${p.trackIds?.length || 0}:${p.liked ? 1 : 0}:${p.pinned ? 1 : 0}` : id;
    });

    const analyticsSignature = `${analytics.totalHistoryCount || 0}:${analytics.totalCompletedCount || 0}:${analytics.history?.length || 0}:${analytics.history?.[0]?.id || ''}`;

    return JSON.stringify({
      client,
      playlistSignature,
      playlistSort: playlists.sortBy,
      analyticsSignature,
    });
  }

  private static handleDurableMutation() {
    if (this.isExporting) {
      // Track mutations received during an active export so a follow-up write runs cleanly.
      this.pendingAutoFollowUp = true;
      this.notifyStatusListeners();
      return;
    }
    this.scheduleDebouncedBackup();
  }

  private static scheduleDebouncedBackup() {
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
    }
    this.debounceTimer = setTimeout(() => {
      this.debounceTimer = null;
      this.triggerAutoBackup(false);
    }, this.DEBOUNCE_MS);
    this.notifyStatusListeners();
  }

  private static async executeSingleExport(): Promise<LocalBackupExportResult> {
    if (!AuraRestore || typeof AuraRestore.exportLocalBackup !== 'function') {
      throw new Error('Native Local Backup engine is not available on this device');
    }

    const clientSettings = this.gatherClientPayload();
    this.lastObservedSignature = this.buildDurableSignature();
    const result = await AuraRestore.exportLocalBackup(JSON.stringify(clientSettings));

    if (!result || result.success === false || result.checksumValid === false) {
      throw new Error('Local backup verification failed during export');
    }

    const timestamp = result.timestamp || Date.now();
    this.lastSuccessfulBackupAt = timestamp;
    this.lastError = null;
    this.lastMetadata = {
      exists: true,
      schemaVersion: 1,
      exportedAt: result.exportedAt,
      timestamp,
      songCount: result.songCount,
      playlistCount: result.playlistCount,
      historyCount: result.historyCount,
      hasSettings: true,
      fileSize: result.fileSize,
      checksumValid: result.checksumValid,
    };

    try {
      useSettingsStore.getState().setLastLocalBackupAt(timestamp);
    } catch (_) {}

    return result;
  }

  /**
   * Serialized export runner used by automatic backup (debounce + background).
   * If a write is already running, flags a trailing follow-up instead of dropping changes.
   */
  static async triggerAutoBackup(immediate = false): Promise<LocalBackupExportResult | null> {
    if (!AuraRestore || typeof AuraRestore.exportLocalBackup !== 'function') return null;

    if (!this.isHydrated) {
      await Promise.all([
        ensureSettingsHydrated(),
        waitForPersistHydration(useLikesStore),
        waitForPersistHydration(usePlaylistStore),
        waitForPersistHydration(useTasteProfileStore),
        waitForPersistHydration(useAnalyticsStore),
      ]);
      this.isHydrated = true;
    }

    if (!this.canAutoBackup()) {
      if (this.debounceTimer) {
        clearTimeout(this.debounceTimer);
        this.debounceTimer = null;
      }
      this.pendingAutoFollowUp = false;
      this.notifyStatusListeners();
      return null;
    }

    if (immediate && this.debounceTimer) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }

    if (this.isExporting && this.activeExportPromise) {
      this.pendingAutoFollowUp = true;
      this.notifyStatusListeners();
      return this.activeExportPromise;
    }

    const runLoop = async (): Promise<LocalBackupExportResult | null> => {
      this.isExporting = true;
      this.pendingAutoFollowUp = false;
      this.notifyStatusListeners();

      let latestResult: LocalBackupExportResult | null = null;
      try {
        while (true) {
          if (!this.canAutoBackup()) {
            this.pendingAutoFollowUp = false;
            break;
          }
          try {
            latestResult = await this.executeSingleExport();
            console.info('[LocalBackupService] Auto backup completed successfully:', latestResult);
          } catch (e: any) {
            // Preserve lastSuccessfulBackupAt & lastMetadata on interrupted/failed write
            this.lastError = e?.message || 'Auto backup failed';
            this.pendingAutoFollowUp = false;
            console.warn('[LocalBackupService] Auto backup failed (previous backup preserved):', this.lastError);
            break;
          }

          if (!this.pendingAutoFollowUp) {
            break;
          }
          this.pendingAutoFollowUp = false;
        }
      } finally {
        this.isExporting = false;
        this.activeExportPromise = null;
        this.notifyStatusListeners();
      }
      return latestResult;
    };

    this.activeExportPromise = runLoop();
    return this.activeExportPromise;
  }

  /**
   * Triggers a manual user backup now, waiting for any active background write to settle
   * so two exports never write concurrently.
   */
  static async exportManualBackup(): Promise<LocalBackupExportResult> {
    if (!AuraRestore || typeof AuraRestore.exportLocalBackup !== 'function') {
      throw new Error('Native Local Backup engine is not available on this device');
    }

    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }

    if (this.activeExportPromise) {
      try {
        await this.activeExportPromise;
      } catch (_) {}
    }

    const manualRun = (async () => {
      this.isExporting = true;
      this.notifyStatusListeners();
      try {
        const result = await this.executeSingleExport();
        // If edits arrived during manual export and auto-backup is enabled, trigger trailing sync.
        if (this.pendingAutoFollowUp && useSettingsStore.getState().localAutoBackupEnabled) {
          setTimeout(() => {
            this.triggerAutoBackup(true);
          }, 0);
        }
        return result;
      } catch (e: any) {
        this.lastError = e?.message || 'Manual backup failed';
        throw e;
      } finally {
        this.isExporting = false;
        this.activeExportPromise = null;
        this.notifyStatusListeners();
      }
    })();

    this.activeExportPromise = manualRun;
    return await manualRun;
  }

  /**
   * Checks public Documents/AuraMusic/backup.json for existing backup files.
   */
  static async checkForBackup(): Promise<LocalBackupMetadata> {
    if (!AuraRestore || typeof AuraRestore.checkForLocalBackup !== 'function') {
      return { exists: false };
    }
    try {
      const meta = await AuraRestore.checkForLocalBackup();
      if (meta?.exists && meta?.checksumValid !== false) {
        this.lastMetadata = meta;
        if (meta.timestamp) {
          this.lastSuccessfulBackupAt = meta.timestamp;
          try {
            useSettingsStore.getState().setLastLocalBackupAt(meta.timestamp);
          } catch (_) {}
        }
        this.notifyStatusListeners();
      }
      return meta;
    } catch (e) {
      console.warn('[LocalBackupService] Failed to check for backup:', e);
      return { exists: false };
    }
  }

  /**
   * Restores data from Documents/AuraMusic/backup.json into Room and synchronizes Zustand stores.
   */
  static async restoreBackup(): Promise<{
    success: boolean;
    message: string;
    timestamp: number;
    permissionRequired?: boolean;
  }> {
    if (!AuraRestore || typeof AuraRestore.importLocalBackup !== 'function') {
      throw new Error('Native Local Backup engine is not available on this device');
    }

    const result = await AuraRestore.importLocalBackup();
    if (!result.success) {
      if (result.permissionRequired) {
        return {
          success: false,
          permissionRequired: true,
          message: result.message,
          timestamp: Date.now(),
        };
      }
      throw new Error(result.message || 'Local backup restore failed');
    }

    // Force WAL Checkpoint
    try {
      if (typeof AuraRestore.checkpointWal === 'function') {
        await AuraRestore.checkpointWal();
      }
    } catch (_) {}

    // Resynchronize client Zustand stores from Room and client settings
    await this.resyncStoresAfterRestore(result.clientSettingsJson);

    return result;
  }

  /**
   * Restores data by opening the Android system document picker (SAF),
   * allowing the user to select any backup.json file without requiring broad permissions.
   */
  static async pickAndRestoreBackup(): Promise<{
    success: boolean;
    message: string;
    timestamp: number;
    cancelled?: boolean;
  }> {
    if (!AuraRestore || typeof AuraRestore.pickAndRestoreBackup !== 'function') {
      throw new Error('Document Picker is not available on this device');
    }

    const result = await AuraRestore.pickAndRestoreBackup();
    if (result.cancelled) {
      return {
        success: false,
        cancelled: true,
        message: result.message || 'File selection cancelled',
        timestamp: Date.now(),
      };
    }

    if (!result.success) {
      throw new Error(result.message || 'Selected backup restore failed');
    }

    try {
      if (typeof AuraRestore.checkpointWal === 'function') {
        await AuraRestore.checkpointWal();
      }
    } catch (_) {}

    await this.resyncStoresAfterRestore(result.clientSettingsJson);

    return {
      success: true,
      message: result.message || 'Backup restored successfully from selected file.',
      timestamp: Date.now(),
    };
  }

  static async requestManageStoragePermission(): Promise<boolean> {
    if (!AuraRestore || typeof AuraRestore.requestManageStoragePermission !== 'function') {
      return false;
    }
    return await AuraRestore.requestManageStoragePermission();
  }

  static async isStorageManagerGranted(): Promise<boolean> {
    if (!AuraRestore || typeof AuraRestore.isStorageManagerGranted !== 'function') {
      return true;
    }
    return await AuraRestore.isStorageManagerGranted();
  }

  /**
   * Collects client preferences and state to bundle into the JSON backup.
   * Explicitly excludes any account tokens or credentials.
   */
  private static gatherClientPayload() {
    const settings = useSettingsStore.getState();
    const likes = useLikesStore.getState();
    const taste = useTasteProfileStore.getState();

    return stripSensitiveKeys({
      settings: {
        streamingQualityWifi: settings.streamingQualityWifi,
        streamingQualityCellular: settings.streamingQualityCellular,
        downloadQualityWifi: settings.downloadQualityWifi,
        downloadQualityCellular: settings.downloadQualityCellular,
        downloadOnlyOnWifi: settings.downloadOnlyOnWifi,
        autoDownloadLikedSongs: settings.autoDownloadLikedSongs,
        normalizeVolume: settings.normalizeVolume,
        autoplayEnabled: settings.autoplayEnabled,
        smartShuffleEnabled: settings.smartShuffleEnabled,
        maxSongCacheGB: settings.maxSongCacheGB,
        reduceMotion: settings.reduceMotion,
        accentColor: settings.accentColor,
        hapticsEnabled: settings.hapticsEnabled,
        localAutoBackupEnabled: settings.localAutoBackupEnabled,
      },
      likedTrackIds: likes.likedTrackIds || {},
      likedAt: likes.likedAt || {},
      likedMetadata: sanitizeLikedMetadata(likes.trackMetadata),
      tasteProfile: {
        name: taste.name,
        favoriteArtists: taste.favoriteArtists,
        songLanguages: taste.songLanguages,
        genres: taste.genres,
        onboardingCompleted: taste.onboardingCompleted,
      },
    });
  }

  /**
   * Refreshes client-side Zustand stores after a database import.
   */
  private static async resyncStoresAfterRestore(clientSettingsJson?: string) {
    try {
      // 1. Re-initialize playlists from Room
      await usePlaylistStore.getState().initialize();
      console.info('[LocalBackupService] Playlists store resynchronized');
    } catch (e) {
      console.warn('[LocalBackupService] Failed to resync playlists store:', e);
    }

    try {
      // 2. Re-initialize analytics / history from Room
      await useAnalyticsStore.getState().initialize();
      console.info('[LocalBackupService] Analytics store resynchronized');
    } catch (e) {
      console.warn('[LocalBackupService] Failed to resync analytics store:', e);
    }

    // 3. Unpack client settings, likes, and taste profile if available
    if (clientSettingsJson) {
      try {
        const clientData = JSON.parse(clientSettingsJson);

        // Restore Settings
        if (clientData.settings) {
          useSettingsStore.getState().restoreSettings(clientData.settings);
          console.info('[LocalBackupService] Settings store resynchronized');
        }

        // Restore Likes
        if (clientData.likedTrackIds) {
          useLikesStore.getState().restoreLikes(
            clientData.likedTrackIds,
            clientData.likedAt || {},
            clientData.likedMetadata || {}
          );
          console.info('[LocalBackupService] Likes store resynchronized');
        }

        // Restore Taste Profile
        if (clientData.tasteProfile) {
          const tp = clientData.tasteProfile;
          await useTasteProfileStore.getState().markCompletedFromRestore({
            name: tp.name || 'Music Lover',
            favoriteArtists: tp.favoriteArtists || [],
            songLanguages: tp.songLanguages || [],
            genres: tp.genres || [],
            onboardingCompleted: true,
          });
          console.info('[LocalBackupService] Taste profile restored and marked completed');
        }
      } catch (e) {
        console.warn('[LocalBackupService] Failed to unpack restored client settings:', e);
      }
    } else {
      try {
        // Fallback: ensure taste profile is marked completed if it was not completed
        const taste = useTasteProfileStore.getState();
        if (!taste.onboardingCompleted) {
          await taste.markCompletedFromRestore();
        }
      } catch (e) {
        console.warn('[LocalBackupService] Failed to update taste profile state:', e);
      }
    }
  }

  /**
   * Tears down active listeners (used in automated tests or cleanup).
   */
  static resetForTesting(options?: { debounceMs?: number }) {
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
    this.unsubscribers.forEach((unsub) => {
      try {
        unsub();
      } catch (_) {}
    });
    this.unsubscribers = [];
    try {
      this.appStateSub?.remove?.();
    } catch (_) {}
    this.appStateSub = null;
    this.isInitialized = false;
    this.isHydrated = false;
    this.isExporting = false;
    this.activeExportPromise = null;
    this.pendingAutoFollowUp = false;
    this.lastObservedSignature = null;
    this.lastSuccessfulBackupAt = null;
    this.lastError = null;
    this.lastMetadata = null;
    this.DEBOUNCE_MS = options?.debounceMs ?? 6000;
    this.notifyStatusListeners();
  }
}
