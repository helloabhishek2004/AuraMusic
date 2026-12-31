// Writes the newest releases into the pages when the site is built.
// Without an answer from GitHub, the ones saved in src/lib/releases.json stay.
import { readFile, writeFile } from 'node:fs/promises';
import { pickReleases } from './src/lib/pick-releases.js';

const file = new URL('./src/lib/releases.json', import.meta.url);
try {
  const answer = await fetch('https://api.github.com/repos/helloabhishek2004/AuraMusic/releases?per_page=50', {
    headers: { accept: 'application/vnd.github+json', 'user-agent': 'AuraMusic-website' },
    signal: AbortSignal.timeout(10000),
  });
  if (!answer.ok) throw new Error('GitHub answered ' + answer.status);
  const saved = JSON.parse(await readFile(file, 'utf8').catch(() => '{}'));
  const found = pickReleases(await answer.json());
  if (!found.android) throw new Error('No Android release found');
  await writeFile(file, JSON.stringify({ ...saved, ...found }, null, 2) + '\n');
  console.log('Releases:', Object.entries(found).map(([device, { version }]) => device + ' ' + version).join(', '));
} catch (error) {
  console.warn('Using the saved releases.', error.message);
}
