// Keyboard shortcuts and the mouse's side buttons.
import { core } from './core';
import { cycleRepeat, go, openMenu, run, seek, setFilled, setNowPlaying, setPalette, toggleFull, setVolume, step, toggle, toggleLike, toggleShuffle, useStore, type Route } from './store';

export const SHORTCUTS: [string, [string, string][]][] = [
  ['Playback', [
    ['Space', 'Play or pause'],
    ['Ctrl → / Ctrl ←', 'Next or previous song'],
    ['Shift → / Shift ←', 'Forward or back 10 seconds'],
    ['Ctrl ↑ / Ctrl ↓', 'Volume up or down'],
    ['Ctrl Shift S', 'Shuffle'],
    ['Ctrl Shift R', 'Repeat'],
    ['Ctrl Shift L', 'Like this song'],
  ]],
  ['Getting around', [
    ['Ctrl K', 'Search everything: songs, pages, settings and controls'],
    ['Ctrl F', 'Search'],
    ['Ctrl P', 'Now Playing'],
    ['Ctrl M', 'Mini Player'],
    ['Hold Ctrl', 'See the shortcuts in the sidebar'],
    ['F11', 'Full screen'],
    ['F6', 'Move between the parts of the window'],
    ['Ctrl ,', 'Settings'],
    ['Alt ← / Alt →', 'Back or forward'],
    ['Esc', 'Close'],
    ['Ctrl Q', 'Quit'],
  ]],
  ['Lists', [
    ['↑ / ↓', 'Move between songs'],
    ['Enter', 'Play, or pause the song that is on'],
    ['Shift F10', 'Song menu'],
    ['Alt ↑ / Alt ↓', 'Move a song in Up Next'],
  ]],
  ['Mouse', [
    ['Side buttons', 'Back or forward'],
    ['Right-click a song', 'Song menu'],
    ['Drag a row of albums', 'Scroll it sideways'],
    ['Drag the large artwork', 'Sideways to skip, down to close'],
    ['Scroll down in Now Playing', 'Read about the song and artist'],
    ['Drop files on the window', 'Play them'],
    ['Wheel over the volume', 'Change the volume'],
  ]],
  ['Display', [['Ctrl + / Ctrl -', 'Larger or smaller text and controls']]],
];

const PLACES: Route[] = [{ page: 'home' }, { page: 'search', words: '' }, { page: 'recent' }, { page: 'liked' }, { page: 'files' }, { page: 'downloads' }, { page: 'listening' }];
export const placeKey = (page: string) => PLACES.findIndex((place) => place.page === page) + 1;

/** Moves to the next row of the same list. */
function moveFocus(from: HTMLElement, by: number) {
  const scope = from.closest('[data-rows]') ?? document.getElementById('page');
  const rows = [...(scope?.querySelectorAll<HTMLElement>('.row') ?? [])];
  const at = rows.indexOf(from);
  const row = at < 0 ? rows[0] : rows[at + by];
  row?.focus({ preventScroll: true });
  row?.scrollIntoView({ block: 'nearest' });
  return !!row;
}

/** F6 goes around the parts of a window, as elsewhere in Windows. */
function nextPart(by: number) {
  const parts = [...document.querySelectorAll<HTMLElement>('.shell:not([inert]) :is(#page, .sidebar, .topbar, .player), .now-screen :is(.close, .side, .stage, .about-song)')];
  const at = parts.findIndex((part) => part.contains(document.activeElement));
  for (let step = 1; step <= parts.length; step++) {
    const part = parts[(at + by * step + parts.length * 2) % parts.length];
    const first = part.querySelector<HTMLElement>('[aria-current]:is(button), button:enabled, input:enabled');
    if (first) return first.focus();
  }
}

function onKey(event: KeyboardEvent) {
  const { menu, nowPlaying, player, palette, filled, full } = useStore.getState();
  const target = event.target as HTMLElement;
  const typing = target.matches?.('input:not([type=range], [type=checkbox])');
  const slider = target.matches?.('input[type=range], [role=slider]');
  const { ctrlKey: ctrl, shiftKey: shift, altKey: alt } = event;
  // On a keyboard for another script, a shortcut's letter is known by its place.
  const letter = /^[ -~]$/.test(event.key) ? event.key : event.code.replace(/^(Key|Digit)/, '');
  const key = event.key.length === 1 ? letter.toLowerCase() : event.key;
  const by = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: 1, ArrowUp: -1 }[key];

  const act = (): boolean | void => {
    if (key === 'Escape') {
      if (menu) return openMenu(null);
      if (palette) return setPalette(false);
      if (filled) return setFilled(false);
      if (full) return run(toggleFull());
      if (nowPlaying) return setNowPlaying(false);
      return false;
    }
    if (key === 'F11') return run(toggleFull());
    if (key === 'F6') return nextPart(shift ? -1 : 1);
    if (ctrl && key === 'k') return setPalette(!palette);
    // Behind it, nothing listens.
    if (palette) return false;
    if (ctrl && shift) {
      if (key === 's') return toggleShuffle();
      if (key === 'r') return cycleRepeat();
      if (key === 'l' && player?.track) return toggleLike(player.track);
      return false;
    }
    if (ctrl) {
      if (key === 'f') {
        setNowPlaying(false);
        return void requestAnimationFrame(() => document.querySelector<HTMLInputElement>('.search-field input')?.select());
      }
      if (key === 'p') return void (player?.track && setNowPlaying(!nowPlaying));
      if (key === 'm') return run(core.miniPlayer(true));
      if (key === 'q') return run(core.quit());
      if (key === ',') return go({ page: 'settings' });
      // The page would start again and forget where it was.
      if (key === 'r') return;
      if (PLACES[Number(key) - 1]) return go(PLACES[Number(key) - 1]);
      if (typing || !by) return false;
      if (key === 'ArrowRight') return run(core.next());
      if (key === 'ArrowLeft') return run(core.previous());
      return setVolume(Math.max(0, Math.min(100, (player?.volume ?? 100) - by * 5)));
    }
    if (alt) return !typing && (key === 'ArrowLeft' || key === 'ArrowRight') ? step(by as 1 | -1) : false;
    if (typing || slider || menu) return false;
    if (shift && (key === 'ArrowLeft' || key === 'ArrowRight')) {
      if (player?.track) seek(Math.max(0, Math.min(player.duration, player.position + by! * 10)));
      return;
    }
    if (key === 'ArrowDown' || key === 'ArrowUp') return moveFocus(target, by!);
    if (key === 'F5') return;
    // Space also presses the button that has the focus.
    if (key === ' ' && !target.closest?.('button, input, a, summary')) return toggle();
    return false;
  };
  if (!event.defaultPrevented && act() !== false) event.preventDefault();
}

/** Long enough that using a shortcut doesn't flash them */
const HOLD = 280;
let holding: ReturnType<typeof setTimeout> | undefined;

/** Shows the sidebar's shortcuts for as long as Ctrl is held. */
function showHints(on: boolean) {
  clearTimeout(holding);
  if (on) holding = setTimeout(() => (document.documentElement.dataset.hints = ''), HOLD);
  else delete document.documentElement.dataset.hints;
}

function onHold(event: KeyboardEvent) {
  if (event.key !== 'Control') {
    // Part of a shortcut that is used already
    if (event.type === 'keydown' && !('hints' in document.documentElement.dataset)) clearTimeout(holding);
  } else if (event.type === 'keyup') showHints(false);
  else if (!event.repeat && !event.altKey && !event.shiftKey) showHints(true);
}

const onAway = () => showHints(false);

function onMouse(event: MouseEvent) {
  if (event.button !== 3 && event.button !== 4) return;
  event.preventDefault();
  step(event.button === 3 ? -1 : 1);
}

/** The browser's own menu offers things like Reload, which mean nothing here. */
function onMenu(event: MouseEvent) {
  if (!(event.target as HTMLElement).matches('input')) event.preventDefault();
}

/** Glass catches the light where the pointer is. */
let lit: PointerEvent | null = null;
function onLight(event: PointerEvent) {
  // Once for each picture on the screen. A mouse can report far more often.
  if (!lit) requestAnimationFrame(light);
  lit = event;
}

function light() {
  const event = lit!;
  lit = null;
  const glass = (event.target as HTMLElement).closest?.<HTMLElement>('.glass');
  if (!glass) return;
  const { left, top } = glass.getBoundingClientRect();
  glass.style.setProperty('--x', `${event.clientX - left}px`);
  glass.style.setProperty('--y', `${event.clientY - top}px`);
}

export function listenForInput() {
  window.addEventListener('keydown', onKey);
  window.addEventListener('keydown', onHold);
  window.addEventListener('keyup', onHold);
  window.addEventListener('blur', onAway);
  window.addEventListener('mouseup', onMouse);
  window.addEventListener('contextmenu', onMenu);
  window.addEventListener('pointermove', onLight, { passive: true });
  return () => {
    window.removeEventListener('keydown', onKey);
    window.removeEventListener('keydown', onHold);
    window.removeEventListener('keyup', onHold);
    window.removeEventListener('blur', onAway);
    window.removeEventListener('mouseup', onMouse);
    window.removeEventListener('contextmenu', onMenu);
    window.removeEventListener('pointermove', onLight);
  };
}
