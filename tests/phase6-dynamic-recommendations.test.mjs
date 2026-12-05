import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import Module, { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const require = createRequire(import.meta.url);
const __filename = fileURLToPath(import.meta.url);
const ROOT_DIR = path.resolve(path.dirname(__filename), '..');

globalThis.require = require;
globalThis.__DEV__ = false;

function resolveTsPath(basePath) {
  const candidates = [
    basePath,
    `${basePath}.ts`,
    `${basePath}.tsx`,
    `${basePath}.js`,
    path.join(basePath, 'index.ts'),
    path.join(basePath, 'index.tsx'),
    path.join(basePath, 'index.js'),
  ];
  return candidates.find((p) => fs.existsSync(p) && fs.statSync(p).isFile()) || null;
}

if (typeof Module.registerHooks === 'function') {
  const ts = require('typescript');
  const MOCK_SPECIFIERS = new Set([
    'react-native',
    '@react-native-async-storage/async-storage',
    '@react-native-community/netinfo',
    '@react-native-google-signin/google-signin',
    'expo-modules-core',
    'expo-constants',
    'expo-file-system',
    'expo-file-system/legacy',
    'expo-sqlite',
    'expo-secure-store',
  ]);
  Module.registerHooks({
    resolve(specifier, context, nextResolve) {
      if (MOCK_SPECIFIERS.has(specifier)) {
        return { url: `mock:${specifier}`, shortCircuit: true };
      }
      if (specifier.startsWith('@/')) {
        const resolved = resolveTsPath(path.join(ROOT_DIR, specifier.slice(2)));
        if (resolved) {
          return { url: pathToFileURL(resolved).href, shortCircuit: true };
        }
      }
      if (
        (specifier.startsWith('./') || specifier.startsWith('../')) &&
        context.parentURL?.startsWith('file:')
      ) {
        const parentDir = path.dirname(fileURLToPath(context.parentURL));
        const resolved = resolveTsPath(path.resolve(parentDir, specifier));
        if (resolved) {
          return { url: pathToFileURL(resolved).href, shortCircuit: true };
        }
      }
      return nextResolve(specifier, context);
    },
    load(url, context, nextLoad) {
      if (url === 'mock:react-native') {
        return {
          format: 'module',
          source: `
            export const Platform = { OS: 'android' };
            export const NativeModules = {};
            export class NativeEventEmitter {
              addListener() { return { remove() {} }; }
              removeAllListeners() {}
            }
            export const AppState = { currentState: 'active', addEventListener: () => ({ remove() {} }) };
            export default { Platform, NativeModules, NativeEventEmitter, AppState };
          `,
          shortCircuit: true,
        };
      }
      if (url === 'mock:@react-native-async-storage/async-storage') {
        return {
          format: 'module',
          source: `
            const mem = new Map();
            export default {
              getItem: async (k) => mem.get(k) ?? null,
              setItem: async (k, v) => { mem.set(k, v); },
              removeItem: async (k) => { mem.delete(k); },
            };
          `,
          shortCircuit: true,
        };
      }
      if (url.startsWith('mock:')) {
        return {
          format: 'module',
          source: `export default {}; export const NativeModules = {};`,
          shortCircuit: true,
        };
      }
      if (url.endsWith('.ts') || url.endsWith('.tsx')) {
        const sourceText = fs.readFileSync(fileURLToPath(url), 'utf8');
        const transpiled = ts.transpileModule(sourceText, {
          compilerOptions: {
            module: ts.ModuleKind.ESNext,
            target: ts.ScriptTarget.ES2022,
            jsx: ts.JsxEmit.React,
          },
          fileName: fileURLToPath(url),
        });
        return { format: 'module', source: transpiled.outputText, shortCircuit: true };
      }
      return nextLoad(url, context);
    },
  });
}

const filterMod = await import(pathToFileURL(path.join(ROOT_DIR, 'src/features/recommendations/utils/music-only-filter.ts')).href);
const engineMod = await import(pathToFileURL(path.join(ROOT_DIR, 'src/features/recommendations/services/recommendation-engine.ts')).href);
const evolutionMod = await import(pathToFileURL(path.join(ROOT_DIR, 'src/features/recommendations/services/daily-feed-evolution.service.ts')).href);
const homeCatsMod = await import(pathToFileURL(path.join(ROOT_DIR, 'src/features/recommendations/services/home-categories.service.ts')).href);

test('isMusicOnlyCandidate rejects podcasts, episodes, audiobooks, external links, and non-local >25m items', () => {
  const { isMusicOnlyCandidate } = filterMod;

  assert.equal(isMusicOnlyCandidate({ title: 'Starboy', artist: 'The Weeknd', duration: 230 }), true);
  assert.equal(isMusicOnlyCandidate({ title: 'Tech Talk Podcast Ep. 42', artist: 'Host', duration: 1800 }), false);
  assert.equal(isMusicOnlyCandidate({ title: 'Morning News Episode 10', artist: 'Daily', duration: 300 }), false);
  assert.equal(isMusicOnlyCandidate({ title: 'Mystery', musicVideoType: 'MUSIC_VIDEO_TYPE_PODCAST_EPISODE', duration: 240 }), false);
  assert.equal(isMusicOnlyCandidate({ title: 'Deep Work Audiobook Chapter 1', artist: 'Author', duration: 900 }), false);
  assert.equal(isMusicOnlyCandidate({ title: 'https://youtu.be/abc123', artist: 'User', duration: 200 }), false);
  assert.equal(isMusicOnlyCandidate({ title: 'Wait check open.spotify.com/track/1', artist: 'User', duration: 200 }), false);
  assert.equal(isMusicOnlyCandidate({ title: '2 Hour Ambient Mix', artist: 'DJ', duration: 7200, isLocal: false }), false);
  assert.equal(isMusicOnlyCandidate({ title: 'Long Classical Symphony', artist: 'Orchestra', duration: 2100, isLocal: true }), true);
});

test('pickDynamicSeedArtwork rejects static fallback URLs and rotates thumbnails without repeating previousImage', () => {
  const { isStaticDefaultArtwork, pickDynamicSeedArtwork } = filterMod;

  assert.equal(isStaticDefaultArtwork('https://i.ytimg.com/vi/jfKfPfyJRdk/hqdefault.jpg'), true);
  assert.equal(isStaticDefaultArtwork('aura://generated?name=Mix&type=playlist'), true);
  assert.equal(isStaticDefaultArtwork('https://lh3.googleusercontent.com/realCover=w300-h300-l90-rj'), false);

  const tracks = [
    { id: '1', title: 'Track A', artist: 'Artist 1', art: 'https://i.ytimg.com/vi/jfKfPfyJRdk/hqdefault.jpg' },
    { id: '2', title: 'Track B', artist: 'Artist 2', art: 'https://lh3.googleusercontent.com/cover1=w300-h300-l90-rj' },
    { id: '3', title: 'Track C', artist: 'Artist 3', art: 'https://lh3.googleusercontent.com/cover2=w300-h300-l90-rj' },
    { id: 'pod', title: 'Podcast Ep. 1', artist: 'Podcaster', art: 'https://lh3.googleusercontent.com/pod=w300-h300-l90-rj' },
  ];

  const first = pickDynamicSeedArtwork({ tracks, rotationSeed: 0, size: 'album' });
  assert.ok(first.includes('cover1') || first.includes('cover2'));
  assert.ok(!first.includes('jfKfPfyJRdk'));
  assert.ok(!first.includes('pod'));

  const rotated = pickDynamicSeedArtwork({
    tracks,
    rotationSeed: 0,
    previousImage: first,
    size: 'album',
  });
  assert.notEqual(rotated, first);
  assert.ok(rotated.includes('cover2') || rotated.includes('cover1'));
});

test('recommendation-engine populates Discover Weekly, Deep Cuts, and Time Mix dynamically without mock artists or podcasts', () => {
  const {
    buildTasteClusters,
    generateDiscoverWeekly,
    generateDeepCuts,
    generateContextualTimeMix,
  } = engineMod;

  const now = Date.now();
  const history = Array.from({ length: 12 }).map((_, i) => ({
    id: `trk-${i}`,
    title: `Song ${i}`,
    artist: i % 2 === 0 ? 'Arijit Singh' : 'Pritam',
    artistId: null,
    album: `Album ${i % 3}`,
    albumId: null,
    art: `https://lh3.googleusercontent.com/art${i}=w300-h300-l90-rj`,
    playedAt: now - (i + 1) * 3600_000,
    positionMs: 210_000,
    durationMs: 220_000,
    completionRatio: 0.95,
    skipped: false,
  }));
  const extraPool = [
    {
      id: 'ext-1',
      title: 'Fresh Unplayed Song',
      artist: 'Shreya Ghoshal',
      art: 'https://lh3.googleusercontent.com/fresh1=w300-h300-l90-rj',
      duration: 215,
      url: '',
    },
    {
      id: 'ext-pod',
      title: 'Ignored Podcast Episode 3',
      artist: 'Pod',
      art: 'https://lh3.googleusercontent.com/pod=w300-h300-l90-rj',
      duration: 1800,
      url: '',
    },
  ];
  const affinities = {
    'Arijit Singh': { playCount: 8, completionCount: 7, skipCount: 0, totalListenMs: 1_500_000, score: 42 },
    'Pritam': { playCount: 5, completionCount: 4, skipCount: 0, totalListenMs: 900_000, score: 25 },
  };

  const clusters = buildTasteClusters({}, []);
  assert.equal(clusters[0].artists.includes('Elara Vance'), false);
  assert.equal(clusters[2].artists.includes('Kavinsky'), false);

  const dw = generateDiscoverWeekly(history, affinities, extraPool, 0);
  assert.ok(dw.tracks && dw.tracks.length >= 1);
  assert.ok(dw.tracks.some((t) => t.id === 'ext-1'));
  assert.equal(dw.tracks.some((t) => t.id === 'ext-pod'), false);
  assert.equal(dw.image?.startsWith('aura://'), false);

  const dc = generateDeepCuts(history, affinities, {}, extraPool, 2);
  assert.ok(dc.tracks && dc.tracks.length >= 1);
  assert.equal(dc.image?.startsWith('aura://'), false);

  const tm = generateContextualTimeMix(history, {}, extraPool, 1);
  assert.ok(tm.tracks && tm.tracks.length >= 1);
  assert.equal(tm.image?.startsWith('aura://'), false);
});

test('DailyFeedEvolutionService.rotateDailyDiscovery adapts to user artists, languages, and rotationOffset', () => {
  const { DailyFeedEvolutionService } = evolutionMod;
  const ctx = DailyFeedEvolutionService.getContext(new Date('2026-12-05T14:00:00Z'));

  const slice0 = DailyFeedEvolutionService.rotateDailyDiscovery(ctx, ['hindi'], 0, ['Arijit Singh', 'AP Dhillon'], ['indie']);
  const slice1 = DailyFeedEvolutionService.rotateDailyDiscovery(ctx, ['hindi'], 1, ['Arijit Singh', 'AP Dhillon'], ['indie']);

  assert.equal(slice0.length, 5);
  assert.ok(slice0.some((s) => s.id.startsWith('discover-artist-')));
  assert.ok(slice0.some((s) => s.id === 'seed-lang-hindi'));
  assert.notDeepEqual(
    slice0.map((s) => s.id),
    slice1.map((s) => s.id)
  );
});

test('buildDynamicHomeCategories creates all dynamic music-only categories personalized to top artists and languages', () => {
  const { buildDynamicHomeCategories } = homeCatsMod;

  const result = buildDynamicHomeCategories({
    history: [
      { id: 'h1', title: 'Kesariya', artist: 'Arijit Singh', art: 'https://lh3.googleusercontent.com/k1=w300', playedAt: Date.now() - 10000, positionMs: 240000, durationMs: 260000, completionRatio: 0.92, skipped: false },
      { id: 'h2', title: 'Starboy', artist: 'The Weeknd', art: 'https://lh3.googleusercontent.com/s1=w300', playedAt: Date.now() - 20000, positionMs: 300000, durationMs: 310000, completionRatio: 0.96, skipped: false },
      { id: 'pod1', title: 'Daily Tech Podcast Episode 9', artist: 'Host', art: 'https://lh3.googleusercontent.com/pod=w300', playedAt: Date.now() - 30000, positionMs: 1200000, durationMs: 1800000, completionRatio: 0.6, skipped: false },
    ],
    trackAffinities: {},
    boostedArtistAffinities: {
      'Arijit Singh': { playCount: 15, completionCount: 12, skipCount: 0, totalListenMs: 3000000, score: 80 },
      'The Weeknd': { playCount: 10, completionCount: 9, skipCount: 0, totalListenMs: 2000000, score: 52 },
    },
    artistCache: {},
    likedTracks: [],
    libraryPool: [],
    preferredLanguages: ['hi'],
    preferredGenres: ['pop'],
    onboardingArtists: [],
    clusters: [],
    rotationOffset: 1,
    daySeed: 12345,
  });

  assert.ok(result.songMixes.some((s) => s.title === 'My Supermix'));
  const moodTitles = result.moodAndVibeMixes.map((m) => m.title);
  assert.ok(moodTitles.includes('Feel Good Song Mixes'));
  assert.ok(moodTitles.includes('Feel Good Bollywood and Indian'));
  assert.ok(moodTitles.includes('Kicking Back'));
  assert.ok(moodTitles.includes('Feeling Happy'));
  assert.ok(moodTitles.includes('Feeling Confident'));
  // Indian taste profile boosts Feel Good Bollywood and Indian near the top
  assert.equal(moodTitles[1], 'Feel Good Bollywood and Indian');

  const eraTitles = result.hitsAndFormats.map((h) => h.title);
  assert.ok(eraTitles.includes("Today's Hit"));
  assert.ok(eraTitles.includes('Classic Hit'));
  assert.ok(eraTitles.includes('Long Listen'));

  assert.ok(result.newReleases.length >= 3);
  assert.equal(result.similarArtistGroups.length, 2);
  assert.equal(result.similarArtistGroups[0].title, 'Similar to Arijit Singh');
  assert.equal(result.similarArtistGroups[1].title, 'Similar to The Weeknd');

  // Ensure podcast history track was filtered out everywhere
  const allTracks = [
    ...result.songMixes,
    ...result.moodAndVibeMixes,
    ...result.newReleases,
    ...result.hitsAndFormats,
  ].flatMap((s) => s.tracks || []);
  assert.equal(allTracks.some((t) => t.id === 'pod1'), false);
});

test('collection refresh renders legacy cache, filters fresh tracks, and preserves its last playable result', async () => {
  const storage = (await import('@react-native-async-storage/async-storage')).default;
  const { refreshLiveCollection } = await import(pathToFileURL(path.join(ROOT_DIR, 'src/features/recommendations/services/live-collection.service.ts')).href);
  const key = 'test_collection_stale';
  const stale = { title: 'Legacy album', tracks: [{ id: 'old', title: 'Old song' }] };
  await storage.setItem(key, JSON.stringify(stale));
  const shown = [];
  const options = {
    key, online: true, force: false,
    publish: (collection) => shown.push(collection),
    load: async () => ({
      title: 'Live album',
      tracks: [
        { id: 'new', title: 'New song' },
        { id: 'pod', title: 'Podcast Episode 12' },
        { id: 'new', title: 'Duplicate song' },
      ],
    }),
  };
  const live = await refreshLiveCollection(options);
  assert.deepEqual(shown.map((item) => item.title), ['Legacy album', 'Live album']);
  assert.deepEqual(live.tracks.map((item) => item.id), ['new']);

  let requests = 0;
  const unavailable = async () => { requests++; return { title: 'Empty', tracks: [] }; };
  assert.deepEqual(await refreshLiveCollection({ ...options, online: false, force: true, load: unavailable }), live);
  assert.deepEqual(await refreshLiveCollection({ ...options, load: unavailable }), live);
  assert.equal(requests, 0);
  assert.deepEqual(await refreshLiveCollection({ ...options, force: true, load: unavailable }), live);
  assert.equal(requests, 1);

  let current = true;
  await refreshLiveCollection({
    ...options, force: true, isCurrent: () => current,
    load: async () => { current = false; return { tracks: [{ id: 'late', title: 'Late song' }] }; },
  });
  assert.deepEqual(JSON.parse(await storage.getItem(key)).collection, live);
});
