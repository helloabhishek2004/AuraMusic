import type { PlayerTrack } from '../types/player';
import { primaryArtist, songKey } from '../../recommendations/utils/song-identity';

const QUEUE_SIZE = 12;
const MAX_PER_ARTIST = 3;
const MAX_PER_ALBUM = 2;
const ARTIST_GAP = 3;
const ENOUGH_RADIO = 8;

export interface ContinuationInput {
  anchor: PlayerTrack;
  /** Songs YouTube Music would play next, best first. */
  radio: PlayerTrack[];
  /** Songs from this phone: history, downloads and likes. */
  local: PlayerTrack[];
  queue: PlayerTrack[];
  /** Listening score by primary artist. */
  artistScores: Map<string, number>;
  relatedArtists: Set<string>;
  likedIds: Set<string>;
  downloadedIds: Set<string>;
  /** Songs that keep getting skipped, by id. */
  dislikedIds: Set<string>;
  /** Artists that keep getting skipped. */
  dislikedArtists: Set<string>;
  /** Most recent first, by song key. */
  recentlyPlayed: string[];
}

/** Picks what plays after `anchor`: close to it first, then to the listener's taste. */
export function rankContinuation(input: ContinuationInput): PlayerTrack[] {
  const anchorArtist = primaryArtist(input.anchor.artist);
  const taken = new Set([input.anchor, ...input.queue].flatMap((track) => [track.id, songKey(track)]));
  const recency = new Map(input.recentlyPlayed.map((key, index) => [key, index]));
  const strongRadio = input.radio.length >= ENOUGH_RADIO;

  const score = (track: PlayerTrack, radioRank: number | null): number | null => {
    const artist = primaryArtist(track.artist);
    if (input.dislikedIds.has(track.id) || (input.dislikedArtists.has(artist) && artist !== anchorArtist)) return null;

    let relation = 0;
    if (radioRank !== null) relation = Math.max(20, 60 - radioRank * 1.6);
    if (artist === anchorArtist) relation += 14;
    else if (input.relatedArtists.has(artist)) relation += 10;
    // A liked song that has nothing to do with this one breaks the mood.
    if (relation === 0 && strongRadio) return null;

    const taste = Math.min(18, (input.artistScores.get(artist) || 0) * 2);
    const known = (input.likedIds.has(track.id) ? 8 : 0) + (input.downloadedIds.has(track.id) ? 3 : 0);
    const playedAgo = recency.get(songKey(track));
    const tired = playedAgo === undefined ? 0 : Math.max(0, 45 - playedAgo);
    const upload = track.musicVideoType === 'MUSIC_VIDEO_TYPE_UGC' ? 20 : 0;
    return relation + taste + known - tired - upload;
  };

  const pool: { track: PlayerTrack; score: number }[] = [];
  const consider = (track: PlayerTrack, rank: number | null) => {
    const key = songKey(track);
    if (!track.id || taken.has(track.id) || taken.has(key)) return;
    const value = score(track, rank);
    if (value === null) return;
    taken.add(track.id);
    taken.add(key);
    pool.push({ track, score: value });
  };
  input.radio.forEach((track, index) => consider(track, index));
  input.local.forEach((track) => consider(track, null));
  pool.sort((a, b) => b.score - a.score);

  const result: PlayerTrack[] = [];
  const perArtist = new Map<string, number>();
  const perAlbum = new Map<string, number>();
  while (result.length < QUEUE_SIZE && pool.length) {
    const allowed = pool.filter(({ track }) =>
      (perArtist.get(primaryArtist(track.artist)) || 0) < MAX_PER_ARTIST &&
      (!track.album || (perAlbum.get(track.album) || 0) < MAX_PER_ALBUM));
    if (!allowed.length) break;
    const nearby = new Set([input.anchor, ...result].slice(-ARTIST_GAP).map((track) => primaryArtist(track.artist)));
    const pick = allowed.find(({ track }) => !nearby.has(primaryArtist(track.artist))) ?? allowed[0];
    pool.splice(pool.indexOf(pick), 1);
    result.push({ ...pick.track, autoplay: true });
    const artist = primaryArtist(pick.track.artist);
    perArtist.set(artist, (perArtist.get(artist) || 0) + 1);
    if (pick.track.album) perAlbum.set(pick.track.album, (perAlbum.get(pick.track.album) || 0) + 1);
  }
  return result;
}
