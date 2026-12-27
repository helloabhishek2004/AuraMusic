import { useCallback, useEffect, useRef, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useAnalyticsStore } from '@/src/features/analytics/store/analytics.store';
import { useDownloadStore } from '@/src/features/download/store/download.store';
import { useLikesStore } from '@/src/features/likes/store/likes.store';
import { networkConnectivityService } from '@/src/features/network/services/network-connectivity.service';
import { useNetworkStore } from '@/src/features/network/store/network.store';
import { usePlaylistStore } from '@/src/features/playlist/store/playlist.store';
import { songKey } from '@/src/features/recommendations/utils/song-identity';
import { musicService } from '@/src/services/api/music';
import { couldNotReachSince } from '@/src/services/youtube-reach';
import type { ArtistDetails, MusicTrack } from '@/src/types/music';

const CACHE_PREFIX = 'artist_cache_v2_';
const memory = new Map<string, ArtistDetails>();
/** How long the page takes to slide in. Filling it before then makes the slide stutter. */
const SLIDE_MS = 300;

const isChannelId = (id: string) => id.startsWith('UC') || id.startsWith('FE');

/** What this device already holds by the artist, for when they can't be fetched. */
function findSavedArtist(id: string): ArtistDetails | null {
  const wanted = id.trim().toLowerCase();
  const saved: any[] = [
    ...Object.values(useDownloadStore.getState().downloadedTracks || {}),
    ...(Object.values(usePlaylistStore.getState().playlists || {}) as any[]).flatMap((playlist: any) => playlist.tracks || []),
    ...(useAnalyticsStore.getState().history || []).map((entry: any) => entry.trackSnapshot || entry),
    ...Object.values(useLikesStore.getState().trackMetadata || {}),
  ];

  const songs = new Map<string, any>();
  let name = '';
  for (const track of saved) {
    if (!track?.id || songs.has(track.id)) continue;
    const credited = String(track.artist || '').split(/,|&|\bfeat\.?|\bft\.?|\bx\b/i).map((part) => part.trim());
    const match = credited.find((part) => part.toLowerCase() === wanted);
    if (match || String(track.artistId || '').toLowerCase() === wanted) {
      songs.set(track.id, track);
      name ||= match || credited[0];
    }
  }
  if (songs.size === 0) return null;

  const tracks = [...songs.values()];
  const cover = tracks.find((track) => track.art)?.art || '';
  const albums = new Map<string, any>();
  for (const track of tracks) {
    if (track.album && track.albumId && !albums.has(track.albumId)) {
      albums.set(track.albumId, { id: track.albumId, title: track.album, artist: name, year: '', thumbnail: track.art || cover, type: 'album' });
    }
  }
  return {
    id,
    name: name || id,
    thumbnail: cover,
    songs: tracks.map((track) => ({
      id: track.id,
      title: track.title,
      artist: track.artist || name,
      art: track.art || cover,
      album: track.album || '',
      duration: String(track.duration || ''),
      source: track.source,
    })) as MusicTrack[],
    albums: [...albums.values()],
    singles: [],
    related: [],
  };
}

async function fetchArtist(id: string): Promise<ArtistDetails | null> {
  let browseId = id;
  let found: { title?: string; art?: string } | null = null;
  if (!isChannelId(id)) {
    const lookup = await musicService.lookupArtistByName(id);
    if (lookup?.id && isChannelId(lookup.id)) {
      browseId = lookup.id;
      found = lookup;
    }
  }
  const data = (await musicService.getArtistDetails(browseId))
    ?? (browseId !== id ? await musicService.getArtistDetails(id) : null);
  if (!data) return null;
  return { ...data, name: data.name || found?.title || id, thumbnail: data.thumbnail || found?.art || '' };
}

/** The artist's page lists only a handful of songs; the rest come from their full list. */
async function withAllSongs(artist: ArtistDetails): Promise<ArtistDetails> {
  if (!artist.songsListId) return artist;
  const list = await musicService.getPlaylistDetails(artist.songsListId);
  const seen = new Set<string>();
  const songs = [...artist.songs, ...((list?.tracks ?? []) as MusicTrack[])].filter((song) => {
    const key = songKey(song);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return { ...artist, songs };
}

export type ArtistStatus = 'loading' | 'ready' | 'offline' | 'unreachable' | 'missing';

/** Shows what is known at once, then quietly brings it up to date. */
export function useArtist(id: string) {
  const [artist, setArtist] = useState<ArtistDetails | null>(() => memory.get(id) ?? null);
  const [status, setStatus] = useState<ArtistStatus>(artist ? 'ready' : 'loading');
  const request = useRef(0);

  const load = useCallback(async () => {
    const run = ++request.current;
    const startedAt = Date.now();
    const current = () => run === request.current;
    let shown = memory.get(id) ?? null;
    const settled = new Promise<void>((resolve) => setTimeout(resolve, shown ? 0 : SLIDE_MS));

    const show = (next: ArtistDetails) => {
      if (!current()) return;
      // An unchanged artist must not redraw the page
      if (JSON.stringify(next) !== JSON.stringify(shown)) setArtist(next);
      shown = next;
      setStatus('ready');
    };

    if (!shown) {
      setStatus('loading');
      const cached = await AsyncStorage.getItem(CACHE_PREFIX + id).catch(() => null);
      if (cached) {
        try {
          const saved = JSON.parse(cached);
          await settled;
          show(saved);
        } catch {
          // A damaged entry is replaced below
        }
      }
    }

    try {
      const fresh = await fetchArtist(id);
      if (fresh) {
        await settled;
        if (!shown) show(fresh);
        const full = await withAllSongs(fresh).catch(() => fresh);
        show(full);
        memory.set(id, full);
        void AsyncStorage.setItem(CACHE_PREFIX + id, JSON.stringify(full)).catch(() => undefined);
        return;
      }
    } catch (error) {
      console.warn('[Artist] Could not refresh:', error);
    }
    if (!current() || shown) return;
    const saved = findSavedArtist(id);
    if (saved) show(saved);
    else if (useNetworkStore.getState().isOffline) setStatus('offline');
    else setStatus(couldNotReachSince(startedAt) ? 'unreachable' : 'missing');
  }, [id]);

  useEffect(() => {
    // Let the page finish sliding in before the work starts
    const timer = setTimeout(() => void load(), memory.has(id) ? 350 : 0);
    return () => {
      clearTimeout(timer);
      request.current++;
    };
  }, [id, load]);

  useEffect(() => {
    if (status !== 'offline' && status !== 'unreachable') return undefined;
    return networkConnectivityService.onReconnected(() => void load());
  }, [status, load]);

  return { artist, status, retry: load };
}
