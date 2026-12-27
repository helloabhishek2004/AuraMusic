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
const { buildTaste } = await from('recommendations/services/taste-model');
const { buildStyleMix, buildDiscovery, buildArtistMix, groupSeeds, mergeRadios, pickSeeds } = await from('recommendations/services/taste-mixes');
const { buildTasteMixSet, localWeek } = await from('recommendations/services/taste-engine.service');
const { fetchSongRadio, peekSongRadio } = await from('recommendations/services/live-songs.service');
const { songKey, primaryArtist } = await from('recommendations/utils/song-identity');

const DAY = 24 * 60 * 60 * 1000;
const NOW = new Date(2026, 5, 10, 12).getTime();
const id = (name) => name.padEnd(11, '_').slice(0, 11);
const song = (style, n, artist = `${style} artist ${n % 8}`) =>
  ({ id: id(`${style}${n}`), title: `${style} song ${n}`, artist, art: `https://img/${style}${n}=w300`, duration: 200 });
const play = (track, daysAgo, extra = {}) =>
  ({ ...track, playedAt: NOW - daysAgo * DAY, completionRatio: 1, skipped: false, ...extra });
const radioOf = (style, from = 0) => Array.from({ length: 40 }, (_, i) => song(style, from + i));
const history = [
  ...[0, 1, 2, 3].flatMap((n) => [play(song('rock', n), n + 4), play(song('rock', n), n + 6)]),
  ...[0, 1, 2].flatMap((n) => [play(song('jazz', n), n + 5)]),
];
const taste = buildTaste({ history, liked: [], saved: [], now: NOW });
const seeds = pickSeeds(taste, 10, 1);
const radios = new Map(seeds.map((seed) => [seed.track.id, radioOf(seed.track.title.split(' ')[0])]));

test('Taste follows what is played now, and quick skips count against a song', () => {
  const late = buildTaste({
    history: [play(song('new', 1), 1), play(song('old', 1), 200), play(song('bad', 1), 1, { skipped: true, completionRatio: 0.05 }), play(song('bad', 1), 2, { skipped: true, completionRatio: 0.1 })],
    liked: [], saved: [], now: NOW,
  });
  const score = (style) => late.songs.get(songKey(song(style, 1))).score;
  assert.ok(score('new') > score('old') && score('old') > 0);
  assert.ok(score('bad') < 0 && late.dislikedSongs.has(songKey(song('bad', 1))));
});

test('A liked song is never treated as disliked', () => {
  const skipped = [1, 2, 3, 4].map((day) => play(song('rock', 1), day, { skipped: true, completionRatio: 0.05 }));
  const liked = buildTaste({ history: skipped, liked: [song('rock', 1)], saved: [], now: NOW });
  assert.equal(liked.dislikedSongs.size + liked.dislikedArtists.size, 0);
});

test('Different styles become different mixes', () => {
  const groups = groupSeeds(seeds, radios, 5);
  assert.equal(groups.length, 2);
  for (const group of groups) assert.equal(new Set(group.seeds.map((seed) => seed.track.title.split(' ')[0])).size, 1);

  const taken = new Set();
  const [rock, jazz] = groups.map((group) => buildStyleMix(group, radios, taste, 1, 30, taken));
  assert.ok(rock.tracks.every((track) => track.title.startsWith('rock')));
  assert.ok(jazz.tracks.every((track) => track.title.startsWith('jazz')));
  assert.ok(rock.tracks.some((track) => taste.songs.has(songKey(track))) && rock.tracks.some((track) => !taste.songs.has(songKey(track))));
});

test('A mix has no repeats, no crowding, and no artist back to back', () => {
  const { tracks } = buildStyleMix({ seeds, weight: 1 }, radios, taste, 1, 30);
  assert.equal(new Set(tracks.map(songKey)).size, tracks.length);
  const counts = {};
  tracks.forEach((track, index) => {
    const artist = primaryArtist(track.artist);
    counts[artist] = (counts[artist] || 0) + 1;
    if (index && index < 20) assert.notEqual(artist, primaryArtist(tracks[index - 1].artist));
  });
  assert.ok(Math.max(...Object.values(counts)) <= 4);
});

test('Discover Weekly holds only songs the listener has never played', () => {
  const { tracks } = buildDiscovery(seeds, radios, taste, 1);
  assert.ok(tracks.length >= 12);
  assert.ok(tracks.every((track) => !taste.songs.has(songKey(track))));
});

test('Skipped artists stay out of every mix', () => {
  const hated = song('rock', 5).artist;
  const skips = [1, 2, 3, 4].map((day) => play({ ...song('x', day), artist: hated }, day, { skipped: true, completionRatio: 0.05 }));
  const picky = buildTaste({ history: [...history, ...skips], liked: [], saved: [], now: NOW });
  const tracks = [...buildStyleMix({ seeds, weight: 1 }, radios, picky, 1).tracks, ...buildDiscovery(seeds, radios, picky, 1).tracks];
  assert.ok(tracks.length && tracks.every((track) => track.artist !== hated));
});

test('Songs for fans of an artist can leave that artist out', () => {
  const artist = seeds[0].track.artist;
  assert.ok(buildArtistMix(artist, seeds, radios, taste, 1).tracks.some((track) => track.artist === artist));
  assert.ok(buildArtistMix(artist, seeds, radios, taste, 1, { includeArtist: false }).tracks.every((track) => track.artist !== artist));
});

test('The current song leads what plays next, and earlier songs only nudge it', () => {
  const merged = mergeRadios([[song('a', 1), song('a', 2)], [song('b', 1), song('a', 2)]], [1, 0.35]);
  assert.deepEqual(merged.map((track) => track.title), ['a song 2', 'a song 1', 'b song 1']);
});

test('Radios are reused for a day and never fetched offline', async () => {
  let calls = 0;
  const load = async () => { calls += 1; return radioOf('soul'); };
  assert.equal((await peekSongRadio(id('soul'))).length, 0);
  await fetchSongRadio(id('soul'), { load });
  await fetchSongRadio(id('soul'), { load });
  assert.equal(calls, 1);
  assert.equal((await peekSongRadio(id('soul'))).length, 40);
});

test('Mixes work offline from saved radios, and Discover Weekly lasts the week', async () => {
  const input = { taste: { history, liked: [], saved: [] }, chosenArtists: [], online: false, now: NOW };
  for (const style of ['rock', 'jazz']) for (const n of [0, 1, 2, 3]) await fetchSongRadio(song(style, n).id, { load: async () => radioOf(style) });
  const set = await buildTasteMixSet(input);
  assert.equal(set.dailyMixes.length, 2);
  assert.ok(set.hero.tracks.length >= 12 && set.hero.built);
  assert.equal(set.discoverWeekly.week, localWeek(NOW));
  const later = (days) => buildTasteMixSet({ ...input, previousDiscovery: set.discoverWeekly, now: NOW + days * DAY });
  assert.equal((await later(1)).discoverWeekly, set.discoverWeekly);
  assert.notEqual((await later(7)).discoverWeekly, set.discoverWeekly);
});

test('With nothing to go on, there are no mixes', async () => {
  assert.equal(await buildTasteMixSet({ taste: { history: [], liked: [], saved: [] }, chosenArtists: ['Someone'], online: false, now: NOW }), null);
});

test('Autoplay marks the songs it picks', async () => {
  const { rankContinuation } = await from('player/services/autoplay-ranking');
  const picked = rankContinuation({
    anchor: song('rock', 0), radio: radioOf('rock', 1), local: [], queue: [], artistScores: new Map(), relatedArtists: new Set(),
    likedIds: new Set(), downloadedIds: new Set(), dislikedIds: new Set(), dislikedArtists: new Set(), recentlyPlayed: [],
  });
  assert.ok(picked.length > 5 && picked.every((track) => track.autoplay));
});

test('Smart shuffle keeps every song, even many by one artist', async () => {
  const analytics = await from('analytics/store/analytics.store');
  analytics.useAnalyticsStore.setState({ history: [], artistAffinities: {}, trackAffinities: {} });
  const { generateSmartShuffleQueue } = await from('player/services/smart-shuffle');
  const list = [...Array.from({ length: 30 }, (_, n) => song('one', n, 'Same Artist')), ...radioOf('mix').slice(0, 20)];
  const shuffled = generateSmartShuffleQueue(list, list[7]);
  assert.equal(shuffled[0], list[7]);
  assert.deepEqual(shuffled.map((track) => track.id).sort(), list.map((track) => track.id).sort());
});
