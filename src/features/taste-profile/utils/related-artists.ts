import type { OnboardingArtist } from '../types/taste-profile';

export const sameArtist = (a: OnboardingArtist, b: OnboardingArtist) =>
  a.id === b.id || a.name.trim().toLowerCase() === b.name.trim().toLowerCase();

export const artistKey = (artist: OnboardingArtist) => artist.name.trim().toLowerCase();

/**
 * Puts the artists like a chosen one right after it. Chosen artists that are not in the
 * list, such as ones found by searching, come first. Nobody appears twice.
 */
export function weaveRelated(
  list: OnboardingArtist[],
  chosen: OnboardingArtist[],
  related: ReadonlyMap<string, OnboardingArtist[]>
): OnboardingArtist[] {
  const walk = (start: OnboardingArtist[]) => {
    const seen = new Set<string>();
    const woven: OnboardingArtist[] = [];
    const place = (artist: OnboardingArtist) => {
      const key = artistKey(artist);
      if (seen.has(key)) return;
      seen.add(key);
      woven.push(artist);
      related.get(key)?.forEach(place);
    };
    start.forEach(place);
    return { seen, woven };
  };
  const { seen, woven } = walk(list);
  const missing = chosen.filter((artist) => !seen.has(artistKey(artist)));
  return missing.length ? walk([...missing, ...list]).woven : woven;
}
