import { useCallback, useRef, useState } from 'react';
import { musicService } from '@/src/services/api/music';
import type { OnboardingArtist } from '../types/taste-profile';
import { artistKey } from '../utils/related-artists';

const HOW_MANY = 3;

/** Artists like the ones chosen, fetched once for each. */
export function useRelatedArtists() {
  const [related, setRelated] = useState<ReadonlyMap<string, OnboardingArtist[]>>(() => new Map());
  const asked = useRef(new Set<string>());

  const findRelated = useCallback(async (artist: OnboardingArtist, known: OnboardingArtist[]) => {
    const key = artistKey(artist);
    if (asked.current.has(key)) return;
    asked.current.add(key);
    // Artists that are not from YouTube Music yet are looked up by name
    const details = await musicService.getArtistDetails(artist.id?.startsWith('UC') ? artist.id : artist.name);
    if (!details) {
      asked.current.delete(key);
      return;
    }
    const taken = new Set([key, ...known.map(artistKey)]);
    const similar = details.related
      .filter((item) => item.id && item.title && item.thumbnail)
      .map((item): OnboardingArtist => ({ id: item.id, name: item.title, artworkUrl: item.thumbnail, source: 'dynamic' }));
    // New faces first; ones already on the page only fill the gaps
    const fresh = similar.filter((item) => !taken.has(artistKey(item)));
    const picked = [...fresh, ...similar.filter((item) => !fresh.includes(item))].slice(0, HOW_MANY);
    if (picked.length) setRelated((before) => new Map(before).set(key, picked));
  }, []);

  return { related, findRelated };
}
