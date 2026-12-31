import { useSyncExternalStore } from 'react';
import { pickReleases, type Release, type Releases } from './pick-releases';
import saved from './releases.json';

export type { Device, Release, Releases } from './pick-releases';

export const GITHUB_RELEASES_PAGE = 'https://github.com/helloabhishek2004/AuraMusic/releases';

/** The releases known when the site was built. They are in the HTML and stay if GitHub can't be reached. */
export const SAVED: Releases & { android: Release } = saved;

export const notesOf = (release: Release) => `${GITHUB_RELEASES_PAGE}/tag/${release.tag}`;
export const dateOf = (release: Release) =>
  new Date(release.date + 'T00:00:00Z').toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });

let releases = SAVED;
let asked = false;
const listeners = new Set<() => void>();

/** Asks GitHub once for each visit, so a new release shows without building the site again. */
async function ask() {
  try {
    const answer = await fetch('https://api.github.com/repos/helloabhishek2004/AuraMusic/releases?per_page=50', {
      headers: { accept: 'application/vnd.github+json' },
      signal: AbortSignal.timeout(6000),
    });
    if (!answer.ok) return;
    releases = { ...SAVED, ...pickReleases(await answer.json()) };
    listeners.forEach((listener) => listener());
  } catch {
    // The saved ones stay.
  }
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  if (!asked) {
    asked = true;
    void ask();
  }
  return () => {
    listeners.delete(listener);
  };
}

export const useReleases = () => useSyncExternalStore(subscribe, () => releases, () => SAVED);
