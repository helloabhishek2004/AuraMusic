import AsyncStorage from '@react-native-async-storage/async-storage';
import { AppState } from 'react-native';
import { AuraPlayer, onPlaybackStateChanged } from '../../../services/native-core';
import type { NativePlaybackState } from '../../../services/native-core';
import { usePlayerStore } from '../store/player.store';
import type { PlayerTrack, RepeatMode } from '../types/player';
import { pendingSession } from './pending-session';
import { playbackProgress } from './playback-progress';
import { PlaybackService } from './playback.service';

const QUEUE_KEY = 'aura_player_session_v1';
const POSITION_KEY = 'aura_player_position_v1';
// Android limits the size of one stored row, so save a window around the current track.
const MAX_TRACKS = 200;
const TRACKS_BEFORE = 50;
const SAVE_DELAY_MS = 1000;
const POSITION_INTERVAL_MS = 10000;
const NEAR_END_MS = 5000;

const TRACK_FIELDS = [
  'id', 'title', 'artist', 'artistId', 'album', 'albumId', 'art', 'artwork', 'duration',
  'dominantColors', 'isLocal', 'source', 'year', 'autoplay',
] as const;

function slimTrack(track: PlayerTrack): PlayerTrack {
  const slim: Record<string, unknown> = {};
  for (const field of TRACK_FIELDS) {
    const value = (track as any)[field];
    if (value === undefined || value === null) continue;
    if (typeof value === 'string' && value.startsWith('data:')) continue;
    slim[field] = value;
  }
  // Stream URLs expire. Keep only addresses that point at the device.
  slim.url = track.url && !/^https?:/i.test(track.url) ? track.url : '';
  return slim as unknown as PlayerTrack;
}

const isTrack = (track: any): track is PlayerTrack =>
  !!track && typeof track.id === 'string' && !!track.id && typeof track.title === 'string';

function parse(raw: string | null | undefined): any {
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

/** Saves the queue and position, and brings them back paused on the next launch. */
export class SessionPersistence {
  private static started = false;
  private static saveTimer: ReturnType<typeof setTimeout> | null = null;
  private static lastPositionSave = 0;
  private static wasPlaying = false;

  static async initialize({ restore }: { restore: boolean }): Promise<void> {
    if (this.started) return;
    this.started = true;
    if (restore) {
      try {
        await this.restore();
      } catch (error) {
        console.warn('[SessionPersistence] Could not restore the last queue:', error);
      }
    }

    usePlayerStore.subscribe((state: any, previous: any) => {
      if (
        state.queue !== previous.queue ||
        state.originalQueue !== previous.originalQueue ||
        state.currentIndex !== previous.currentIndex ||
        state.repeatMode !== previous.repeatMode ||
        state.isShuffle !== previous.isShuffle ||
        state.activeContext !== previous.activeContext
      ) this.scheduleSave();
    });
    onPlaybackStateChanged((state) => this.handleNativeState(state));
    AppState.addEventListener('change', (next) => {
      if (next !== 'active') void this.saveNow();
    });
  }

  static async restore(): Promise<boolean> {
    const [rawQueue, rawPosition] = await Promise.all([
      AsyncStorage.getItem(QUEUE_KEY),
      AsyncStorage.getItem(POSITION_KEY),
    ]);
    const saved = parse(rawQueue);
    const queue: PlayerTrack[] = Array.isArray(saved?.queue) ? saved.queue.filter(isTrack) : [];
    if (!queue.length) return false;

    const native = await AuraPlayer?.getState?.().catch(() => null);
    // The user may have started something while storage was loading.
    if (usePlayerStore.getState().currentTrack) return false;

    const position = parse(rawPosition);
    const nativeId = native?.currentTrackId || null;
    const indexOf = (id: unknown) => queue.findIndex((track) => track.id === id);
    let index = indexOf(nativeId ?? position?.trackId);
    if (index === -1) {
      if (nativeId) return false;
      index = indexOf(saved.currentTrackId);
    }
    if (index === -1) index = 0;

    const track = queue[index];
    const durationMs = Math.max(0, (Number(track.duration) || 0) * 1000);
    let positionMs = position?.trackId === track.id ? Math.max(0, Number(position.positionMs) || 0) : 0;
    if (durationMs > 0 && positionMs > durationMs - NEAR_END_MS) positionMs = 0;

    const repeatMode: RepeatMode = ['track', 'queue'].includes(saved.repeatMode) ? saved.repeatMode : 'off';
    const byId = new Map(queue.map((item) => [item.id, item]));
    const original = Array.isArray(saved.originalIds)
      ? saved.originalIds.map((id: string) => byId.get(id)).filter(Boolean)
      : [];

    if (!nativeId) {
      pendingSession.set({ queue, index, positionMs, repeatMode });
      playbackProgress.positionMs.value = positionMs;
      playbackProgress.durationMs.value = durationMs;
    }
    usePlayerStore.setState({
      queue,
      originalQueue: original.length === queue.length ? original : queue,
      currentIndex: index,
      currentTrack: track,
      isShuffle: !!saved.isShuffle,
      repeatMode,
      activeContext: saved.activeContext ?? null,
      ...(nativeId
        ? { isPlaying: !!native?.isPlaying, status: native?.isPlaying ? 'playing' : 'paused' }
        : { isPlaying: false, isBuffering: false, status: 'paused', position: positionMs, duration: durationMs }),
    });
    if (!nativeId) await PlaybackService.setRepeatMode(repeatMode);
    return true;
  }

  private static handleNativeState(state: NativePlaybackState) {
    if (!state.currentTrackId) return;
    const paused = this.wasPlaying && !state.isPlaying && !state.isBuffering;
    this.wasPlaying = state.isPlaying;
    const now = Date.now();
    if (!paused && (!state.isPlaying || now - this.lastPositionSave < POSITION_INTERVAL_MS)) return;
    this.lastPositionSave = now;
    void this.savePosition(state.currentTrackId, state.positionMs);
  }

  private static async savePosition(trackId: string, positionMs: number) {
    try {
      await AsyncStorage.setItem(POSITION_KEY, JSON.stringify({ trackId, positionMs: Math.floor(positionMs) }));
    } catch (error) {
      console.warn('[SessionPersistence] Could not save the position:', error);
    }
  }

  private static scheduleSave() {
    // Timers stop while Android keeps the app in the background, so save straight away there.
    if (AppState.currentState !== 'active') {
      void this.saveNow();
      return;
    }
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => void this.saveNow(), SAVE_DELAY_MS);
  }

  static async saveNow(): Promise<void> {
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = null;
    const state = usePlayerStore.getState();
    const { queue, currentIndex, currentTrack, originalQueue } = state;
    if (!queue.length || !currentTrack) return;

    const start = Math.max(0, Math.min(currentIndex - TRACKS_BEFORE, queue.length - MAX_TRACKS));
    const tracks: PlayerTrack[] = queue.slice(start, start + MAX_TRACKS).map(slimTrack);
    const savedIds = new Set(tracks.map((track) => track.id));
    try {
      await AsyncStorage.setItem(QUEUE_KEY, JSON.stringify({
        queue: tracks,
        originalIds: state.isShuffle
          ? originalQueue.map((track: PlayerTrack) => track.id).filter((id: string) => savedIds.has(id))
          : undefined,
        currentTrackId: currentTrack.id,
        repeatMode: state.repeatMode,
        isShuffle: state.isShuffle,
        activeContext: state.activeContext,
      }));
      await this.savePosition(currentTrack.id, playbackProgress.positionMs.value);
    } catch (error) {
      console.warn('[SessionPersistence] Could not save the queue:', error);
    }
  }
}
