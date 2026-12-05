import { HistoryEntry, AffinityMetric, splitArtistNames } from '../../analytics/store/analytics.store';
import { catalogTracks, catalogAlbums, catalogArtists } from '../../../data/music-catalog';
import { PlayerTrack } from '../../player/types/player';
import {
  isMusicOnlyCandidate,
  isStaticDefaultArtwork,
  pickDynamicSeedArtwork,
} from '../utils/music-only-filter';

export interface RecommendationSeed {
  type: 'artist' | 'album' | 'track' | 'radio' | 'playlist';
  id: string; // browseId, trackId, or albumId
  title: string; // Name of artist, album, track, or playlist
  image?: string;
  score: number;
  artistName?: string; // Optional helper for albums/tracks
  seedArtists?: string[];
  confidence?: number; // 0 - 100 confidence score
  reason?: string;
  query?: string;
  trackIds?: string[];
  tracks?: PlayerTrack[];
}

export interface TasteCluster {
  id: string;
  name: string;
  artists: string[];
  reason: string;
  score: number;
}

/**
 * Builds taste clusters dynamically from affinity data and history
 */
export function buildTasteClusters(
  artistAffinities: Record<string, AffinityMetric>,
  history: HistoryEntry[],
  artistCache?: Record<string, { id: string; image: string }>
): TasteCluster[] {
  const sortedAffinities = Object.keys(artistAffinities)
    .map((key) => ({ name: key, ...artistAffinities[key] }))
    .filter((a) => a.score > 0)
    .sort((a, b) => b.score - a.score || b.playCount - a.playCount);

  let topArtists = sortedAffinities.slice(0, 3).map((a) => a.name);

  // If no behavioral affinities exist yet, gracefully fall back to onboarding favorite artists or history/likes
  if (topArtists.length === 0) {
    try {
      const { useTasteProfileStore } = require('../../taste-profile/store/taste-profile.store');
      const profileArtists = useTasteProfileStore.getState().favoriteArtists || [];
      if (profileArtists.length > 0) {
        topArtists = profileArtists.slice(0, 3).map((a: any) => a.name).filter(Boolean);
      }
    } catch {
      // ignore
    }
    if (topArtists.length === 0 && history.length > 0) {
      const fromHist = Array.from(
        new Set(
          history
            .filter(isMusicOnlyCandidate)
            .flatMap((h) => splitArtistNames(h.artist))
            .filter((name) => name && name !== 'Unknown Artist' && name !== 'AuraMusic')
        )
      );
      topArtists = fromHist.slice(0, 3);
    }
  }

  // Cluster 1: Most Played / Core Favorites
  const clusterA: TasteCluster = {
    id: 'cluster-most-played',
    name: topArtists.length > 0 ? `${topArtists.join(' & ')} Mix` : 'Personal Rotation Mix',
    artists: topArtists,
    reason: topArtists.length > 0
      ? `Built from your heavy rotation: ${topArtists.slice(0, 3).join(', ')}.`
      : 'A personalized blend of your music rotation.',
    score: sortedAffinities.slice(0, 3).reduce((acc, a) => acc + a.score, 0),
  };

  // Cluster 2: Related & Adjacent Styles
  const relatedAffinities = sortedAffinities.slice(3, 8).map((a) => a.name);
  const baseArtistName = topArtists[0] || 'Your Library';
  const fallbackRelated = relatedAffinities.length > 0 ? relatedAffinities : topArtists.slice(1, 3);
  const clusterB: TasteCluster = {
    id: 'cluster-related',
    name: topArtists.length > 0 ? `Vibes like ${baseArtistName}` : 'Similar Styles Mix',
    artists: fallbackRelated,
    reason: topArtists.length > 0
      ? `Music adjacent to your favorite artist, ${baseArtistName}.`
      : 'A curated mix exploring styles adjacent to your favorites.',
    score: Math.max(5, sortedAffinities.slice(3, 8).reduce((acc, a) => acc + a.score, 0)),
  };

  // Cluster 3: Exploration & Novelty
  const explorationAffinities = sortedAffinities.slice(8, 15).map((a) => a.name);
  const clusterC: TasteCluster = {
    id: 'cluster-exploration',
    name: 'Discovery Mix',
    artists: explorationAffinities.length > 0 ? explorationAffinities : relatedAffinities,
    reason: 'Discover fresh tracks and artists just outside your usual rotation.',
    score: Math.max(3, sortedAffinities.slice(8, 15).reduce((acc, a) => acc + a.score, 0)),
  };

  return [clusterA, clusterB, clusterC];
}

/**
 * 1. MADE FOR YOU
 * Based on: vibe matching across top artists, most played, most completed, most liked tracks, and repeat listens.
 * Purpose: "Songs user almost certainly likes matching their holistic taste profile."
 * Guarantees minimum 20 valid tracks whenever sufficient genuine listening history exists.
 */
export function generateMadeForYou(
  trackAffinities: Record<string, AffinityMetric>,
  history: HistoryEntry[],
  artistAffinities: Record<string, AffinityMetric>,
  artistCache?: Record<string, { id: string; image: string }>
): RecommendationSeed {
  const topArtists = Object.keys(artistAffinities)
    .map(key => ({ name: key, score: artistAffinities[key].score || 0 }))
    .filter(a => a.score > 0)
    .sort((a, b) => b.score - a.score);

  const topArtistNames = topArtists.slice(0, 6).map(a => a.name.toLowerCase().trim());
  const topArtistSet = new Set(topArtistNames);

  // Score every track using multi-factor behavioral vibe matching
  const scoredTracks = Object.keys(trackAffinities)
    .map(id => {
      const aff = trackAffinities[id] || { playCount: 0, completionCount: 0, skipCount: 0, totalListenMs: 0, score: 0 };
      const histMatch = history.find(h => h.id === id);
      const artist = histMatch?.artist || '';
      const artistNames = splitArtistNames(artist).map(n => n.toLowerCase().trim());

      // Artist affinity boost
      let artistBoost = 0;
      for (const name of artistNames) {
        if (topArtistSet.has(name)) {
          artistBoost = Math.max(artistBoost, (artistAffinities[name]?.score || 0) * 0.4);
        }
      }

      // Recency calculation
      const lastPlayed = histMatch?.playedAt || aff.lastPlayedAt || 0;
      const daysSince = lastPlayed > 0 ? (Date.now() - lastPlayed) / (24 * 60 * 60 * 1000) : 999;
      const recencyBoost = daysSince <= 2 ? 8 : daysSince <= 7 ? 5 : daysSince <= 14 ? 3 : 0;

      const playScore = (aff.playCount || 0) * 3;
      const completionScore = (aff.completionCount || 0) * 5;
      const repeatScore = (aff.repeatCount || 0) * 6;
      const likedScore = (aff.likedCount || 0) * 12;
      const skipPenalty = ((aff.skipCount || 0) * 6) + ((aff.skip15sCount || 0) * 8);

      const totalVibeScore = (aff.score || 0) + playScore + completionScore + repeatScore + likedScore + artistBoost + recencyBoost - skipPenalty;

      return {
        id,
        aff,
        histMatch,
        totalVibeScore,
        artist,
        album: histMatch?.album || histMatch?.trackSnapshot?.album || '',
      };
    })
    .filter(t => t.totalVibeScore > 0 && t.aff.skipCount <= (t.aff.playCount + 2))
    .sort((a, b) => b.totalVibeScore - a.totalVibeScore);

  // Select candidates applying strict artist/album diversity (max 3 per artist, max 2 per album)
  const matchedTracks: PlayerTrack[] = [];
  const trackIds: string[] = [];
  const artistCounts = new Map<string, number>();
  const albumCounts = new Map<string, number>();
  const seenTrackIds = new Set<string>();

  const maxPerArtist = 3;
  const maxPerAlbum = 2;
  const targetSize = 25;

  for (const candidate of scoredTracks) {
    if (matchedTracks.length >= targetSize) break;
    if (seenTrackIds.has(candidate.id)) continue;

    const h = candidate.histMatch || history.find(entry => entry.id === candidate.id);
    if (!h) continue;

    const normArtist = (h.artist || candidate.artist || 'Unknown Artist').toLowerCase().trim();
    const normAlbum = (h.album || candidate.album || '').toLowerCase().trim();

    const currentArtCount = artistCounts.get(normArtist) || 0;
    if (currentArtCount >= maxPerArtist) continue;

    if (normAlbum) {
      const currentAlbCount = albumCounts.get(normAlbum) || 0;
      if (currentAlbCount >= maxPerAlbum) continue;
    }

    const durationSec = (h.durationMs ? h.durationMs / 1000 : h.duration) || 240;
    const rawArt = h.art || h.artwork || h.trackSnapshot?.art || '';

    trackIds.push(h.id);
    matchedTracks.push({
      id: h.id,
      title: h.title,
      artist: h.artist,
      art: rawArt,
      duration: durationSec,
      url: h.trackSnapshot?.url || '',
      album: h.album || h.trackSnapshot?.album || undefined,
      artistId: h.artistId || undefined,
      albumId: h.albumId || undefined,
      source: (h.trackSnapshot?.source || 'youtube') as any,
    });

    seenTrackIds.add(h.id);
    artistCounts.set(normArtist, currentArtCount + 1);
    if (normAlbum) {
      albumCounts.set(normAlbum, (albumCounts.get(normAlbum) || 0) + 1);
    }
  }

  // Separate consecutive tracks by same artist
  const separatedTracks = applyConsecutiveSeparation(matchedTracks, 4);

  const topArtistName = topArtists[0]?.name || 'You';
  const coverImage =
    pickDynamicSeedArtwork({
      tracks: separatedTracks,
      fallbackUrls: [artistCache?.[topArtistName]?.image],
      rotationSeed: history.length,
      size: 'card',
    }) || `aura://generated?name=${encodeURIComponent(topArtistName)}&type=playlist`;

  return {
    type: 'playlist',
    id: 'mix-made-for-you',
    title: 'Made For You',
    image: coverImage,
    score: 10.0,
    seedArtists: topArtists.slice(0, 5).map(a => a.name),
    reason: topArtistName !== 'You' ? `Your top rotation including ${topArtistName} and your most completed songs.` : 'Personal mix built from your most played, completed, and liked tracks.',
    confidence: 99,
    trackIds: separatedTracks.map(t => t.id),
    tracks: separatedTracks,
  };
}

/**
 * Separates tracks so no artist is repeated within the separation window
 */
export function applyConsecutiveSeparation(tracks: PlayerTrack[], separation: number = 4): PlayerTrack[] {
  if (tracks.length <= 1) return tracks;
  const result: PlayerTrack[] = [];
  const pool = [...tracks];

  while (pool.length > 0) {
    let foundIndex = -1;
    for (let i = 0; i < pool.length; i++) {
      const artist = pool[i].artist.toLowerCase().trim();
      let isWithinSeparation = false;
      const startLook = Math.max(0, result.length - (separation - 1));
      for (let j = startLook; j < result.length; j++) {
        if (result[j].artist.toLowerCase().trim() === artist) {
          isWithinSeparation = true;
          break;
        }
      }
      if (!isWithinSeparation) {
        foundIndex = i;
        break;
      }
    }

    if (foundIndex === -1) {
      foundIndex = 0;
    }

    const track = pool.splice(foundIndex, 1)[0];
    result.push(track);
  }
  return result;
}

/**
 * 2. DAILY MIX
 * Formula: 60% Favorite Content, 30% Similar Artists, 10% Discovery.
 */
export function generateDailyMixes(
  artistAffinities: Record<string, AffinityMetric>,
  history: HistoryEntry[],
  artistCache?: Record<string, { id: string; image: string }>,
  existingCandidates?: RecommendationSeed[]
): RecommendationSeed[] {
  const clusters = buildTasteClusters(artistAffinities, history, artistCache);
  const seeds: RecommendationSeed[] = [];
  const candidates = existingCandidates || [];

  for (let i = 0; i < 3; i++) {
    const cluster = clusters[i];
    const id = `daily-mix-${i + 1}`;
    
    let image = '';
    if (cluster && cluster.artists) {
      for (const artName of cluster.artists) {
        if (artistCache?.[artName]?.image) {
          image = artistCache[artName].image;
          break;
        }
      }
    }

    const trackIds: string[] = [];
    const tracks: PlayerTrack[] = [];
    const artistsInCluster = new Set((cluster?.artists || []).map(a => a.toLowerCase().trim()));
    
    // 60% from history matching cluster artists
    const historyMatches = history.filter(h => {
      const names = splitArtistNames(h.artist).map(s => s.toLowerCase().trim());
      return names.some(n => artistsInCluster.has(n));
    });
    
    const uniqueHistory = Array.from(new Map(historyMatches.map(h => [h.id, h])).values());
    const favoriteCount = Math.min(12, uniqueHistory.length);
    const favoriteTracks = uniqueHistory.slice(0, favoriteCount);

    for (const h of favoriteTracks) {
      trackIds.push(h.id);
      tracks.push({
        id: h.id,
        title: h.title,
        artist: h.artist,
        art: h.art || h.artwork || h.trackSnapshot?.art || '',
        duration: (h.durationMs ? h.durationMs / 1000 : h.duration) || 240,
        url: h.trackSnapshot?.url || '',
        album: h.album || h.trackSnapshot?.album || undefined,
        artistId: h.artistId || undefined,
        albumId: h.albumId || undefined,
        source: (h.trackSnapshot?.source || 'youtube') as any,
      });
    }

    // 30% from similar/catalog tracks
    const catalogMatches = catalogTracks.filter(t => 
      artistsInCluster.has(t.artist.toLowerCase().trim()) && !trackIds.includes(t.id)
    ).slice(0, 6);

    for (const t of catalogMatches) {
      trackIds.push(t.id);
      tracks.push({
        id: t.id,
        title: t.title,
        artist: t.artist,
        art: t.art,
        duration: t.durationSec || 240,
        url: '',
        albumId: t.albumId,
        artistId: t.artistId,
        source: 'local' as any,
      });
    }

    // 10% discovery tracks
    const discoveryTracks = candidates
      .filter(c => c.type === 'track' && !trackIds.includes(c.id))
      .slice(0, 3);
        
    for (const c of discoveryTracks) {
      trackIds.push(c.id);
      tracks.push({
        id: c.id,
        title: c.title,
        artist: c.artistName || c.title,
        art: c.image || '',
        duration: 240,
        url: '',
        source: 'youtube' as any,
      });
    }

    if (!image && tracks.length > 0 && tracks[0].art) {
      image = tracks[0].art;
    }

    seeds.push({
      type: 'playlist',
      id,
      title: cluster?.name || `Daily Mix ${i + 1}`,
      image: image || `aura://generated?name=${encodeURIComponent(cluster?.name || `Daily Mix ${i + 1}`)}&type=playlist`,
      score: cluster?.score || (10 - i),
      seedArtists: cluster?.artists || [],
      reason: cluster?.reason || '60% favorite content, 30% similar artists, 10% fresh discovery.',
      confidence: 90 - (i * 5),
      trackIds,
      tracks,
    });
  }

  return seeds;
}

/**
 * 3. ON REPEAT
 * Contains songs user cannot stop playing right now (high repeat count & recent velocity).
 */
export function generateOnRepeat(
  history: HistoryEntry[],
  trackAffinities: Record<string, AffinityMetric>
): RecommendationSeed | null {
  const fourteenDaysAgo = Date.now() - 14 * 24 * 60 * 60 * 1000;
  const recentHistory = history.filter(h => h.playedAt >= fourteenDaysAgo);

  const repeatCandidates = Object.keys(trackAffinities)
    .map(id => {
      const aff = trackAffinities[id];
      const recentPlays = recentHistory.filter(h => h.id === id).length;
      const repeats = aff.repeatCount || 0;
      const completions = aff.completionCount || 0;
      const velocityScore = (recentPlays * 5) + (repeats * 8) + (completions * 3) - (aff.skipCount * 4);
      return { id, aff, recentPlays, velocityScore };
    })
    .filter(item => item.recentPlays >= 2 || (item.aff.repeatCount || 0) >= 1 || (item.aff.playCount || 0) >= 4)
    .sort((a, b) => b.velocityScore - a.velocityScore)
    .slice(0, 25);

  if (repeatCandidates.length === 0) return null;

  const trackIds: string[] = [];
  const tracks: PlayerTrack[] = [];

  for (const item of repeatCandidates) {
    const h = history.find(entry => entry.id === item.id);
    if (h) {
      trackIds.push(h.id);
      tracks.push({
        id: h.id,
        title: h.title,
        artist: h.artist,
        art: h.art || h.artwork || h.trackSnapshot?.art || '',
        duration: (h.durationMs ? h.durationMs / 1000 : h.duration) || 240,
        url: h.trackSnapshot?.url || '',
        album: h.album || h.trackSnapshot?.album || undefined,
        artistId: h.artistId || undefined,
        albumId: h.albumId || undefined,
        source: (h.trackSnapshot?.source || 'youtube') as any,
      });
    }
  }

  const coverImage = tracks[0]?.art || `aura://generated?name=On%20Repeat&type=playlist`;

  return {
    type: 'playlist',
    id: 'mix-on-repeat',
    title: 'On Repeat',
    image: coverImage,
    score: 9.8,
    reason: 'The songs you cannot stop playing right now on heavy repeat.',
    confidence: 98,
    trackIds,
    tracks,
  };
}

/**
 * 4. REPEAT REWIND
 * Songs heavily played in past weeks/months but not played recently.
 */
export function generateRepeatRewind(
  history: HistoryEntry[],
  trackAffinities: Record<string, AffinityMetric>
): RecommendationSeed | null {
  const twentyOneDaysAgo = Date.now() - 21 * 24 * 60 * 60 * 1000;
  const recentTrackIds = new Set(history.filter(h => h.playedAt >= twentyOneDaysAgo).map(h => h.id));

  const rewindCandidates = Object.keys(trackAffinities)
    .map(id => {
      const aff = trackAffinities[id];
      const match = history.find(h => h.id === id);
      const isOld = match ? match.playedAt < twentyOneDaysAgo : true;
      const score = (aff.playCount * 3) + (aff.completionCount * 5) + ((aff.likedCount || 0) * 10);
      return { id, aff, match, isOld, score };
    })
    .filter(item => item.isOld && item.aff.playCount >= 2 && !recentTrackIds.has(item.id))
    .sort((a, b) => b.score - a.score)
    .slice(0, 25);

  if (rewindCandidates.length === 0) return null;

  const trackIds: string[] = [];
  const tracks: PlayerTrack[] = [];

  for (const item of rewindCandidates) {
    const h = item.match || history.find(entry => entry.id === item.id);
    if (h) {
      trackIds.push(h.id);
      tracks.push({
        id: h.id,
        title: h.title,
        artist: h.artist,
        art: h.art || h.artwork || h.trackSnapshot?.art || '',
        duration: (h.durationMs ? h.durationMs / 1000 : h.duration) || 240,
        url: h.trackSnapshot?.url || '',
        album: h.album || h.trackSnapshot?.album || undefined,
        artistId: h.artistId || undefined,
        albumId: h.albumId || undefined,
        source: (h.trackSnapshot?.source || 'youtube') as any,
      });
    }
  }

  const coverImage = tracks[0]?.art || `aura://generated?name=Repeat%20Rewind&type=playlist`;

  return {
    type: 'playlist',
    id: 'mix-repeat-rewind',
    title: 'Repeat Rewind',
    image: coverImage,
    score: 9.0,
    reason: 'Past favorites you used to play constantly. Time to bring them back.',
    confidence: 94,
    trackIds,
    tracks,
  };
}

/**
 * 5. DISCOVER WEEKLY
 * Recommends unplayed / lightly-played music and adjacent tracks matching user taste clusters.
 * Never outputs podcasts/links; pulls from real library signals when local catalog is empty.
 */
export function generateDiscoverWeekly(
  history: HistoryEntry[],
  artistAffinities: Record<string, AffinityMetric>,
  extraPool: PlayerTrack[] = [],
  rotationSeed: number = 0
): RecommendationSeed {
  const playedTrackIds = new Set(history.slice(0, 20).map(h => h.id));
  const topArtists = Object.keys(artistAffinities)
    .filter(k => artistAffinities[k].score > 0)
    .sort((a, b) => (artistAffinities[b].score || 0) - (artistAffinities[a].score || 0))
    .slice(0, 6);

  const discoveryTracks: PlayerTrack[] = [];
  const trackIds: string[] = [];
  const seen = new Set<string>();

  // 1. Prioritize extra real library/liked/downloaded tracks not recently played
  const combinedPool: PlayerTrack[] = [
    ...extraPool.filter(isMusicOnlyCandidate),
    ...catalogTracks
      .filter((t) => !playedTrackIds.has(t.id))
      .map((t) => ({
        id: t.id,
        title: t.title,
        artist: t.artist,
        art: t.art,
        duration: t.durationSec || 240,
        url: '',
        albumId: t.albumId,
        artistId: t.artistId,
        source: 'local' as any,
      })),
  ].filter((t) => !playedTrackIds.has(t.id));

  // 2. Also include older completed history tracks not played in top 20 if pool is thin
  if (combinedPool.length < 10) {
    for (const h of history.slice(12)) {
      if (!isMusicOnlyCandidate(h) || playedTrackIds.has(h.id) || h.skipped) continue;
      combinedPool.push({
        id: h.id,
        title: h.title,
        artist: h.artist,
        art: h.art || h.artwork || h.trackSnapshot?.art || '',
        duration: (h.durationMs ? h.durationMs / 1000 : h.duration) || 240,
        url: h.trackSnapshot?.url || '',
        album: h.album || h.trackSnapshot?.album || undefined,
        source: (h.trackSnapshot?.source || 'youtube') as any,
      });
    }
  }

  const offset = combinedPool.length > 0 ? Math.abs(rotationSeed) % combinedPool.length : 0;
  const rotatedPool = [...combinedPool.slice(offset), ...combinedPool.slice(0, offset)];

  for (const t of rotatedPool) {
    if (discoveryTracks.length >= 20) break;
    if (!t.id || seen.has(t.id)) continue;
    seen.add(t.id);
    trackIds.push(t.id);
    discoveryTracks.push(t);
  }

  const separated = applyConsecutiveSeparation(discoveryTracks, 4);
  const coverImage =
    pickDynamicSeedArtwork({
      tracks: separated,
      rotationSeed,
      size: 'card',
    }) || `aura://generated?name=Discover%20Weekly&type=playlist`;

  return {
    type: 'playlist',
    id: 'mix-discover-weekly',
    title: 'Discover Weekly',
    image: coverImage,
    score: 8.8,
    seedArtists: topArtists,
    reason: topArtists.length > 0
      ? `Fresh music inspired by ${topArtists.slice(0, 2).join(' & ')} outside your recent queue.`
      : 'Fresh music tracks tailored to your listening profile.',
    confidence: 88,
    trackIds: separated.map(t => t.id),
    tracks: separated,
  };
}

/**
 * 6. DEEP CUTS
 * Lesser-known songs from user's favorite artists and albums (non-top hits).
 */
export function generateDeepCuts(
  history: HistoryEntry[],
  artistAffinities: Record<string, AffinityMetric>,
  artistCache?: Record<string, { id: string; image: string }>,
  extraPool: PlayerTrack[] = [],
  rotationSeed: number = 0
): RecommendationSeed {
  const sortedArtists = Object.keys(artistAffinities)
    .sort((a, b) => (artistAffinities[b].score || 0) - (artistAffinities[a].score || 0))
    .slice(0, 5);

  const artistSet = new Set(sortedArtists.map((a) => a.toLowerCase().trim()));
  const recentTopIds = new Set(history.slice(0, 8).map((h) => h.id));

  const candidateTracks: PlayerTrack[] = [];
  const seen = new Set<string>();

  for (const h of history) {
    if (!isMusicOnlyCandidate(h) || seen.has(h.id) || recentTopIds.has(h.id) || h.skipped) continue;
    const names = splitArtistNames(h.artist).map((n) => n.toLowerCase().trim());
    if (artistSet.size === 0 || names.some((n) => artistSet.has(n))) {
      seen.add(h.id);
      candidateTracks.push({
        id: h.id,
        title: h.title,
        artist: h.artist,
        art: h.art || h.artwork || h.trackSnapshot?.art || '',
        duration: (h.durationMs ? h.durationMs / 1000 : h.duration) || 240,
        url: h.trackSnapshot?.url || '',
        album: h.album || h.trackSnapshot?.album || undefined,
        source: (h.trackSnapshot?.source || 'youtube') as any,
      });
    }
  }

  for (const extra of extraPool) {
    if (candidateTracks.length >= 20) break;
    if (!isMusicOnlyCandidate(extra) || seen.has(extra.id)) continue;
    const names = splitArtistNames(extra.artist).map((n) => n.toLowerCase().trim());
    if (artistSet.size === 0 || names.some((n) => artistSet.has(n))) {
      seen.add(extra.id);
      candidateTracks.push(extra);
    }
  }

  const offset = candidateTracks.length > 0 ? Math.abs(rotationSeed) % candidateTracks.length : 0;
  const rotated = [...candidateTracks.slice(offset), ...candidateTracks.slice(0, offset)].slice(0, 20);
  const separated = applyConsecutiveSeparation(rotated, 4);

  const topArtistName = sortedArtists[0] || 'Your Favorites';
  const coverImage =
    pickDynamicSeedArtwork({
      tracks: separated,
      fallbackUrls: [artistCache?.[topArtistName]?.image],
      rotationSeed,
      size: 'card',
    }) || `aura://generated?name=${encodeURIComponent(topArtistName)}&type=playlist`;

  return {
    type: 'playlist',
    id: 'mix-deep-cuts',
    title: 'Deep Cuts',
    image: coverImage,
    score: 8.5,
    seedArtists: sortedArtists,
    reason: `Hidden cuts and deeper tracks from ${topArtistName} and your favorite artists.`,
    confidence: 85,
    trackIds: separated.map(t => t.id),
    tracks: separated,
  };
}

/**
 * 7. CONTEXTUAL TIME MIXES
 * Adapts based on current time: Night Mix (10 PM-4 AM), Morning Energy (4 AM-11 AM), Focus Flow (11 AM-5 PM), Evening (5 PM-10 PM).
 */
export function generateContextualTimeMix(
  history: HistoryEntry[],
  activeHoursMap: Record<number, number> = {},
  extraPool: PlayerTrack[] = [],
  rotationSeed: number = 0
): RecommendationSeed {
  const hour = new Date().getHours();
  const isNight = hour >= 22 || hour < 4;
  const isMorning = hour >= 4 && hour < 11;
  const isAfternoon = hour >= 11 && hour < 17;

  const matchesWindow = (ts: number) => {
    const h = new Date(ts).getHours();
    if (isNight) return h >= 22 || h < 4;
    if (isMorning) return h >= 4 && h < 11;
    if (isAfternoon) return h >= 11 && h < 17;
    return h >= 17 && h < 22;
  };

  const windowTracks: PlayerTrack[] = [];
  const seen = new Set<string>();
  const toTrack = (h: HistoryEntry): PlayerTrack => ({
    id: h.id,
    title: h.title,
    artist: h.artist,
    art: h.art || h.artwork || h.trackSnapshot?.art || '',
    duration: (h.durationMs ? h.durationMs / 1000 : h.duration) || 240,
    url: h.trackSnapshot?.url || '',
    album: h.album || h.trackSnapshot?.album || undefined,
    source: (h.trackSnapshot?.source || 'youtube') as any,
  });

  for (const h of history) {
    if (windowTracks.length >= 20) break;
    if (!isMusicOnlyCandidate(h) || seen.has(h.id) || h.skipped) continue;
    if (matchesWindow(h.playedAt)) {
      seen.add(h.id);
      windowTracks.push(toTrack(h));
    }
  }

  for (const h of history) {
    if (windowTracks.length >= 20) break;
    if (!isMusicOnlyCandidate(h) || seen.has(h.id) || h.skipped) continue;
    seen.add(h.id);
    windowTracks.push(toTrack(h));
  }

  for (const extra of extraPool) {
    if (windowTracks.length >= 20) break;
    if (!isMusicOnlyCandidate(extra) || seen.has(extra.id)) continue;
    seen.add(extra.id);
    windowTracks.push(extra);
  }

  const offset = windowTracks.length > 0 ? Math.abs(rotationSeed) % windowTracks.length : 0;
  const rotated = [...windowTracks.slice(offset), ...windowTracks.slice(0, offset)];
  const separated = applyConsecutiveSeparation(rotated, 4);

  const dynamicArt = pickDynamicSeedArtwork({
    tracks: separated,
    rotationSeed,
    size: 'card',
  });

  if (isNight) {
    return {
      type: 'playlist',
      id: 'time-night',
      title: 'Night Mix',
      image: dynamicArt || 'aura://generated?name=Night%20Mix&type=playlist',
      score: 9.5,
      reason: 'Late-night chill beats and atmospheric sounds curated for your midnight listening session.',
      confidence: 96,
      trackIds: separated.map(t => t.id),
      tracks: separated,
    };
  } else if (isMorning) {
    return {
      type: 'playlist',
      id: 'time-morning',
      title: 'Morning Energy',
      image: dynamicArt || 'aura://generated?name=Morning%20Energy&type=playlist',
      score: 9.0,
      reason: 'Upbeat rhythms and energizing favorites to kickstart your day.',
      confidence: 92,
      trackIds: separated.map(t => t.id),
      tracks: separated,
    };
  } else if (isAfternoon) {
    return {
      type: 'playlist',
      id: 'time-chill',
      title: 'Focus & Flow Mix',
      image: dynamicArt || 'aura://generated?name=Focus%20Flow&type=playlist',
      score: 8.8,
      reason: 'Focused grooves, lo-fi rhythms, and melodic flow to keep you locked in.',
      confidence: 90,
      trackIds: separated.map(t => t.id),
      tracks: separated,
    };
  } else {
    return {
      type: 'playlist',
      id: 'time-evening',
      title: 'Evening Wind-Down',
      image: dynamicArt || 'aura://generated?name=Evening%20Wind%20Down&type=playlist',
      score: 9.0,
      reason: 'Smooth melodies and relaxing hits curated for your evening wind-down.',
      confidence: 93,
      trackIds: separated.map(t => t.id),
      tracks: separated,
    };
  }
}

/**
 * Legacy Helper: Generate "Because You Like" seeds from top artists
 */
export function generateBecauseYouLike(
  artistAffinities: Record<string, AffinityMetric>,
  history: HistoryEntry[],
  artistCache?: Record<string, { id: string; image: string }>,
  existingCandidates?: RecommendationSeed[],
  rotationSeed: number = 0
): RecommendationSeed[] {
  const sortedArtists = Object.keys(artistAffinities)
    .map((key) => ({ name: key, ...artistAffinities[key] }))
    .filter((a) => a.score >= 2)
    .sort((a, b) => b.score - a.score || b.playCount - a.playCount)
    .slice(0, 6);

  return sortedArtists.map((artist, idx) => {
    const clean = artist.name.toLowerCase().trim();
    const artistTracks: PlayerTrack[] = history
      .filter((h) => isMusicOnlyCandidate(h) && splitArtistNames(h.artist).some((n) => n.toLowerCase().trim() === clean))
      .slice(0, 15)
      .map((h) => ({
        id: h.id,
        title: h.title,
        artist: h.artist,
        art: h.art || h.artwork || h.trackSnapshot?.art || '',
        duration: (h.durationMs ? h.durationMs / 1000 : h.duration) || 240,
        url: h.trackSnapshot?.url || '',
        album: h.album || h.trackSnapshot?.album || undefined,
        source: (h.trackSnapshot?.source || 'youtube') as any,
      }));

    const image =
      pickDynamicSeedArtwork({
        tracks: artistTracks,
        fallbackUrls: [artistCache?.[artist.name]?.image],
        rotationSeed: rotationSeed + idx,
        size: 'album',
      }) || `aura://generated?name=${encodeURIComponent(artist.name)}&type=artist`;

    return {
      type: 'artist',
      id: `byl-${artist.name.toLowerCase().replace(/\s+/g, '-')}`,
      title: `Because You Like ${artist.name}`,
      image,
      score: artist.score,
      seedArtists: [artist.name],
      trackIds: artistTracks.map(t => t.id),
      tracks: artistTracks,
      reason: `Based on your recent completions and plays of ${artist.name}.`,
      confidence: 90,
    };
  });
}

/**
 * Legacy Helper: Generate "Rediscover" seeds
 */
export function generateRediscover(
  history: HistoryEntry[]
): RecommendationSeed[] {
  const oneDayAgo = Date.now() - 24 * 60 * 60 * 1000;
  const recentIds = new Set(history.slice(0, 10).map((h) => h.id));
  
  const candidates = history
    .filter((h) => h.playedAt < oneDayAgo && (h.completionRatio >= 0.8 || !h.skipped))
    .filter((h) => !recentIds.has(h.id));

  const seen = new Set<string>();
  const seeds: RecommendationSeed[] = [];

  for (const entry of candidates) {
    if (seen.has(entry.id)) continue;
    seen.add(entry.id);

    seeds.push({
      type: 'track',
      id: entry.id,
      title: entry.title,
      artistName: entry.artist,
      image: entry.art || undefined,
      score: entry.completionRatio * 5,
      reason: `Based on a song you completed ${Math.round(entry.completionRatio * 100)}% of in the past.`,
      confidence: Math.round(entry.completionRatio * 100),
    });
  }

  return seeds.slice(0, 10);
}

/**
 * Legacy Helper: Generate "Recently Loved" seeds
 */
export function generateRecentlyLoved(
  history: HistoryEntry[],
  trackAffinities: Record<string, AffinityMetric>
): RecommendationSeed[] {
  const seeds: RecommendationSeed[] = [];

  const lovedTracks = Object.keys(trackAffinities)
    .map((id) => ({ id, ...trackAffinities[id] }))
    .filter((t) => t.playCount >= 2 && t.skipCount === 0)
    .sort((a, b) => b.score - a.score || b.playCount - a.playCount);

  for (const track of lovedTracks) {
    const match = history.find((h) => h.id === track.id);
    if (!match) continue;
    
    seeds.push({
      type: 'track',
      id: track.id,
      title: match.title,
      artistName: match.artist,
      image: match.art || undefined,
      score: track.score,
      reason: `Because you played this track ${track.playCount} times recently without skipping.`,
      confidence: 95,
    });
  }

  return seeds.slice(0, 10);
}

/**
 * Generate "Hidden Gems" seeds
 */
export function generateHiddenGems(
  trackAffinities: Record<string, AffinityMetric>,
  history: HistoryEntry[],
  excludeTrackIds: Set<string>
): RecommendationSeed[] {
  const candidates: RecommendationSeed[] = [];

  for (const trackId of Object.keys(trackAffinities)) {
    if (excludeTrackIds.has(trackId)) continue;

    const affinity = trackAffinities[trackId];
    if (!affinity) continue;

    const playCount = affinity.playCount || 0;
    const completionCount = affinity.completionCount || 0;
    const completionRate = playCount > 0 ? completionCount / playCount : 0;

    if (completionRate >= 0.80 && playCount >= 2) {
      const match = history.find((h) => h.id === trackId) || catalogTracks.find((t) => t.id === trackId);
      const title = match?.title || trackId;
      const artistName = match?.artist || 'Unknown Artist';
      const image = match?.art || undefined;

      const score = (completionRate * 8) + (affinity.likedCount ? 10 : 0) + Math.min(playCount, 15);
      const confidence = Math.min(100, Math.round((completionRate * 60) + (Math.min(playCount, 20) * 2)));

      candidates.push({
        type: 'track',
        id: trackId,
        title,
        artistName,
        image,
        score,
        reason: 'One of your most loved overlooked tracks',
        confidence,
        seedArtists: splitArtistNames(artistName),
      });
    }
  }

  candidates.sort((a, b) => b.score - a.score);
  return candidates.slice(0, 20);
}

/**
 * Generate "Forgotten Favorites" seeds
 */
export function generateForgottenFavorites(
  trackAffinities: Record<string, AffinityMetric>,
  history: HistoryEntry[],
  forgottenFavoritesShownAt: Record<string, number> = {}
): RecommendationSeed[] {
  const candidates: RecommendationSeed[] = [];
  const cooldownPeriodMs = 14 * 24 * 60 * 60 * 1000;

  for (const trackId of Object.keys(trackAffinities)) {
    const lastSurfaced = forgottenFavoritesShownAt[trackId] || 0;
    if (Date.now() - lastSurfaced < cooldownPeriodMs) continue;

    const affinity = trackAffinities[trackId];
    if (!affinity || (affinity.playCount || 0) < 3) continue;

    const playCount = affinity.playCount || 0;
    const lastPlayedEntry = history.find((h) => h.id === trackId);
    const lastPlayedTime = lastPlayedEntry ? lastPlayedEntry.playedAt : 0;
    const daysSinceLastPlayed = (Date.now() - lastPlayedTime) / (24 * 60 * 60 * 1000);

    if (daysSinceLastPlayed > 20) {
      const match = history.find((h) => h.id === trackId) || catalogTracks.find((t) => t.id === trackId);
      const title = match?.title || trackId;
      const artistName = match?.artist || 'Unknown Artist';
      const image = match?.art || undefined;

      const completionCount = affinity.completionCount || 0;
      const completionRate = playCount > 0 ? completionCount / playCount : 0;

      const score = (playCount * 2) + (completionRate * 10) + (daysSinceLastPlayed / 10);
      const confidence = Math.min(100, Math.round((completionRate * 60) + (Math.min(playCount, 20) * 2)));

      candidates.push({
        type: 'track',
        id: trackId,
        title,
        artistName,
        image,
        score,
        reason: 'You used to play this a lot',
        confidence,
        seedArtists: splitArtistNames(artistName),
      });
    }
  }

  candidates.sort((a, b) => b.score - a.score);
  return candidates.slice(0, 20);
}

