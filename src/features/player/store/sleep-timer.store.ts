import { create } from 'zustand';
import { AuraPlayer } from '../../../services/native-core';
import type { NativeSleepTimerState } from '../../../services/native-core';

export type SleepTimerMode = 'off' | 'duration' | 'end_of_track';

export interface SleepTimerState {
  active: boolean;
  mode: SleepTimerMode;
  durationMs: number;
  remainingMs: number;
  endAtEpochMs: number;
  lastReason: string;
  turnOffScreen: boolean;
  screenOffPermissionGranted: boolean;
  applyNativeState: (state: NativeSleepTimerState, nowMs?: number) => void;
  setDuration: (durationMs: number) => Promise<void>;
  setEndOfTrack: () => Promise<void>;
  cancel: () => Promise<void>;
  syncFromNative: () => Promise<void>;
  setTurnOffScreen: (enabled: boolean) => Promise<boolean>;
  tickRemaining: (nowMs?: number) => void;
}

export const SLEEP_TIMER_PRESETS_MINUTES = [5, 15, 30, 45, 60] as const;
export const MIN_CUSTOM_SLEEP_MINUTES = 1;
export const MAX_CUSTOM_SLEEP_MINUTES = 480;

export function clampCustomSleepMinutes(value: number): number {
  if (!Number.isFinite(value)) return 10;
  return Math.max(MIN_CUSTOM_SLEEP_MINUTES, Math.min(MAX_CUSTOM_SLEEP_MINUTES, Math.round(value)));
}

let _countdownTimer: ReturnType<typeof setInterval> | null = null;

function stopCountdownInterval() {
  if (_countdownTimer !== null) {
    clearInterval(_countdownTimer);
    _countdownTimer = null;
  }
}

export function reduceSleepTimerState(
  nativeState: NativeSleepTimerState,
  nowMs: number = Date.now()
): Pick<
  SleepTimerState,
  'active' | 'mode' | 'durationMs' | 'remainingMs' | 'endAtEpochMs' | 'lastReason' | 'turnOffScreen' | 'screenOffPermissionGranted'
> {
  const mode: SleepTimerMode = nativeState.active
    ? nativeState.mode === 'end_of_track'
      ? 'end_of_track'
      : nativeState.mode === 'duration'
        ? 'duration'
        : 'off'
    : 'off';

  const endAtEpochMs = mode === 'duration' ? Math.max(0, nativeState.endAtEpochMs || 0) : 0;
  const remainingMs =
    mode === 'duration'
      ? endAtEpochMs > 0
        ? Math.max(0, endAtEpochMs - nowMs)
        : Math.max(0, nativeState.remainingMs || 0)
      : 0;

  return {
    active: mode !== 'off',
    mode,
    durationMs: mode === 'duration' ? Math.max(0, nativeState.durationMs || 0) : 0,
    remainingMs,
    endAtEpochMs,
    lastReason: nativeState.reason || 'none',
    turnOffScreen: nativeState.turnOffScreen ?? true,
    screenOffPermissionGranted: Boolean(nativeState.screenOffPermissionGranted),
  };
}

export function formatSleepTimerRemaining(ms: number): string {
  const totalSeconds = Math.max(0, Math.ceil(ms / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
  }
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

export const useSleepTimerStore = create<SleepTimerState>((set, get) => ({
  active: false,
  mode: 'off',
  durationMs: 0,
  remainingMs: 0,
  endAtEpochMs: 0,
  lastReason: 'none',
  turnOffScreen: true,
  screenOffPermissionGranted: false,

  applyNativeState: (nativeState: NativeSleepTimerState, nowMs: number = Date.now()) => {
    const next = reduceSleepTimerState(nativeState, nowMs);
    set(next);

    if (next.active && next.mode === 'duration') {
      if (_countdownTimer === null) {
        _countdownTimer = setInterval(() => {
          useSleepTimerStore.getState().tickRemaining();
        }, 1000);
      }
    } else {
      stopCountdownInterval();
    }
  },

  setDuration: async (durationMs: number) => {
    if (!AuraPlayer?.setSleepTimer) return;
    const state = await AuraPlayer.setSleepTimer(durationMs);
    if (state) {
      get().applyNativeState(state);
    }
  },

  setEndOfTrack: async () => {
    if (!AuraPlayer?.setSleepTimerEndOfTrack) return;
    const state = await AuraPlayer.setSleepTimerEndOfTrack();
    if (state) {
      get().applyNativeState(state);
    }
  },

  cancel: async () => {
    if (!AuraPlayer?.cancelSleepTimer) {
      stopCountdownInterval();
      set({
        active: false,
        mode: 'off',
        durationMs: 0,
        remainingMs: 0,
        endAtEpochMs: 0,
        lastReason: 'cancelled',
      });
      return;
    }
    const state = await AuraPlayer.cancelSleepTimer();
    if (state) {
      get().applyNativeState(state);
    }
  },

  syncFromNative: async () => {
    if (!AuraPlayer?.getSleepTimerState) return;
    try {
      const state = await AuraPlayer.getSleepTimerState();
      if (state) {
        get().applyNativeState(state);
      }
    } catch (err) {
      console.warn('[SleepTimer] Failed to sync state from native:', err);
    }
  },

  setTurnOffScreen: async (enabled: boolean) => {
    if (!AuraPlayer) return false;
    try {
      if (enabled && !get().screenOffPermissionGranted && AuraPlayer.requestScreenOffPermission) {
        const granted = await AuraPlayer.requestScreenOffPermission();
        if (AuraPlayer.setSleepTimerTurnOffScreen) {
          const updated = await AuraPlayer.setSleepTimerTurnOffScreen(Boolean(granted));
          if (updated) get().applyNativeState(updated);
        } else {
          await get().syncFromNative();
        }
        return Boolean(granted);
      }
      if (AuraPlayer.setSleepTimerTurnOffScreen) {
        const updated = await AuraPlayer.setSleepTimerTurnOffScreen(enabled);
        if (updated) get().applyNativeState(updated);
      }
      return enabled;
    } catch (err) {
      console.warn('[SleepTimer] Failed updating turnOffScreen:', err);
      return false;
    }
  },

  tickRemaining: (nowMs: number = Date.now()) => {
    const s = get();
    if (!s.active || s.mode !== 'duration') {
      stopCountdownInterval();
      return;
    }
    const remainingMs = s.endAtEpochMs > 0 ? Math.max(0, s.endAtEpochMs - nowMs) : 0;
    if (remainingMs !== s.remainingMs) {
      set({ remainingMs });
    }
    if (remainingMs === 0) {
      stopCountdownInterval();
      void s.syncFromNative();
    }
  },
}));
