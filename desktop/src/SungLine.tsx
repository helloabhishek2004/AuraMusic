import { useEffect, useRef } from 'react';
import { useStore } from './store';

/** How long singing one letter takes, in seconds, when the next line is far away. The services only say when a line starts. */
const LETTER = 0.095;
const SHORTEST = 0.9;
/** The fill is drawn this often each second. Its soft edge hides the steps, and every redraw costs. */
const DRAWN = 24;
/** The line lights up this long before it is sung, in seconds */
export const EARLY = 0.35;

/** The line being sung. It fills with light from its first word to its last. */
export function SungLine({ text, at, next }: { text: string; at: number; next?: number }) {
  const own = useRef<HTMLSpanElement>(null);
  const fill = useRef<Animation>(undefined);
  const position = useStore((state) => state.player?.position ?? 0);
  const playing = useStore((state) => state.player?.playing ?? false);

  useEffect(() => {
    const line = own.current!;
    if (line.closest('[data-still]') || matchMedia('(prefers-reduced-motion: reduce)').matches) {
      line.style.setProperty('--fill', '100%');
      return;
    }
    const seconds = Math.max(SHORTEST, Math.min((next ?? Infinity) - at, text.length * LETTER + 0.6));
    fill.current = line.animate([{ '--fill': '0%' }, { '--fill': '100%' }] as unknown as Keyframe[], { duration: seconds * 1000, easing: `steps(${Math.ceil(seconds * DRAWN)})`, fill: 'both' });
    fill.current.pause();
    return () => fill.current?.cancel();
  }, [text, at, next]);

  // The song's own clock leads. Small differences are left, so that it never jerks.
  useEffect(() => {
    const moving = fill.current;
    if (!moving) return;
    const now = Math.max(0, position + EARLY - at) * 1000;
    const { duration } = moving.effect!.getComputedTiming();
    if (Math.abs(Number(moving.currentTime ?? 0) - now) > 250 || !playing) moving.currentTime = Math.min(now, Number(duration));
    if (!playing) moving.pause();
    else if (now < Number(duration)) moving.play();
  }, [position, playing, text, at, next]);

  return <span ref={own} className="sung">{text}</span>;
}
