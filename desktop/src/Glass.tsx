import { Fragment, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type HTMLAttributes } from 'react';
import { renderGlassMaps } from './vendor/liquid-glass';

/** How much further blue bends than red. This is what colours the edge. */
const SPREAD = 0.22;
/** The widest the bent edge may be, in pixels, and how far it bends for its width */
const BEVEL = 30;
const BEND = 2.6;
const CHANNELS = ['1 0 0 0 0  0 0 0 0 0  0 0 0 0 0', '0 0 0 0 0  0 1 0 0 0  0 0 0 0 0', '0 0 0 0 0  0 0 0 0 0  0 0 1 0 0'];

type LensProps = { id: string; width: number; height: number; radius: number };

/** The filter that bends light like a piece of glass of this shape, and the shine on its edge. Use it as `--lens: url(#id)`. */
export function Lens({ id, width, height, radius }: LensProps) {
  const short = Math.min(width, height);
  const bevel = Math.max(4, Math.min(short * 0.42, BEVEL));
  const maps = useMemo(() => renderGlassMaps(width, height, Math.min(radius, short / 2), bevel, Math.min(devicePixelRatio, 2)), [width, height, radius, bevel, short]);
  if (!maps) return null;
  return (
    <>
      <svg className="lens" aria-hidden="true">
        <filter id={id} x="0" y="0" width={width} height={height} filterUnits="userSpaceOnUse" colorInterpolationFilters="sRGB">
          <feImage href={maps.disp} width={width} height={height} preserveAspectRatio="none" result="map" />
          {CHANNELS.map((only, index) => (
            <Fragment key={only}>
              <feDisplacementMap in="SourceGraphic" in2="map" scale={bevel * BEND * (1 + (index - 1) * SPREAD)} xChannelSelector="R" yChannelSelector="G" result="bent" />
              <feColorMatrix in="bent" values={`${only}  0 0 0 1 0`} result={`part${index}`} />
            </Fragment>
          ))}
          <feComposite in="part0" in2="part1" operator="arithmetic" k2="1" k3="1" result="two" />
          <feComposite in="two" in2="part2" operator="arithmetic" k2="1" k3="1" />
        </filter>
      </svg>
      <span className="rim" aria-hidden="true" style={{ backgroundImage: `url(${maps.spec})` }} />
    </>
  );
}

export const useLensId = () => `glass-${useId().replace(/\W/g, '')}`;

type Props = HTMLAttributes<HTMLDivElement> & { radius: number };

/**
 * Glass that bends what is behind it, and splits its light into colours at the edge.
 * Only for the players and their controls: everything else that floats has the class `glass`, which just blurs.
 */
export function Glass({ radius, className = '', style, children, ...rest }: Props) {
  const id = useLensId();
  const own = useRef<HTMLDivElement>(null);
  const [{ width, height }, setSize] = useState({ width: 0, height: 0 });

  useLayoutEffect(() => {
    // Layout size, so an opening animation's scale doesn't draw the lens again.
    const measure = () => {
      const { offsetWidth, offsetHeight } = own.current!;
      setSize((size) => (size.width === offsetWidth && size.height === offsetHeight ? size : { width: offsetWidth, height: offsetHeight }));
    };
    measure();
    let settled: ReturnType<typeof setTimeout>;
    // Drawing a lens for every size on the way would make resizing the window stutter.
    const observer = new ResizeObserver(() => {
      clearTimeout(settled);
      settled = setTimeout(measure, 90);
    });
    observer.observe(own.current!);
    return () => {
      clearTimeout(settled);
      observer.disconnect();
    };
  }, []);

  const drawn = Math.min(width, height) > 4;
  return (
    <div {...rest} ref={own} className={`glass ${className}`} style={{ ...style, borderRadius: radius, '--lens': drawn ? `url(#${id})` : undefined } as CSSProperties}>
      {drawn && <Lens id={id} width={width} height={height} radius={radius} />}
      {children}
    </div>
  );
}
