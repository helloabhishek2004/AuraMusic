import { AnimatePresence, motion } from 'motion/react';
import type { ReactNode } from 'react';

export const UNFOLD = {
  initial: { height: 0, opacity: 0 },
  animate: { height: 'auto', opacity: 1 },
  exit: { height: 0, opacity: 0 },
  transition: { type: 'spring', bounce: 0, duration: 0.35 },
} as const;

/** Makes room for something as it comes, and closes the gap as it goes. */
export function Unfold({ open, children }: { open: boolean; children: ReactNode }) {
  return <AnimatePresence initial={false}>{open && <motion.div className="unfold" {...UNFOLD}>{children}</motion.div>}</AnimatePresence>;
}

/** A window inside the window. What is behind it darkens and clears together with it. */
export const DIALOG = {
  initial: { opacity: 0, scale: 0.92, y: 12, '--dim': 0 },
  animate: { opacity: 1, scale: 1, y: 0, '--dim': 1 },
  exit: { opacity: 0, scale: 0.95, y: 8, '--dim': 0 },
  transition: { type: 'spring', bounce: 0, duration: 0.32 },
} as const;
