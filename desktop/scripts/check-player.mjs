// After npm run build, run with Node, Playwright and Chrome. All data stays in this fixture.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import path from 'node:path';

const { chromium } = createRequire(import.meta.url)('playwright');
const dist = path.resolve(import.meta.dirname, '../dist');

function fixture() {
  const callbacks = [];
  const events = {};
  const track = { id: 'local', title: 'Test track', artist: 'Test artist', artwork: null, source: 'local', duration: 200 };
  let state = { playing: true, queue: 1, position: 86, track, duration: 200, volume: 60, repeat: 'off', error: null, sleep: { when: 'off' } };
  const settings = {
    welcomed: true, language: 'en', languages: [], genres: [], artists: [], name: '', bands: Array(10).fill(0),
    streamQuality: 'high', meteredQuality: 'low', downloadQuality: 'high', cacheLimit: 512,
    lyricsScript: 'original', device: '', autoplay: true, lrclib: true, kugou: true, lyricsOvh: true,
  };
  const data = {
    settings, update_status: { stage: 'idle' }, for_you: { shelves: [], signal: 0 },
    storage: { cache: 0, downloads: 0 }, starts_at_login: false, backups: { last: null },
    'plugin:app|version': '1.0.0', search_library: [{ ...track, id: 'library' }],
    song_about: { genres: [], file: [], more: [] }, file_facts: { facts: [], sound: [] },
    home: Array.from({ length: 8 }, (_, i) => ({
      title: 'Row ' + i, songs: [], collections: Array.from({ length: 12 }, (_, j) => ({
        id: i + '_' + j, title: 'Album ' + j, detail: 'Test artist', artwork: null,
      })),
    })),
    queue: { index: 0, tracks: Array.from({ length: 84 }, (_, i) => ({ ...track, id: String(i) })) },
  };
  window.requests = [];
  window.change = (id, source = 'local') => {
    state = { ...state, track: { ...track, id, source }, queue: state.queue + 1 };
    events.player(state);
  };
  let opened = false;
  window.openFile = () => { opened = true; events.opened(); };
  window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener() {} };
  window.__TAURI_INTERNALS__ = {
    metadata: { currentWindow: { label: 'main' }, currentWebview: { label: 'main' } },
    transformCallback: fn => callbacks.push(fn) - 1,
    convertFileSrc: () => '',
    async invoke(command, params) {
      switch (command) {
        case 'plugin:event|listen':
          events[params.event] = payload => callbacks[params.handler]({ payload });
          return params.handler;
        case 'player_state': return state;
        case 'play': return window.change(params.ids[params.start]);
        case 'take_opened': {
          const pending = opened;
          opened = false;
          return pending;
        }
        case 'song_lyrics': {
          const { id, preload } = params;
          window.requests.push([id, preload]);
          if (id === 'slow') await new Promise(resolve => { window.finishOld = resolve; });
          if (id === 'metered' && preload) return null;
          if (id === 'retry' && window.requests.filter(([song]) => song === id).length === 1) throw Error('Offline');
          return { source: null, lines: Array.from({ length: 50 }, (_, i) => ({ at: i * 3, text: id + ' line ' + i })) };
        }
        default: return data[command] ?? [];
      }
    },
  };
}

const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 1260, height: 765 } });
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.hostname !== 'test.local') return route.abort();
    return route.fulfill({ path: path.join(dist, url.pathname.slice(1) || 'index.html') });
  });
  await page.addInitScript(fixture);
  await page.goto('http://test.local/');
  const button = label => page.locator('.now-screen button[aria-label="' + label + '"]');
  const closed = async () => {
    for (const name of ['Lyrics', 'Up Next']) assert.equal(await button(name).getAttribute('aria-pressed'), 'false');
  };
  const line = id => page.locator('.lyrics [aria-current=true]').filter({ hasText: id + ' line 28' }).waitFor();
  const card = page.locator('.strip .card').first();
  await card.hover();
  await page.mouse.wheel(0, 290);
  await page.waitForFunction(() => document.querySelector('#page').scrollTop >= 289);
  await page.mouse.wheel(0, -290);
  await page.waitForFunction(() => document.querySelector('#page').scrollTop === 0);
  await card.hover();
  await page.mouse.wheel(242, 0);
  await page.waitForFunction(() => document.querySelector('.strip').scrollLeft > 200);
  assert.equal(await page.locator('#page').evaluate(el => el.scrollTop), 0);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const row = page.locator('.strip').first();
  const box = await row.boundingBox();
  const left = await row.evaluate(el => el.scrollLeft);
  await page.mouse.move(box.x + 390, box.y + 65);
  await page.mouse.down();
  await page.mouse.move(box.x + 290, box.y + 65, { steps: 5 });
  await page.mouse.up();
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  assert.equal(await row.evaluate(el => el.scrollLeft), left + 100);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  console.log('Home vertical wheel, horizontal shelf scrolling and reduced-motion drag passed');

  assert.deepEqual(await page.evaluate(() => requests), [['local', true]]);
  await page.locator('.player .now').click();
  await closed();
  await button('Lyrics').click();
  await line('local');
  assert.ok(await page.locator('.lyrics').evaluate(el => el.scrollTop > 0));
  await button('Lyrics').click();
  await page.locator('.lyrics').waitFor({ state: 'detached' });
  await button('Lyrics').click();
  await line('local');
  assert.deepEqual(await page.evaluate(() => requests), [['local', true]]);

  await page.evaluate(() => change('slow'));
  await page.waitForFunction(() => !!window.finishOld);
  await page.evaluate(() => change('quick'));
  await line('quick');
  await page.evaluate(() => finishOld());
  await line('quick');
  await button('Up Next').click();
  await page.locator('.panel').getByRole('button', { name: 'More', exact: true }).click();
  await page.waitForFunction(() => document.querySelectorAll('.up-next li').length === 83);
  await page.evaluate(() => openFile());
  await page.waitForFunction(() => !document.querySelector('.panel'));
  await closed();
  console.log('Local defaults, synced lyrics, late responses, long queue and Explorer reopen passed');

  await page.evaluate(() => change('metered'));
  await page.waitForFunction(() => requests.some(([id]) => id === 'metered'));
  await button('Lyrics').click();
  await line('metered');
  assert.deepEqual(await page.evaluate(() => requests.slice(-2)), [['metered', true], ['metered', false]]);
  await page.evaluate(() => change('retry'));
  await page.getByText('Lyrics could not be loaded.').waitFor();
  await button('Lyrics').click();
  await page.locator('.panel').waitFor({ state: 'detached' });
  await button('Lyrics').click();
  await line('retry');

  await button('Close Now Playing').click();
  await page.locator('.now-screen').waitFor({ state: 'detached' });
  await page.evaluate(() => change('online', 'free'));
  await page.locator('.player .now').click();
  await line('online');
  assert.equal(await button('Up Next').getAttribute('aria-pressed'), 'true');
  await button('Close Now Playing').click();
  await page.locator('.now-screen').waitFor({ state: 'detached' });
  await page.setViewportSize({ width: 920, height: 720 });
  await page.keyboard.press('Control+5');
  await page.locator('.song .row').first().click();
  await closed();
  await button('Lyrics').click();
  await line('library');
  assert.deepEqual(errors, []);
  console.log('Metered fallback, retry, online defaults and Local Files passed');
} finally {
  await browser.close();
}
