import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire, registerHooks } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const require = createRequire(import.meta.url);
globalThis.require = require;
const Module = require('node:module');
const rootDir = process.cwd();

const mockAsyncStorageMap = new Map();
const appStateListeners = [];
const stateListeners = [];
const trackChangedListeners = [];
const likeListeners = [];
const sleepTimerListeners = [];
let autoplayEnabled = false;
let resolveContinuation;
let continuationRequests = 0;

let mockNativeSleepState = {
  active: false,
  mode: 'off',
  durationMs: 0,
  remainingMs: 0,
  endAtEpochMs: 0,
  reason: 'none',
  turnOffScreen: true,
  screenOffPermissionGranted: false,
};

const nativeCalls = {
  loadTrack: [],
  syncQueue: [],
  skipNext: 0,
  skipPrev: 0,
  setSleepTimer: [],
  setSleepTimerEndOfTrack: 0,
  cancelSleepTimer: 0,
  getSleepTimerState: 0,
};

const mockNativeCore = {
  AuraPlayer: {
    playTrack: () => {},
    pause: () => {},
    skipNext: () => { nativeCalls.skipNext++; },
    skipPrevious: () => { nativeCalls.skipPrev++; },
    resume: () => {},
    seekTo: () => {},
    saveTrackMetadata: () => {},
    saveTracksMetadata: () => {},
    setQueue: () => {},
    appendQueue: () => {},
    setRepeatMode: () => {},
    setVolume: () => {},
    stop: () => {},
    getState: async () => null,
    syncLikedTrackIds: () => {},
    setTrackLiked: () => {},
    setSleepTimer: async (durationMs) => {
      nativeCalls.setSleepTimer.push(durationMs);
      const now = Date.now();
      mockNativeSleepState = {
        active: true,
        mode: 'duration',
        durationMs,
        remainingMs: durationMs,
        endAtEpochMs: now + durationMs,
        reason: 'armed',
      };
      return { ...mockNativeSleepState };
    },
    setSleepTimerEndOfTrack: async () => {
      nativeCalls.setSleepTimerEndOfTrack++;
      mockNativeSleepState = {
        active: true,
        mode: 'end_of_track',
        durationMs: 0,
        remainingMs: 0,
        endAtEpochMs: 0,
        reason: 'armed_eot',
      };
      return { ...mockNativeSleepState };
    },
    cancelSleepTimer: async () => {
      nativeCalls.cancelSleepTimer++;
      mockNativeSleepState = {
        active: false,
        mode: 'off',
        durationMs: 0,
        remainingMs: 0,
        endAtEpochMs: 0,
        reason: 'cancelled',
      };
      return { ...mockNativeSleepState };
    },
    getSleepTimerState: async () => {
      nativeCalls.getSleepTimerState++;
      return { ...mockNativeSleepState };
    },
    setSleepTimerTurnOffScreen: async (enabled) => {
      mockNativeSleepState = { ...mockNativeSleepState, turnOffScreen: enabled };
      return { ...mockNativeSleepState };
    },
    requestScreenOffPermission: async () => {
      mockNativeSleepState = { ...mockNativeSleepState, screenOffPermissionGranted: true };
      return true;
    },
  },
  AuraPlaylist: null,
  AuraHistory: null,
  AuraYouTube: null,
  onPlaybackStateChanged: (cb) => {
    stateListeners.push(cb);
    return { remove: () => {} };
  },
  onTrackChanged: (cb) => {
    trackChangedListeners.push(cb);
    return { remove: () => {} };
  },
  onNotificationLikeToggled: (cb) => {
    likeListeners.push(cb);
    return { remove: () => {} };
  },
  onSleepTimerChanged: (cb) => {
    sleepTimerListeners.push(cb);
    return { remove: () => {} };
  },
};

const mocks = {
  'react-native': {
    Platform: { OS: 'android' },
    NativeModules: {},
    NativeEventEmitter: class {},
    AppState: {
      currentState: 'active',
      addEventListener: (_ev, cb) => {
        appStateListeners.push(cb);
        return { remove: () => {} };
      },
    },
  },
  'react-native-reanimated': {
    makeMutable: (initial) => ({ value: initial }),
  },
  '@react-native-async-storage/async-storage': {
    default: {
      getItem: async (k) => mockAsyncStorageMap.get(k) ?? null,
      setItem: async (k, v) => { mockAsyncStorageMap.set(k, v); },
      removeItem: async (k) => { mockAsyncStorageMap.delete(k); },
    },
  },
  '@/src/services/native-core': mockNativeCore,
  './autoplay-radio': {
    AutoplayRadio: {
      generateContinuationQueue: () => {
        continuationRequests++;
        return new Promise((resolve) => { resolveContinuation = resolve; });
      },
    },
  },
  '../../settings/store/settings.store': {
    useSettingsStore: { getState: () => ({ autoplayEnabled }) },
  },
  '@/src/features/cache/store/media-cache.store': {
    useMediaCacheStore: {
      getState: () => ({
        getCachedTrack: () => null,
      }),
    },
  },
  '@/src/features/cache/services/metadata-cache.service': {
    MetadataCache: {
      getHotEntry: () => null,
    },
  },
  '@/src/features/player/services/playback.service': {
    PlaybackService: {
      loadTrack: async (track) => { nativeCalls.loadTrack.push(track?.id); },
      skipToNext: async () => { nativeCalls.skipNext++; },
      skipToPrevious: async () => { nativeCalls.skipPrev++; },
      pause: async () => {},
      play: async () => {},
      seek: async () => {},
      reset: async () => {},
      syncQueue: async (queue) => { nativeCalls.syncQueue.push(queue.map((track) => track.id)); },
      appendQueue: async () => {},
      updateMetadata: () => {},
      updateMediaItem: async () => {},
      setVolume: async () => {},
      setRepeatMode: () => {},
    },
  },
  '@/src/features/player/services/transition-manager': {
    transitionManager: {
      setTransitioning: () => {},
      shouldPreload: () => false,
      preloadNextTrack: () => {},
      clearCache: () => {},
    },
  },
  '@/src/services/api/music': {
    musicService: { resolveStream: async () => ({ streamUrl: '' }) },
  },
  '@/src/features/player/utils/queue-engine': {
    QueueEngine: {
      resolvePreloadIndex: () => -1,
      buildShuffledQueue: (queue, current) => [current, ...queue.filter((track) => track.id !== current.id).reverse()],
    },
  },
  '@/src/features/player/services/queue-intelligence': { QueueContext: {} },
  '@/src/features/player/services/source-authority': { ensurePlayableTrack: async (t) => t },
  '@/src/features/player/services/hydration.service': { HydrationScheduler: { scheduleHydration: () => {} } },
  '@/src/features/player/utils/track-resolver': { isResolvedUrl: () => true, resolveAudioOnly: async (t) => t },
  '@/src/features/player/services/source-validator': { validateTrackSource: async () => ({ valid: true }) },
  '@/src/features/player/services/source-freshness-policy': { isSourceStale: () => false },
  '@/src/features/player/store/telemetry.store': { useTelemetryStore: { getState: () => ({ incrementMetric: () => {} }) } },
  '@/src/features/player/store/source-health.store': { useSourceHealthStore: { getState: () => ({ isCooldownActive: () => false }) } },
  '@/src/features/player/services/queue-repair.service': {
    QueueRepairService: { startMaintenanceWorker: () => {}, repairQueue: async () => {} },
  },
  '@/src/features/likes/store/likes.store': {
    useLikesStore: {
      getState: () => ({
        likedTrackIds: {},
        trackMetadata: {},
        likedTracks: [],
        getLikedIds: () => [],
        isLiked: () => false,
        likeTrack: () => {},
        unlikeTrack: () => {},
      }),
      subscribe: () => () => {},
    },
  },
  '@/src/features/lyrics/services/lyrics.service': {
    lyricsService: { fetchLyrics: async () => ({ unavailable: true }) },
  },
  '@/src/features/player/utils/track-identity': {
    getCanonicalTrackId: (t) => t?.id || '',
  },
};

function resolveMockKey(specifier) {
  if (Object.hasOwn(mocks, specifier)) return specifier;
  if (specifier.includes('native-core')) return '@/src/services/native-core';
  if (specifier.includes('media-cache.store')) return '@/src/features/cache/store/media-cache.store';
  if (specifier.includes('metadata-cache.service')) return '@/src/features/cache/services/metadata-cache.service';
  if (specifier.includes('playback.service')) return '@/src/features/player/services/playback.service';
  if (specifier.includes('transition-manager')) return '@/src/features/player/services/transition-manager';
  if (specifier.includes('services/api/music')) return '@/src/services/api/music';
  if (specifier.includes('queue-engine')) return '@/src/features/player/utils/queue-engine';
  if (specifier.includes('queue-intelligence')) return '@/src/features/player/services/queue-intelligence';
  if (specifier.includes('source-authority')) return '@/src/features/player/services/source-authority';
  if (specifier.includes('hydration.service')) return '@/src/features/player/services/hydration.service';
  if (specifier.includes('track-resolver')) return '@/src/features/player/utils/track-resolver';
  if (specifier.includes('source-validator')) return '@/src/features/player/services/source-validator';
  if (specifier.includes('source-freshness-policy')) return '@/src/features/player/services/source-freshness-policy';
  if (specifier.includes('telemetry.store')) return '@/src/features/player/store/telemetry.store';
  if (specifier.includes('source-health.store')) return '@/src/features/player/store/source-health.store';
  if (specifier.includes('queue-repair.service')) return '@/src/features/player/services/queue-repair.service';
  if (specifier.includes('likes.store')) return '@/src/features/likes/store/likes.store';
  if (specifier.includes('lyrics.service')) return '@/src/features/lyrics/services/lyrics.service';
  if (specifier.includes('track-identity')) return '@/src/features/player/utils/track-identity';
  return null;
}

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
      globalThis.__auraPhase3Mocks = globalThis.__auraPhase3Mocks || {};
      globalThis.__auraPhase3Mocks[key] = mod;
      const lines = exportNames.map((name) =>
        name === 'default'
          ? `export default globalThis.__auraPhase3Mocks[${JSON.stringify(key)}].default;`
          : `export const ${name} = globalThis.__auraPhase3Mocks[${JSON.stringify(key)}][${JSON.stringify(name)}];`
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
    return origResolve.call(this, path.join(rootDir, request.slice(2)), parent, isMain, options);
  }
  try {
    return origResolve.call(this, request, parent, isMain, options);
  } catch (err) {
    if (!path.extname(request)) {
      for (const ext of ['.ts', '.tsx']) {
        try {
          return origResolve.call(this, `${request}${ext}`, parent, isMain, options);
        } catch {}
      }
    }
    throw err;
  }
};
Module._load = function (request, parent, isMain) {
  if (Object.hasOwn(mocks, request)) return mocks[request];
  return origLoad.call(this, request, parent, isMain);
};

const { usePlayerStore } = await import('../src/features/player/store/player.store.ts');
const { PlaybackController } = await import('../src/features/player/services/playback.controller.ts');
const { playbackProgress } = await import('../src/features/player/services/playback-progress.ts');
const {
  useSleepTimerStore,
  reduceSleepTimerState,
  formatSleepTimerRemaining,
  clampCustomSleepMinutes,
} = await import('../src/features/player/store/sleep-timer.store.ts');

const trackA = { id: 'trk-A', title: 'Track Alpha', artist: 'Artist 1', art: 'https://art/a.jpg', url: '', duration: 180 };
const trackB = { id: 'trk-B', title: 'Track Beta', artist: 'Artist 2', art: 'https://art/b.jpg', url: '', duration: 210 };
const trackC = { id: 'trk-C', title: 'Track Gamma', artist: 'Artist 3', art: 'https://art/c.jpg', url: '', duration: 240 };

test('Autoplay reuses an in-flight continuation at track end and discards it after a queue change', async () => {
  PlaybackController.resetForTests();
  autoplayEnabled = true;
  continuationRequests = 0;
  const queue = [trackA];
  usePlayerStore.setState({ queue, originalQueue: queue, currentIndex: 0, currentTrack: trackA, repeatMode: 'off' });
  try {
    PlaybackController.handleNativeTrackEvent({ event: 'QUEUE_NEARING_END', trackId: trackA.id });
    PlaybackController.handleNativeTrackEvent({ event: 'PLAY_COMPLETED', trackId: trackA.id });
    assert.equal(continuationRequests, 1);
    resolveContinuation([trackB]);
    await new Promise(setImmediate);
    assert.deepEqual(usePlayerStore.getState().queue.map(track => track.id), [trackA.id, trackB.id]);
    assert.equal(usePlayerStore.getState().currentTrack.id, trackB.id);

    PlaybackController.handleNativeTrackEvent({ event: 'QUEUE_NEARING_END', trackId: trackB.id });
    assert.equal(continuationRequests, 2);
    usePlayerStore.setState({ queue: [trackA], currentIndex: 0, currentTrack: trackA });
    resolveContinuation([trackC]);
    await new Promise(setImmediate);
    assert.deepEqual(usePlayerStore.getState().queue.map(track => track.id), [trackA.id]);
  } finally {
    autoplayEnabled = false;
    PlaybackController.resetForTests();
  }
});

function seedQueue(queue, currentIndex, extra = {}) {
  PlaybackController.resetForTests();
  nativeCalls.syncQueue.length = 0;
  usePlayerStore.setState({
    queue,
    originalQueue: queue,
    currentIndex,
    currentTrack: queue[currentIndex],
    confirmedTrack: queue[currentIndex],
    confirmedTrackId: queue[currentIndex].id,
    isShuffle: false,
    repeatMode: 'off',
    ...extra,
  });
}

const queueIds = () => usePlayerStore.getState().queue.map((track) => track.id);

test('Play next and Add to queue move an already queued track because native resolves positions by ID', () => {
  const store = usePlayerStore.getState();

  seedQueue([trackA, trackB, trackC], 0);
  store.playNext(trackC);
  assert.deepEqual(queueIds(), ['trk-A', 'trk-C', 'trk-B']);
  assert.deepEqual(nativeCalls.syncQueue.at(-1), queueIds());

  // Moving an already played track keeps the current index on the playing track
  seedQueue([trackA, trackB, trackC], 1);
  store.playNext(trackA);
  assert.deepEqual(queueIds(), ['trk-B', 'trk-A', 'trk-C']);
  assert.equal(usePlayerStore.getState().currentIndex, 0);
  assert.equal(usePlayerStore.getState().currentTrack.id, 'trk-B');

  seedQueue([trackA, trackB, trackC], 1);
  store.addToQueue(trackA);
  assert.deepEqual(queueIds(), ['trk-B', 'trk-C', 'trk-A']);
  assert.equal(usePlayerStore.getState().currentIndex, 0);

  // The playing track stays where it is
  seedQueue([trackA, trackB], 0);
  store.playNext(trackA);
  store.addToQueue(trackA);
  assert.deepEqual(queueIds(), ['trk-A', 'trk-B']);
  assert.equal(nativeCalls.syncQueue.length, 0);

  // Shuffle keeps the original order for restoring later
  seedQueue([trackC, trackA, trackB], 0, { isShuffle: true, originalQueue: [trackA, trackB, trackC] });
  store.playNext(trackB);
  assert.deepEqual(queueIds(), ['trk-C', 'trk-B', 'trk-A']);
  assert.deepEqual(usePlayerStore.getState().originalQueue.map((track) => track.id), ['trk-A', 'trk-B', 'trk-C']);

  // New tracks keep the existing insertion behaviour
  seedQueue([trackA, trackB], 0);
  store.playNext(trackC);
  assert.deepEqual(queueIds(), ['trk-A', 'trk-C', 'trk-B']);
  seedQueue([trackA, trackB], 0);
  store.addToQueue(trackC);
  assert.deepEqual(queueIds(), ['trk-A', 'trk-B', 'trk-C']);
});

test('Songs someone adds play before the ones autoplay added', () => {
  const auto = (track) => ({ ...track, autoplay: true });
  seedQueue([trackA, auto(trackB)], 0, { isShuffle: false });
  usePlayerStore.getState().addToQueue(trackC);
  assert.deepEqual(queueIds(), ['trk-A', 'trk-C', 'trk-B']);

  // Choosing a song autoplay had queued makes it theirs
  seedQueue([trackA, auto(trackB), auto(trackC)], 0, { isShuffle: false });
  usePlayerStore.getState().addToQueue(trackC);
  assert.deepEqual(queueIds(), ['trk-A', 'trk-C', 'trk-B']);
  assert.equal(usePlayerStore.getState().queue[1].autoplay, undefined);
});

test('With shuffle on, a new list is shuffled and its order is kept for later', async () => {
  usePlayerStore.setState({ isShuffle: true });
  await usePlayerStore.getState().setQueue([trackA, trackB, trackC], 1);
  assert.deepEqual(queueIds(), ['trk-B', 'trk-C', 'trk-A']);
  assert.equal(usePlayerStore.getState().currentIndex, 0);
  assert.deepEqual(usePlayerStore.getState().originalQueue.map((track) => track.id), ['trk-A', 'trk-B', 'trk-C']);

  usePlayerStore.getState().playNext({ ...trackA, id: 'trk-new' });
  assert.deepEqual(queueIds(), ['trk-B', 'trk-new', 'trk-C', 'trk-A']);
  assert.deepEqual(usePlayerStore.getState().originalQueue.map((track) => track.id), ['trk-A', 'trk-B', 'trk-new', 'trk-C']);
  usePlayerStore.setState({ isShuffle: false });
});

test('setQueue drops repeated IDs and keeps the selected copy as the current track', async () => {
  const store = usePlayerStore.getState();
  await store.setQueue([trackA, trackB, { ...trackA }, trackC], 2);
  assert.deepEqual(queueIds(), ['trk-B', 'trk-A', 'trk-C']);
  assert.equal(usePlayerStore.getState().currentIndex, 1);
  assert.equal(usePlayerStore.getState().currentTrack.id, 'trk-A');

  await store.setQueue([trackA, trackB, { ...trackA }, trackC], 3);
  assert.deepEqual(queueIds(), ['trk-A', 'trk-B', 'trk-C']);
  assert.equal(usePlayerStore.getState().currentIndex, 2);

  const unique = [trackA, trackB, trackC];
  await store.setQueue(unique, 1);
  assert.equal(usePlayerStore.getState().queue, unique);
  assert.equal(usePlayerStore.getState().currentIndex, 1);
});

test('Removing the playing track keeps it in the queue so native updates cannot collapse it', () => {
  const store = usePlayerStore.getState();
  seedQueue([trackA, trackB, trackC], 1);
  store.removeFromQueue(1);
  PlaybackController.handleNativePlaybackState({
    isPlaying: true,
    currentTrackId: 'trk-B',
    currentMediaIndex: 1,
    positionMs: 5000,
    durationMs: 210000,
    isBuffering: false,
    error: null,
  });
  assert.deepEqual(queueIds(), ['trk-A', 'trk-B', 'trk-C']);
  assert.equal(usePlayerStore.getState().currentTrack.id, 'trk-B');

  store.removeFromQueue(0);
  assert.deepEqual(queueIds(), ['trk-B', 'trk-C']);
  assert.equal(usePlayerStore.getState().currentIndex, 0);
  store.removeFromQueue(1);
  assert.deepEqual(queueIds(), ['trk-B']);
});

test('Now Playing transitions wait for native confirmation, reset progress, and block stale late events', async () => {
  PlaybackController.resetForTests();
  usePlayerStore.setState({
    queue: [trackA, trackB, trackC],
    originalQueue: [trackA, trackB, trackC],
    currentIndex: 0,
    currentTrack: trackA,
    confirmedTrack: null,
    confirmedTrackId: null,
    confirmedTransitionSeq: 0,
    isPlaying: false,
    isBuffering: false,
    status: 'idle',
    error: null,
    lyrics: { trackId: 'trk-A', lines: [] },
  });

  // 1. Optimistic setQueue does not advance confirmedTrack prematurely
  await usePlayerStore.getState().setQueue([trackA, trackB, trackC], 0);
  assert.equal(usePlayerStore.getState().currentTrack.id, 'trk-A');
  assert.equal(usePlayerStore.getState().confirmedTrack, null);

  // 2. Native confirms A at 124s
  PlaybackController.handleNativePlaybackState({
    isPlaying: true,
    currentTrackId: 'trk-A',
    currentMediaIndex: 0,
    positionMs: 124000,
    durationMs: 180000,
    isBuffering: false,
    error: null,
  });
  assert.equal(usePlayerStore.getState().confirmedTrack.id, 'trk-A');
  assert.equal(usePlayerStore.getState().confirmedTrackId, 'trk-A');
  assert.equal(usePlayerStore.getState().confirmedTransitionSeq, 1);
  assert.equal(playbackProgress.positionMs.value, 124000);

  // 3. Rapid skip A -> B -> C where B is bypassed or overtaken before confirmation, then C confirms at 0ms
  usePlayerStore.setState({ currentIndex: 2, currentTrack: trackC });
  PlaybackController.handleNativePlaybackState({
    isPlaying: true,
    currentTrackId: 'trk-C',
    currentMediaIndex: 2,
    positionMs: 0,
    durationMs: 0, // native buffering before STATE_READY
    isBuffering: true,
    error: null,
  });

  assert.equal(usePlayerStore.getState().confirmedTrack.id, 'trk-C');
  assert.equal(usePlayerStore.getState().confirmedTrackId, 'trk-C');
  assert.equal(usePlayerStore.getState().confirmedTransitionSeq, 2);
  assert.equal(playbackProgress.positionMs.value, 0);
  // Falls back cleanly to metadata duration until native reports durationMs
  assert.equal(playbackProgress.durationMs.value, 240000);
  // Old track lyrics cleared cleanly
  assert.equal(usePlayerStore.getState().lyrics, null);

  // 4. Stale late PLAY_STARTED for trk-B MUST NOT restore trk-B over trk-C
  PlaybackController.handleNativeTrackEvent({ event: 'PLAY_STARTED', trackId: 'trk-B' });
  assert.equal(usePlayerStore.getState().confirmedTrack.id, 'trk-C');
  assert.equal(usePlayerStore.getState().currentTrack.id, 'trk-C');
  assert.equal(usePlayerStore.getState().confirmedTransitionSeq, 2);

  // 5. stop() resets confirmed track state cleanly
  await usePlayerStore.getState().stop();
  assert.equal(usePlayerStore.getState().confirmedTrack, null);
  assert.equal(usePlayerStore.getState().confirmedTrackId, null);
  assert.equal(usePlayerStore.getState().confirmedTransitionSeq, 3);
  await new Promise((r) => setTimeout(r, 20));
});

test('Sleep Timer store handles duration presets, replacement, End of Track, expiry sync, and cancel', async () => {
  await useSleepTimerStore.getState().setDuration(15 * 60 * 1000);
  let state = useSleepTimerStore.getState();
  assert.equal(state.active, true);
  assert.equal(state.mode, 'duration');
  assert.equal(state.durationMs, 900000);
  assert.ok(state.remainingMs > 895000 && state.remainingMs <= 900000);

  // Replace duration timer with End of Track
  await useSleepTimerStore.getState().setEndOfTrack();
  state = useSleepTimerStore.getState();
  assert.equal(state.active, true);
  assert.equal(state.mode, 'end_of_track');
  assert.equal(state.remainingMs, 0);

  // Replace with 5 min and test tickRemaining + expiry sync
  await useSleepTimerStore.getState().setDuration(5 * 60 * 1000);
  const endAt = useSleepTimerStore.getState().endAtEpochMs;
  useSleepTimerStore.getState().tickRemaining(endAt - 65000);
  assert.equal(useSleepTimerStore.getState().remainingMs, 65000);

  // Simulate native expiry when countdown reaches zero
  mockNativeSleepState = {
    active: false,
    mode: 'off',
    durationMs: 0,
    remainingMs: 0,
    endAtEpochMs: 0,
    reason: 'expired',
  };
  useSleepTimerStore.getState().tickRemaining(endAt + 500);
  await new Promise((r) => setTimeout(r, 10));
  state = useSleepTimerStore.getState();
  assert.equal(state.active, false);
  assert.equal(state.mode, 'off');
  assert.equal(state.lastReason, 'expired');

  // Re-arm then explicitly cancel
  await useSleepTimerStore.getState().setDuration(30 * 60 * 1000);
  assert.equal(useSleepTimerStore.getState().active, true);
  await useSleepTimerStore.getState().cancel();
  assert.equal(useSleepTimerStore.getState().active, false);
  assert.equal(useSleepTimerStore.getState().lastReason, 'cancelled');

  // Formatters, custom clamping, screen-off toggle, and pure reducer edge cases
  assert.equal(clampCustomSleepMinutes(0), 1);
  assert.equal(clampCustomSleepMinutes(-5), 1);
  assert.equal(clampCustomSleepMinutes(12.6), 13);
  assert.equal(clampCustomSleepMinutes(999), 480);
  const granted = await useSleepTimerStore.getState().setTurnOffScreen(true);
  assert.equal(granted, true);
  assert.equal(useSleepTimerStore.getState().screenOffPermissionGranted, true);
  assert.equal(useSleepTimerStore.getState().turnOffScreen, true);
  await useSleepTimerStore.getState().setTurnOffScreen(false);
  assert.equal(useSleepTimerStore.getState().turnOffScreen, false);

  assert.equal(formatSleepTimerRemaining(0), '0:00');
  assert.equal(formatSleepTimerRemaining(9100), '0:10');
  assert.equal(formatSleepTimerRemaining(3600000), '1:00:00');
  const reduced = reduceSleepTimerState(
    { active: true, mode: 'duration', durationMs: 300000, remainingMs: 120000, endAtEpochMs: 200000, reason: 'sync' },
    150000
  );
  assert.equal(reduced.remainingMs, 50000);
});
