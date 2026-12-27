import { PlayerTrack } from "../types/player";
import { useAnalyticsStore } from "../../analytics/store/analytics.store";

/**
 * Generates an intelligently shuffled queue using listening history and artist/track affinities.
 * Boosts: Liked, completed, frequently played artists.
 * Penalties: Highly skipped artists/tracks, recently played tracks.
 * Constraints:
 * - Artist separation: same artist not within 5 positions
 * - Every song of the list stays in the queue
 */
export function generateSmartShuffleQueue(
  tracks: PlayerTrack[],
  anchorTrack: PlayerTrack
): PlayerTrack[] {
  if (tracks.length <= 1) return tracks;

  const analytics = useAnalyticsStore.getState();
  const { artistAffinities, trackAffinities, history } = analytics;

  const remainingTracks = tracks.filter((t) => t.id !== anchorTrack.id);

  // 1. Weigh every song. Taste only leans the order, so each shuffle still sounds different.
  const lean = (value: number, limit: number) => Math.max(-limit, Math.min(limit, value));
  const recent = new Set(history.slice(0, 20).map((h) => h.id));
  const scoredCandidates = remainingTracks.map((t) => {
    let weight = Math.random() * 100;
    const artistAff = artistAffinities[t.artist];
    const trackAff = trackAffinities[t.id];
    if (artistAff) {
      weight += lean(
        (artistAff.likedCount || 0) * 4 + (artistAff.completionCount || 0) + (artistAff.playCount || 0) * 0.5 -
          (artistAff.skipCount || 0) * 3,
        20
      );
    }
    if (trackAff?.skipCount) weight -= lean(trackAff.skipCount * 8, 30);
    if (recent.has(t.id)) weight -= 35;
    return { track: t, weight };
  });

  // Sort candidates by weight descending
  scoredCandidates.sort((a, b) => b.weight - a.weight);

  // 2. Keep songs by one artist apart where possible. No song is ever left out.
  const artistOf = (track: PlayerTrack) => (track.artist || '').toLowerCase().trim();
  const shuffledQueue = [anchorTrack];
  const pool = scoredCandidates.map((c) => c.track);
  while (pool.length > 0) {
    const nearby = new Set(shuffledQueue.slice(-4).map(artistOf));
    const index = pool.findIndex((track) => !nearby.has(artistOf(track)));
    shuffledQueue.push(pool.splice(Math.max(0, index), 1)[0]);
  }

  return shuffledQueue;
}
