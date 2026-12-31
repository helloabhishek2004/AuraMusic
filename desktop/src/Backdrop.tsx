import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useRef } from 'react';
import { useStore } from './store';

const SIZE = 64;

/**
 * Dark enough for grey text to be read over a white cover.
 * Blurs the artwork once, at 64 pixels, and lets the window stretch it. A CSS blur
 * over the whole window looks the same but holds about 100 MB of graphics memory.
 */
function Colours({ artwork }: { artwork: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const image = new Image();
    image.onload = () => {
      const context = canvas.current?.getContext('2d');
      if (!context) return;
      context.filter = 'blur(5px) saturate(1.5) brightness(0.3)';
      // Larger than the canvas, so the blur has no pale edge.
      context.drawImage(image, -10, -10, SIZE + 20, SIZE + 20);
    };
    image.src = artwork;
    return () => {
      image.onload = null;
    };
  }, [artwork]);
  return <canvas ref={canvas} width={SIZE} height={SIZE} />;
}

/** The colours of the song that is playing, spread over the window. */
export function Backdrop() {
  const artwork = useStore((state) => state.player?.track?.artwork);
  return (
    <div className="backdrop" aria-hidden="true">
      <AnimatePresence>
        {artwork && (
          <motion.div key={artwork} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 1.2 }}>
            <Colours artwork={artwork} />
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
