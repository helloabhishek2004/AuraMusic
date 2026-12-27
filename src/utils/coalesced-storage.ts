import AsyncStorage from '@react-native-async-storage/async-storage';
import { AppState } from 'react-native';
import type { PersistStorage, StorageValue } from 'zustand/middleware';

const WRITE_DELAY_MS = 800;

/**
 * Storage for stores that change several times in a row, such as when a song ends.
 * The changes are written once. Leaving the app writes straight away, because
 * Android stops timers in the background.
 */
export function createCoalescedStorage<S>(): PersistStorage<S> {
  const waiting = new Map<string, StorageValue<S>>();
  let timer: ReturnType<typeof setTimeout> | null = null;

  const flush = async (): Promise<void> => {
    if (timer) clearTimeout(timer);
    timer = null;
    const writes = [...waiting];
    waiting.clear();
    await Promise.all(writes.map(([name, value]) =>
      AsyncStorage.setItem(name, JSON.stringify(value)).catch((error) => {
        console.warn(`[Storage] Could not save ${name}:`, error);
      })));
  };

  AppState?.addEventListener?.('change', (next) => {
    if (next !== 'active') void flush();
  });

  return {
    async getItem(name) {
      const pending = waiting.get(name);
      if (pending) return pending;
      const raw = await AsyncStorage.getItem(name);
      return raw ? JSON.parse(raw) : null;
    },
    setItem(name, value) {
      waiting.set(name, value);
      if (AppState?.currentState && AppState.currentState !== 'active') {
        timer ??= setTimeout(() => void flush(), 0);
      } else {
        timer ??= setTimeout(() => void flush(), WRITE_DELAY_MS);
      }
    },
    async removeItem(name) {
      waiting.delete(name);
      await AsyncStorage.removeItem(name);
    },
  };
}
