import { useState } from 'react';
import { missing } from './covers';
import { Icon } from './Icon';
import { useStore } from './store';

/** Pixels to ask for: enough for a sharp picture at 200% display scaling, and no more. */
const PIXELS = { row: 96, card: 384, large: 1000 };
export type ArtworkSize = keyof typeof PIXELS;

/** The same picture at another size, where the address allows it. */
export const sized = (url: string, size: ArtworkSize) =>
  url.replace(/=w\d+-h\d+/, `=w${PIXELS[size]}-h${PIXELS[size]}`).replace(/=s\d+/, `=s${PIXELS[size]}`);

type Props = { src: string | null | undefined; size?: ArtworkSize; round?: boolean };

export function Artwork({ src, size = 'row', round }: Props) {
  const [, setBroken] = useState<string>();
  // A missing cover may have been found since.
  useStore((state) => state.covers);
  const [ready, setReady] = useState<string>();
  const wanted = src ? sized(src, size) : undefined;
  const url = wanted && !missing.has(wanted) ? wanted : undefined;
  return (
    <span className={round ? 'art round' : 'art'}>
      {!url && <Icon name={round ? 'person_fill' : 'music_note'} size={22} />}
      {/* Rows have shown this small one already, so there is something to see at once. */}
      {size === 'large' && src && url && <img src={sized(src, 'row')} alt="" draggable={false} />}
      {url && (
        <img
          key={url}
          src={url}
          alt=""
          className={ready === url ? 'ready' : undefined}
          loading={size === 'large' ? 'eager' : 'lazy'}
          decoding="async"
          draggable={false}
          onLoad={() => setReady(url)}
          onError={() => {
            if (navigator.onLine || !url.startsWith('https:')) missing.add(url);
            setBroken(url);
          }}
        />
      )}
    </span>
  );
}
