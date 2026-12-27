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
    '@react-native-google-signin/google-signin',
    '@react-native-community/netinfo',
    'expo',
    'expo-crypto',
    'expo-auth-session',
    'expo-web-browser',
    'expo-secure-store',
    'expo-sqlite',
    'expo-modules-core',
    'expo-file-system',
    'expo-file-system/legacy',
    'expo-constants',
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
          source: `const m = globalThis.__phase4Mocks.reactNative;
export const NativeModules = m.NativeModules;
export const AppState = m.AppState;
export const DeviceEventEmitter = m.DeviceEventEmitter;
export const NativeEventEmitter = m.NativeEventEmitter;
export const Platform = m.Platform;
export const Dimensions = m.Dimensions;
export const Linking = { openURL: async () => true, canOpenURL: async () => true, addEventListener: () => ({ remove() {} }) };
export const processColor = (c) => c;
export default m;`,
          shortCircuit: true,
        };
      }
      if (url === 'mock:@react-native-async-storage/async-storage') {
        return {
          format: 'module',
          source: `const s = globalThis.__phase4Mocks.asyncStorage;
export const getItem = s.getItem;
export const setItem = s.setItem;
export const removeItem = s.removeItem;
export default s;`,
          shortCircuit: true,
        };
      }
      if (url === 'mock:@react-native-google-signin/google-signin') {
        return {
          format: 'module',
          source: `const g = globalThis.__phase4Mocks.googleSignin;
export const GoogleSignin = g.GoogleSignin;
export const statusCodes = g.statusCodes;
export default g;`,
          shortCircuit: true,
        };
      }
      if (url === 'mock:expo-secure-store') {
        return {
          format: 'module',
          source: `export const getItemAsync = async () => null;
export const setItemAsync = async () => {};
export const deleteItemAsync = async () => {};`,
          shortCircuit: true,
        };
      }
      if (url === 'mock:expo-sqlite') {
        return {
          format: 'module',
          source: `export const openDatabaseSync = () => ({});`,
          shortCircuit: true,
        };
      }
      if (
        url === 'mock:expo' ||
        url === 'mock:expo-crypto' ||
        url === 'mock:expo-auth-session' ||
        url === 'mock:expo-web-browser' ||
        url === 'mock:expo-modules-core' ||
        url === 'mock:expo-constants' ||
        url === 'mock:@react-native-community/netinfo' ||
        url.startsWith('mock:expo-file-system')
      ) {
        return {
          format: 'module',
          source: `export const requireNativeModule = () => ({});
export const requireOptionalNativeModule = () => null;
export class UnavailabilityError extends Error {}
export class EventEmitter {}
export const Platform = { OS: 'android' };
export const fetch = async () => ({ isConnected: true, type: 'wifi' });
export const addEventListener = () => () => {};
export const makeRedirectUri = () => 'auramusic://redirect';
export const digestStringAsync = async () => 'digest';
export const maybeCompleteAuthSession = () => ({});
export default { documentDirectory: '/tmp/', fetch: async () => ({ isConnected: true, type: 'wifi' }), addEventListener: () => () => {} };`,
          shortCircuit: true,
        };
      }
      if (url.startsWith('file:') && (url.endsWith('.ts') || url.endsWith('.tsx')) && !url.includes('node_modules')) {
        const filePath = fileURLToPath(url);
        const sourceText = fs.readFileSync(filePath, 'utf8');
        const compiled = ts.transpileModule(sourceText, {
          fileName: filePath,
          compilerOptions: {
            module: ts.ModuleKind.ESNext,
            target: ts.ScriptTarget.ES2022,
            jsx: ts.JsxEmit.React,
          },
        });
        return {
          format: 'module',
          source: compiled.outputText,
          shortCircuit: true,
        };
      }
      return nextLoad(url, context);
    },
  });
}

const memoryStorage = new Map();
const appStateListeners = new Set();
const restoreMock = {
  exportLocalBackup: async () => ({
    success: true,
    exportedAt: new Date().toISOString(),
    timestamp: Date.now(),
    songCount: 0,
    playlistCount: 0,
    historyCount: 0,
    fileSize: 128,
    checksumValid: true,
  }),
  checkForLocalBackup: async () => ({ exists: false }),
};

const googleSigninMock = {
  GoogleSignin: {
    configure() {},
    hasPlayServices: async () => true,
    signIn: async () => ({ type: 'success', data: { user: { name: 'Test User' } } }),
    getTokens: async () => ({ accessToken: 'test-access-token-do-not-backup' }),
    revokeAccess: async () => null,
    signOut: async () => null,
    clearCachedAccessToken: async () => null,
    hasPreviousSignIn: () => true,
  },
  statusCodes: {
    SIGN_IN_CANCELLED: 'SIGN_IN_CANCELLED',
    IN_PROGRESS: 'IN_PROGRESS',
    PLAY_SERVICES_NOT_AVAILABLE: 'PLAY_SERVICES_NOT_AVAILABLE',
  },
};

const nativeModulesMock = {
  NativeModules: {
    AuraPlayerModule: {},
    AuraDownloadModule: {},
    AuraDatabaseModule: {},
    AuraRestoreModule: restoreMock,
    AuraLyricsModule: {},
  },
  AppState: {
    currentState: 'active',
    addEventListener(_event, listener) {
      appStateListeners.add(listener);
      return {
        remove: () => appStateListeners.delete(listener),
      };
    },
  },
  DeviceEventEmitter: { addListener: () => ({ remove() {} }) },
  NativeEventEmitter: class {
    addListener() {
      return { remove() {} };
    }
  },
  Platform: { OS: 'android', Version: 34 },
  Dimensions: { get: () => ({ width: 412, height: 915 }) },
};

const asyncStorageMock = {
  getItem: async (k) => (memoryStorage.has(k) ? memoryStorage.get(k) : null),
  setItem: async (k, v) => {
    memoryStorage.set(k, v);
  },
  removeItem: async (k) => {
    memoryStorage.delete(k);
  },
};

globalThis.__phase4Mocks = {
  reactNative: nativeModulesMock,
  asyncStorage: asyncStorageMock,
  googleSignin: googleSigninMock,
};

const originalLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === 'react-native') {
    return nativeModulesMock;
  }
  if (request === '@react-native-async-storage/async-storage') {
    return {
      default: {
        getItem: async (k) => (memoryStorage.has(k) ? memoryStorage.get(k) : null),
        setItem: async (k, v) => {
          memoryStorage.set(k, v);
        },
        removeItem: async (k) => {
          memoryStorage.delete(k);
        },
      },
      getItem: async (k) => (memoryStorage.has(k) ? memoryStorage.get(k) : null),
      setItem: async (k, v) => {
        memoryStorage.set(k, v);
      },
      removeItem: async (k) => {
        memoryStorage.delete(k);
      },
    };
  }
  if (request === '@react-native-google-signin/google-signin') {
    return googleSigninMock;
  }
  if (request === 'expo-secure-store') {
    return {
      getItemAsync: async () => null,
      setItemAsync: async () => {},
      deleteItemAsync: async () => {},
    };
  }
  if (request === 'expo-sqlite') {
    return { openDatabaseSync: () => ({}) };
  }
  return originalLoad.call(this, request, parent, isMain);
};

const { YouTubeApiService } = await import(
  '../src/features/connected-libraries/services/youtube-api.service.ts'
);
const { trackResolverService } = await import(
  '../src/features/connected-libraries/services/track-resolver.service.ts'
);
const connectedLibsMod = await import(
  '../src/features/connected-libraries/store/connected-libraries.store.ts'
);
const { useConnectedLibrariesStore } = connectedLibsMod;
const { GoogleAuthService } = await import(
  pathToFileURL(path.join(ROOT_DIR, 'src/features/connected-libraries/services/google-auth.service.ts')).href
);
const { hydrateConnectedPlaylist } = await import(
  '../src/features/connected-libraries/services/playlist-hydration.service.ts'
);
const likesMod = await import('../src/features/likes/store/likes.store.ts');
const { useLikesStore } = likesMod;
const settingsMod = await import('../src/features/settings/store/settings.store.ts');
const { useSettingsStore } = settingsMod;
const playlistMod = await import('../src/features/playlist/store/playlist.store.ts');
const { usePlaylistStore } = playlistMod;
const trackResolverMod = await import(
  '../src/features/connected-libraries/services/track-resolver.service.ts'
);
const analyticsMod = await import('../src/features/analytics/store/analytics.store.ts');
const { LocalBackupService } = await import('../src/services/local-backup.service.ts');
const { useTasteProfileStore } = await import('../src/features/taste-profile/store/taste-profile.store.ts');

const cjsModules = {
  '../store/connected-libraries.store': connectedLibsMod,
  '../services/track-resolver.service': trackResolverMod,
  '../../settings/store/settings.store': settingsMod,
  '../../analytics/store/analytics.store': analyticsMod,
  '@/src/features/likes/store/likes.store': likesMod,
  '../../likes/store/likes.store': likesMod,
  '@/src/features/analytics/store/analytics.store': analyticsMod,
  '@/src/features/download/store/download.store': {
    useDownloadStore: { getState: () => ({ downloadedTracks: {}, addDownload: () => {} }) },
  },
  '../../download/store/download.store': {
    useDownloadStore: { getState: () => ({ downloadedTracks: {}, addDownload: () => {} }) },
  },
  '../services/settings-sync.service': {
    SettingsSyncService: { syncAll: () => {}, syncGoogleSync: () => {} },
  },
};

globalThis.require = (id) => {
  if (id in cjsModules) return cjsModules[id];
  return require(id);
};

test('YouTube likes retain available music in newest-first order across pages', async () => {
  const originalFetch = globalThis.fetch;
  let tokenValue = 'mock-yt-token';
  googleSigninMock.GoogleSignin.getTokens = async () => ({ accessToken: tokenValue });

  const requestedUrls = [];
  globalThis.fetch = async (url) => {
    const urlStr = String(url);
    requestedUrls.push(urlStr);

    if (urlStr.includes('/channels?')) {
      return new Response(
        JSON.stringify({
          items: [{ contentDetails: { relatedPlaylists: { likes: 'LL_TEST_ACCOUNT' } } }],
        }),
        { status: 200 }
      );
    }

    if (urlStr.includes('/playlists?')) {
      return new Response(
        JSON.stringify({
          items: [
            {
              id: 'LL_TEST_ACCOUNT',
              snippet: { thumbnails: { high: { url: 'https://img.example/likes-cover.jpg' } } },
              contentDetails: { itemCount: 55 },
            },
          ],
        }),
        { status: 200 }
      );
    }

    if (urlStr.includes('/playlistItems?') && !urlStr.includes('pageToken=PAGE_2')) {
      const page1Items = Array.from({ length: 50 }, (_, idx) => ({
        snippet: {
          title: idx === 1 ? 'Private video' : idx === 2 ? 'Deleted video' : `Liked Track ${idx + 1}`,
          publishedAt: `2026-12-05T10:${String(50 - idx).padStart(2, '0')}:00Z`,
          position: idx,
          videoOwnerChannelTitle: `Artist ${idx + 1} - Topic`,
          resourceId: { videoId: `vid_${String(idx + 1).padStart(6, '0')}` },
          thumbnails: { high: { url: `https://img.example/${idx + 1}.jpg` } },
        },
      }));
      return new Response(
        JSON.stringify({
          items: page1Items,
          nextPageToken: 'PAGE_2',
          pageInfo: { totalResults: 55 },
        }),
        { status: 200 }
      );
    }

    if (urlStr.includes('/playlistItems?') && urlStr.includes('pageToken=PAGE_2')) {
      const page2Items = [51, 52, 53, 54, 55].map((num, idx) => ({
        snippet: {
          title: `Liked Track ${num}`,
          publishedAt: `2026-12-04T09:${String(10 - idx).padStart(2, '0')}:00Z`,
          position: 49 + idx,
          videoOwnerChannelTitle: `Artist ${num}`,
          resourceId: { videoId: `vid_${String(num).padStart(6, '0')}` },
          thumbnails: { high: { url: `https://img.example/${num}.jpg` } },
        },
      }));
      return new Response(JSON.stringify({ items: page2Items }), { status: 200 });
    }

    if (urlStr.includes('/videos?')) {
      const idParam = new URL(urlStr).searchParams.get('id') || '';
      const ids = idParam.split(',').filter(Boolean);
      const items = ids
        // Simulate vid_000004 missing/unavailable in /videos API
        .filter((id) => id !== 'vid_000004')
        .map((id) => ({
          id,
          snippet: {
            categoryId: id === 'vid_000055' ? '22' : '10',
            channelTitle: 'Channel Fallback',
          },
          contentDetails: { duration: 'PT3M15S' },
          status: { privacyStatus: 'public', uploadStatus: 'processed' },
        }));
      return new Response(JSON.stringify({ items }), { status: 200 });
    }

    return new Response(JSON.stringify({}), { status: 404 });
  };

  try {
    const res = await YouTubeApiService.fetchLikedCollection();
    assert.equal(res.isAuthExpired, undefined);
    assert.ok(res.playlist);
    assert.equal(res.playlist.externalId, 'LL_TEST_ACCOUNT');
    assert.equal(res.playlist.sortOrder, 'latest_first');
    assert.equal(res.playlist.unavailableCount, 3); // 1 private + 1 deleted + 1 missing in /videos
    assert.equal(res.playlist.tracks?.length, 51);
    assert.equal(res.playlist.trackCount, 51);
    assert.equal(res.playlist.coverUrl, 'https://img.example/1.jpg');
    assert.equal(res.playlist.tracks?.[0].title, 'Liked Track 1');
    assert.equal(res.playlist.tracks?.[0].artist, 'Artist 1'); // "- Topic" normalized cleanly
    assert.equal(res.playlist.tracks?.[0].durationMs, 195000);
    assert.equal(res.playlist.tracks?.[50].title, 'Liked Track 54');
    assert.ok(res.playlist.tracks.every((track) => track.categoryId === '10'));

    // Also verify trackResolverService maps verified YouTube likes fast & skips unavailable items
    const resolved = await trackResolverService.resolvePlaylistTracks([
      res.playlist.tracks[0],
      { ...res.playlist.tracks[0], externalId: 'vid_bad', isAvailable: false },
    ]);
    assert.equal(resolved.length, 1);
    assert.equal(resolved[0].id, 'vid_000001');
    assert.equal(resolved[0].source, 'ytmusic_imported');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('upgrading an older likes cache removes videos from the list and playback queue', () => {
  const { migrate } = useConnectedLibrariesStore.persist.getOptions();
  const { services } = useConnectedLibrariesStore.getState();
  const tracks = [
    { externalId: 'song', categoryId: '10', artworkUrl: 'song-cover' },
    { externalId: 'vlog', categoryId: '22', artworkUrl: 'vlog-cover' },
    { externalId: 'unknown' },
  ];
  const key = 'ytmusic:LL_OLD';
  const ordinaryPlaylist = { providerId: 'ytmusic', externalTracks: tracks };
  const result = migrate({
    services: {
      ...services,
      ytmusic: {
        ...services.ytmusic,
        likedCollection: { externalId: 'LL_OLD', trackCount: 3, tracks },
      },
    },
    playlistCache: {
      [key]: { externalTracks: tracks, resolvedTracks: tracks.map(({ externalId }) => ({ id: externalId })) },
      'ytmusic:PL_ORDINARY': ordinaryPlaylist,
    },
  }, 0);

  assert.deepEqual(result.services.ytmusic.likedCollection.tracks, [tracks[0]]);
  assert.equal(result.services.ytmusic.likedCollection.trackCount, 1);
  assert.equal(result.services.ytmusic.likedCollection.coverUrl, 'song-cover');
  assert.deepEqual(result.playlistCache[key].resolvedTracks, [{ id: 'song' }]);
  assert.equal(result.playlistCache['ytmusic:PL_ORDINARY'], ordinaryPlaylist);
});

test('ConnectedLibrariesStore keeps YouTube likes separate from local likes, preserves offline cache, and purges on AUTH_EXPIRED / disconnect', async () => {
  const originalFetch = globalThis.fetch;
  let mode = 'online_v1';

  useLikesStore.getState().clearLikes();
  useLikesStore.getState().likeTrack({
    id: 'local_favorite_1',
    title: 'Local Aura Track',
    artist: 'Local Artist',
    art: '',
    url: '',
    duration: 180000,
  });

  googleSigninMock.GoogleSignin.getTokens = async () =>
    mode === 'auth_expired' ? null : { accessToken: 'valid-yt-token' };

  globalThis.fetch = async (url) => {
    const urlStr = String(url);
    if (mode === 'offline') {
      throw new Error('Network request failed');
    }
    if (urlStr.includes('/playlists?part=snippet,contentDetails&mine=true')) {
      return new Response(JSON.stringify({ items: [] }), { status: 200 });
    }
    if (urlStr.includes('/channels?')) {
      return new Response(
        JSON.stringify({ items: [{ contentDetails: { relatedPlaylists: { likes: 'LL_QA' } } }] }),
        { status: 200 }
      );
    }
    if (urlStr.includes('/playlists?')) {
      return new Response(JSON.stringify({ items: [{ id: 'LL_QA', contentDetails: { itemCount: 2 } }] }), {
        status: 200,
      });
    }
    if (urlStr.includes('/playlistItems?')) {
      const items =
        mode === 'online_v2'
          ? [
              {
                snippet: {
                  title: 'Brand New Like',
                  videoOwnerChannelTitle: 'New Artist',
                  resourceId: { videoId: 'vid_new_001' },
                },
              },
              {
                snippet: {
                  title: 'Older Like',
                  videoOwnerChannelTitle: 'Old Artist',
                  resourceId: { videoId: 'vid_old_001' },
                },
              },
              {
                snippet: {
                  title: 'Regular Video',
                  resourceId: { videoId: 'vid_regular_001' },
                },
              },
            ]
          : [
              {
                snippet: {
                  title: 'Older Like',
                  videoOwnerChannelTitle: 'Old Artist',
                  resourceId: { videoId: 'vid_old_001' },
                },
              },
            ];
      return new Response(JSON.stringify({ items }), { status: 200 });
    }
    if (urlStr.includes('/videos?')) {
      const ids = (new URL(urlStr).searchParams.get('id') || '').split(',').filter(Boolean);
      return new Response(
        JSON.stringify({
          items: ids.map((id) => ({
            id,
            snippet: { categoryId: id === 'vid_regular_001' ? '22' : '10', channelTitle: 'Artist' },
            contentDetails: { duration: 'PT2M30S' },
            status: { privacyStatus: 'public' },
          })),
        }),
        { status: 200 }
      );
    }
    return new Response(JSON.stringify({}), { status: 404 });
  };

  try {
    await useConnectedLibrariesStore.getState().syncService('ytmusic');
    let ytState = useConnectedLibrariesStore.getState().services.ytmusic;
    assert.equal(ytState.likedCollection?.tracks?.length, 1);
    assert.equal(ytState.likedCollection?.tracks?.[0].externalId, 'vid_old_001');
    // Local likes remain strictly separate!
    assert.deepEqual(Object.keys(useLikesStore.getState().likedTrackIds), ['local_favorite_1']);

    // Refresh after a new like arrives
    mode = 'online_v2';
    const refreshed = await useConnectedLibrariesStore.getState().refreshLikedCollection('ytmusic');
    assert.equal(refreshed, true);
    ytState = useConnectedLibrariesStore.getState().services.ytmusic;
    assert.equal(ytState.likedCollection?.tracks?.length, 2);
    assert.equal(ytState.likedCollection?.tracks?.[0].externalId, 'vid_new_001');
    const hydrated = await hydrateConnectedPlaylist(ytState.likedCollection, { forceRefresh: true });
    assert.equal(hydrated.success, true);
    assert.deepEqual(hydrated.cachedPlaylist?.resolvedTracks.map((track) => track.id), [
      'vid_new_001',
      'vid_old_001',
    ]);

    // Offline failure preserves cached likes and cached playlist
    mode = 'offline';
    const offlineRefresh = await useConnectedLibrariesStore.getState().refreshLikedCollection('ytmusic');
    assert.equal(offlineRefresh, false);
    ytState = useConnectedLibrariesStore.getState().services.ytmusic;
    assert.equal(ytState.likedCollection?.tracks?.length, 2);
    assert.ok(useConnectedLibrariesStore.getState().playlistCache['ytmusic:LL_QA']);

    // Google being out of reach is not a sign-out: the saved library must survive it
    const { getTokens, signInSilently } = googleSigninMock.GoogleSignin;
    googleSigninMock.GoogleSignin.getTokens = async () => { throw new Error('NetworkError'); };
    googleSigninMock.GoogleSignin.signInSilently = async () => { throw Object.assign(new Error('7: '), { code: '7' }); };
    await useConnectedLibrariesStore.getState().syncService('ytmusic');
    ytState = useConnectedLibrariesStore.getState().services.ytmusic;
    assert.equal(ytState.status, 'connected');
    assert.match(ytState.error, /Couldn't reach YouTube/);
    assert.equal(ytState.likedCollection?.tracks?.length, 2);
    googleSigninMock.GoogleSignin.signInSilently = signInSilently;

    // Two lists loading together share one token request, because Google drops the first of two
    let tokenRequests = 0;
    googleSigninMock.GoogleSignin.getTokens = async () => {
      tokenRequests += 1;
      await new Promise((resolve) => setTimeout(resolve, 5));
      return { accessToken: 'valid-yt-token' };
    };
    await Promise.all([GoogleAuthService.getSession(), GoogleAuthService.getSession()]);
    assert.equal(tokenRequests, 1);
    googleSigninMock.GoogleSignin.getTokens = getTokens;

    // Expired authorization purges YouTube Authorized Data while keeping local likes
    mode = 'auth_expired';
    await useConnectedLibrariesStore.getState().refreshLikedCollection('ytmusic');
    ytState = useConnectedLibrariesStore.getState().services.ytmusic;
    assert.equal(ytState.status, 'auth_expired');
    assert.equal(ytState.likedCollection, null);
    assert.equal(useConnectedLibrariesStore.getState().playlistCache['ytmusic:LL_QA'], undefined);
    assert.deepEqual(Object.keys(useLikesStore.getState().likedTrackIds), ['local_favorite_1']);

    // Re-sync then test full disconnect cleanup
    mode = 'online_v1';
    await useConnectedLibrariesStore.getState().syncService('ytmusic');
    assert.ok(useConnectedLibrariesStore.getState().services.ytmusic.likedCollection);
    await useConnectedLibrariesStore.getState().disconnectService('ytmusic');
    ytState = useConnectedLibrariesStore.getState().services.ytmusic;
    assert.equal(ytState.status, 'not_connected');
    assert.equal(ytState.likedCollection, null);
    assert.equal(ytState.playlists.length, 0);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('LocalBackupService serializes exports, coalesces rapid edits, runs follow-up after mid-write changes, preserves last valid backup on failure, and excludes tokens', async () => {
  LocalBackupService.resetForTesting({ debounceMs: 30 });
  useSettingsStore.getState().setLocalAutoBackupEnabled(true);
  useSettingsStore.getState().setLastLocalBackupAt(null);
  useLikesStore.getState().clearLikes();

  let releaseFirstExport;
  let exportCalls = 0;
  let shouldFailNext = false;
  const capturedPayloads = [];

  restoreMock.exportLocalBackup = async (clientJson) => {
    exportCalls += 1;
    const callIdx = exportCalls;
    const parsed = JSON.parse(clientJson);
    capturedPayloads.push(parsed);

    if (callIdx === 1) {
      await new Promise((resolve) => {
        releaseFirstExport = resolve;
      });
    }
    if (shouldFailNext) {
      throw new Error('Simulated interrupted write');
    }
    const ts = 1700000000000 + callIdx * 1000;
    return {
      success: true,
      exportedAt: new Date(ts).toISOString(),
      timestamp: ts,
      songCount: Object.keys(parsed.likedTrackIds || {}).length,
      playlistCount: Object.keys(usePlaylistStore.getState().playlists || {}).length,
      historyCount: 0,
      fileSize: clientJson.length,
      checksumValid: true,
    };
  };

  await LocalBackupService.initialize();

  // A fresh installation can go to the background while choosing an older backup.
  // Its default state must never replace that backup.
  useTasteProfileStore.setState({ onboardingCompleted: false });
  for (const listener of appStateListeners) {
    listener('background');
  }
  await LocalBackupService.triggerAutoBackup(true);
  assert.equal(exportCalls, 0);
  useTasteProfileStore.setState({ onboardingCompleted: true });

  // Rapid edits before debounce expires -> must coalesce into 1 initial export
  useLikesStore.getState().likeTrack({
    id: 'track_a',
    title: 'Track A',
    artist: 'Artist A',
    art: '',
    url: '',
    duration: 120000,
    accessToken: 'secret-should-be-stripped',
  });
  useLikesStore.getState().likeTrack({
    id: 'track_b',
    title: 'Track B',
    artist: 'Artist B',
    art: '',
    url: '',
    duration: 130000,
  });

  await new Promise((r) => setTimeout(r, 60));
  assert.equal(exportCalls, 1);
  assert.deepEqual(Object.keys(capturedPayloads[0].likedTrackIds).sort(), ['track_a', 'track_b']);
  // Sensitive token key must never appear anywhere in serialized clientPayload
  assert.equal(JSON.stringify(capturedPayloads[0]).includes('secret-should-be-stripped'), false);

  // While Export #1 is still running, mutate again AND emit background transition!
  useLikesStore.getState().likeTrack({
    id: 'track_c',
    title: 'Track C',
    artist: 'Artist C',
    art: '',
    url: '',
    duration: 140000,
  });
  for (const listener of appStateListeners) {
    listener('background');
  }
  // Export #2 must NOT overlap Export #1
  assert.equal(exportCalls, 1);
  assert.equal(LocalBackupService.getStatus().hasPendingExport, true);

  // Release Export #1 -> follow-up Export #2 runs immediately capturing track_c!
  releaseFirstExport();
  await new Promise((r) => setTimeout(r, 40));
  assert.equal(exportCalls, 2);
  assert.deepEqual(Object.keys(capturedPayloads[1].likedTrackIds).sort(), [
    'track_a',
    'track_b',
    'track_c',
  ]);
  const lastValidTs = LocalBackupService.getStatus().lastSuccessfulBackupAt;
  assert.equal(lastValidTs, 1700000002000);

  // Interrupted/failing write must preserve lastSuccessfulBackupAt
  shouldFailNext = true;
  await LocalBackupService.triggerAutoBackup(true);
  assert.equal(exportCalls, 3);
  assert.equal(LocalBackupService.getStatus().lastSuccessfulBackupAt, 1700000002000);
  assert.match(LocalBackupService.getStatus().lastError || '', /Simulated interrupted write/);

  // Disabled auto-backup suppresses both store mutations and backgrounding
  shouldFailNext = false;
  useSettingsStore.getState().setLocalAutoBackupEnabled(false);
  await new Promise((r) => setTimeout(r, 50));
  useLikesStore.getState().likeTrack({
    id: 'track_d',
    title: 'Track D',
    artist: 'Artist D',
    art: '',
    url: '',
    duration: 150000,
  });
  for (const listener of appStateListeners) {
    listener('background');
  }
  await new Promise((r) => setTimeout(r, 60));
  assert.equal(exportCalls, 3);

  LocalBackupService.resetForTesting();
});

test('YouTubeApiService.fetchLikedCollection falls back to videos?myRating=like when likes playlist is unavailable or empty', async () => {
  const originalFetch = globalThis.fetch;
  googleSigninMock.GoogleSignin.getTokens = async () => ({ accessToken: 'mock-yt-fallback-token' });

  const requestedUrls = [];
  globalThis.fetch = async (url) => {
    const urlStr = String(url);
    requestedUrls.push(urlStr);

    if (urlStr.includes('/channels?')) {
      return new Response(
        JSON.stringify({
          error: {
            code: 404,
            errors: [{ reason: 'channelNotFound' }],
          },
        }),
        { status: 404 }
      );
    }

    if (urlStr.includes('/videos?') && urlStr.includes('myRating=like')) {
      return new Response(
        JSON.stringify({
          items: [
            {
              id: 'yt_liked_fallback_1',
              snippet: {
                title: 'Midnight Drift',
                categoryId: '10',
                channelTitle: 'Aura Artist - Topic',
                thumbnails: { high: { url: 'https://img.example/fallback-1.jpg' } },
              },
              contentDetails: { duration: 'PT3M12S' },
            },
            {
              id: 'yt_liked_fallback_2',
              snippet: {
                title: 'Velvet Horizon (Official Audio)',
                categoryId: '10',
                channelTitle: 'VEVO Artist',
                thumbnails: { medium: { url: 'https://img.example/fallback-2.jpg' } },
              },
              contentDetails: { duration: 'PT4M05S' },
            },
            {
              id: 'yt_liked_fallback_regular_video',
              snippet: { title: 'Weekend Vlog', categoryId: '22' },
            },
            {
              id: 'yt_liked_fallback_uncategorized',
              snippet: { title: 'Unclassified video' },
            },
          ],
          pageInfo: { totalResults: 4 },
        }),
        { status: 200 }
      );
    }

    throw new Error(`Unexpected URL in fallback test: ${urlStr}`);
  };

  try {
    const result = await YouTubeApiService.fetchLikedCollection();
    const collection = result.playlist;
    assert.ok(collection);
    assert.equal(collection.externalId, '__yt_my_rating_likes__');
    assert.equal(collection.title, 'Liked Music');
    assert.equal(collection.tracks.length, 2);
    assert.equal(collection.trackCount, 2);
    assert.equal(collection.tracks[0].externalId, 'yt_liked_fallback_1');
    assert.equal(collection.tracks[0].artist, 'Aura Artist');
    assert.equal(collection.tracks[1].durationMs, 245000);
    assert.equal(
      requestedUrls.some((u) => u.includes('/videos?') && u.includes('myRating=like')),
      true
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

// Serves `likes` as the account's paged likes playlist. `fail(url)` may return a status to fail with.
function serveLikes(likes, fail = () => 0) {
  const json = (body, status = 200) => new Response(JSON.stringify(body), { status });
  return async (url) => {
    const { pathname, searchParams } = new URL(String(url));
    const status = fail(String(url));
    if (status) return json({}, status);
    if (pathname.endsWith('/channels')) {
      return json({ items: [{ contentDetails: { relatedPlaylists: { likes: 'LL_BIG' } } }] });
    }
    if (pathname.endsWith('/playlistItems')) {
      const start = Number(searchParams.get('pageToken') || 0);
      return json({
        items: likes.slice(start, start + 50).map((like) => ({
          snippet: { title: like.title, videoOwnerChannelTitle: like.channel, resourceId: { videoId: like.id } },
        })),
        nextPageToken: start + 50 < likes.length ? String(start + 50) : undefined,
      });
    }
    const ids = searchParams.get('id').split(',');
    return json({
      items: likes.filter((like) => ids.includes(like.id)).map((like) => ({
        id: like.id,
        snippet: { categoryId: like.category || '10' },
        contentDetails: { duration: like.duration || 'PT3M' },
        status: { privacyStatus: 'public' },
      })),
    });
  };
}
const manyLikes = (count) => Array.from({ length: count }, (_, i) => ({
  id: `like_${String(i).padStart(5, '0')}`, title: `Song ${i}`, channel: `Artist ${i} - Topic`,
}));

test('YouTube likes load every page and keep songs filed outside the Music category', async () => {
  const originalFetch = globalThis.fetch;
  googleSigninMock.GoogleSignin.getTokens = async () => ({ accessToken: 'likes-token' });
  try {
    globalThis.fetch = serveLikes(manyLikes(1234));
    const big = (await YouTubeApiService.fetchLikedCollection()).playlist;
    assert.equal(big.trackCount, 1234);
    assert.equal(big.tracks.at(-1).title, 'Song 1233');
    assert.equal(big.otherVideoCount, 0);

    const other = (id, title, channel, duration) => ({ id: `mixed_${id}`, title, channel, category: '24', duration });
    globalThis.fetch = serveLikes([
      other('a', 'Blue Sky', 'Some Artist - Topic'),
      other('b', 'Blue Sky (Official Music Video)', 'Film House'),
      other('c', 'Blue Sky | Lyrical | New Film', 'Film House'),
      other('d', 'Blue Sky', 'Sunrise Music'),
      other('e', 'Blue Sky ft. Someone', 'Film House'),
      other('f', 'Weekend Vlog', 'Someone'),
      other('g', 'Blue Sky Official Trailer', 'Film House'),
      other('h', 'Music Podcast 12', 'Sunrise Music'),
      other('i', 'Lyrics marathon', 'Someone', 'PT2H'),
      other('j', 'Cooking rice', 'Someone'),
    ]);
    const mixed = (await YouTubeApiService.fetchLikedCollection()).playlist;
    assert.deepEqual(mixed.tracks.map((track) => track.externalId.slice(-1)), ['a', 'b', 'c', 'd', 'e']);
    assert.equal(mixed.otherVideoCount, 5);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('A brief YouTube failure is retried, and a lasting one never returns a shortened list', async () => {
  const originalFetch = globalThis.fetch;
  googleSigninMock.GoogleSignin.getTokens = async () => ({ accessToken: 'likes-token' });
  try {
    let failures = 0;
    globalThis.fetch = serveLikes(manyLikes(120), (url) => url.includes('pageToken=50') && failures++ === 0 ? 503 : 0);
    assert.equal((await YouTubeApiService.fetchLikedCollection()).playlist.trackCount, 120);

    for (const broken of ['pageToken=50', 'id=like_00050']) {
      globalThis.fetch = serveLikes(manyLikes(120), (url) => url.includes(broken) || url.includes('myRating') ? 403 : 0);
      const result = await YouTubeApiService.fetchLikedCollection();
      assert.equal(result.playlist, null);
      assert.ok(result.error);
    }
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('Thousands of likes are saved in a small row and restored in full', () => {
  const { partialize, merge } = useConnectedLibrariesStore.persist.getOptions();
  const current = useConnectedLibrariesStore.getState();
  const tracks = Array.from({ length: 3000 }, (_, i) => ({
    externalId: `like_${String(i).padStart(6, '0')}`,
    title: `A fairly ordinary song title number ${i}`,
    artist: 'A Typical Artist',
    artworkUrl: 'https://i.ytimg.com/vi/abcdefghijk/maxresdefault.jpg',
    providerId: 'ytmusic',
    durationMs: 180000 + i,
    externalUrl: `https://www.youtube.com/watch?v=like_${String(i).padStart(6, '0')}`,
    likedAt: '2026-12-05T10:00:00Z',
    categoryId: '10',
    isAvailable: true,
  }));
  const resolvedTracks = tracks.map((track) => ({
    id: track.externalId, title: track.title, artist: track.artist, art: track.artworkUrl, url: '',
    duration: track.durationMs, album: undefined, source: 'ytmusic_imported',
  }));
  const key = 'ytmusic:LL_BIG';
  const playlist = { providerId: 'ytmusic', externalTracks: tracks.slice(0, 2), resolvedTracks: resolvedTracks.slice(0, 2) };
  const state = {
    ...current,
    devScenario: 'REAL',
    services: {
      ...current.services,
      ytmusic: { ...current.services.ytmusic, likedCollection: { externalId: 'LL_BIG', trackCount: 3000, tracks } },
    },
    playlistCache: { [key]: { providerId: 'ytmusic', externalTracks: tracks, resolvedTracks }, 'ytmusic:PL': playlist },
  };

  const saved = JSON.stringify(partialize(state));
  assert.ok(saved.length < 1_000_000, `saved ${saved.length} bytes`);
  const restored = merge(JSON.parse(saved), current);
  assert.deepEqual(restored.services.ytmusic.likedCollection.tracks, tracks);
  assert.deepEqual(restored.playlistCache[key].externalTracks, tracks);
  assert.deepEqual(restored.playlistCache[key].resolvedTracks, resolvedTracks);
  assert.equal(restored.playlistCache['ytmusic:PL'].resolvedTracks.length, 2);

  // Data saved by earlier versions still holds the full lists and passes through unchanged
  const old = { services: state.services, playlistCache: state.playlistCache };
  assert.equal(merge(old, current).playlistCache[key].resolvedTracks.length, 3000);
  assert.equal(merge(undefined, current), current);
});

test('YouTube playlist requests invalidate a stale token and retry with a fresh token', async () => {
  const originalFetch = globalThis.fetch;
  const { getTokens, clearCachedAccessToken } = googleSigninMock.GoogleSignin;
  let token = 'expired-token';
  const requests = [];
  const cleared = [];
  googleSigninMock.GoogleSignin.getTokens = async () => ({ accessToken: token });
  googleSigninMock.GoogleSignin.clearCachedAccessToken = async (stale) => {
    cleared.push(stale);
    token = 'fresh-token';
  };
  globalThis.fetch = async (url, options) => {
    assert.match(String(url), /\/playlists\?/);
    const auth = options.headers.Authorization;
    requests.push(auth);
    if (auth === 'Bearer expired-token') return new Response('{}', { status: 401 });
    return new Response(JSON.stringify({
      items: [{ id: 'PL_verified', snippet: { title: 'Test playlist' }, contentDetails: { itemCount: 2 } }],
    }), { status: 200 });
  };
  try {
    const result = await YouTubeApiService.fetchUserPlaylists();
    assert.deepEqual(cleared, ['expired-token']);
    assert.deepEqual(requests, ['Bearer expired-token', 'Bearer fresh-token']);
    assert.equal(result.playlists[0].externalId, 'PL_verified');
  } finally {
    globalThis.fetch = originalFetch;
    googleSigninMock.GoogleSignin.getTokens = getTokens;
    googleSigninMock.GoogleSignin.clearCachedAccessToken = clearCachedAccessToken;
  }
});

test('Restoring likes keeps the ones made since the backup', () => {
  const likes = useLikesStore.getState();
  likes.clearLikes();
  likes.likeTrack({ id: 'new', title: 'New', artist: 'A', art: '', url: '', album: 'Album', albumId: 'MPREb_1' });
  likes.restoreLikes({ old: true, gone: false }, { old: 5 }, { old: { id: 'old', title: 'Old', artist: 'B' } });
  const state = useLikesStore.getState();
  assert.deepEqual(state.getLikedIds(), ['new', 'old']);
  assert.equal(state.latestLikedTrackId, 'new');
  assert.equal(state.trackMetadata.new.albumId, 'MPREb_1');
  assert.equal(state.trackMetadata.old.title, 'Old');
});
