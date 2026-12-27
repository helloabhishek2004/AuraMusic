import { useCallback, useEffect, useRef, useState } from 'react';
import { useSharedValue } from 'react-native-reanimated';
import type { PlayerTrack } from '../types/player';
import { usePlayerStore } from '../store/player.store';

type Track = PlayerTrack | null;

interface Slide {
  direction: -1 | 1;
  from: Track;
  to: PlayerTrack;
  /** The main artwork has been told to take over from the neighbour */
  handedOver: boolean;
}

interface Ahead {
  track: PlayerTrack;
  index: number;
  /** Songs playback may still report while it catches up */
  passed: string[];
}

/** If playback never confirms the new song, show the one that is really loaded. */
const CONFIRM_PATIENCE_MS = 8000;

/**
 * Keeps the screen in step with a swiped song.
 *
 * Playback takes a moment to confirm a skip, so the new song is shown straight
 * away. The neighbour glides to the centre, the main artwork changes while it is
 * off screen, and only once it has loaded do the two swap places.
 */
export function useTrackSwipe(playing: Track) {
  const queue = usePlayerStore((s) => s.queue);
  const currentIndex = usePlayerStore((s) => s.currentIndex);
  const repeatMode = usePlayerStore((s) => s.repeatMode);

  const [ahead, setAhead] = useState<Ahead | null>(null);
  const [slide, setSlide] = useState<Slide | null>(null);

  const x = useSharedValue(0);
  /** True from the moment a swipe is accepted until the slide has finished */
  const committed = useSharedValue(false);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const settleAt = useRef(0);
  const finished = useRef(true);

  // Playback has caught up, or gone somewhere else entirely
  if (ahead && !slide && playing && (playing.id === ahead.track.id || !ahead.passed.includes(playing.id))) {
    setAhead(null);
  }

  const at = ahead?.index ?? currentIndex;
  const wraps = repeatMode === 'queue' && queue.length > 1;
  const previousIndex = at > 0 ? at - 1 : wraps ? queue.length - 1 : -1;
  const nextIndex = at < queue.length - 1 ? at + 1 : wraps ? 0 : -1;

  const shown: Track = slide && !slide.handedOver ? slide.from : ahead?.track ?? playing;
  const previous: Track = slide?.direction === -1 ? slide.to : queue[previousIndex] ?? null;
  const next: Track = slide?.direction === 1 ? slide.to : queue[nextIndex] ?? null;

  const later = useCallback((task: () => void, ms: number) => {
    timers.current.push(setTimeout(task, ms));
  }, []);
  const clearTimers = useCallback(() => {
    timers.current.forEach(clearTimeout);
    timers.current = [];
  }, []);
  useEffect(() => clearTimers, [clearTimers]);

  const finish = useCallback(() => {
    if (finished.current) return;
    finished.current = true;
    x.value = 0;
    committed.value = false;
    // The neighbours change only after the main artwork has taken over
    later(() => setSlide(null), 80);
  }, [committed, later, x]);

  /** Called when the main artwork is showing a new song. */
  const handleShown = useCallback((trackId: string) => {
    if (!slide?.handedOver || slide.to.id !== trackId) return;
    later(finish, Math.max(24, settleAt.current - Date.now()));
  }, [finish, later, slide]);

  /** Starts the change after a swipe that takes `duration` ms to come to rest. */
  const commit = useCallback((direction: -1 | 1, duration: number) => {
    const index = direction === 1 ? nextIndex : previousIndex;
    const track = queue[index];
    clearTimers();
    finished.current = false;
    if (!track) {
      finish();
      return;
    }

    settleAt.current = Date.now() + duration + 16;
    setSlide({ direction, from: shown, to: track, handedOver: false });
    later(() => {
      setAhead({ track, index, passed: [...(ahead ? [...ahead.passed, ahead.track.id] : []), ...(playing ? [playing.id] : [])] });
      setSlide({ direction, from: shown, to: track, handedOver: true });
    }, duration * 0.8);
    later(finish, duration + 900);
    later(() => setAhead(null), CONFIRM_PATIENCE_MS);

    const player = usePlayerStore.getState();
    void (direction === 1 ? player.next() : player.previous(true));
  }, [ahead, clearTimers, finish, later, nextIndex, playing, previousIndex, queue, shown]);

  return {
    x,
    committed,
    shown,
    previous,
    next,
    sliding: slide !== null,
    /** The song on its way in, for anything that should start changing at once */
    arriving: slide?.to ?? shown,
    commit,
    handleShown,
  };
}
