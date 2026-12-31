import { motion } from 'motion/react';
import { useLayoutEffect, useRef, useState, type HTMLAttributes, type ReactNode } from 'react';

type Props = Pick<HTMLAttributes<HTMLDivElement>, 'role' | 'aria-label'> & {
  width: number;
  /** The corner that stays where it is, which is the one at the button */
  corner: { right?: boolean; bottom?: boolean };
  children: ReactNode;
};

/** The size of the round button that a menu grows from */
const BUTTON = { width: 32, height: 32, borderRadius: 16, opacity: 0 };

/**
 * A menu that grows out of its button and shrinks back into it, as one piece of glass, after the glass menu of freedesignmd.
 * When what is inside changes, it takes the new height.
 */
export function Morph({ width, corner, children, ...rest }: Props) {
  const inside = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState(0);
  useLayoutEffect(() => {
    const measure = () => setHeight(inside.current!.offsetHeight);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(inside.current!);
    return () => observer.disconnect();
  }, []);
  return (
    <motion.div
      className="glass morph"
      style={{ [corner.right ? 'right' : 'left']: 0, [corner.bottom ? 'bottom' : 'top']: 0 }}
      initial={BUTTON}
      animate={{ width, height, borderRadius: 18, opacity: 1 }}
      exit={{ ...BUTTON, transition: { type: 'spring', bounce: 0, duration: 0.28, opacity: { duration: 0.12, delay: 0.1 } } }}
      transition={{ type: 'spring', stiffness: 340, damping: 29, opacity: { duration: 0.1 } }}
    >
      <motion.div {...rest} ref={inside} className="menu" style={{ width, [corner.right ? 'right' : 'left']: 0, [corner.bottom ? 'bottom' : 'top']: 0 }} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, transition: { duration: 0.1 } }} transition={{ duration: 0.16, delay: 0.05 }}>
        {children}
      </motion.div>
    </motion.div>
  );
}
