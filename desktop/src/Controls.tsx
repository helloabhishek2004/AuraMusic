import { motion } from 'motion/react';
import { useRef, type ButtonHTMLAttributes } from 'react';
import { core } from './core';
import { Glass } from './Glass';
import { Icon } from './Icon';
import { cycleRepeat, run, setVolume, toggle, toggleLike, toggleShuffle, useStore } from './store';
import { Slider } from './Slider';
import { t } from './words';

type ButtonProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'name'> & { icon: string; label: string; size?: number; on?: boolean; /** Sits on a clear glass disc */ glass?: boolean };

export function IconButton({ icon, label, size = 18, on, glass, className = '', ...rest }: ButtonProps) {
  // The first one is just there. Another one pops in.
  const first = useRef(icon);
  if (first.current !== icon) first.current = '';
  return (
    <button {...rest} type="button" className={`icon-button ${on ? 'on' : ''} ${className}`} aria-label={label} title={label} aria-pressed={on}>
      {glass && <Glass radius={99} className="disc" aria-hidden="true" />}
      <span key={icon} className={first.current ? undefined : 'pop-in'}><Icon name={icon} size={size} /></span>
    </button>
  );
}

const SPRING = { type: 'spring', bounce: 0, duration: 0.3 } as const;

export function Transport({ large }: { large?: boolean }) {
  const playing = useStore((state) => state.player?.playing ?? false);
  const idle = useStore((state) => !state.player?.track);
  const side = large ? 30 : 20;
  return (
    // Time runs from left to right on every player, also where text does not.
    <div dir="ltr" className={large ? 'transport large' : 'transport'}>
      <IconButton glass={large} icon="backward_fill" label={t('Previous')} size={side} disabled={idle} onClick={() => run(core.previous())} />
      <motion.button
        type="button"
        className="play"
        aria-label={playing ? t('Pause') : t('Play')}
        disabled={idle}
        whileTap={{ scale: 0.86 }}
        transition={SPRING}
        onClick={toggle}
      >
        {large && <Glass radius={99} className="disc" aria-hidden="true" />}
        {/* One turns into the other. */}
        <span className="play-icons" data-playing={playing || undefined}>
          <Icon name="play_fill" size={large ? 40 : 25} />
          <Icon name="pause_fill" size={large ? 40 : 25} />
        </span>
      </motion.button>
      <IconButton glass={large} icon="forward_fill" label={t('Next')} size={side} disabled={idle} onClick={() => run(core.next())} />
    </div>
  );
}

export function ShuffleButton() {
  const on = useStore((state) => state.player?.shuffle ?? false);
  return <IconButton icon="shuffle" label={t('Shuffle')} size={17} on={on} data-dot onClick={toggleShuffle} />;
}

const REPEAT_LABEL = { off: 'Repeat off', all: 'Repeat all', one: 'Repeat one song' };

export function RepeatButton() {
  const repeat = useStore((state) => state.player?.repeat ?? 'off');
  return (
    <IconButton icon={repeat === 'one' ? 'repeat_1' : 'repeat'} label={t(REPEAT_LABEL[repeat])} size={17} on={repeat !== 'off'} data-dot onClick={cycleRepeat} />
  );
}

export function LikeButton() {
  const track = useStore((state) => state.player?.track);
  const liked = useStore((state) => !!track && state.liked.has(track.id));
  return (
    <IconButton
      icon={liked ? 'heart_fill' : 'heart'}
      label={liked ? t('Remove from Liked Songs') : t('Add to Liked Songs')}
      on={liked}
      disabled={!track}
      onClick={() => track && toggleLike(track)}
    />
  );
}

export function Volume() {
  const volume = useStore((state) => state.player?.volume ?? 100);
  return (
    <span className="volume">
      <Icon name="speaker_fill" size={14} />
      <Slider label={t('Volume')} text={`${volume}%`} value={volume} wheel={5} onChange={setVolume} />
      <Icon name="speaker_3_fill" size={15} />
    </span>
  );
}
