import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { routes } from './dist-ssr/entry-static.js';

const sitemap = await readFile('dist/sitemap.xml', 'utf8');
const robots = await readFile('dist/robots.txt', 'utf8');
const context = await readFile('dist/llms.txt', 'utf8');
const home = routes.find(r => r.route === 'home').canonicalUrl;
const expected = routes.map(r => r.canonicalUrl).sort();
assert.deepEqual([...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => m[1]).sort(), expected);
const contextUrls = [...context.matchAll(/\]\((https:\/\/[^)]+)\)/g)].map(m => m[1]);
assert.deepEqual(contextUrls.filter(url => url.startsWith(home)).sort(), expected, 'llms.txt must cover every public page');
assert.ok(robots.includes('Sitemap: ' + home + 'sitemap.xml'));
assert.doesNotMatch(robots, /^Disallow:\s*\//im);
assert.match(robots, /User-agent: \*\s+Allow: \/\s/i);
const paths = new Set(routes.map(r => r.path));
const titles = new Set();
const descriptions = new Set();
const links = new Map();
const fragments = [];
const pages = new Map();
for (const { route, canonicalUrl, title } of routes) {
  const html = await readFile('dist/' + (route === 'home' ? 'index' : route) + '.html', 'utf8');
  const path = new URL(canonicalUrl).pathname;
  pages.set(path, html);
  links.set(path, new Set());
  const description = html.match(/<meta name="description" content="([^"]+)"/)?.[1];
  assert.ok(description && !descriptions.has(description), 'Missing or duplicate description on ' + path);
  descriptions.add(description);
  assert.ok(html.includes('<meta property="og:url" content="' + canonicalUrl + '"'), route);
  assert.match(html, /<main\b[^>]*>[\s\S]*?<h1\b/, route + ' needs readable HTML without scripts');
  assert.ok(sitemap.includes('<loc>' + canonicalUrl + '</loc>'), route);
  assert.equal((html.match(/<h1\b/g) || []).length, 1, route);
  assert.equal((html.match(/<title>/g) || []).length, 1, route);
  assert.ok(!titles.has(title), 'Duplicate title ' + title);
  titles.add(title);
  assert.ok(html.includes('rel="canonical" href="' + canonicalUrl + '"'), route);
  assert.equal((html.match(/<script type="module"/g) || []).length, 1, route);
  assert.ok(!html.includes(String.fromCharCode(7)), route);
  assert.doesNotMatch(html, /\uFFFD|<meta name="robots" content="noindex/);
  const data = JSON.parse(html.match(/<script type="application\/ld\+json">(.+?)<\/script>/)[1]);
  assert.equal(data['@graph'][0].url, canonicalUrl);
  const image = html.match(/<meta property="og:image" content="([^"]+)"/)?.[1];
  assert.ok(image, 'Missing share image on ' + path);
  const png = await readFile('dist' + new URL(image).pathname);
  assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [1200, 630], 'Share image must be 1200x630');
  assert.ok(data['@graph'].some(node => node['@type'] === 'WebSite' && node.url === home));
  if (['home', 'features', 'download'].includes(route)) {
    const app = data['@graph'].find(node => node['@id'] === home + '#software');
    assert.ok(app?.downloadUrl?.endsWith('.apk') && app.installUrl === home + 'download', route);
    if (route !== 'features') assert.ok(html.includes('href="' + app.downloadUrl + '"'), 'APK link differs from metadata');
  }
  if (['home', 'download'].includes(route)) {
    const windows = data['@graph'].find(node => node['@id'] === home + '#windows');
    assert.ok(!windows || windows.downloadUrl.endsWith('_x64-setup.exe'), 'Wrong Windows download');
    if (windows) assert.ok(html.includes('href="' + windows.downloadUrl + '"'), 'Windows link differs from metadata');
  }
  if (route === 'faq') {
    for (const q of data['@graph'][0].mainEntity) assert.ok(html.includes(q.name), q.name);
  }
  for (const [, href] of html.matchAll(/<a\b[^>]*href="([^"]+)"/g)) {
    const target = new URL(href, canonicalUrl);
    if (target.origin !== new URL(home).origin) continue;
    assert.ok(paths.has(target.pathname), route + ' links to a missing page ' + href);
    links.get(path).add(target.pathname);
    if (target.hash) fragments.push([route, target.pathname, target.hash.slice(1)]);
  }
}
for (const path of paths) {
  if (path === '/') continue;
  assert.ok(links.get('/').has(path), 'Missing homepage link to ' + path);
  assert.ok(links.get(path).has('/'), 'Missing return link from ' + path);
}
for (const [route, path, id] of fragments) {
  assert.ok(pages.get(path).includes('id="' + id + '"'), route + ' links to missing ' + path + '#' + id);
}
assert.equal((sitemap.match(/<lastmod>\d{4}-\d{2}-\d{2}<\/lastmod>/g) || []).length, routes.length);
const indexNowKey = (await readdir('dist')).find(name => /^[0-9a-f]{32}\.txt$/.test(name));
assert.equal((await readFile('dist/' + indexNowKey, 'utf8')).trim() + '.txt', indexNowKey);
assert.match(await readFile('dist/404.html', 'utf8'), /content="noindex"/);
console.log('Verified ' + paths.size + ' indexable pages, internal routes and the 404 page.');
