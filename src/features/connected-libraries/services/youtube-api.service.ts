import { fetchWithTimeout } from '@/src/features/network/utils/fetch-with-timeout';
import type { PlayerTrack } from '../../player/types/player';
import type { ConnectedPlaylist, ExternalTrack } from '../types/provider';
import { GoogleAuthService } from './google-auth.service';

const YOUTUBE_API_BASE = 'https://www.googleapis.com/youtube/v3';

export interface YouTubeApiResponse<T> {
  data: T | null;
  error?: string;
  status: number;
  isAuthExpired?: boolean;
}

/**
 * Parses ISO 8601 duration strings (e.g. PT3M45S, PT1H2M10S) to milliseconds
 */
export function parseIsoDurationToMs(isoDuration?: string): number | undefined {
  if (!isoDuration) return undefined;
  const match = isoDuration.match(/PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/);
  if (!match) return undefined;
  const hours = parseInt(match[1] || '0', 10);
  const minutes = parseInt(match[2] || '0', 10);
  const seconds = parseInt(match[3] || '0', 10);
  return (hours * 3600 + minutes * 60 + seconds) * 1000;
}

/**
 * Splits an array into chunks of specified maximum size
 */
function chunkArray<T>(array: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < array.length; i += size) {
    chunks.push(array.slice(i, i + size));
  }
  return chunks;
}

export const YOUTUBE_MY_RATING_LIKES_ID = '__yt_my_rating_likes__';
export const YOUTUBE_LIKED_MUSIC_TITLE = 'Liked Music';
export const YOUTUBE_LIKED_MUSIC_SOURCE = 'Newest liked first • YouTube & YouTube Music';

// YouTube returns 50 likes per page. 3,000 keeps the saved list well inside Android's storage limits.
const MAX_LIKES_PAGES = 60;
const RETRY_DELAYS_MS = [400, 1200];

const MUSIC_CATEGORY = '10';
const MAX_SONG_MS = 15 * 60 * 1000;
const MUSIC_CHANNEL = /(\s-\sTopic|VEVO)$|\b(music|musics|records|recordings)\b/i;
const MUSIC_TITLE =
  /\bofficial\s+(?:(?:music|lyrics?|lyrical|hd|4k|full)\s+)*(?:video|audio|song|visuali[sz]er)\b|\blyric(?:s|al)?\b|\b(?:video|audio|full)\s+song\b|\b(?:remix|slowed|reverb|unplugged)\b|\b(?:ft|feat)\./i;
const NOT_MUSIC_TITLE =
  /\b(?:trailer|teaser|reaction|podcast|interview|vlog|tutorial|review|gameplay|making of|behind the scenes)\b/i;

/**
 * Uploaders often file songs under Entertainment or People, so the category alone misses them.
 * Returns the music category when the channel or title clearly marks a song.
 */
function songCategory(
  categoryId: string | undefined,
  channel: string | undefined,
  title: string | undefined,
  durationMs: number | undefined
): string | undefined {
  if (categoryId === MUSIC_CATEGORY || !durationMs || durationMs > MAX_SONG_MS) return categoryId;
  if (NOT_MUSIC_TITLE.test(title || '')) return categoryId;
  return MUSIC_CHANNEL.test((channel || '').trim()) || MUSIC_TITLE.test(title || '')
    ? MUSIC_CATEGORY
    : categoryId;
}

/** Verified YouTube entries already carry a playable video ID and duration, so no search is needed. */
export function toImportedYouTubeTrack(external: ExternalTrack): PlayerTrack | null {
  if (!/^[a-zA-Z0-9_-]{6,}$/.test(external.externalId) || typeof external.durationMs !== 'number') {
    return null;
  }
  return {
    id: external.externalId,
    title: external.title || 'Unknown Title',
    artist: external.artist || 'Unknown Artist',
    art: external.artworkUrl || '',
    url: '', // Resolved on demand by AuraPlayer stream resolver
    duration: external.durationMs,
    album: external.album,
    source: 'ytmusic_imported',
  };
}

export function filterYouTubeLikedMusic(tracks: ExternalTrack[]): ExternalTrack[] {
  const seen = new Set<string>();
  return tracks.filter((track) => {
    if (track.categoryId !== MUSIC_CATEGORY || track.isAvailable === false || seen.has(track.externalId)) {
      return false;
    }
    seen.add(track.externalId);
    return true;
  });
}

function cleanYouTubeArtistName(rawArtist?: string): string {
  const trimmed = (rawArtist || '').trim();
  if (!trimmed) return 'Unknown Artist';
  return trimmed.replace(/\s*-\s*Topic$/i, '').trim() || trimmed;
}

function pickThumbnailUrl(thumbnails: any): string {
  return (
    thumbnails?.maxres?.url ||
    thumbnails?.standard?.url ||
    thumbnails?.high?.url ||
    thumbnails?.medium?.url ||
    thumbnails?.default?.url ||
    ''
  );
}

const UNREACHABLE = "Couldn't reach YouTube. Check your connection and try again.";

export class YouTubeApiService {
  /**
   * Authenticated request helper with automatic 401 cache invalidation and retry
   */
  private static async request<T>(
    endpoint: string,
    retryCount = 0
  ): Promise<YouTubeApiResponse<T>> {
    const session = await GoogleAuthService.getSession();
    const token = session.token;
    if (session.token === null && session.reason === 'unreachable') {
      return { data: null, error: UNREACHABLE, status: 0 };
    }
    if (!token) {
      return {
        data: null,
        error: 'Not authenticated with YouTube Music.',
        status: 401,
        isAuthExpired: true,
      };
    }

    try {
      const url = endpoint.startsWith('http') ? endpoint : `${YOUTUBE_API_BASE}${endpoint}`;
      const response = await fetchWithTimeout(url, {
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'application/json',
        },
      });

      // 401 Unauthorized: token in Android cache is stale or revoked
      if (response.status === 401 && retryCount === 0) {
        if (__DEV__) {
          console.log('[YouTubeAPI] 401 received, clearing cached token and retrying');
        }
        await GoogleAuthService.clearCachedAccessToken(token);
        return this.request<T>(endpoint, retryCount + 1);
      }

      if (response.status === 401) {
        return {
          data: null,
          error: 'YouTube session expired. Please re-authenticate.',
          status: 401,
          isAuthExpired: true,
        };
      }

      if (response.status === 403) {
        const errJson = await response.json().catch(() => null);
        const reason = errJson?.error?.errors?.[0]?.reason || 'forbidden';
        if (__DEV__) {
          console.warn('[YouTubeAPI] 403 Forbidden:', reason);
        }
        return {
          data: null,
          error: /quota|rateLimit/i.test(reason)
            ? 'YouTube has reached its limit for today. It will update again later.'
            : "YouTube didn't allow this. Sign in again and allow access to your library.",
          status: 403,
        };
      }

      if (!response.ok) {
        if (__DEV__) {
          console.warn(`[YouTubeAPI] Request failed with status ${response.status}`);
        }
        return {
          data: null,
          error: response.status === 429 || response.status >= 500
            ? 'YouTube is having trouble right now. Try again in a little while.'
            : `YouTube could not answer (${response.status}).`,
          status: response.status,
        };
      }

      const json = await response.json();
      return { data: json, status: response.status };
    } catch (err: any) {
      if (__DEV__) {
        console.warn('[YouTubeAPI] Network exception:', err?.message || err);
      }
      return {
        data: null,
        error: UNREACHABLE,
        status: 0,
      };
    }
  }

  /** Retries brief network and server failures so one bad response cannot shorten a list. */
  private static async requestPage<T>(endpoint: string): Promise<YouTubeApiResponse<T>> {
    let res = await this.request<T>(endpoint);
    for (const delay of RETRY_DELAYS_MS) {
      if (!res.error || !(res.status === 0 || res.status === 429 || res.status >= 500)) break;
      await new Promise((resolve) => setTimeout(resolve, delay));
      res = await this.request<T>(endpoint);
    }
    return res;
  }

  /**
   * Fetches user-owned playlists (playlists created by the authenticated channel)
   */
  static async fetchUserPlaylists(): Promise<{
    playlists: ConnectedPlaylist[];
    error?: string;
    isAuthExpired?: boolean;
  }> {
    const playlists: ConnectedPlaylist[] = [];
    let pageToken: string | undefined = undefined;

    try {
      do {
        const queryParams = new URLSearchParams({
          part: 'snippet,contentDetails',
          mine: 'true',
          maxResults: '50',
        });
        if (pageToken) {
          queryParams.set('pageToken', pageToken);
        }

        const res = await this.request<any>(`/playlists?${queryParams.toString()}`);
        if (res.isAuthExpired) {
          return { playlists: [], error: res.error, isAuthExpired: true };
        }
        if (res.error && playlists.length === 0) {
          return { playlists: [], error: res.error };
        }

        const items = res.data?.items || [];
        for (const item of items) {
          if (!item.id || !item.snippet) continue;

          const snippet = item.snippet;
          const contentDetails = item.contentDetails;

          const thumb =
            snippet.thumbnails?.high?.url ||
            snippet.thumbnails?.medium?.url ||
            snippet.thumbnails?.default?.url ||
            '';

          playlists.push({
            providerId: 'ytmusic',
            externalId: item.id,
            title: snippet.title || 'Untitled Playlist',
            coverUrl: thumb,
            trackCount: contentDetails?.itemCount || 0,
            externalUrl: `https://music.youtube.com/playlist?list=${item.id}`,
            lastSyncedAt: Date.now(),
          });
        }

        pageToken = res.data?.nextPageToken;
      } while (pageToken);

      return { playlists };
    } catch (err: any) {
      return { playlists, error: err?.message || 'Failed to fetch user playlists.' };
    }
  }

  /**
   * Fetches items from a specific playlist with paginated playlistItems and batched
   * video metadata for duration, category, and availability checks.
   */
  static async fetchPlaylistTracks(
    externalPlaylistId: string,
    options: { maxPages?: number } = {}
  ): Promise<{
    tracks: ExternalTrack[];
    unavailableCount?: number;
    totalResults?: number;
    hasMore?: boolean;
    error?: string;
    isAuthExpired?: boolean;
  }> {
    if (externalPlaylistId === YOUTUBE_MY_RATING_LIKES_ID) {
      return this.fetchLikedVideosByRating(options);
    }

    const rawItems: any[] = [];
    let pageToken: string | undefined = undefined;
    const maxPages = options.maxPages ?? 10;
    let pageCount = 0;
    let unavailableCount = 0;
    let totalResults: number | undefined;

    try {
      // Step 1: Fetch paginated playlistItems (pages of 50)
      do {
        const queryParams = new URLSearchParams({
          part: 'snippet,contentDetails',
          playlistId: externalPlaylistId,
          maxResults: '50',
        });
        if (pageToken) {
          queryParams.set('pageToken', pageToken);
        }

        const res = await this.requestPage<any>(`/playlistItems?${queryParams.toString()}`);
        if (res.isAuthExpired) {
          return { tracks: [], error: res.error, isAuthExpired: true };
        }
        // A list that stops halfway would replace a complete saved one.
        if (res.error) {
          return { tracks: [], error: res.error };
        }

        if (totalResults === undefined && typeof res.data?.pageInfo?.totalResults === 'number') {
          totalResults = res.data.pageInfo.totalResults;
        }

        const items = res.data?.items || [];
        for (const item of items) {
          const videoId =
            item.snippet?.resourceId?.videoId || item.contentDetails?.videoId;
          const title = item.snippet?.title;

          // Exclude deleted and private videos
          if (
            !videoId ||
            !title ||
            title === 'Private video' ||
            title === 'Deleted video'
          ) {
            unavailableCount++;
            continue;
          }

          rawItems.push(item);
        }

        pageToken = res.data?.nextPageToken;
        pageCount++;
      } while (pageToken && pageCount < maxPages);

      const hasMore = Boolean(pageToken);

      // Step 2: Batch fetch video details (duration, category, privacy status) in chunks of 50
      const videoIds = rawItems.map(
        (i) => i.snippet?.resourceId?.videoId || i.contentDetails?.videoId
      );
      const chunks = chunkArray(videoIds, 50);
      const videoDetailsMap = new Map<
        string,
        { durationMs?: number; categoryId?: string; channelTitle?: string; available: boolean }
      >();

      for (const batch of chunks) {
        if (batch.length === 0) continue;
        const videoRes = await this.requestPage<any>(
          `/videos?part=snippet,contentDetails,status&id=${batch.join(',')}&maxResults=50`
        );
        if (videoRes.isAuthExpired) {
          return { tracks: [], error: videoRes.error, isAuthExpired: true };
        }
        if (videoRes.error) {
          return { tracks: [], error: videoRes.error };
        }
        if (videoRes.data?.items) {
          for (const v of videoRes.data.items) {
            if (!v.id) continue;
            const privacyStatus = v.status?.privacyStatus;
            const uploadStatus = v.status?.uploadStatus;
            const available =
              privacyStatus !== 'private' &&
              uploadStatus !== 'rejected' &&
              uploadStatus !== 'deleted';
            videoDetailsMap.set(v.id, {
              durationMs: parseIsoDurationToMs(v.contentDetails?.duration),
              categoryId: v.snippet?.categoryId,
              channelTitle: v.snippet?.channelTitle,
              available,
            });
          }
        }
      }

      // Step 3: Map available items to ExternalTrack while preserving exact API order (latest first for likes)
      const tracks: ExternalTrack[] = [];
      for (const item of rawItems) {
        const snippet = item.snippet;
        const videoId =
          snippet.resourceId?.videoId || item.contentDetails?.videoId;
        const details = videoDetailsMap.get(videoId);

        if (videoDetailsMap.size > 0 && (!details || !details.available)) {
          unavailableCount++;
          continue;
        }

        const thumb = pickThumbnailUrl(snippet.thumbnails);
        const artist = cleanYouTubeArtistName(
          snippet.videoOwnerChannelTitle ||
            details?.channelTitle ||
            snippet.channelTitle
        );

        tracks.push({
          externalId: videoId,
          title: snippet.title ? snippet.title.trim() : 'Unknown Title',
          artist,
          artworkUrl: thumb,
          providerId: 'ytmusic',
          durationMs: details?.durationMs,
          externalUrl: `https://www.youtube.com/watch?v=${videoId}`,
          likedAt: snippet.publishedAt || item.contentDetails?.videoPublishedAt,
          categoryId: songCategory(
            details?.categoryId,
            snippet.videoOwnerChannelTitle || details?.channelTitle,
            snippet.title,
            details?.durationMs
          ),
          isAvailable: true,
        });
      }

      return { tracks, unavailableCount, totalResults, hasMore };
    } catch (err: any) {
      return { tracks: [], error: err?.message || 'Failed to fetch playlist tracks.' };
    }
  }

  /**
   * Direct fallback using /videos?myRating=like when a channel does not expose relatedPlaylists.likes.
   */
  private static async fetchLikedVideosByRating(
    options: { maxPages?: number } = {}
  ): Promise<{
    tracks: ExternalTrack[];
    unavailableCount?: number;
    totalResults?: number;
    hasMore?: boolean;
    error?: string;
    isAuthExpired?: boolean;
  }> {
    const tracks: ExternalTrack[] = [];
    let pageToken: string | undefined;
    let pageCount = 0;
    const maxPages = options.maxPages ?? 10;
    let unavailableCount = 0;
    let totalResults: number | undefined;

    try {
      do {
        const params = new URLSearchParams({
          part: 'snippet,contentDetails,status',
          myRating: 'like',
          maxResults: '50',
        });
        if (pageToken) params.set('pageToken', pageToken);

        const res = await this.requestPage<any>(`/videos?${params.toString()}`);
        if (res.isAuthExpired) {
          return { tracks: [], error: res.error, isAuthExpired: true };
        }
        if (res.error) {
          return { tracks: [], error: res.error };
        }
        if (totalResults === undefined && typeof res.data?.pageInfo?.totalResults === 'number') {
          totalResults = res.data.pageInfo.totalResults;
        }

        for (const item of res.data?.items || []) {
          const privacyStatus = item.status?.privacyStatus;
          const uploadStatus = item.status?.uploadStatus;
          if (!item.id || privacyStatus === 'private' || uploadStatus === 'rejected' || uploadStatus === 'deleted') {
            unavailableCount++;
            continue;
          }
          const snippet = item.snippet || {};
          const durationMs = parseIsoDurationToMs(item.contentDetails?.duration);
          tracks.push({
            externalId: item.id,
            title: snippet.title ? snippet.title.trim() : 'Unknown Title',
            artist: cleanYouTubeArtistName(snippet.channelTitle),
            artworkUrl: pickThumbnailUrl(snippet.thumbnails),
            providerId: 'ytmusic',
            durationMs,
            externalUrl: `https://www.youtube.com/watch?v=${item.id}`,
            likedAt: snippet.publishedAt,
            categoryId: songCategory(snippet.categoryId, snippet.channelTitle, snippet.title, durationMs),
            isAvailable: true,
          });
        }

        pageToken = res.data?.nextPageToken;
        pageCount++;
      } while (pageToken && pageCount < maxPages);

      return { tracks, unavailableCount, totalResults, hasMore: Boolean(pageToken) };
    } catch (err: any) {
      return { tracks: [], error: err?.message || 'Failed to fetch liked videos.' };
    }
  }

  /**
   * Fetches the authenticated account's YouTube Liked collection using Google's
   * documented read-only Data API v3 (`channels?mine=true` relatedPlaylists.likes
   * with paginated `playlistItems` + `/videos`, or `/videos?myRating=like` fallback).
   *
   * Both endpoints return account-wide likes. Use YouTube's Music category
   * to select tracks while retaining the order returned by the API.
   */
  static async fetchLikedCollection(
    options: { maxPages?: number } = {}
  ): Promise<{
    playlist: ConnectedPlaylist | null;
    error?: string;
    isAuthExpired?: boolean;
  }> {
    try {
      const channelRes = await this.request<any>(
        '/channels?part=contentDetails,snippet&mine=true'
      );
      if (channelRes.isAuthExpired) {
        return { playlist: null, error: channelRes.error, isAuthExpired: true };
      }

      const likesPlaylistId: string | undefined =
        channelRes.data?.items?.[0]?.contentDetails?.relatedPlaylists?.likes;

      let targetId = likesPlaylistId || YOUTUBE_MY_RATING_LIKES_ID;
      let tracksRes = await this.fetchPlaylistTracks(targetId, {
        maxPages: options.maxPages ?? MAX_LIKES_PAGES,
      });

      if (tracksRes.isAuthExpired) {
        return { playlist: null, error: tracksRes.error, isAuthExpired: true };
      }

      // If channel's relatedPlaylists.likes playlist ID failed or returned empty (e.g. private LL restriction),
      // automatically fall back to /videos?myRating=like so likes still load reliably.
      if (targetId !== YOUTUBE_MY_RATING_LIKES_ID && (tracksRes.error || tracksRes.tracks.length === 0)) {
        const ratingRes = await this.fetchLikedVideosByRating({ maxPages: options.maxPages ?? MAX_LIKES_PAGES });
        if (ratingRes.isAuthExpired) {
          return { playlist: null, error: ratingRes.error, isAuthExpired: true };
        }
        if (ratingRes.tracks.length > 0 || !tracksRes.error) {
          tracksRes = ratingRes;
          targetId = YOUTUBE_MY_RATING_LIKES_ID;
        }
      }

      if (tracksRes.error && tracksRes.tracks.length === 0) {
        return { playlist: null, error: tracksRes.error };
      }

      const tracks = filterYouTubeLikedMusic(tracksRes.tracks);

      if (__DEV__) {
        console.log(
          `[YouTubeAPI] Likes fetched (${targetId}): music=${tracks.length}, unavailable=${tracksRes.unavailableCount || 0}`
        );
      }

      const playlist: ConnectedPlaylist = {
        providerId: 'ytmusic',
        externalId: targetId,
        title: YOUTUBE_LIKED_MUSIC_TITLE,
        coverUrl: tracks.find((track) => track.artworkUrl)?.artworkUrl || '',
        trackCount: tracks.length,
        externalUrl: 'https://music.youtube.com/playlist?list=LM',
        lastSyncedAt: Date.now(),
        tracks,
        kind: 'likes',
        unavailableCount: tracksRes.unavailableCount || 0,
        otherVideoCount: tracksRes.tracks.length - tracks.length,
        sourceLabel: YOUTUBE_LIKED_MUSIC_SOURCE,
        sortOrder: 'latest_first',
      };

      return { playlist };
    } catch (err: any) {
      return {
        playlist: null,
        error: err?.message || 'Failed to fetch liked collection.',
      };
    }
  }
}
