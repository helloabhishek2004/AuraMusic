import type { PlayerTrack, RepeatMode } from '../types/player';

/**
 * A queue restored from the previous launch that the native player has not loaded yet.
 * It stays pending until the user presses play, so reopening the app never starts audio.
 */
export interface PendingSession {
  queue: PlayerTrack[];
  index: number;
  positionMs: number;
  repeatMode: RepeatMode;
}

let pending: PendingSession | null = null;
let resumePoint: { trackId: string; positionMs: number } | null = null;

export const pendingSession = {
  get: () => pending,
  set(session: PendingSession) {
    pending = session;
    resumePoint = null;
  },
  clear() {
    pending = null;
    resumePoint = null;
  },
  /** Position to seek to once native has attached the track. */
  resumeAt(trackId: string, positionMs: number) {
    resumePoint = positionMs > 0 ? { trackId, positionMs } : null;
  },
  /** Returns the resume position once. Any other track cancels it. */
  takeResumePosition(trackId: string): number {
    const positionMs = resumePoint?.trackId === trackId ? resumePoint.positionMs : 0;
    resumePoint = null;
    return positionMs;
  },
};
