import { Platform } from "react-native";
import { PlayerTrack, RepeatMode } from "../types/player";
import { AuraPlayer, isNativeCoreAvailable } from "../../../services/native-core";
import { extractRawArtworkUrl } from "../utils/track-identity";
import { pendingSession } from "./pending-session";
import { playbackProgress } from "./playback-progress";

/**
 * PlaybackService - Decoupled wrapper for the Native AuraPlayer.
 * Replaces react-native-track-player and FastAPI resolution.
 */
export class PlaybackService {
  private static isReordering = false;

  static isReorderingQueue(): boolean {
    return this.isReordering;
  }

  static setReordering(val: boolean) {
    this.isReordering = val;
  }

  static setupPlayer() {
    // Native player is initialized automatically on the Kotlin side
  }

  static getLocalTrackUri(track: PlayerTrack): string | null {
    return [track.url, track.id].find((uri) => /^(file|content):\/\//.test(uri ?? "")) ?? null;
  }

  /**
   * Loads a track and starts playback.
   * Hands off videoId to the native AuraPlayer for internal resolution and playback.
   */
  static async loadTrack(track: PlayerTrack, queue: PlayerTrack[] = [], startIndex: number = -1): Promise<void> {
    // Any explicit load replaces a queue restored from the last launch.
    pendingSession.clear();
    if (Platform.OS === "web") return;

    if (!isNativeCoreAvailable() || !AuraPlayer) {
      console.warn("AuraPlayer native core is not available. Ensure Expo modules are compiled.");
      return;
    }

    try {
      // Pass the entire queue IDs and complete metadata to the native layer
      if (queue.length > 0) {
        AuraPlayer.setQueue(queue.map(t => t.id));
        if (typeof AuraPlayer.saveTracksMetadata === 'function') {
          AuraPlayer.saveTracksMetadata(
            queue.map(t => ({
              id: t.id,
              title: t.title,
              artist: t.artist || 'Unknown Artist',
              album: t.album || null,
              // FIX #6: Use 0 (unknown) instead of invented 240s. Native ExoPlayer
              // will report the real duration via durationMs in onPlaybackStateChanged.
              duration: t.duration ? Number(t.duration) : 0,
              art: extractRawArtworkUrl(t) || null,
            }))
          );
        }
      }

      // Instruct native player to resolve and play the track ID
      const rawArt = extractRawArtworkUrl(track);
      AuraPlayer.saveTrackMetadata(
        track.id,
        track.title,
        track.artist || 'Unknown Artist',
        track.album || null,
        track.duration ? Number(track.duration) : 0,
        rawArt || null
      );
      
      AuraPlayer.playTrack(track.id, this.getLocalTrackUri(track));
    } catch (error) {
      console.error("[PlaybackService] Failed to load track natively:", error);
    }
  }

  /** Loads a restored queue into native. Does nothing when no track is at that index. */
  private static async startPending(index: number, positionMs: number): Promise<void> {
    const session = pendingSession.get();
    const track = session?.queue[index];
    if (!session || !track) return;
    const { queue } = session;
    const load = this.loadTrack(track, queue, index);
    pendingSession.resumeAt(track.id, positionMs);
    await load;
  }

  static async play(): Promise<void> {
    const pending = pendingSession.get();
    if (pending) return this.startPending(pending.index, pending.positionMs);
    if (AuraPlayer) AuraPlayer.resume();
  }

  static async skipToNext(): Promise<void> {
    const pending = pendingSession.get();
    if (pending) {
      const next = pending.index + 1;
      return this.startPending(pending.repeatMode === "queue" ? next % pending.queue.length : next, 0);
    }
    if (AuraPlayer) AuraPlayer.skipNext();
  }

  static async skipToPrevious(): Promise<void> {
    const pending = pendingSession.get();
    if (pending) {
      // Matches AuraPlayer.skipPrevious: restart the track when it is more than 3 seconds in.
      if (pending.positionMs > 3000) return this.startPending(pending.index, 0);
      const last = pending.repeatMode === "queue" ? pending.queue.length - 1 : 0;
      return this.startPending(pending.index > 0 ? pending.index - 1 : last, 0);
    }
    if (AuraPlayer) AuraPlayer.skipPrevious();
  }

  static async pause(): Promise<void> {
    if (AuraPlayer) AuraPlayer.pause();
  }

  static async seek(positionMs: number): Promise<void> {
    const pending = pendingSession.get();
    if (pending) {
      pending.positionMs = Math.max(0, positionMs);
      playbackProgress.positionMs.value = pending.positionMs;
      return;
    }
    if (AuraPlayer) AuraPlayer.seekTo(positionMs);
  }

  static async getPosition(): Promise<number> {
    if (!AuraPlayer) return 0;
    try {
      const state = await AuraPlayer.getState();
      return state.positionMs / 1000;
    } catch (e) {
      return 0;
    }
  }

  static async getDuration(): Promise<number> {
    if (!AuraPlayer) return 0;
    try {
      const state = await AuraPlayer.getState();
      return state.durationMs / 1000;
    } catch (e) {
      return 0;
    }
  }

  static async reset(): Promise<void> {
    pendingSession.clear();
    if (AuraPlayer) AuraPlayer.stop();
  }

  static async setRepeatMode(mode: string): Promise<void> {
    const pending = pendingSession.get();
    if (pending) pending.repeatMode = mode as RepeatMode;
    if (AuraPlayer) AuraPlayer.setRepeatMode(mode);
  }

  static async setVolume(volume: number): Promise<void> {
    if (AuraPlayer) AuraPlayer.setVolume(volume);
  }

  static async syncQueue(queue: PlayerTrack[], activeIndex: number = -1) {
    const pending = pendingSession.get();
    if (pending) {
      pending.queue = queue;
      if (activeIndex >= 0) pending.index = activeIndex;
    }
    if (AuraPlayer && queue.length > 0) {
      AuraPlayer.setQueue(queue.map(t => t.id));
      if (typeof AuraPlayer.saveTracksMetadata === 'function') {
        AuraPlayer.saveTracksMetadata(
          queue.map(t => ({
            id: t.id,
            title: t.title,
            artist: t.artist || 'Unknown Artist',
            album: t.album || null,
            // FIX #6: Use 0 (unknown) instead of invented 240s.
            duration: t.duration ? Number(t.duration) : 0,
            art: extractRawArtworkUrl(t) || null,
          }))
        );
      }
    }
  }

  static async appendQueue(tracks: PlayerTrack[]) {
    const pending = pendingSession.get();
    if (pending) pending.queue = [...pending.queue, ...tracks];
    if (!AuraPlayer || tracks.length === 0) return;
    if (typeof AuraPlayer.appendQueue === 'function') {
      AuraPlayer.appendQueue(tracks.map(t => t.id));
    }
    if (typeof AuraPlayer.saveTracksMetadata === 'function') {
      AuraPlayer.saveTracksMetadata(
        tracks.map(t => ({
          id: t.id,
          title: t.title,
          artist: t.artist || 'Unknown Artist',
          album: t.album || null,
          duration: t.duration ? Number(t.duration) : 0,
          art: extractRawArtworkUrl(t) || null,
        }))
      );
    }
  }

  static async reorderQueue(fromIdx: number, toIdx: number, currentQueue: PlayerTrack[], activeIndex: number) {
    this.syncQueue(currentQueue, activeIndex);
  }

  static async updateMetadata(trackId: string, metadata: Partial<PlayerTrack>) {
    // Native player fetches metadata internally
  }

  static async updateMediaItem(index: number, track: PlayerTrack) {
    // No-op: AuraPlayer resolves natively
  }
}
