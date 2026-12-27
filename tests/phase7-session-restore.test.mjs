import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire, registerHooks } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';

// Player files call require() for lazy imports. None of those paths matter here.
const nodeRequire = createRequire(import.meta.url);
globalThis.require = (id) => {
  if (id.includes('settings.store')) return { useSettingsStore: { getState: () => ({ autoplayEnabled: false }) } };
  if (id.includes('track-identity')) return { getCanonicalTrackId: (track) => track.id };
  if (id.includes('lyrics.service')) return { lyricsService: { fetchLyrics: async () => ({ unavailable: true }) } };
  if (id.includes('.store')) return {};
  return nodeRequire(id);
};

const storage = new Map();
const calls = [];
const stateListeners = [];
const trackListeners = [];
const appListeners = [];
let nativeState = { currentTrackId: null, isPlaying: false, isBuffering: false, positionMs: 0, durationMs: 0, error: null };
const record = (name) => (...args) => { calls.push([name, ...args]); };
const appState = { currentState: 'active', addEventListener: (_event, cb) => { appListeners.push(cb); return { remove() {} }; } };

const noop = () => {};
const mocks = {
  'react-native': { Platform: { OS: 'android' }, AppState: appState },
  'react-native-reanimated': { makeMutable: (value) => ({ value }) },
  '@react-native-async-storage/async-storage': {
    default: { getItem: async (key) => storage.get(key) ?? null, setItem: async (key, value) => { storage.set(key, value); } },
  },
  'native-core': {
    AuraPlayer: {
      playTrack: record('playTrack'), resume: record('resume'), pause: record('pause'), seekTo: record('seekTo'),
      skipNext: record('skipNext'), skipPrevious: record('skipPrevious'), setQueue: record('setQueue'),
      appendQueue: record('appendQueue'), setRepeatMode: record('setRepeatMode'), stop: record('stop'),
      saveTrackMetadata: noop, saveTracksMetadata: noop, syncLikedTrackIds: noop, setTrackLiked: noop, setVolume: noop,
      getState: async () => ({ ...nativeState }),
    },
    isNativeCoreAvailable: () => true,
    onPlaybackStateChanged: (cb) => { stateListeners.push(cb); return { remove() {} }; },
    onTrackChanged: (cb) => { trackListeners.push(cb); return { remove() {} }; },
    onNotificationLikeToggled: () => ({ remove() {} }),
    onSleepTimerChanged: () => ({ remove() {} }),
  },
  'media-cache.store': { useMediaCacheStore: { getState: () => ({ getCachedTrack: () => null }) } },
  'metadata-cache.service': { MetadataCache: { getHotEntry: () => null } },
  'transition-manager': { transitionManager: { setTransitioning: noop, shouldPreload: () => false, preloadNextTrack: noop, clearCache: noop } },
  'services/api/music': { musicService: {} },
  'queue-intelligence': { QueueContext: {} },
  'source-authority': { ensurePlayableTrack: async (track) => track },
  'hydration.service': { HydrationScheduler: { scheduleHydration: noop } },
  'track-resolver': { isResolvedUrl: () => true, resolveAudioOnly: async (track) => track },
  'source-validator': { validateTrackSource: async () => ({ valid: true }) },
  'source-freshness-policy': { isSourceStale: () => false },
  'telemetry.store': { useTelemetryStore: { getState: () => ({ incrementMetric: noop }) } },
  'source-health.store': { useSourceHealthStore: { getState: () => ({ isCooldownActive: () => false }) } },
  'queue-repair.service': { QueueRepairService: {} },
  'sleep-timer.store': { useSleepTimerStore: { getState: () => ({ applyNativeState: noop, syncFromNative: async () => {} }) } },
  'likes.store': { useLikesStore: { getState: () => ({ likedTrackIds: {}, getLikedIds: () => [], isLiked: () => false }), subscribe: () => noop } },
  'track-identity': { extractRawArtworkUrl: (track) => track?.art || null, getCanonicalTrackId: (track) => track?.id },
};
globalThis.__auraPhase7Mocks = mocks;
const mockKey = (specifier) => Object.keys(mocks).find((key) => specifier === key || (!key.startsWith('react-native') && !key.startsWith('@') && specifier.endsWith(key)));

registerHooks({
  resolve(specifier, context, next) {
    const key = mockKey(specifier);
    if (key) return { url: `mock:${encodeURIComponent(key)}`, shortCircuit: true };
    let target = specifier.startsWith('@/') ? pathToFileURL(path.join(process.cwd(), specifier.slice(2))).href : specifier;
    try {
      return next(target, context);
    } catch (error) {
      const base = target.startsWith('file:') ? fileURLToPath(target) : path.resolve(path.dirname(fileURLToPath(context.parentURL)), target);
      for (const ext of ['.ts', '.tsx']) {
        if (fs.existsSync(base + ext)) return { url: pathToFileURL(base + ext).href, shortCircuit: true };
      }
      throw error;
    }
  },
  load(url, context, next) {
    if (/\.tsx?$/.test(url)) {
      // Drops type-only imports, as Metro does. Node's own type stripping keeps them.
      const { outputText } = ts.transpileModule(fs.readFileSync(fileURLToPath(url), 'utf8'), {
        compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
      });
      return { format: 'module', source: outputText, shortCircuit: true };
    }
    if (!url.startsWith('mock:')) return next(url, context);
    const key = decodeURIComponent(url.slice(5));
    const ref = `globalThis.__auraPhase7Mocks[${JSON.stringify(key)}]`;
    const source = Object.keys(mocks[key]).map((name) =>
      name === 'default' ? `export default ${ref}.default;` : `export const ${name} = ${ref}[${JSON.stringify(name)}];`).join('\n');
    return { format: 'module', source, shortCircuit: true };
  },
});

const { usePlayerStore } = await import('../src/features/player/store/player.store.ts');
const { PlaybackController } = await import('../src/features/player/services/playback.controller.ts');
const { PlaybackService } = await import('../src/features/player/services/playback.service.ts');
const { SessionPersistence } = await import('../src/features/player/services/session-persistence.service.ts');
const { pendingSession } = await import('../src/features/player/services/pending-session.ts');
const { playbackProgress } = await import('../src/features/player/services/playback-progress.ts');

const make = (id, extra = {}) => ({ id, title: `Song ${id}`, artist: 'Artist', art: `https://art/${id}.jpg`, url: '', duration: 200, ...extra });
const A = make('A', { url: 'https://stream.example/expired' });
const B = make('B', { url: 'content://media/b' });
const C = make('C');
const idle = { currentTrackId: null, isPlaying: false, isBuffering: false, positionMs: 0, durationMs: 0, error: null };
const named = (name) => calls.filter(([call]) => call === name);

function relaunch() {
  nativeState = { ...idle };
  calls.length = 0;
  pendingSession.clear();
  PlaybackController.resetForTests();
  playbackProgress.positionMs.value = 0;
  playbackProgress.durationMs.value = 0;
  usePlayerStore.setState({
    queue: [], originalQueue: [], currentIndex: -1, currentTrack: null, confirmedTrack: null, confirmedTrackId: null,
    repeatMode: 'off', isShuffle: false, activeContext: null, isPlaying: false, isBuffering: false, status: 'idle',
  });
}

async function saveThenRelaunch(state = {}, positionMs = 45000) {
  storage.clear();
  relaunch();
  usePlayerStore.setState({ queue: [A, B, C], originalQueue: [A, B, C], currentIndex: 1, currentTrack: B, ...state });
  playbackProgress.positionMs.value = positionMs;
  await SessionPersistence.saveNow();
  relaunch();
}
const ids = () => usePlayerStore.getState().queue.map((track) => track.id);

test('Reopening restores the queue and position paused, and drops expired stream URLs', async () => {
  await saveThenRelaunch({ repeatMode: 'queue', activeContext: { type: 'playlist', id: 'p1', name: 'Mix' } });
  assert.equal(await SessionPersistence.restore(), true);
  const state = usePlayerStore.getState();
  assert.deepEqual(ids(), ['A', 'B', 'C']);
  assert.equal(state.currentTrack.id, 'B');
  assert.equal(state.currentIndex, 1);
  assert.equal(state.isPlaying, false);
  assert.equal(state.repeatMode, 'queue');
  assert.equal(state.activeContext.id, 'p1');
  assert.equal(state.queue[0].url, '');
  assert.equal(state.queue[1].url, 'content://media/b');
  assert.equal(playbackProgress.positionMs.value, 45000);
  assert.equal(named('playTrack').length, 0);
  assert.equal(named('resume').length, 0);

  // Returning to the foreground reads an idle native player and must not blank the restored state
  PlaybackController.handleNativePlaybackState(idle);
  assert.equal(playbackProgress.positionMs.value, 45000);
  assert.equal(usePlayerStore.getState().currentTrack.id, 'B');
});

test('Play loads the restored track once and seeks after native attaches it', async () => {
  await saveThenRelaunch();
  await SessionPersistence.restore();
  await usePlayerStore.getState().play();
  assert.deepEqual(named('playTrack'), [['playTrack', 'B', 'content://media/b']]);
  assert.deepEqual(named('setQueue').at(-1), ['setQueue', ['A', 'B', 'C']]);
  assert.equal(named('seekTo').length, 0);

  PlaybackController.handleNativePlaybackState({ ...idle, currentTrackId: 'B', currentMediaIndex: 1, isBuffering: true });
  PlaybackController.handleNativeTrackEvent({ event: 'PLAY_STARTED', trackId: 'B' });
  assert.deepEqual(named('seekTo'), [['seekTo', 45000]]);
  PlaybackController.handleNativeTrackEvent({ event: 'PLAY_STARTED', trackId: 'B' });
  assert.equal(named('seekTo').length, 1);

  // Later presses use the normal resume path
  await usePlayerStore.getState().play();
  assert.equal(named('playTrack').length, 1);
  assert.equal(named('resume').length, 1);
});

test('Seek, next, previous and queue edits work before the first play', async () => {
  await saveThenRelaunch();
  await SessionPersistence.restore();
  await PlaybackService.seek(90000);
  assert.equal(playbackProgress.positionMs.value, 90000);
  assert.equal(named('seekTo').length, 0);
  await PlaybackService.play();
  PlaybackController.handleNativeTrackEvent({ event: 'PLAY_STARTED', trackId: 'B' });
  assert.deepEqual(named('seekTo'), [['seekTo', 90000]]);

  await saveThenRelaunch();
  await SessionPersistence.restore();
  usePlayerStore.getState().playNext(make('D'));
  await PlaybackService.skipToNext();
  assert.equal(named('playTrack')[0][1], 'D');
  assert.deepEqual(named('setQueue').at(-1), ['setQueue', ['A', 'B', 'D', 'C']]);
  PlaybackController.handleNativeTrackEvent({ event: 'PLAY_STARTED', trackId: 'D' });
  assert.equal(named('seekTo').length, 0);

  await saveThenRelaunch({}, 1000);
  await SessionPersistence.restore();
  await PlaybackService.skipToPrevious();
  assert.equal(named('playTrack')[0][1], 'A');

  // Next at the end of the queue does nothing, as in native
  await saveThenRelaunch({ currentIndex: 2, currentTrack: C });
  await SessionPersistence.restore();
  await PlaybackService.skipToNext();
  assert.equal(named('playTrack').length, 0);
  assert.ok(pendingSession.get());
});

test('A new selection or a running native player wins over the saved queue', async () => {
  await saveThenRelaunch();
  await SessionPersistence.restore();
  await usePlayerStore.getState().setQueue([C], 0);
  assert.equal(pendingSession.get(), null);
  PlaybackController.handleNativeTrackEvent({ event: 'PLAY_STARTED', trackId: 'C' });
  assert.equal(named('seekTo').length, 0);

  await saveThenRelaunch();
  usePlayerStore.setState({ queue: [C], currentIndex: 0, currentTrack: C });
  assert.equal(await SessionPersistence.restore(), false);
  assert.deepEqual(ids(), ['C']);

  await saveThenRelaunch();
  nativeState = { ...idle, currentTrackId: 'C', isPlaying: true, positionMs: 7000, durationMs: 200000 };
  assert.equal(await SessionPersistence.restore(), true);
  assert.equal(usePlayerStore.getState().currentTrack.id, 'C');
  assert.equal(usePlayerStore.getState().isPlaying, true);
  assert.equal(pendingSession.get(), null);

  await saveThenRelaunch();
  nativeState = { ...idle, currentTrackId: 'elsewhere', isPlaying: true };
  assert.equal(await SessionPersistence.restore(), false);
});

test('Damaged data, finished tracks, shuffle and very long queues restore safely', async () => {
  relaunch();
  storage.clear();
  assert.equal(await SessionPersistence.restore(), false);
  storage.set('aura_player_session_v1', '{broken');
  assert.equal(await SessionPersistence.restore(), false);
  storage.set('aura_player_session_v1', JSON.stringify({ queue: [null, { id: 5 }, { id: 'A', title: 'A' }], currentTrackId: 'gone' }));
  assert.equal(await SessionPersistence.restore(), true);
  assert.deepEqual(ids(), ['A']);

  await saveThenRelaunch({}, 199000);
  await SessionPersistence.restore();
  assert.equal(playbackProgress.positionMs.value, 0);

  await saveThenRelaunch({ isShuffle: true, queue: [B, C, A], currentIndex: 0 });
  await SessionPersistence.restore();
  assert.deepEqual(ids(), ['B', 'C', 'A']);
  assert.deepEqual(usePlayerStore.getState().originalQueue.map((track) => track.id), ['A', 'B', 'C']);

  const long = Array.from({ length: 900 }, (_, i) => make(`t${i}`));
  for (const index of [0, 450, 899]) {
    await saveThenRelaunch({ queue: long, originalQueue: long, currentIndex: index, currentTrack: long[index] });
    await SessionPersistence.restore();
    assert.equal(ids().length, 200);
    assert.equal(usePlayerStore.getState().queue[usePlayerStore.getState().currentIndex].id, `t${index}`);
  }
});

test('Finished songs count as completed in a gapless handover and do not extend the queue', async () => {
  relaunch();
  const entries = [];
  const analytics = { history: [], addHistoryEntry: (entry) => entries.push(entry) };
  const previousRequire = globalThis.require;
  globalThis.require = (id) => id.includes('analytics.store') ? { useAnalyticsStore: { getState: () => analytics } } : previousRequire(id);
  try {
    usePlayerStore.setState({ queue: [A, B, C], currentIndex: 0, currentTrack: A });
    PlaybackController.handleNativePlaybackState({ ...idle, currentTrackId: 'A', currentMediaIndex: 0, isPlaying: true });
    PlaybackController.handleNativeTrackEvent({ event: 'PLAY_STARTED', trackId: 'A' });
    PlaybackController.handleNativePlaybackState({ ...idle, currentTrackId: 'A', currentMediaIndex: 0, isPlaying: true, positionMs: 199500, durationMs: 200000 });
    // Same order as AuraPlayer.onMediaItemTransition
    PlaybackController.handleNativeTrackEvent({ event: 'PLAY_COMPLETED', trackId: 'A' });
    PlaybackController.handleNativePlaybackState({ ...idle, currentTrackId: 'B', currentMediaIndex: 1, isPlaying: true });
    PlaybackController.handleNativeTrackEvent({ event: 'PLAY_STARTED', trackId: 'B' });
    assert.equal(entries.length, 1);
    assert.equal(entries[0].id, 'A');
    assert.equal(entries[0].completionRatio, 1);
    assert.equal(entries[0].skipped, false);
    assert.equal(usePlayerStore.getState().currentTrack.id, 'B');
    assert.deepEqual(ids(), ['A', 'B', 'C']);
  } finally {
    globalThis.require = previousRequire;
  }
});
