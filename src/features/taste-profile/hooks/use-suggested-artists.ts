import { useEffect, useState } from 'react';
import { networkConnectivityService } from '@/src/features/network/services/network-connectivity.service';
import { discoverArtists } from '../services/dynamic-artist-discovery.service';
import { OnboardingArtist } from '../types/taste-profile';

const NONE: OnboardingArtist[] = [];

/** Artists popular in these languages and genres. Fetches only while `enabled`. */
export function useSuggestedArtists(languages: string[], genres: string[], enabled: boolean) {
  const key = `${[...languages].sort()}|${[...genres].sort()}`;
  const [state, setState] = useState({ key: '', artists: NONE, live: true });

  useEffect(() => {
    if (!enabled) return;
    let current = true;
    const [languageIds, genreIds] = key.split('|').map((part) => part.split(',').filter(Boolean));
    let live = false;
    const load = () => void discoverArtists(languageIds, genreIds, (artists) => {
      if (current) setState({ key, artists, live: true });
    }).then((result) => {
      live = result.live;
      if (current) setState({ key, ...result });
    });
    load();
    // The built-in list gives way to today's artists once the internet is back
    const stop = networkConnectivityService.onReconnected(() => {
      if (!live) load();
    });
    return () => {
      current = false;
      stop();
    };
  }, [key, enabled]);

  const ready = state.key === key;
  return { artists: ready ? state.artists : NONE, loading: enabled && !ready, live: state.live };
}
