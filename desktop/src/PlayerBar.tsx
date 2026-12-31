import { motion } from 'motion/react';
import { Artwork } from './Artwork';
import { IconButton, LikeButton, RepeatButton, ShuffleButton, Transport, Volume } from './Controls';
import { core } from './core';
import { Glass } from './Glass';
import { OutputButton } from './Outputs';
import { Progress } from './Progress';
import { run, setNowPlaying, useStore } from './store';
import { t } from './words';

export function PlayerBar() {
  const track = useStore((state) => state.player?.track);
  return (
    <Glass radius={30} className="player" role="region" aria-label={t('Player')}>
      <button type="button" className="now" disabled={!track} aria-haspopup="dialog" onClick={() => setNowPlaying(true)}>
        {track && <span className="sr-only">{t('Now Playing')}</span>}
        {/* Grows into the large artwork of Now Playing, and shrinks back. */}
        <motion.span layoutId="playing" className="thumb" style={{ borderRadius: 20 }} transition={{ type: 'spring', bounce: 0, duration: 0.45 }}>
          <Artwork src={track?.artwork} />
        </motion.span>
        <span className="names" key={track?.id}>
          <strong>{track?.title ?? t('Not Playing')}</strong>
          <span>{track?.artist ?? t('Pick a song to start')}</span>
        </span>
      </button>
      <div className="middle">
        <div className="buttons">
          <ShuffleButton />
          <Transport />
          <RepeatButton />
        </div>
        <Progress />
      </div>
      <div className="extras">
        <LikeButton />
        <Volume />
        <OutputButton />
        <IconButton icon="rectangle_on_rectangle" label={t('Mini Player')} size={16} onClick={() => run(core.miniPlayer(true))} />
        <IconButton icon="quote_bubble_fill" label={t('Lyrics and queue')} size={17} disabled={!track} onClick={() => setNowPlaying(true)} />
      </div>
    </Glass>
  );
}
