import { animate } from 'motion/react';
import { useEffect, type RefObject } from 'react';

/** Where a flick would come to rest, as Apple's scroll views work it out. */
export const project = (velocity: number, rate = 0.99) => ((velocity / 1000) * rate) / (1 - rate);

/** Movement before a press counts as a drag */
const SLOP = 8;

/** Lets the mouse throw a row sideways, as a finger would. */
export function useThrow(ref: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const strip = ref.current!;
    let from: { id: number; x: number; scroll: number } | null = null;
    let dragging = false;
    let last = { x: 0, at: 0 };
    let velocity = 0;
    let glide: { stop: () => void } | undefined;

    const down = (event: PointerEvent) => {
      if (event.pointerType !== 'mouse' || event.button !== 0) return;
      glide?.stop();
      from = { id: event.pointerId, x: event.clientX, scroll: strip.scrollLeft };
      last = { x: event.clientX, at: event.timeStamp };
      velocity = 0;
      dragging = false;
    };
    const cancel = (event: PointerEvent) => {
      if (from?.id !== event.pointerId) return;
      from = null;
      dragging = false;
    };
    const move = (event: PointerEvent) => {
      if (from?.id !== event.pointerId) return;
      if (!(event.buttons & 1)) return cancel(event);
      if (!dragging && Math.abs(event.clientX - from.x) < SLOP) return;
      if (!dragging) strip.setPointerCapture(event.pointerId);
      dragging = true;
      const time = event.timeStamp - last.at;
      if (time > 0) velocity = 0.7 * ((last.x - event.clientX) / time) * 1000 + 0.3 * velocity;
      last = { x: event.clientX, at: event.timeStamp };
      strip.scrollLeft = from.scroll - (event.clientX - from.x);
    };
    const up = (event: PointerEvent) => {
      if (from?.id !== event.pointerId) return;
      if (dragging && event.timeStamp - last.at < 60 && !strip.closest('[data-still]') && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
        const target = strip.scrollLeft + project(velocity, 0.996);
        glide = animate(strip.scrollLeft, target, {
          type: 'spring',
          bounce: 0,
          duration: 0.9,
          velocity,
          onUpdate: (left) => {
            strip.scrollLeft = left;
          },
        });
      }
      from = null;
    };
    // The press that ended a drag must not also open what is under it.
    const click = (event: MouseEvent) => {
      if (dragging && event.detail > 0) {
        event.preventDefault();
        event.stopPropagation();
      }
      dragging = false;
    };
    const stop = () => glide?.stop();

    strip.addEventListener('pointerdown', down);
    strip.addEventListener('pointermove', move);
    strip.addEventListener('pointerup', up);
    strip.addEventListener('pointercancel', cancel);
    strip.addEventListener('lostpointercapture', cancel);
    strip.addEventListener('click', click, true);
    strip.addEventListener('wheel', stop, { passive: true });
    return () => {
      stop();
      strip.removeEventListener('pointerdown', down);
      strip.removeEventListener('pointermove', move);
      strip.removeEventListener('pointerup', up);
      strip.removeEventListener('pointercancel', cancel);
      strip.removeEventListener('lostpointercapture', cancel);
      strip.removeEventListener('click', click, true);
      strip.removeEventListener('wheel', stop);
    };
  }, [ref]);
}
