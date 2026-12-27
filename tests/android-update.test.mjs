import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import handler from '../api/android-update.mjs';

const config = JSON.parse(readFileSync(new URL('../app.json', import.meta.url))).expo;
const gradle = readFileSync(new URL('../android/app/build.gradle', import.meta.url), 'utf8');
const strings = readFileSync(new URL('../android/app/src/main/res/values/strings.xml', import.meta.url), 'utf8');

test('Android and Expo agree on the version and signed update runtime', () => {
  assert.equal(config.version, JSON.parse(readFileSync(new URL('../package.json', import.meta.url))).version);
  assert.equal(config.runtimeVersion, 'auramusic-android-' + config.android.versionCode);
  assert.ok(strings.includes('>' + config.runtimeVersion + '</string>'));
  assert.ok(gradle.includes('versionCode ' + config.android.versionCode));
  assert.ok(gradle.includes('versionName "' + config.version + '"'));
});

test('production update requests only reach their own runtime and reject invalid signatures', async t => {
  const urls = [];
  let missing = true;
  t.mock.method(globalThis, 'fetch', async url => {
    urls.push(url);
    return missing ? new Response(null, {status:404}) : new Response(url.endsWith('.sig') ? 'AAAA' : '{}');
  });
  async function check(runtime, channel = 'production') {
    const response = {setHeader() {}, end() {}};
    await handler({method:'GET',headers:{'expo-platform':'android','expo-channel-name':channel,'expo-runtime-version':runtime}}, response);
    return response.statusCode;
  }
  assert.equal(await check('auramusic-android-7', 'test'), 204);
  assert.equal(await check('auramusic-android-10'), 204);
  assert.equal(urls.length, 0);
  for (const build of [7, 8, 9]) {
    assert.equal(await check('auramusic-android-' + build), 204);
    assert.deepEqual(urls.splice(0), ['manifest.json','manifest.sig'].map(file =>
      'https://raw.githubusercontent.com/helloabhishek2004/AuraMusic/ota-android-' + build + '/' + file));
  }
  missing = false;
  assert.equal(await check(config.runtimeVersion), 503);
});
