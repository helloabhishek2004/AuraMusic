import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire, registerHooks } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const require = createRequire(import.meta.url);
const Module = require('node:module');
const rootDir = process.cwd();

// Mock React Native / Expo / NativeCore modules so real store + queue manager code runs in Node
const mockAsyncStorageMap = new Map();
const mockAppStateListeners = [];
const mockReconnectListeners = [];
let mockIsOnline = true;
const mockNativeCalls = {
  startDownload: [],
  pauseDownload: [],
  resumeDownload: [],
  removeDownload: [],
  pauseAllDownloads: 0,
  resumeAllDownloads: 0,
  getAllDownloadsState: () => ({ downloads: [], notMetRequirements: 0 }),
  getDownloadState: async (trackId) => ({ trackId, state: -1, stateName: 'NOT_DOWNLOADED', isDownloaded: false }),
  getDownloadedTracks: async () => [],
  reconcileDownloads: async () => ({ checkedCount: 0, repairedCount: 0, orphanedDownloadCount: 0, missingTrackIds: [] }),
  hydrateDownloads: async () => ({ totalChecked: 0, artworkHydrated: 0, metadataHydrated: 0, repairedTracks: 0 }),
};

const listeners = {
  progress: [],
  stateChanged: [],
};

const mocks = {
  'react-native': {
    Platform: { OS: 'android' },
    NativeModules: {},
    NativeEventEmitter: class {},
    AppState: {
      currentState: 'active',
      addEventListener: (_ev, cb) => {
        mockAppStateListeners.push(cb);
        return { remove: () => {} };
      },
    },
  },
  '@react-native-async-storage/async-storage': {
    default: {
      getItem: async (k) => mockAsyncStorageMap.get(k) ?? null,
      setItem: async (k, v) => { mockAsyncStorageMap.set(k, v); },
      removeItem: async (k) => { mockAsyncStorageMap.delete(k); },
    },
  },
  'expo-file-system/legacy': {
    documentDirectory: '/mock/docs/',
    cacheDirectory: '/mock/cache/',
    getInfoAsync: async () => ({ exists: true, size: 1024 }),
    makeDirectoryAsync: async () => {},
    readDirectoryAsync: async () => [],
    deleteAsync: async () => {},
  },
  'expo-notifications': {
    setNotificationHandler: () => {},
    getPermissionsAsync: async () => ({ status: 'granted' }),
    requestPermissionsAsync: async () => ({ status: 'granted' }),
    setNotificationCategoryAsync: async () => {},
    addNotificationResponseReceivedListener: () => ({ remove: () => {} }),
    scheduleNotificationAsync: async () => {},
    dismissNotificationAsync: async () => {},
  },
  '@react-native-community/netinfo': {
    addEventListener: () => () => {},
    fetch: async () => ({ isConnected: mockIsOnline, isInternetReachable: mockIsOnline, type: 'wifi' }),
  },
  '@/src/utils/logger': {
    info: () => {},
    warn: () => {},
    error: () => {},
    debug: () => {},
  },
  '@/src/features/cache/services/metadata-cache.service': {
    MetadataCache: {
      getHotEntry: () => null,
      getEntry: async () => null,
      mergeEntry: () => {},
    },
  },
  '@/src/features/network/store/network.store': {
    useNetworkStore: {
      getState: () => ({ status: mockIsOnline ? 'online' : 'offline', isOnline: mockIsOnline }),
      subscribe: () => () => {},
    },
  },
  '@/src/features/network/services/network-connectivity.service': {
    networkConnectivityService: {
      onReconnected: (cb) => {
        mockReconnectListeners.push(cb);
        return () => {};
      },
    },
  },
  '@/src/features/player/services/queue-repair.service': {
    QueueRepairService: { repairQueue: async () => {} },
  },
  '@/src/services/library-health.service': {
    LibraryHealthService: { registerNewDownloadedTrack: () => {} },
  },
  '@/src/features/player/types/player': {
    PlayerTrack: {},
    PlaybackStatus: {},
    RepeatMode: {},
  },
  '@/src/services/api/music': {
    musicService: {
      resolveStream: async () => ({ streamUrl: '' }),
    },
  },
  '@/src/services/native-core': {
    isNativeCoreAvailable: () => true,
    AuraYouTube: null,
    AuraDownload: {
      startDownload: async (t) => { mockNativeCalls.startDownload.push(t.id); return true; },
      pauseDownload: async (id) => { mockNativeCalls.pauseDownload.push(id); return true; },
      resumeDownload: async (id) => { mockNativeCalls.resumeDownload.push(id); return true; },
      removeDownload: async (id) => { mockNativeCalls.removeDownload.push(id); return true; },
      pauseAllDownloads: async () => { mockNativeCalls.pauseAllDownloads++; return true; },
      resumeAllDownloads: async () => { mockNativeCalls.resumeAllDownloads++; return true; },
      getAllDownloadsState: async () => mockNativeCalls.getAllDownloadsState(),
      getDownloadState: async (id) => mockNativeCalls.getDownloadState(id),
      getDownloadedTracks: async () => mockNativeCalls.getDownloadedTracks(),
      reconcileDownloads: async () => mockNativeCalls.reconcileDownloads(),
      hydrateDownloads: async () => mockNativeCalls.hydrateDownloads(),
    },
    onDownloadProgress: (cb) => { listeners.progress.push(cb); return { remove: () => {} }; },
    onDownloadStateChanged: (cb) => { listeners.stateChanged.push(cb); return { remove: () => {} }; },
  },
};

const resolveMockKey = (specifier) => {
  if (mocks[specifier]) return specifier;
  if (specifier.endsWith('/services/native-core') || specifier.endsWith('\\services\\native-core') || specifier.endsWith('/native-core')) {
    return '@/src/services/native-core';
  }
  if (specifier.endsWith('metadata-cache.service')) return '@/src/features/cache/services/metadata-cache.service';
  if (specifier.endsWith('network.store')) return '@/src/features/network/store/network.store';
  if (specifier.endsWith('network-connectivity.service')) return '@/src/features/network/services/network-connectivity.service';
  if (specifier.endsWith('queue-repair.service')) return '@/src/features/player/services/queue-repair.service';
  if (specifier.endsWith('library-health.service')) return '@/src/services/library-health.service';
  if (specifier.endsWith('player/types/player') || specifier.endsWith('types/player')) return '@/src/features/player/types/player';
  if (specifier.endsWith('services/api/music') || specifier.endsWith('api/music')) return '@/src/services/api/music';
  if (specifier.endsWith('/utils/logger') || specifier.endsWith('\\utils\\logger')) return '@/src/utils/logger';
  return null;
};

registerHooks({
  resolve(specifier, context, nextResolve) {
    const mockKey = resolveMockKey(specifier);
    if (mockKey) {
      return { url: `mock:${encodeURIComponent(mockKey)}`, shortCircuit: true };
    }
    let target = specifier;
    if (target.startsWith('@/')) {
      target = pathToFileURL(path.join(rootDir, target.slice(2))).href;
    }
    try {
      return nextResolve(target, context);
    } catch (err) {
      if (!['.ts', '.tsx', '.js', '.mjs', '.cjs', '.json'].includes(path.extname(target))) {
        const basePath = target.startsWith('file://')
          ? fileURLToPath(target)
          : path.resolve(path.dirname(fileURLToPath(context.parentURL)), target);
        for (const ext of ['.ts', '.tsx', '.js', '.mjs']) {
          const candidate = basePath + ext;
          if (fs.existsSync(candidate)) {
            return { url: pathToFileURL(candidate).href, shortCircuit: true };
          }
        }
      }
      throw err;
    }
  },
  load(url, context, nextLoad) {
    if (url.startsWith('mock:')) {
      const key = decodeURIComponent(url.slice('mock:'.length));
      const mod = mocks[key];
      const exportNames = Object.keys(mod);
      globalThis.__auraTestMocks = globalThis.__auraTestMocks || {};
      globalThis.__auraTestMocks[key] = mod;
      const lines = exportNames.map((name) =>
        name === 'default'
          ? `export default globalThis.__auraTestMocks[${JSON.stringify(key)}].default;`
          : `export const ${name} = globalThis.__auraTestMocks[${JSON.stringify(key)}][${JSON.stringify(name)}];`
      );
      return { format: 'module', source: lines.join('\n'), shortCircuit: true };
    }
    return nextLoad(url, context);
  },
});

const origLoad = Module._load;
const origResolve = Module._resolveFilename;
Module._resolveFilename = function (request, parent, isMain, options) {
  const mockKey = resolveMockKey(request);
  if (mockKey) return mockKey;
  if (request.startsWith('@/')) {
    const resolved = path.join(rootDir, request.slice(2));
    return origResolve.call(this, resolved, parent, isMain, options);
  }
  try {
    return origResolve.call(this, request, parent, isMain, options);
  } catch (err) {
    if (!path.extname(request)) {
      try {
        return origResolve.call(this, `${request}.ts`, parent, isMain, options);
      } catch {
        return origResolve.call(this, `${request}.tsx`, parent, isMain, options);
      }
    }
    throw err;
  }
};

Module._load = function (request, parent, isMain) {
  if (mocks[request]) return mocks[request];
  return origLoad.call(this, request, parent, isMain);
};

const { useDownloadStore } = await import('../src/features/download/store/download.store.ts');
const { DownloadQueueManager } = await import('../src/features/download/services/download-queue-manager.ts');

function emitNativeState(payload) {
  for (const cb of listeners.stateChanged) {
    cb(payload);
  }
}

function resetHarness() {
  mockNativeCalls.startDownload.length = 0;
  mockNativeCalls.pauseDownload.length = 0;
  mockNativeCalls.resumeDownload.length = 0;
  mockNativeCalls.removeDownload.length = 0;
  mockNativeCalls.pauseAllDownloads = 0;
  mockNativeCalls.resumeAllDownloads = 0;
  mockNativeCalls.getAllDownloadsState = () => ({ downloads: [], notMetRequirements: 0 });
  mockIsOnline = true;
  useDownloadStore.setState({
    downloadedTracks: {},
    downloadQueue: [],
    activeTasks: {},
    queue: [],
    activeDownloads: 0,
    maxConcurrentDownloads: 3,
    isQueuePaused: false,
    downloadsStarted: 0,
    downloadsCompleted: 0,
    downloadsFailed: 0,
  });
}

await DownloadQueueManager.initialize();
test.after(() => {
  DownloadQueueManager.stopWatchdog();
});

test('retrying a failed download from a track or collection replaces its stale queue entry', () => {
  resetHarness();
  useDownloadStore.setState({ isQueuePaused: true });
  const track = { id: 'retry-track', title: 'Retry Track', artist: 'Artist', art: '', url: '', duration: 123 };
  const initial = useDownloadStore.getState().enqueueDownload(track);
  useDownloadStore.getState().updateStatus(track.id, 'failed', 'Previous failure');
  const [retried] = useDownloadStore.getState().enqueueDownloads([track, track], 'HIGH');
  const queue = useDownloadStore.getState().queue;
  assert.equal(queue.length, 1);
  assert.equal(retried.id, initial.id);
  assert.equal(retried.status, 'queued');
  assert.equal(retried.error, undefined);
  assert.equal(useDownloadStore.getState().activeTasks[track.id].track.duration, 123);
});

test('500-item synthetic queue: O(N) enqueue, priority scheduling, bounded concurrency, and zero duplicate START loops', async () => {
  resetHarness();

  const tracks = Array.from({ length: 500 }, (_, i) => ({
    id: `trk_${String(i).padStart(4, '0')}`,
    title: `Track ${i}`,
    artist: `Artist ${i % 20}`,
    art: '',
    url: '',
    duration: 180,
  }));

  const t0 = performance.now();
  const enqueued = useDownloadStore.getState().enqueueDownloads(tracks, 'NORMAL');
  const enqueueMs = performance.now() - t0;

  assert.equal(enqueued.length, 500);
  assert.equal(useDownloadStore.getState().queue.length, 500);
  assert.ok(enqueueMs < 500, `Expected 500-item enqueue < 500ms, got ${enqueueMs.toFixed(1)}ms`);

  await new Promise((r) => setTimeout(r, 30));
  // Concurrency MUST remain bounded at 3
  assert.equal(mockNativeCalls.startDownload.length, 3);

  // Add a HIGH priority track while 3 slots are full; it must jump ahead of NORMAL items when a slot opens
  useDownloadStore.getState().enqueueDownload({
    id: 'trk_high',
    title: 'High Priority Track',
    artist: 'VIP',
    art: '',
    url: '',
    duration: 200,
  }, 'HIGH');

  await new Promise((r) => setTimeout(r, 20));
  assert.equal(mockNativeCalls.startDownload.length, 3);

  // Native QUEUED state keeps items in 'preparing' and MUST NOT trigger duplicate startDownload calls
  for (const id of mockNativeCalls.startDownload) {
    await emitNativeState({ trackId: id, state: 0, stateName: 'QUEUED', isDownloaded: false });
  }
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(mockNativeCalls.startDownload.length, 3, 'QUEUED state must not re-call startDownload');

  // Complete first item -> HIGH priority track should claim the freed slot ahead of remaining 497 NORMAL tracks
  const firstId = mockNativeCalls.startDownload[0];
  await emitNativeState({
    trackId: firstId,
    state: 3,
    stateName: 'COMPLETED',
    isDownloaded: true,
    title: 'Track 0',
    artist: 'Artist 0',
    contentLength: 3500000,
    percentage: 100,
  });
  await new Promise((r) => setTimeout(r, 30));

  assert.equal(mockNativeCalls.startDownload.length, 4);
  assert.equal(mockNativeCalls.startDownload[3], 'trk_high');

  // Duplicate COMPLETED event must be idempotent (no duplicate telemetry or extra slot spawn)
  const completedCountBefore = useDownloadStore.getState().downloadsCompleted;
  await emitNativeState({
    trackId: firstId,
    state: 3,
    stateName: 'COMPLETED',
    isDownloaded: true,
    title: 'Track 0',
    artist: 'Artist 0',
    contentLength: 3500000,
    percentage: 100,
  });
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(useDownloadStore.getState().downloadsCompleted, completedCountBefore);
});

test('Waiting for Wi-Fi / network, bounded retries, offline deferral, and removal idempotency', async () => {
  resetHarness();

  useDownloadStore.getState().enqueueDownloads([
    { id: 'wifi_1', title: 'Wifi Track', artist: 'A', art: '', url: '', duration: 120 },
    { id: 'fail_1', title: 'Transient Fail', artist: 'B', art: '', url: '', duration: 120 },
  ], 'HIGH');

  await new Promise((r) => setTimeout(r, 30));
  assert.equal(mockNativeCalls.startDownload.length, 2);

  // Simulate WAITING_FOR_WIFI on wifi_1
  await emitNativeState({
    trackId: 'wifi_1',
    state: 0,
    stateName: 'WAITING_FOR_WIFI',
    isDownloaded: false,
    notMetRequirements: 2,
    percentage: 0,
  });
  const wifiItem = useDownloadStore.getState().queue.find((q) => q.trackId === 'wifi_1');
  assert.equal(wifiItem?.status, 'preparing');
  assert.equal(wifiItem?.waitingReason, 'wifi');

  // Enqueueing another track while WAITING_FOR_WIFI is active must hold scheduling
  useDownloadStore.getState().enqueueDownload({
    id: 'held_1',
    title: 'Held Track',
    artist: 'C',
    art: '',
    url: '',
    duration: 120,
  }, 'HIGH');
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(mockNativeCalls.startDownload.length, 2);

  // Offline failure defers retry until reconnect instead of burning timer
  mockIsOnline = false;
  await emitNativeState({
    trackId: 'fail_1',
    state: 4,
    stateName: 'FAILED',
    isDownloaded: false,
    error: 'SocketTimeoutException',
  });
  const failedItem = useDownloadStore.getState().queue.find((q) => q.trackId === 'fail_1');
  assert.equal(failedItem?.status, 'failed');
  assert.equal(failedItem?.retryCount, 1);

  // Native REMOVED clears JS state without echoing removeDownload back to native
  await emitNativeState({ trackId: 'wifi_1', state: 5, stateName: 'REMOVED', isDownloaded: false });
  assert.equal(useDownloadStore.getState().queue.some((q) => q.trackId === 'wifi_1'), false);
  assert.equal(mockNativeCalls.removeDownload.length, 0);

  // Network reconnect flushes offline deferred retry for fail_1
  mockIsOnline = true;
  for (const cb of mockReconnectListeners) {
    await cb();
  }
  await new Promise((r) => setTimeout(r, 30));
  assert.ok(mockNativeCalls.startDownload.includes('fail_1'));
});

test('Process restart reconciliation syncs Media3 active/completed/paused/missing entries', async () => {
  resetHarness();

  useDownloadStore.setState({
    queue: [
      { id: 't_dl', trackId: 't_dl', title: 'Downloading', artist: 'A', status: 'downloading', progress: 10, retryCount: 0, queuedAt: 1 },
      { id: 't_done', trackId: 't_done', title: 'Done In Bg', artist: 'B', status: 'preparing', progress: 0, retryCount: 0, queuedAt: 2 },
      { id: 't_pause', trackId: 't_pause', title: 'Paused', artist: 'C', status: 'downloading', progress: 40, retryCount: 0, queuedAt: 3 },
      { id: 't_orphan', trackId: 't_orphan', title: 'Orphaned', artist: 'D', status: 'preparing', progress: 0, retryCount: 0, queuedAt: 4 },
    ],
  });

  mockNativeCalls.getAllDownloadsState = () => ({
    notMetRequirements: 0,
    downloads: [
      { trackId: 't_dl', state: 2, stateName: 'DOWNLOADING', isDownloaded: false, bytesDownloaded: 500, contentLength: 1000, percentage: 50 },
      { trackId: 't_done', state: 3, stateName: 'COMPLETED', isDownloaded: true, bytesDownloaded: 1000, contentLength: 1000, percentage: 100 },
      { trackId: 't_pause', state: 1, stateName: 'PAUSED', isDownloaded: false, bytesDownloaded: 400, contentLength: 1000, percentage: 40 },
    ],
  });

  await DownloadQueueManager.reconcileWithNative();
  await new Promise((r) => setTimeout(r, 30));

  const q = useDownloadStore.getState().queue;
  assert.equal(q.find((i) => i.trackId === 't_dl')?.status, 'downloading');
  assert.equal(q.find((i) => i.trackId === 't_dl')?.progress, 50);
  assert.equal(q.find((i) => i.trackId === 't_done')?.status, 'completed');
  assert.equal(q.find((i) => i.trackId === 't_pause')?.status, 'paused');
  // t_orphan recovered to queued and was immediately picked up for native startDownload
  assert.ok(mockNativeCalls.startDownload.includes('t_orphan'));
  assert.equal(q.find((i) => i.trackId === 't_orphan')?.status, 'preparing');

  // Unchanged waiting item across restart still hydrates non-persisted activeTasks & downloadQueue
  resetHarness();
  useDownloadStore.setState({
    queue: [
      { id: 't_wifi', trackId: 't_wifi', title: 'Wifi Wait', artist: 'E', status: 'preparing', waitingReason: 'wifi', progress: 0, retryCount: 0, queuedAt: 5 },
    ],
    activeTasks: {},
    downloadQueue: [],
  });
  mockNativeCalls.getAllDownloadsState = () => ({
    notMetRequirements: 2,
    downloads: [
      { trackId: 't_wifi', state: 0, stateName: 'WAITING_FOR_WIFI', isDownloaded: false, bytesDownloaded: 0, contentLength: -1, percentage: 0, notMetRequirements: 2 },
    ],
  });
  await DownloadQueueManager.reconcileWithNative();
  const s2 = useDownloadStore.getState();
  assert.ok(s2.downloadQueue.includes('t_wifi'));
  assert.equal(s2.activeTasks['t_wifi']?.waitingReason, 'wifi');
  assert.equal(s2.activeDownloads, 1);
});
