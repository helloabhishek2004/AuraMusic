import type { KeyboardEvent } from 'react';

/** Lets the arrow keys choose in a group of radio buttons, as in Windows itself. Home and End go to its ends. */
export function pickByKeys(event: KeyboardEvent<HTMLElement>) {
  const choices = [...event.currentTarget.querySelectorAll<HTMLElement>('[role=radio]')];
  const at = choices.indexOf(document.activeElement as HTMLElement);
  const ahead = document.documentElement.dir === 'rtl' ? -1 : 1;
  const by = { ArrowDown: 1, ArrowUp: -1, ArrowRight: ahead, ArrowLeft: -ahead }[event.key];
  const to = event.key === 'Home' ? 0 : event.key === 'End' ? choices.length - 1 : by && (at + by + choices.length) % choices.length;
  if (to === undefined || at < 0) return;
  event.preventDefault();
  event.stopPropagation();
  choices[to].focus();
  choices[to].click();
}

/** Tab stops once at such a group: at the one that is chosen, or else at the first. */
export const stopAt = (chosen: boolean) => (chosen ? 0 : -1);
