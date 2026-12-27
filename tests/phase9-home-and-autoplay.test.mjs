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

const from = (path) => import(new URL(`../src/features/${path}.ts`, import.meta.url));
const { songKey, coverKey } = await from('recommendations/utils/song-identity');
const { composeHomeFeed, listeningSignal, rotateShelf } = await from('recommendations/services/home-feed');
const { fetchLiveSongs } = await from('recommendations/services/live-songs.service');
const { rankContinuation } = await from('player/services/autoplay-ranking');
const { artistsFromSongs, discoverArtists } = await from('taste-profile/services/dynamic-artist-discovery.service');

const song = (id, artist = `Artist ${id}`, extra = {}) =>
  ({ id: `${id}`, title: `Song ${id}`, artist, art: `https://img/${id}=w300`, ...extra });
const songs = (start, count, artist) => Array.from({ length: count }, (_, i) => song(start + i, artist));

test('Uploads of one song share a key, and different songs never do', () => {
  const key = songKey({ title: 'Kesariya', artist: 'Arijit Singh' });
  assert.equal(songKey({ title: 'Kesariya (Official Video)', artist: 'Arijit Singh, Pritam' }), key);
  assert.equal(songKey({ title: 'Arijit Singh - Kesariya | Brahmastra', artist: 'Arijit Singh' }), key);
  assert.notEqual(songKey({ title: 'Singer - One', artist: 'Label' }), songKey({ title: 'Singer - Two', artist: 'Label' }));
  assert.notEqual(songKey({ title: 'Suite (Part 1)', artist: 'A' }), songKey({ title: 'Suite (Part 2)', artist: 'A' }));
  assert.notEqual(songKey({ title: 'തുമ്പി', artist: 'A' }), songKey({ title: 'മഴ', artist: 'A' }));
  assert.equal(coverKey('https://img/a=w60-h60'), coverKey('https://img/a=w544-h544-l90'));
});

test('Home starts small and gains shelves as listening grows', () => {
  const sections = [
    { id: 'welcome', type: 'welcome' },
    { id: 'new_releases', type: 'mix_shelf', holds: 'mixes', data: [{ id: 'n', image: 'n' }] },
    { id: 'mood_mixes', type: 'mix_shelf', holds: 'mixes', data: [{ id: 'm', image: 'm' }] },
    { id: 'hidden_gems', type: 'hidden_gems', holds: 'songs', data: [song(1)] },
  ];
  const ids = (signal) => composeHomeFeed(sections, signal).map((section) => section.id);
  assert.deepEqual(ids(0), ['welcome', 'new_releases']);
  assert.deepEqual(ids(20), ['welcome', 'new_releases', 'mood_mixes']);
  assert.equal(ids(100).length, 4);
  assert.equal(listeningSignal(3, 1000), 18);
});

test('Home shows each song, mix and cover once', () => {
  const shared = songs(1, 10);
  const feed = composeHomeFeed([
    { id: 'hero', type: 'hero', heroType: 'mix', data: { id: 'a', image: 'https://img/1=w300', tracks: shared } },
    { id: 'x', type: 'mix_shelf', holds: 'mixes', data: [
      { id: 'a', image: 'other' },
      { id: 'copy', image: 'copy', tracks: shared },
      { id: 'b', image: 'https://img/1=w60', tracks: [song(1), ...songs(20, 9)] },
      { id: 'c1', image: 'c1', seedArtists: ['Same'] },
      { id: 'c2', image: 'c2', seedArtists: ['same'] },
      { id: 'c3', image: 'c3', seedArtists: ['Same'] },
    ] },
    { id: 'y', type: 'songs', holds: 'songs', data: [song(5), song(6)] },
    { id: 'z', type: 'songs', holds: 'songs', data: [{ ...song(5), id: 'video', title: 'Song 5 (Official Video)' }] },
  ], 999);
  assert.deepEqual(feed.map((section) => section.id), ['hero', 'x', 'y']);
  assert.deepEqual(feed[1].data.map((mix) => mix.id), ['b', 'c1', 'c2']);
  assert.equal(feed[1].data[0].image, 'https://img/20=w300');
  assert.deepEqual(rotateShelf([1, 2, 3, 4], 2, 3), [4, 1]);
});

test('Live songs are fetched three at a time, reused, and kept when a refresh fails', async () => {
  let active = 0;
  let most = 0;
  let calls = 0;
  const search = async (query) => {
    calls += 1;
    most = Math.max(most, ++active);
    await new Promise((resolve) => setTimeout(resolve, 5));
    active -= 1;
    return [{ id: query, title: query, artist: 'A', duration: '3:05' }];
  };
  const queries = Array.from({ length: 8 }, (_, i) => `query ${i}`);
  await Promise.all([...queries, ...queries].map((query) => fetchLiveSongs(query, { search })));
  assert.equal(calls, 8);
  assert.equal(most, 3);
  assert.equal((await fetchLiveSongs('query 1', { search }))[0].duration, 185);
  assert.equal(calls, 8);

  const now = Date.now;
  Date.now = () => now() + 7 * 60 * 60 * 1000;
  const failing = async () => { throw new Error('offline'); };
  assert.equal((await fetchLiveSongs('query 1', { search: failing }))[0].id, 'query 1');
  Date.now = now;
});

const continuation = (overrides) => rankContinuation({
  anchor: song('now', 'Anchor'), radio: [], local: [], queue: [], artistScores: new Map(),
  relatedArtists: new Set(), likedIds: new Set(), downloadedIds: new Set(),
  dislikedIds: new Set(), dislikedArtists: new Set(), recentlyPlayed: [], ...overrides,
});

test('What plays next follows the song, not just old favourites', () => {
  const radio = songs(1, 12);
  const liked = song('liked', 'Unrelated');
  const next = continuation({ radio, local: [liked], likedIds: new Set(['liked']), artistScores: new Map([['unrelated', 99]]) });
  assert.equal(next.length, 12);
  assert.ok(!next.some((track) => track.id === 'liked'));
  assert.deepEqual(continuation({ local: [liked] }).map((track) => track.id), ['liked']);
});

test('What plays next leaves out repeats and songs the listener skips', () => {
  const radio = [
    { ...song('now', 'Anchor'), id: 'live', title: 'Song now (Live)' },
    song('queued'), song('skipped'), song('hated', 'Hated'), song('recent'), ...songs(1, 8),
  ];
  const next = continuation({
    radio, queue: [{ ...song('queued'), id: 'other-upload' }],
    dislikedIds: new Set(['skipped']), dislikedArtists: new Set(['hated']),
    recentlyPlayed: [songKey(song('recent'))],
  });
  assert.deepEqual(next.map((track) => track.id).slice(0, 8), ['1', '2', '3', '4', '5', '6', '7', '8']);
  assert.equal(next.at(-1).id, 'recent');

  const oneArtist = continuation({ radio: [...songs(1, 6, 'Busy'), ...songs(20, 3)] });
  assert.equal(oneArtist.filter((track) => track.artist === 'Busy').length, 3);
  assert.ok(!oneArtist.some((track, i) => i < 4 && track.artist === oneArtist[i + 1]?.artist));
});

test('Suggested artists come from popular songs, with the built-in list only as a fallback', async () => {
  const hindi = [{ artist: 'T-Series' }, { artist: 'Arijit Singh & Pritam' }, { artist: 'Arijit Singh' }];
  assert.deepEqual(artistsFromSongs([hindi, [{ artist: 'Adele' }]], 3), ['Arijit Singh', 'Adele', 'Pritam']);

  const updates = [];
  const live = await discoverArtists(['hindi'], [], (list) => updates.push(list), {
    songs: async () => [...hindi, { artist: 'New Singer' }],
    lookup: async (name) => ({ id: `id-${name}`, title: name === 'Pritam' ? 'Someone Else' : name, art: `live-${name}` }),
  });
  const find = (name) => live.artists.find((artist) => artist.name === name);
  assert.equal(live.live, true);
  assert.equal(live.artists[0].name, 'Arijit Singh');
  assert.equal(find('New Singer').artworkUrl, 'live-New Singer');
  assert.notEqual(find('Pritam').artworkUrl, 'live-Pritam');
  assert.equal(updates[0][0].artworkUrl, undefined);

  const offline = await discoverArtists(['tamil'], [], undefined, { songs: async () => [], lookup: async () => null });
  assert.equal(offline.live, false);
  assert.ok(offline.artists.length >= 15);
});
