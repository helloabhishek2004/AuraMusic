import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import AsyncStorage from '@react-native-async-storage/async-storage';

export type AudioQuality = 'low' | 'normal' | 'high' | 'best';

export interface SettingsState {
  // STREAMING
  streamingQualityWifi: AudioQuality;
  streamingQualityCellular: AudioQuality;

  // DOWNLOADS
  downloadQualityWifi: AudioQuality;
  downloadQualityCellular: AudioQuality;
  downloadOnlyOnWifi: boolean;
  autoDownloadLikedSongs: boolean;

  // PLAYBACK
  normalizeVolume: boolean;
  autoplayEnabled: boolean;
  smartShuffleEnabled: boolean;

  // STORAGE
  maxSongCacheGB: number | 'unlimited';

  // UI
  reduceMotion: boolean;
  accentColor: string;
  hapticsEnabled: boolean;

  // CLOUD BACKUP & SYNC (Preserved)
  googleSyncEnabled: boolean;

  // LOCAL BACKUP & RESTORE
  localAutoBackupEnabled: boolean;
  lastLocalBackupAt: number | null;

  // ACTIONS
  setStreamingQuality: (type: 'wifi' | 'cellular', quality: AudioQuality) => void;
  setDownloadQuality: (type: 'wifi' | 'cellular', quality: AudioQuality) => void;
  toggleSetting: (key: keyof Omit<SettingsState, 'streamingQualityWifi' | 'streamingQualityCellular' | 'downloadQualityWifi' | 'downloadQualityCellular' | 'maxSongCacheGB' | 'accentColor' | 'lastLocalBackupAt' | 'setStreamingQuality' | 'setDownloadQuality' | 'toggleSetting' | 'setMaxSongCache' | 'setAccentColor' | 'setGoogleSyncEnabled' | 'setLocalAutoBackupEnabled' | 'setLastLocalBackupAt' | 'restoreSettings'>) => void;
  setMaxSongCache: (limit: number | 'unlimited') => void;
  setAccentColor: (color: string) => void;
  setGoogleSyncEnabled: (enabled: boolean) => void;
  setLocalAutoBackupEnabled: (enabled: boolean) => void;
  setLastLocalBackupAt: (timestamp: number | null) => void;
  restoreSettings: (settings: Partial<SettingsState>) => void;
}

let _settingsHydrated = false;
let _resolveSettingsHydrated: () => void = () => {};
const _settingsHydrationPromise = new Promise<void>((resolve) => {
  _resolveSettingsHydrated = resolve;
});

export function isSettingsHydrated(): boolean {
  return _settingsHydrated;
}

export function ensureSettingsHydrated(): Promise<void> {
  if (_settingsHydrated) return Promise.resolve();
  return _settingsHydrationPromise;
}

export const useSettingsStore = create<SettingsState>()(
  persist(
    (set) => ({
      // Default values
      streamingQualityWifi: 'high',
      streamingQualityCellular: 'normal',
      downloadQualityWifi: 'best',
      downloadQualityCellular: 'high',
      downloadOnlyOnWifi: true,
      autoDownloadLikedSongs: false,
      normalizeVolume: true,
      autoplayEnabled: true,
      smartShuffleEnabled: true,
      maxSongCacheGB: 5,
      reduceMotion: false,
      accentColor: '#B19CD9',
      hapticsEnabled: true,
      googleSyncEnabled: true,
      localAutoBackupEnabled: true,
      lastLocalBackupAt: null,

      // Actions
      setStreamingQuality: (type, quality) => {
        if (type === 'wifi') set({ streamingQualityWifi: quality });
        else set({ streamingQualityCellular: quality });
        try {
          const { SettingsSyncService } = require('../services/settings-sync.service');
          SettingsSyncService.syncAll();
        } catch (_) {}
      },
      setDownloadQuality: (type, quality) => {
        if (type === 'wifi') set({ downloadQualityWifi: quality });
        else set({ downloadQualityCellular: quality });
        try {
          const { SettingsSyncService } = require('../services/settings-sync.service');
          SettingsSyncService.syncAll();
        } catch (_) {}
      },
      toggleSetting: (key) => set((state: any) => {
        const newValue = !state[key];
        const updates: any = { [key]: newValue };

        // Auto-download liked songs backfill
        if (key === 'autoDownloadLikedSongs' && newValue === true) {
          try {
            const { useLikesStore } = require('../../likes/store/likes.store');
            useLikesStore.getState().backfillAutoDownloads();
          } catch (_) {}
        }
        
        setTimeout(() => {
          try {
            const { SettingsSyncService } = require('../services/settings-sync.service');
            SettingsSyncService.syncAll();
          } catch (_) {}
        }, 0);

        return updates;
      }),
      setMaxSongCache: (limit) => {
        set({ maxSongCacheGB: limit });
        try {
          const { SettingsSyncService } = require('../services/settings-sync.service');
          SettingsSyncService.syncAll();
        } catch (_) {}
      },
      setAccentColor: (color) => set({ accentColor: color }),
      setGoogleSyncEnabled: (enabled) => {
        set({ googleSyncEnabled: enabled });
        try {
          const { SettingsSyncService } = require('../services/settings-sync.service');
          SettingsSyncService.syncGoogleSync(enabled);
        } catch (_) {}
      },
      setLocalAutoBackupEnabled: (enabled) => set({ localAutoBackupEnabled: enabled }),
      setLastLocalBackupAt: (timestamp) => set({ lastLocalBackupAt: timestamp }),
      restoreSettings: (restored) => {
        set((state) => ({ ...state, ...restored }));
        try {
          const { SettingsSyncService } = require('../services/settings-sync.service');
          SettingsSyncService.syncAll();
        } catch (_) {}
      },
    }),
    {
      name: 'aura-settings',
      storage: createJSONStorage(() => AsyncStorage),
      version: 1,
      onRehydrateStorage: () => {
        return (_state, error) => {
          if (error) {
            console.warn('[AuraRestore] Settings hydration error:', error);
          } else {
            console.info('[AuraRestore] Settings hydration complete');
          }
          _settingsHydrated = true;
          _resolveSettingsHydrated();
          try {
            const { SettingsSyncService } = require('../services/settings-sync.service');
            SettingsSyncService.syncAll();
          } catch (_) {}
        };
      },
      migrate: (persistedState: any, version: number) => {
        if (version === 0) {
          // Perform migrations if needed
        }
        return persistedState as SettingsState;
      },
    }
  )
);
