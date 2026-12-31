import { motion } from 'motion/react';
import { useRef, type ReactNode } from 'react';
import { Artwork } from './Artwork';
import { core, type Collection, type Shelf, type Track } from './core';
import { useThrow } from './gestures';
import { SongRow } from './Songs';
import { Icon } from './Icon';
import { choose, go, run } from './store';
import { t, told } from './words';

const HOVER = { type: 'spring', bounce: 0, duration: 0.35 } as const;

export function Section({ title, children }: { title: string; children: ReactNode }) {
  const strip = useRef<HTMLDivElement>(null);
  useThrow(strip);
  return (
    <section className="shelf" aria-label={title}>
      <h2>{title}</h2>
      <div className="strip" ref={strip}>{children}</div>
    </section>
  );
}

export function Card({ item, large }: { item: Collection; large?: boolean }) {
  const artist = item.id.startsWith('UC');
  const playAll = async () => {
    const { tracks } = await core.openCollection(item.id);
    await core.play(tracks.map((track) => track.id), 0);
  };
  return (
    <motion.div className={large ? 'card large' : 'card'} whileHover={{ y: -4 }} whileTap={{ scale: 0.97 }} transition={HOVER}>
      <button type="button" className="open" onClick={() => go({ page: 'collection', id: item.id })}>
        <Artwork src={item.artwork} size="card" round={artist} />
        <strong>{told(item.title)}</strong>
        <span>{told(item.detail)}</span>
      </button>
      {!artist && (
        <button type="button" className="card-play" aria-label={t('Play {title}', { title: told(item.title) })} onClick={() => run(playAll())}>
          <Icon name="play_fill" size={16} />
        </button>
      )}
    </motion.div>
  );
}

export function SongCard({ track, onPlay }: { track: Track; onPlay: () => void }) {
  return (
    <motion.div className="card" whileHover={{ y: -4 }} whileTap={{ scale: 0.97 }} transition={HOVER}>
      <button type="button" className="open" onClick={onPlay}>
        <Artwork src={track.artwork} size="card" />
        <strong>{track.title}</strong>
        <span>{track.artist}</span>
      </button>
    </motion.div>
  );
}

export function ShelfRow({ shelf }: { shelf: Shelf }) {
  return (
    <Section title={told(shelf.title)}>
      {shelf.songs.length > 0 && (
        <div className="song-grid">
          {shelf.songs.map((track) => (
            // Only the song, so its own radio follows.
            <SongRow key={track.id} compact track={track} onPlay={() => choose([track])} />
          ))}
        </div>
      )}
      {shelf.collections.map((item) => <Card key={item.id} item={item} />)}
    </Section>
  );
}

export function Trouble({ error, again }: { error: string; again: () => void }) {
  return (
    <div className="empty" role="alert">
      <p>{told(error)}</p>
      <button type="button" className="button" onClick={again}>{t('Try Again')}</button>
    </div>
  );
}
