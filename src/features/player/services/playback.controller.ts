import { AppState } from "react-native";
import { usePlayerStore } from "../store/player.store";
import { useSleepTimerStore } from "../store/sleep-timer.store";
import { playbackProgress } from "./playback-progress";
import { onPlaybackStateChanged, onTrackChanged, onNotificationLikeToggled, onSleepTimerChanged, AuraPlayer } from "../../../services/native-core";
import type { NativePlaybackState } from "../../../services/native-core";
import { PlaybackService } from "./playback.service";
import { useLikesStore } from "../../likes/store/likes.store";

let _controllerInitialized = false;

export class PlaybackController {
  private static isInitialized = false;
  private static lastState: NativePlaybackState | null = null;
  private static sessionTrackId: string | null = null;
  private static sessionStartedAt: number = 0;
  private static sessionStartPositionMs: number = 0;
  private static maxPositionMs: number = 0;
  private static isReplenishingQueue: boolean = false;

  static initialize() {
    if (this.isInitialized || _controllerInitialized) return;
    this.isInitialized = true;
    _controllerInitialized = true;

    // Sync initial liked tracks to native Media3 player
    try {
      const initialLikedIds = useLikesStore.getState().getLikedIds();
      if (initialLikedIds && initialLikedIds.length > 0) {
        AuraPlayer?.syncLikedTrackIds(initialLikedIds);
      }
    } catch (e) {
      console.warn('[PlaybackController] Failed to sync initial likes with native:', e);
    }

    // Subscribe to in-app like state changes to update lock screen / notification heart icon
    useLikesStore.subscribe((state, prevState) => {
      const currentTrackId = usePlayerStore.getState().currentTrack?.id;
      if (!currentTrackId) return;

      const isLikedNow = !!state.likedTrackIds[currentTrackId];
      const wasLiked = !!prevState.likedTrackIds[currentTrackId];

      if (isLikedNow !== wasLiked) {
        AuraPlayer?.setTrackLiked(currentTrackId, isLikedNow);
      }
    });

    // Listen to lock-screen / notification heart button taps
    onNotificationLikeToggled(({ trackId, isLiked }) => {
      console.log(`[PlaybackController] Notification like toggled: ${trackId}, isLiked: ${isLiked}`);
      const likesStore = useLikesStore.getState();
      const currentlyLiked = likesStore.isLiked(trackId);

      if (isLiked !== currentlyLiked) {
        if (isLiked) {
          const currentTrack = usePlayerStore.getState().currentTrack;
          const trackToLike = (currentTrack && currentTrack.id === trackId)
            ? currentTrack
            : PlaybackController.recoverTrack(trackId);

          likesStore.likeTrack(trackToLike);
        } else {
          likesStore.unlikeTrack(trackId);
        }
      }
    });

    // Sync native sleep timer updates (native owns countdown & expiry even with screen locked)
    onSleepTimerChanged((timerState) => {
      useSleepTimerStore.getState().applyNativeState(timerState);
    });
    void useSleepTimerStore.getState().syncFromNative();

    // Reconcile native playback + sleep timer whenever app returns to foreground
    AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        void useSleepTimerStore.getState().syncFromNative();
        AuraPlayer?.getState?.().then((nativeState) => {
          if (nativeState) {
            this.handleNativePlaybackState(nativeState);
          }
        }).catch(() => {});
      }
    });

    // Listen to our custom Native module
    onPlaybackStateChanged((state: NativePlaybackState) => {
      this.handleNativePlaybackState(state);
    });

    onTrackChanged((data: { event: string; trackId: string }) => {
      this.handleNativeTrackEvent(data);
    });
  }

  static resetForTests() {
    this.lastState = null;
    this.clearSession();
    this.isReplenishingQueue = false;
  }

  private static resolveTrackFromQueue(
    queue: any[],
    currentIdx: number,
    trackId: string,
    nativeIdx: number = -1
  ): { track: any; index: number; recovered: boolean } {
    let resolvedIdx = -1;
    if (nativeIdx >= 0 && nativeIdx < queue.length && queue[nativeIdx]?.id === trackId) {
      resolvedIdx = nativeIdx;
    } else if (queue[currentIdx]?.id === trackId) {
      resolvedIdx = currentIdx;
    } else {
      for (let i = currentIdx + 1; i < queue.length; i++) {
        if (queue[i]?.id === trackId) { resolvedIdx = i; break; }
      }
      if (resolvedIdx === -1) {
        for (let i = 0; i < currentIdx; i++) {
          if (queue[i]?.id === trackId) { resolvedIdx = i; break; }
        }
      }
    }

    if (resolvedIdx !== -1) {
      return { track: queue[resolvedIdx], index: resolvedIdx, recovered: false };
    }
    return { track: this.recoverTrack(trackId), index: 0, recovered: true };
  }

  static handleNativePlaybackState(state: NativePlaybackState) {
    this.lastState = state;
    const store = usePlayerStore.getState();

    const error = state.error || null;
    const status = error ? "error" : state.isPlaying ? "playing" : state.isBuffering ? "buffering" : "paused";
    if (state.isPlaying !== store.isPlaying || state.isBuffering !== store.isBuffering ||
        status !== store.status || error !== store.error) {
      usePlayerStore.setState({ isPlaying: state.isPlaying, isBuffering: state.isBuffering, status, error });
      if (error && error !== store.error) console.error("[NativeCore] Playback Error:", error);
    }

    const posMs = Math.max(0, state.positionMs || 0);
    const nativeDurationMs = Math.max(0, state.durationMs || 0);

    const nativeTrackId = state.currentTrackId;
    if (!nativeTrackId) {
      playbackProgress.positionMs.value = posMs;
      playbackProgress.durationMs.value = nativeDurationMs;
      if (posMs > this.maxPositionMs) {
        this.maxPositionMs = posMs;
      }
      return;
    }

    const latestStore = usePlayerStore.getState();
    const { track: resolvedTrack, index: resolvedIdx, recovered } = this.resolveTrackFromQueue(
      latestStore.queue,
      latestStore.currentIndex,
      nativeTrackId,
      state.currentMediaIndex ?? -1
    );

    const metaDurationMs = resolvedTrack?.duration ? Math.max(0, resolvedTrack.duration * 1000) : 0;
    const effectiveDurationMs = nativeDurationMs > 0 ? nativeDurationMs : metaDurationMs;

    playbackProgress.positionMs.value = posMs;
    playbackProgress.durationMs.value = effectiveDurationMs;

    if (posMs > this.maxPositionMs) {
      this.maxPositionMs = posMs;
    }

    const prevConfirmedId = latestStore.confirmedTrackId ?? null;
    const isConfirmedTrackChange = nativeTrackId !== prevConfirmedId;
    const isJsMismatch = nativeTrackId !== (latestStore.currentTrack?.id ?? null) || (!recovered && resolvedIdx !== latestStore.currentIndex);

    if (isConfirmedTrackChange || isJsMismatch) {
      if (isJsMismatch) {
        if (recovered) {
          console.warn(
            `[JS_TRACK_RECONCILE] QUEUE_MISMATCH nativeTrackId=${nativeTrackId} not found in JS queue (size=${latestStore.queue.length}). Recovering track identity.`
          );
        } else {
          console.log(
            `[JS_TRACK_RECONCILE] RESOLVED idx=${resolvedIdx} title="${resolvedTrack.title}" id=${nativeTrackId}`
          );
        }
      }

      const patch: Record<string, any> = recovered
        ? { currentTrack: resolvedTrack, queue: [resolvedTrack], currentIndex: 0 }
        : { currentTrack: resolvedTrack, currentIndex: resolvedIdx };

      if (isConfirmedTrackChange) {
        patch.confirmedTrack = resolvedTrack;
        patch.confirmedTrackId = nativeTrackId;
        patch.confirmedTransitionSeq = (latestStore.confirmedTransitionSeq || 0) + 1;
        patch.position = Math.floor(posMs);
        patch.duration = Math.floor(effectiveDurationMs);
        if (latestStore.lyrics?.trackId !== resolvedTrack.id) {
          patch.lyrics = null;
          patch.isLyricsLoading = false;
        }
      }

      usePlayerStore.setState(patch);

      if (isConfirmedTrackChange && latestStore.lyrics?.trackId !== resolvedTrack.id) {
        void usePlayerStore.getState().fetchLyrics(resolvedTrack);
      }
    }
  }

  static handleNativeTrackEvent(data: { event: string; trackId: string }) {
    const store = usePlayerStore.getState();
    console.log(
      `[NATIVE_TRACK_TRANSITION] event=${data.event} trackId=${data.trackId} jsCurrentTrack=${store.currentTrack?.id ?? 'null'}`
    );

    switch (data.event) {
      case 'PLAY_STARTED': {
        if (this.lastState?.currentTrackId && this.lastState.currentTrackId !== data.trackId) {
          console.log(
            `[PlaybackController] Ignoring stale PLAY_STARTED for ${data.trackId} (native confirmed ${this.lastState.currentTrackId})`
          );
          break;
        }

        this.startSession(data.trackId, playbackProgress.positionMs.value);

        const latestStore = usePlayerStore.getState();
        const { track: nextTrack, index: resolvedIdx, recovered } = this.resolveTrackFromQueue(
          latestStore.queue,
          latestStore.currentIndex,
          data.trackId
        );

        const needsTrackConfirm = latestStore.confirmedTrackId !== data.trackId;
        const needsCurrentUpdate = latestStore.currentTrack?.id !== data.trackId || (!recovered && latestStore.currentIndex !== resolvedIdx);

        if (needsTrackConfirm || needsCurrentUpdate) {
          const patch: Record<string, any> = recovered
            ? { currentTrack: nextTrack, queue: [nextTrack], currentIndex: 0 }
            : { currentTrack: nextTrack, currentIndex: resolvedIdx };

          if (needsTrackConfirm) {
            patch.confirmedTrack = nextTrack;
            patch.confirmedTrackId = data.trackId;
            patch.confirmedTransitionSeq = (latestStore.confirmedTransitionSeq || 0) + 1;
          }

          if (latestStore.lyrics?.trackId !== nextTrack.id) {
            patch.lyrics = null;
            patch.isLyricsLoading = false;
          }

          usePlayerStore.setState(patch);
        }

        const refreshed = usePlayerStore.getState();
        if (refreshed.lyrics?.trackId !== nextTrack.id && !refreshed.isLyricsLoading) {
          void refreshed.fetchLyrics(nextTrack);
        }
        break;
      }

        case 'QUEUE_NEARING_END':
          try {
            const { useSettingsStore } = require('../../settings/store/settings.store');
            const autoplayEnabled = useSettingsStore.getState().autoplayEnabled;
            const isRepeatOff = store.repeatMode === 'off';

            if (autoplayEnabled && isRepeatOff && store.currentTrack && !this.isReplenishingQueue) {
              this.isReplenishingQueue = true;
              const requestedTrackId = store.currentTrack.id;
              console.log(`[PlaybackController] QUEUE_NEARING_END received for ${data.trackId}; generating proactive continuation`);
              const { AutoplayRadio } = require('./autoplay-radio');
              AutoplayRadio.generateContinuationQueue(store.currentTrack)
                .then((continuationTracks: any[]) => {
                  const currentStore = usePlayerStore.getState();
                  if (currentStore.currentTrack?.id !== requestedTrackId) {
                    console.log(`[PlaybackController] Discarding stale continuation for ${requestedTrackId} (user moved to ${currentStore.currentTrack?.id})`);
                    return;
                  }
                  if (continuationTracks && continuationTracks.length > 0) {
                    console.log(`[PlaybackController] Proactively appended ${continuationTracks.length} tracks to queue`);
                    currentStore.appendQueue(continuationTracks);
                  }
                })
                .catch((err: any) => {
                  console.warn('[PlaybackController] Error proactively generating continuation queue:', err);
                })
                .finally(() => {
                  setTimeout(() => {
                    this.isReplenishingQueue = false;
                  }, 5000);
                });
            }
          } catch (e) {
            console.warn('[PlaybackController] Proactive replenishment error:', e);
            this.isReplenishingQueue = false;
          }
          break;

        case 'PLAY_COMPLETED':
          this.flushCurrentSession(true);
          try {
            const { useSettingsStore } = require('../../settings/store/settings.store');
            const autoplayEnabled = useSettingsStore.getState().autoplayEnabled;
            const isAtEnd = store.currentIndex >= store.queue.length - 1;
            const isRepeatOff = store.repeatMode === 'off';

            if (autoplayEnabled && isAtEnd && isRepeatOff && store.currentTrack) {
              const { AutoplayRadio } = require('./autoplay-radio');
              AutoplayRadio.generateContinuationQueue(store.currentTrack)
                .then((continuationTracks: any[]) => {
                  if (continuationTracks && continuationTracks.length > 0) {
                    console.log(`[AutoplayRadio] Injected ${continuationTracks.length} continuation tracks at queue end`);
                    usePlayerStore.getState().injectAutoplayQueue(continuationTracks);
                  }
                })
                .catch((err: any) => {
                  console.warn('[AutoplayRadio] Error generating continuation queue:', err);
                });
            }
          } catch (e) {
            console.warn('[PlaybackController] Autoplay trigger error:', e);
          }
          break;

        case 'PLAY_SKIPPED':
          this.flushCurrentSession(false);
          break;
      }
  }

  private static startSession(trackId: string, startPositionMs: number = 0) {
    if (this.sessionTrackId && this.sessionTrackId !== trackId) {
      this.flushCurrentSession(false);
    }
    this.sessionTrackId = trackId;
    this.sessionStartedAt = Date.now();
    this.sessionStartPositionMs = startPositionMs;
    this.maxPositionMs = startPositionMs;
  }

  private static clearSession() {
    this.sessionTrackId = null;
    this.sessionStartedAt = 0;
    this.sessionStartPositionMs = 0;
    this.maxPositionMs = 0;
  }

  private static async flushCurrentSession(wasCompleted: boolean) {
    if (!this.sessionTrackId) return;
    const trackId = this.sessionTrackId;
    const finalPosition = this.maxPositionMs;
    this.clearSession();

    try {
      const playerStore = usePlayerStore.getState();
      const track = playerStore.queue.find((t: any) => t.id === trackId) || playerStore.currentTrack;
      if (!track) return;
      
      const duration = track.duration || playerStore.duration || 0;
      const completionRatio = wasCompleted
        ? 1.0
        : (duration > 0 ? Math.min(1.0, finalPosition / (duration * 1000)) : 0);
      const isCompleted = wasCompleted || completionRatio >= 0.85;
      const isSkipped = !isCompleted && completionRatio < 0.85 && finalPosition >= 2000;
      const isSkip15s = isSkipped && finalPosition < 15000;

      // Record to analytics (history + real-time track/artist/album affinities)
      const { useAnalyticsStore } = require("../../analytics/store/analytics.store");
      const analytics = useAnalyticsStore.getState();
      if (analytics?.addHistoryEntry) {
        const recentRepeatWindowMs = 4 * 60 * 60 * 1000;
        const isRepeat = Array.isArray(analytics.history) && analytics.history
          .slice(0, 15)
          .some((h: any) => h.id === track.id && (Date.now() - (h.playedAt || 0)) < recentRepeatWindowMs);

        analytics.addHistoryEntry({
          id: track.id,
          title: track.title,
          artist: track.artist,
          artistId: track.artistId || null,
          album: track.album || null,
          albumId: track.albumId || null,
          art: track.artwork || track.art || null,
          artwork: track.artwork || track.art || null,
          duration: duration,
          position: finalPosition / 1000,
          positionMs: finalPosition,
          durationMs: duration * 1000,
          completionRatio,
          skipped: !wasCompleted && completionRatio < 0.95,
          trackSnapshot: track,
        });

        if (isCompleted || finalPosition >= 2000) {
          analytics.incrementTrackAffinity?.(track.id, {
            playCount: 1,
            completionCount: isCompleted ? 1 : 0,
            skipCount: isSkipped ? 1 : 0,
            skipWithin15s: isSkip15s,
            totalListenMs: finalPosition,
            repeatCount: isRepeat ? 1 : 0,
          });

          const cleanArtist = (track.artist || '').trim();
          if (cleanArtist && cleanArtist !== 'Unknown Artist' && cleanArtist !== 'AuraMusic') {
            analytics.incrementArtistAffinity?.(cleanArtist, {
              playCount: 1,
              completionCount: isCompleted ? 1 : 0,
              skipCount: isSkipped ? 1 : 0,
              totalListenMs: finalPosition,
              trackId: track.id,
              albumName: track.album || undefined,
              skipWithin15s: isSkip15s,
              abandoned: isSkipped && completionRatio < 0.35,
            });
          }

          const cleanAlbum = (track.album || '').trim();
          if (cleanAlbum && cleanAlbum !== 'Unknown Album') {
            analytics.incrementAlbumAffinity?.(cleanAlbum, {
              playCount: 1,
              completionCount: isCompleted ? 1 : 0,
              skipCount: isSkipped ? 1 : 0,
              totalListenMs: finalPosition,
              skipWithin15s: isSkip15s,
            });
          }
        }
      }

      try {
        const { useRecommendationsStore } = require("../../recommendations/store/recommendations.store");
        useRecommendationsStore.getState().notifyListeningActivity?.();
      } catch (_) {}

    } catch (e) {
      console.warn("Failed to flush session", e);
    }
  }

  private static recoverTrack(trackId: string): any {
    try {
      const { useDownloadStore } = require("../../download/store/download.store");
      const downloaded = useDownloadStore.getState().downloadedTracks[trackId];
      if (downloaded) return downloaded;
    } catch (_) {}

    try {
      const { useLikesStore } = require("../../likes/store/likes.store");
      const snapshot = useLikesStore.getState().trackMetadata?.[trackId];
      if (snapshot && snapshot.title) return snapshot;
      const liked = useLikesStore.getState().likedTracks?.find((t: any) => t.id === trackId);
      if (liked) return liked;
    } catch (_) {}

    return {
      id: trackId,
      title: "Playing Track",
      artist: "AuraMusic",
      art: "",
      url: `auramusic://track/${trackId}`,
      duration: 0,
      isLocal: true,
    };
  }
}

// Auto-initialize on import
PlaybackController.initialize();
