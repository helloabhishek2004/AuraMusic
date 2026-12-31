import { animate, motionValue, useReducedMotionConfig, type AnimationPlaybackControls } from 'motion/react';
import { useEffect, useRef, useState, type CSSProperties, type RefObject } from 'react';
import { Lens, useLensId } from './Glass';

// How a knob moves, after the glass toggle and slider of freedesignmd. A little bounce, because a hand moved it.
const HOME = { type: 'spring', stiffness: 420, damping: 28 } as const;
const HAND = { type: 'spring', stiffness: 1000, damping: 58 } as const;
const LIFT = { type: 'spring', stiffness: 520, damping: 30 } as const;

/** From white to clear glass and back, written to the element as `--lift`, from 0 to 1. */
export function useLift(box: RefObject<HTMLElement | null>) {
  const still = useReducedMotionConfig();
  const [lift] = useState(() => motionValue(0));
  const [held, setHeld] = useState(false);
  const pressed = useRef(false);
  const move = useRef<AnimationPlaybackControls>(undefined);
  useEffect(() => {
    const off = lift.on('change', (now) => box.current?.style.setProperty('--lift', now.toFixed(3)));
    return () => {
      off();
      move.current?.stop();
    };
  }, [box, lift]);
  const press = (down: boolean) => {
    if (pressed.current === down) return;
    pressed.current = down;
    if (still) return;
    if (down) setHeld(true);
    move.current?.stop();
    // The glass is there only while it can be seen. At rest a knob is a plain white shape.
    move.current = animate(lift, down ? 1 : 0, { ...LIFT, onComplete: () => !pressed.current && setHeld(false) });
  };
  return { held, pressed, press };
}

/** The same, and a spring to where it should be: `--at`, from 0 to 1, and `--pull`, how far its speed stretches it. */
export function useKnob(box: RefObject<HTMLElement | null>, value: number, travel: (box: HTMLElement) => number) {
  const still = useReducedMotionConfig();
  const { held, pressed, press } = useLift(box);
  const [at] = useState(() => motionValue(value));
  const move = useRef<AnimationPlaybackControls>(undefined);
  const length = useRef(0);
  useEffect(() => {
    const off = at.on('change', (now) => {
      const { style } = box.current!;
      style.setProperty('--at', now.toFixed(4));
      style.setProperty('--pull', Math.min(0.22, Math.abs(at.getVelocity()) * length.current * 0.0005).toFixed(3));
    });
    return () => {
      off();
      move.current?.stop();
    };
  }, [box, at]);
  const to = (next: number) => {
    move.current?.stop();
    length.current = travel(box.current!);
    if (still) at.jump(next);
    else move.current = animate(at, next, pressed.current ? HAND : HOME);
  };

  const first = useRef(true);
  useEffect(() => {
    if (first.current) first.current = false;
    else to(value);
  }, [value]);
  return { held, to, press };
}

/** White at rest. While it is held it swells into clear glass that bends the track under it. */
export function Knob({ held, width, height }: { held: boolean; width: number; height: number }) {
  const id = useLensId();
  return (
    <span className="knob" data-held={held || undefined} style={{ width, height, '--lens': held ? `url(#${id})` : undefined } as CSSProperties}>
      {held && <Lens id={id} width={width} height={height} radius={height / 2} />}
      <span className="knob-white" />
    </span>
  );
}
