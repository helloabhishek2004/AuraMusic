import { askWithRetry } from '../features/network/utils/ask-with-retry';
import { useNetworkStore } from '../features/network/store/network.store';

/** A slow mobile connection can take this long and still answer. */
const TIMEOUT_MS = 30000;
let lastFailedAt = 0;

/** True when YouTube Music could not be reached since then, rather than having nothing to give. */
export const couldNotReachSince = (at: number) => lastFailedAt >= at;

/**
 * Every YouTube Music request goes through here, so all of them survive a dropped
 * connection, a slow first request or a busy server in the same way.
 */
export function withRetries<T extends object>(native: T, { timeoutMs = TIMEOUT_MS, waitMs = 600 } = {}): T {
  const calls = new Map<string, unknown>();
  return new Proxy({} as T, {
    get: (_, name: string) => {
      const known = calls.get(name);
      if (known) return known;
      const call = (native as any)[name];
      if (typeof call !== 'function') return call;
      const retried = async (...args: unknown[]) => {
        try {
          return await askWithRetry(() => (native as any)[name](...args), {
            timeoutMs, waitMs, retry: () => !useNetworkStore.getState().isOffline,
          });
        } catch (error) {
          lastFailedAt = Date.now();
          throw error;
        }
      };
      calls.set(name, retried);
      return retried;
    },
  });
}
