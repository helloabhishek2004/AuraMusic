/** How soft the scrolling is, in seconds. It starts gently, goes on while the wheel turns, and settles without a bounce. */
const SOFT = 0.5;
const SPEED = (2 * Math.PI) / SOFT;
/** One notch of a mouse wheel, as Windows counts it. A touchpad sends finer steps and is smooth already. */
const NOTCH = 120;

type Move = { at: number; speed: number; to: number; last: number; frame: number };
const moves = new Map<HTMLElement, Move>();

const still = () => !!document.querySelector('[data-still]') || matchMedia('(prefers-reduced-motion: reduce)').matches;
const end = (box: HTMLElement) => box.scrollHeight - box.clientHeight;

function stop(box: HTMLElement) {
  const move = moves.get(box);
  if (move) cancelAnimationFrame(move.frame);
  moves.delete(box);
}

function step(box: HTMLElement, now: number) {
  const move = moves.get(box);
  if (!move) return;
  // Something else moved it, such as its bar or a new page. That wins.
  if (!box.isConnected || Math.abs(box.scrollTop - move.at) > 2) return stop(box);
  const time = Math.min(0.05, Math.max(0, now - move.last) / 1000);
  move.last = now;
  move.to = Math.max(0, Math.min(end(box), move.to));
  const away = move.at - move.to;
  const pull = move.speed + SPEED * away;
  const fade = Math.exp(-SPEED * time);
  move.at = move.to + (away + pull * time) * fade;
  move.speed = (move.speed - SPEED * pull * time) * fade;
  const there = Math.abs(move.at - move.to) < 0.3 && Math.abs(move.speed) < 8;
  if (there) move.at = move.to;
  box.scrollTo({ top: move.at, behavior: 'instant' });
  if (there) moves.delete(box);
  else move.frame = requestAnimationFrame((next) => step(box, next));
}

/** Scrolls there softly. A new place while it moves only bends its way. */
export function glideTo(box: HTMLElement, top: number) {
  if (still()) {
    stop(box);
    return box.scrollTo({ top, behavior: 'instant' });
  }
  const move = moves.get(box);
  if (move) {
    move.to = top;
    return;
  }
  const fresh = { at: box.scrollTop, speed: 0, to: top, last: performance.now(), frame: 0 };
  moves.set(box, fresh);
  fresh.frame = requestAnimationFrame((now) => step(box, now));
}

/** What the wheel would scroll here, if it can still go that way */
function scrolled(from: Element | null, by: number) {
  for (let box = from as HTMLElement | null; box; box = box.parentElement) {
    const style = getComputedStyle(box);
    if (box.scrollHeight <= box.clientHeight || !/auto|scroll/.test(style.overflowY)) continue;
    const at = moves.get(box)?.to ?? box.scrollTop;
    if (by > 0 ? at < end(box) - 1 : at > 0) return box;
    if (style.overscrollBehaviorY !== 'auto') return null;
  }
  return null;
}

function onWheel(event: WheelEvent) {
  const turned = (event as WheelEvent & { wheelDeltaY: number }).wheelDeltaY;
  if (event.defaultPrevented || event.ctrlKey || event.shiftKey || event.deltaX || !event.deltaY || event.deltaMode || turned % NOTCH || still()) return;
  const target = event.target as Element;
  // The wheel over a slider turns the slider.
  if (target.closest('.volume')) return;
  const box = scrolled(target, event.deltaY);
  if (!box) return;
  event.preventDefault();
  glideTo(box, Math.max(0, Math.min(end(box), (moves.get(box)?.to ?? box.scrollTop) + event.deltaY)));
}

const stopAll = () => [...moves.keys()].forEach(stop);

/** Gives the mouse wheel its soft scrolling, on everything that scrolls. */
export function softScrolling() {
  window.addEventListener('wheel', onWheel, { passive: false });
  window.addEventListener('pointerdown', stopAll, { capture: true, passive: true });
  window.addEventListener('keydown', stopAll, true);
  return () => {
    stopAll();
    window.removeEventListener('wheel', onWheel);
    window.removeEventListener('pointerdown', stopAll, true);
    window.removeEventListener('keydown', stopAll, true);
  };
}
