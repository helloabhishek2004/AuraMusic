import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire, registerHooks } from 'node:module';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

globalThis.require = createRequire(import.meta.url);
const stored = new Map();
globalThis.__storage = {
  getItem: async (key) => stored.get(key) ?? null,
  setItem: async (key, value) => { stored.set(key, value); },
  removeItem: async (key) => { stored.delete(key); },
};
registerHooks({
  resolve(specifier, context, next) {
    if (/^(react-native|expo)|^@react-native/.test(specifier)) return { url: `mock:${specifier}`, shortCircuit: true };
    if (specifier.startsWith('.') && context.parentURL?.startsWith('file:')) {
      const url = new URL(`${specifier}.ts`, context.parentURL);
      if (existsSync(url)) return { url: url.href, shortCircuit: true };
    }
    return next(specifier, context);
  },
  load(url, context, next) {
    if (url.startsWith('mock:')) {
      return {
        format: 'module',
        shortCircuit: true,
        source: url.endsWith('async-storage')
          ? 'export default globalThis.__storage;'
          : `export const Platform = { OS: 'android' }; export const NativeModules = {};
             export const AppState = { currentState: 'active', addEventListener: () => ({ remove() {} }) };
             export default {};`,
      };
    }
    if (!url.endsWith('.ts')) return next(url, context);
    const { outputText } = ts.transpileModule(readFileSync(fileURLToPath(url), 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
    });
    return { format: 'module', source: outputText, shortCircuit: true };
  },
});

const from = (path) => import(new URL(`../src/${path}.ts`, import.meta.url));
const { readNetwork } = await from('features/network/utils/read-network');
const { askWithRetry } = await from('features/network/utils/ask-with-retry');
const { fetchWithTimeout } = await from('features/network/utils/fetch-with-timeout');
const { useNetworkStore } = await from('features/network/store/network.store');
const { withRetries, couldNotReachSince } = await from('services/youtube-reach');
const { describeConnection, settleInterrupted } = await from('features/connected-libraries/utils/connection-state');
const { weaveRelated } = await from('features/taste-profile/utils/related-artists');
const { fetchLiveSongs, forgetFailedSongs } = await from('features/recommendations/services/live-songs.service');

test('only a phone with no network at all counts as offline', () => {
  assert.deepEqual(readNetwork({ type: 'none', isConnected: false }), { status: 'offline', connectionType: 'none' });
  // What a new install, a DNS filter or a VPN looks like to Android
  assert.equal(readNetwork({ type: 'wifi', isConnected: true, isInternetReachable: false }).status, 'degraded');
  assert.equal(readNetwork({ type: 'cellular', isConnected: true, isInternetReachable: null }).status, 'online');
  assert.equal(readNetwork({ type: 'vpn', isConnected: true, isInternetReachable: true }).connectionType, 'other');
  assert.equal(readNetwork({ type: 'unknown', isConnected: null }).status, 'unknown');
});

test('requests are allowed until the phone says it is offline', () => {
  const allowed = (status) => {
    useNetworkStore.getState().setNetworkState({ status });
    return useNetworkStore.getState().isOnline;
  };
  assert.equal(useNetworkStore.getState().isOnline, true);
  assert.deepEqual(['unknown', 'degraded', 'online', 'offline'].map(allowed), [true, true, true, false]);
  allowed('online');
});

test('a dropped request is tried again, but not for ever', async () => {
  let calls = 0;
  const flaky = async () => {
    calls += 1;
    if (calls < 3) throw new Error('reset');
    return 'songs';
  };
  assert.equal(await askWithRetry(flaky, { timeoutMs: 1000, waitMs: 1 }), 'songs');
  assert.equal(calls, 3);

  calls = -10;
  await assert.rejects(askWithRetry(flaky, { timeoutMs: 1000, waitMs: 1 }), /reset/);
  assert.equal(calls, -7);

  calls = 0;
  const refuses = async () => { calls += 1; throw new Error('YouTube Music answered with HTTP 403'); };
  await assert.rejects(askWithRetry(refuses, { timeoutMs: 1000, waitMs: 1 }), /403/);
  assert.equal(calls, 1);

  await assert.rejects(askWithRetry(() => new Promise(() => {}), { timeoutMs: 20 }), /Timed out/);
});

test('YouTube calls retry online, stop at once offline, and record that they failed', async () => {
  let calls = 0;
  const native = { search: async (query) => { calls += 1; if (calls === 1) throw new Error('reset'); return [query]; } };
  const api = withRetries(native, { waitMs: 1 });
  assert.equal(api.search, api.search);
  assert.equal(typeof api.missing, 'undefined');
  assert.deepEqual(await api.search('songs'), ['songs']);
  assert.equal(couldNotReachSince(1), false);

  useNetworkStore.getState().setNetworkState({ status: 'offline' });
  calls = 0;
  const startedAt = Date.now();
  await assert.rejects(api.search('songs'), /reset/);
  assert.equal(calls, 1);
  assert.equal(couldNotReachSince(startedAt), true);
  useNetworkStore.getState().setNetworkState({ status: 'online' });
});

test('a server that never answers is given up on', async () => {
  const real = globalThis.fetch;
  globalThis.fetch = (_url, { signal }) => new Promise((_, reject) => signal.addEventListener('abort', () => reject(new Error('aborted'))));
  try {
    await assert.rejects(fetchWithTimeout('https://example.test', {}, 15), /aborted/);
  } finally {
    globalThis.fetch = real;
  }
});

test('songs that failed are asked for again as soon as the internet is back', async () => {
  let up = false;
  const search = async () => { if (!up) throw new Error('reset'); return [{ id: 'a', title: 'Song', artist: 'Someone', duration: 200 }]; };
  assert.equal((await fetchLiveSongs('first install', { search })).length, 0);
  up = true;
  assert.equal((await fetchLiveSongs('first install', { search })).length, 0);
  forgetFailedSongs();
  assert.equal((await fetchLiveSongs('first install', { search })).length, 1);
});

test('a connected app says what is really happening', () => {
  const now = 10 * 3600_000;
  const service = (extra) => ({ providerId: 'ytmusic', displayName: 'YouTube Music', playlists: [], ...extra });
  const see = (extra, offline) => describeConnection(service(extra), { now, offline });

  assert.deepEqual(see({ status: 'not_connected' }).action, 'connect');
  assert.equal(see({ status: 'not_connected', error: 'Google could not sign you in.' }).action, 'retry-connect');
  assert.equal(see({ status: 'not_connected' }, true).action, null);
  assert.equal(see({ status: 'connecting' }).busy, true);
  assert.equal(see({ status: 'syncing' }).text, 'Getting your library');
  assert.equal(see({ status: 'syncing', lastSyncedAt: now }).text, 'Checking for changes');
  assert.equal(see({ status: 'connected', accountName: 'Asha', lastSyncedAt: now - 300_000 }).text, 'Asha · Updated 5 min ago');
  const failed = see({ status: 'connected', error: "Couldn't reach YouTube.", lastSyncedAt: now });
  assert.deepEqual([failed.tone, failed.linked, failed.action], ['problem', true, 'retry-sync']);
  assert.match(see({ status: 'connected', error: 'x', lastSyncedAt: now }, true).text, /^You're offline/);
  assert.deepEqual([see({ status: 'auth_expired' }).linked, see({ status: 'auth_expired' }).action], [false, 'sign-in']);
});

test('closing the app during a sign-in or update does not leave it running for ever', () => {
  assert.equal(settleInterrupted({ status: 'syncing' }).status, 'connected');
  assert.equal(settleInterrupted({ status: 'connecting' }).status, 'not_connected');
  assert.equal(settleInterrupted({ status: 'connecting', lastSyncedAt: 1 }).status, 'connected');
  assert.equal(settleInterrupted({ status: 'auth_expired' }).status, 'auth_expired');
});

test('artists like a chosen one appear right after it, and nobody appears twice', () => {
  const artist = (name) => ({ id: name, name, source: 'dynamic' });
  const names = (list) => list.map((item) => item.name).join('');
  const list = ['A', 'B', 'C', 'D'].map(artist);
  assert.equal(names(weaveRelated(list, [], new Map())), 'ABCD');
  const related = new Map([['b', [artist('X'), artist('D')]]]);
  assert.equal(names(weaveRelated(list, [artist('B')], related)), 'ABXDC');
  // Found by searching, so not on the page yet
  related.set('s', [artist('Y'), artist('S')]);
  assert.equal(names(weaveRelated(list, [artist('S')], related)), 'SYABXDC');
  // Choosing a suggestion adds to the row it came from
  related.set('x', [artist('Z'), artist('B')]);
  assert.equal(names(weaveRelated(list, [artist('X'), artist('B')], related)), 'ABXZDC');
});
