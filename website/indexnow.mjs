// Run after a production deploy: npm run indexnow
// Tells Bing and the other IndexNow engines which pages changed. Google does not use IndexNow.
import { readdir, readFile } from 'node:fs/promises';

const keyFile = (await readdir('public')).find(name => /^[0-9a-f]{32}\.txt$/.test(name));
if (!keyFile) throw new Error('Missing the IndexNow key file in public/');
const key = (await readFile('public/' + keyFile, 'utf8')).trim();
const robots = await readFile('public/robots.txt', 'utf8');
const sitemapUrl = robots.match(/^Sitemap:\s*(\S+)/m)[1];
const { origin, host } = new URL(sitemapUrl);
const keyLocation = origin + '/' + keyFile;

const live = await fetch(keyLocation);
if (!live.ok || (await live.text()).trim() !== key) throw new Error('Deploy first: ' + keyLocation + ' is not live yet');
const sitemap = await (await fetch(sitemapUrl)).text();
const urlList = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map(match => match[1]);
if (!urlList.length) throw new Error('No pages found in ' + sitemapUrl);

const response = await fetch('https://api.indexnow.org/indexnow', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json; charset=utf-8' },
  body: JSON.stringify({ host, key, keyLocation, urlList }),
});
if (!response.ok) throw new Error('IndexNow returned ' + response.status + ': ' + await response.text());
console.log('Submitted ' + urlList.length + ' pages (' + response.status + ').');
