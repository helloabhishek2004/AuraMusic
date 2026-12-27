import { PlayerTrack } from "../types/player";
import { useAnalyticsStore } from "../../analytics/store/analytics.store";
import { isMusicOnlyCandidate } from "../../recommendations/utils/music-only-filter";
import { fetchSongRadio, peekSongRadio } from "../../recommendations/services/live-songs.service";
import { buildTaste } from "../../recommendations/services/taste-model";
import { mergeRadios } from "../../recommendations/services/taste-mixes";
import { primaryArtist, songKey } from "../../recommendations/utils/song-identity";
import { rankContinuation } from "./autoplay-ranking";
import { usePlayerStore } from "../store/player.store";
import { useLikesStore } from "../../likes/store/likes.store";

/**
 * Finds what to play when the queue runs out: YouTube Music's radio for the
 * current song, plus this phone's songs that belong with it.
 */
export const AutoplayRadio = {
  async generateContinuationQueue(anchorTrack: PlayerTrack): Promise<PlayerTrack[]> {
    if (!anchorTrack || !anchorTrack.id) return [];

    const queue: PlayerTrack[] = usePlayerStore.getState().queue || [];

    // ── 1. Songs YouTube Music would play next ────────────────
    // The songs before this one nudge the order, so a session keeps its direction.
    const earlier = queue
      .slice(0, Math.max(0, queue.findIndex((track) => track.id === anchorTrack.id)))
      .slice(-2).reverse();
    const [radio, ...before] = await Promise.all([
      fetchSongRadio(anchorTrack.id),
      ...earlier.map((track) => peekSongRadio(track.id)),
    ]);
    const automixTracks: PlayerTrack[] = (radio.length ? mergeRadios([radio, ...before], [1, 0.35, 0.2]) : [])
      .filter((track) => track.id !== anchorTrack.id);

    if (automixTracks.length < 4 && anchorTrack.title) {
      const { useNetworkStore } = require('../../network/store/network.store');
      if (useNetworkStore.getState().isOnline) {
        const { musicService } = require('../../../services/api/music');
        const songs = await musicService.searchSongs(`${anchorTrack.title} ${anchorTrack.artist || ''}`).catch(() => []);
        const existing = new Set(automixTracks.map(track => track.id));
        for (const song of songs.filter(isMusicOnlyCandidate).slice(0, 12)) {
          if (!song.id || song.id === anchorTrack.id || existing.has(song.id)) continue;
          existing.add(song.id);
          const duration = String(song.duration || '').split(':').reduce((total, part) => total * 60 + Number(part), 0);
          automixTracks.push({
            id: song.id, title: song.title, artist: song.artist || '', art: song.art || '',
            album: song.album, url: '', duration: Number.isFinite(duration) ? duration : 0,
            musicVideoType: song.musicVideoType, source: 'radio',
          });
        }
      }
    }

    // ── 2. The listener's own songs and taste ─────────────────
    const { history = [] } = useAnalyticsStore.getState();
    const relatedArtists = new Set(automixTracks.slice(0, 25).map((track) => primaryArtist(track.artist)));

    let downloaded: any[] = [];
    try {
      const { useDownloadStore } = require('../../download/store/download.store');
      downloaded = Object.values(useDownloadStore.getState().downloadedTracks || {});
    } catch {
      // Downloads are optional here.
    }
    const likes = useLikesStore.getState();
    const likedIds = new Set(Object.keys(likes.likedTrackIds || {}).filter((id) => likes.likedTrackIds[id]));

    const local: PlayerTrack[] = [
      ...history.map((entry: any) => ({ ...entry, ...entry.trackSnapshot })),
      ...downloaded,
      ...Object.values(likes.trackMetadata || {}),
    ]
      .filter((track: any) => track?.id && track.title && isMusicOnlyCandidate(track))
      .map((track: any) => ({
        id: track.id,
        title: track.title,
        artist: track.artist || 'Unknown Artist',
        album: track.album || undefined,
        art: track.art || track.artworkUrl || track.artwork || '',
        url: '',
        duration: track.duration || track.durationSec || 240,
        source: 'local',
        isOfficial: true,
      }));

    const taste = buildTaste({
      history: history as any[],
      liked: Object.values(likes.trackMetadata || {}).filter((track: any) => likedIds.has(track?.id)) as PlayerTrack[],
      saved: downloaded,
    });
    const wanted = (track: PlayerTrack) => !taste.dislikedSongs.has(songKey(track));

    // ── 3. Rank ───────────────────────────────────────────────
    return rankContinuation({
      anchor: anchorTrack,
      radio: automixTracks.filter(wanted),
      local: local.filter(wanted),
      queue,
      artistScores: new Map([...taste.artists].map(([artist, score]) => [artist, score * 9])),
      relatedArtists,
      likedIds,
      downloadedIds: new Set(downloaded.map((track: any) => track.id)),
      dislikedIds: new Set(),
      dislikedArtists: taste.dislikedArtists,
      recentlyPlayed: Array.from(new Set(history.slice(0, 60).map(songKey))),
    });
  },
};
