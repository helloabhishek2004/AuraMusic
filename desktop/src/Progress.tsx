import { useEffect, useRef, useState } from 'react';
import { Knob, useLift } from './Knob';
import { seek, useStore } from './store';
import { clock } from './time';
import { t } from './words';

/** The bar is drawn again once it has moved half a pixel, and at most this often, in milliseconds. */
const SOONEST = 200;

export function Progress() {
  const position = useStore((state) => state.player?.position ?? 0);
  const duration = useStore((state) => state.player?.duration ?? 0);
  const playing = useStore((state) => state.player?.playing ?? false);
  const id = useStore((state) => state.player?.track?.id);
  const bar = useRef<HTMLDivElement>(null);
  const lift = useLift(bar);
  // While dragging, the handle follows the pointer and not the song.
  const [dragging, setDragging] = useState<number | null>(null);
  const shown = dragging ?? position;

  // Behind glass, every redraw blurs the window again. So the bar only moves when that can be seen.
  useEffect(() => {
    const line = bar.current!;
    const from = performance.now();
    let timer: ReturnType<typeof setTimeout>;
    const draw = () => {
      const now = shown + (playing && dragging === null ? (performance.now() - from) / 1000 : 0);
      line.style.setProperty('--at', String(duration ? Math.min(1, now / duration) : 0));
    };
    draw();
    if (!playing || !duration || dragging !== null) return;
    const every = Math.max(SOONEST, (duration * 500) / (line.clientWidth || 1));
    const step = () => {
      draw();
      timer = setTimeout(step, every);
    };
    timer = setTimeout(step, every);
    return () => clearTimeout(timer);
  }, [id, shown, duration, playing, dragging]);

  const drop = () => {
    lift.press(false);
    if (dragging !== null) seek(dragging);
    setDragging(null);
  };

  return (
    <div className="progress" dir="ltr">
      <span>{clock(shown)}</span>
      <div className="track" ref={bar}>
        <span className="rail"><span /></span>
        <Knob held={lift.held} width={22} height={22} />
        <input
          type="range"
          aria-label={t('Position')}
          aria-valuetext={`${clock(shown)} / ${clock(duration)}`}
          min={0}
          max={duration || 1}
          step={1}
          value={shown}
          disabled={!id}
          onChange={(event) => setDragging(Number(event.target.value))}
          onPointerDown={(event) => event.button === 0 && lift.press(true)}
          onPointerUp={drop}
          onPointerCancel={drop}
          onKeyUp={drop}
          onBlur={drop}
        />
      </div>
      <span>{duration ? `-${clock(duration - shown)}` : '0:00'}</span>
    </div>
  );
}
