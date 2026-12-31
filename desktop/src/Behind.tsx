import { useEffect, useRef } from 'react';
import { core } from './core';

/** The longest wait before asking again, when Windows gives no picture */
const LONGEST = 60_000;
/** Dark text from here up, light text from here down. In between, whichever it was, so that it doesn't flicker. */
const LIGHT = 0.188;
const DARK = 0.172;

/** How bright a picture is on average, from 0 to 1, as contrast is measured. Looks at one pixel in 37. */
function brightness(pixels: Uint8ClampedArray) {
  let sum = 0;
  let count = 0;
  for (let i = 0; i < pixels.length; i += 148, count++) sum += 0.2126 * (pixels[i] / 255) ** 2.2 + 0.7152 * (pixels[i + 1] / 255) ** 2.2 + 0.0722 * (pixels[i + 2] / 255) ** 2.2;
  return sum / count;
}

/** What is on the screen behind the mini player. Drawn again only when that changes. */
export function Behind({ onSeen, onLight }: { onSeen: (seen: boolean) => void; onLight: (light: boolean) => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let on = true;
    const watch = async () => {
      const context = canvas.current!.getContext('2d', { alpha: false })!;
      let first = true;
      let wait = 1000;
      while (on) {
        try {
          const picture = await core.behind(first);
          first = false;
          wait = 1000;
          if (!on || picture.byteLength < 5) continue;
          const [width, height] = new Uint16Array(picture, 0, 2);
          if (context.canvas.width !== width || context.canvas.height !== height) Object.assign(context.canvas, { width, height });
          const pixels = new Uint8ClampedArray(picture, 4);
          context.putImageData(new ImageData(pixels, width, height), 0, 0);
          const bright = brightness(pixels);
          if (bright > LIGHT) onLight(true);
          else if (bright < DARK) onLight(false);
          onSeen(true);
        } catch {
          // The PC is locked, or this screen can't be read. The song's colours are shown meanwhile.
          if (on) onSeen(false);
          first = true;
          await new Promise((done) => setTimeout(done, wait));
          wait = Math.min(LONGEST, wait * 2);
        }
      }
    };
    void watch();
    return () => {
      on = false;
    };
  }, [onSeen, onLight]);
  return <canvas ref={canvas} className="behind" aria-hidden="true" />;
}
