import { useCallback, useLayoutEffect, useRef } from 'react';

type Props = {
  /** Finds what is chosen, inside the element that this is put in */
  of: string;
  /** Changes when something else is chosen. Only then does it slide. */
  at: string | number;
  className: string;
};

/**
 * The highlight behind what is chosen. It slides from one to the next.
 * The graphics card moves it, so it stays smooth while a new page is being made.
 * Its parent must be positioned, and what is between the two must not be.
 */
export function Pill({ of, at, className }: Props) {
  const own = useRef<HTMLSpanElement>(null);
  const was = useRef({ at, place: '' });

  const put = useCallback(() => {
    const pill = own.current;
    if (!pill?.parentElement) return;
    const box = pill.parentElement;
    const item = box.querySelector<HTMLElement>(of);
    const { at: before, place: from } = was.current;
    if (!item) {
      pill.style.opacity = '0';
      was.current = { at, place: '' };
      return;
    }
    const { offsetLeft: left, offsetWidth: width, offsetHeight: height } = item;
    let top = item.offsetTop;
    // What a list scrolls out of sight must take the highlight with it.
    let over = 0;
    let under = 0;
    for (let list = item.parentElement; list && list !== box; list = list.parentElement) {
      if (list.scrollHeight <= list.clientHeight) continue;
      top -= list.scrollTop;
      over = Math.max(0, list.offsetTop - top);
      under = Math.max(0, top + height - list.offsetTop - list.clientHeight);
    }
    const place = [left, top, width, height, over, under].join();
    if (place === from) {
      was.current.at = at;
      return;
    }
    pill.toggleAttribute('data-slide', !!from && before !== at);
    Object.assign(pill.style, {
      opacity: '1', width: `${width}px`, height: `${height}px`, transform: `translate(${left}px, ${top}px)`, clipPath: over || under ? `inset(${over}px 0 ${under}px)` : 'none',
    });
    was.current = { at, place };
  }, [of, at]);

  useLayoutEffect(put);
  useLayoutEffect(() => {
    const box = own.current!.parentElement!;
    const observer = new ResizeObserver(put);
    observer.observe(box);
    for (const child of box.children) if (child !== own.current) observer.observe(child);
    for (const part of box.querySelectorAll('[data-moves]')) observer.observe(part);
    box.addEventListener('scroll', put, { capture: true, passive: true });
    return () => {
      observer.disconnect();
      box.removeEventListener('scroll', put, { capture: true });
    };
  }, [put]);
  return <span ref={own} className={`pill ${className}`} aria-hidden="true" />;
}
