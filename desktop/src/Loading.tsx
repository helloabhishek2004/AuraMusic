import type { ReactNode } from 'react';
import { t } from './words';

const some = (count: number, make: (index: number) => ReactNode) => Array.from({ length: count }, (_, index) => make(index));

const heading = <i className="bone title" />;
const text = <span className="bone-text"><i className="bone" /><i className="bone" /></span>;
const songs = (count: number) => some(count, (index) => <div className="bone-song" key={index}><i className="bone pic" />{text}</div>);
const cards = (count: number, round = false) => some(count, (index) => <div className="bone-card" key={index}><i className={round ? 'bone pic round' : 'bone pic'} />{text}</div>);
const top = (round = false) => <div className="bone-top"><i className={round ? 'bone pic round' : 'bone pic'} /><div>{heading}{text}<i className="bone pill" /><i className="bone pill" /></div></div>;

/** Each looks like what is on its way, so nothing jumps when it comes. */
const SHAPES = {
  songs: () => songs(8),
  few: () => songs(4),
  cards: () => <>{heading}<div className="strip">{cards(8)}</div></>,
  grid: () => <div className="grid">{cards(12)}</div>,
  home: () => <>{heading}<div className="strip"><div className="song-grid">{songs(12)}</div></div>{heading}<div className="strip">{cards(8)}</div></>,
  record: () => <>{top()}{songs(8)}</>,
  artist: () => <>{top(true)}{songs(5)}<div className="strip">{cards(8)}</div></>,
  found: () => <><div className="best"><i className="bone block" /><div>{songs(4)}</div></div>{heading}<div className="strip">{cards(8, true)}</div></>,
  figures: () => <>{heading}<div className="figures">{some(4, (index) => <i className="bone block" key={index} />)}</div>{songs(5)}</>,
  lyrics: () => some(9, (index) => <i className="bone line" key={index} />),
  text: () => some(4, (index) => <i className="bone line" key={index} />),
  settings: () => <>{heading}{some(8, (index) => <i className="bone setting-bone" key={index} />)}</>,
};

export function Loading({ as = 'cards' }: { as?: keyof typeof SHAPES }) {
  return (
    <div className={`bones bones-${as}`} role="status">
      <span className="sr-only">{t('Loading')}</span>
      <div aria-hidden="true">{SHAPES[as]()}</div>
    </div>
  );
}
