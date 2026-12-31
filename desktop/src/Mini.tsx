import { AnimatePresence, motion, MotionConfig } from 'motion/react';
import { useEffect, useState } from 'react';
import { Artwork } from './Artwork';
import { Backdrop } from './Backdrop';
import { Behind } from './Behind';
import { IconButton, LikeButton, RepeatButton, ShuffleButton, Transport, Volume } from './Controls';
import { core } from './core';
import { Glass } from './Glass';
import { softScrolling } from './glide';
import { OutputList } from './Outputs';
import { Progress } from './Progress';
import { Slider } from './Slider';
import { run, startMini, toggle, useStore } from './store';
import { t, useTongue } from './words';

/** The small window that stays above the others. Taller, it shows the artwork large. */
export function Mini() {
  useTongue();
  const track = useStore((state) => state.player?.track);
  const kept = useStore((state) => state.settings?.miniOpacity ?? 100);
  const still = useStore((state) => state.settings?.reduceMotion ?? false);
  const solid = useStore((state) => state.settings?.reduceTransparency ?? false);
  const clear = useStore(({ settings: s }) => !!s?.miniGlass && !s.reduceTransparency);
  const [seen, setSeen] = useState(false);
  const [light, setLight] = useState(false);
  const message = useStore((state) => state.message);
  const [opacity, setOpacity] = useState(kept);
  const [options, setOptions] = useState(false);
  useEffect(startMini, []);
  useEffect(softScrolling, []);
  // The picture that shrinks into this window waits for it.
  const ready = useStore((state) => !!state.player && !!state.settings);
  useEffect(() => { if (ready) run(core.miniDrawn()); }, [ready]);
  useEffect(() => setOpacity(kept), [kept]);
  // Written once the slider rests, not at every step of it.
  useEffect(() => {
    if (opacity === kept) return;
    const timer = setTimeout(() => run(core.setMiniOpacity(opacity)), 250);
    return () => clearTimeout(timer);
  }, [opacity, kept]);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const by = { ArrowRight: core.next, ArrowLeft: core.previous }[event.key];
      if (event.key === 'Escape') {
        if (options) setOptions(false);
        else run(core.miniPlayer(false));
      } else if (event.ctrlKey && by) run(by());
      else if (event.key === ' ' && !(event.target as HTMLElement).closest('button')) toggle();
      else return;
      event.preventDefault();
    };
    const noMenu = (event: Event) => event.preventDefault();
    window.addEventListener('keydown', onKey);
    window.addEventListener('contextmenu', noMenu);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('contextmenu', noMenu);
    };
  }, [options]);

  return (
    <MotionConfig reducedMotion={still ? 'always' : 'user'}>
      <main className="mini" data-still={still || undefined} data-solid={solid || undefined} data-glass={(clear && seen) || undefined} data-light={(clear && seen && light) || undefined} style={{ '--see': opacity / 100 } as React.CSSProperties} data-tauri-drag-region>
        <Backdrop />
        {clear && <Behind onSeen={setSeen} onLight={setLight} />}
        <Glass radius={14} className="mini-glass" aria-hidden="true" data-tauri-drag-region />
        <div className="mini-cover" data-tauri-drag-region><Artwork src={track?.artwork} size="card" /></div>
        <div className="mini-body" data-tauri-drag-region>
          <div className="mini-top" data-tauri-drag-region>
            <span className="names" data-tauri-drag-region>
              <strong data-tauri-drag-region>{track?.title ?? t('Not Playing')}</strong>
              <span data-tauri-drag-region>{message || (track?.artist ?? t('Pick a song in AuraMusic'))}</span>
            </span>
            <IconButton icon="slider_horizontal_3" label={t('Sound device and opacity')} size={14} aria-expanded={options} on={options} onClick={() => setOptions(!options)} />
            <IconButton icon="arrow_up_left_arrow_down_right" label={t('Back to AuraMusic')} size={13} onClick={() => run(core.miniPlayer(false))} />
          </div>
          <Progress />
          <div className="mini-buttons">
            <ShuffleButton />
            <Transport />
            <RepeatButton />
            <LikeButton />
          </div>
          <div className="mini-volume"><Volume /></div>
        </div>
        <AnimatePresence>{options && (
          <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 8 }} transition={{ type: 'spring', bounce: 0, duration: .28 }} className="mini-options" role="region" aria-label={t('Options')}>
            <div className="mini-top">
              <span className="mini-see">
                {t('Opacity')}
                <Slider label={t('Opacity')} text={`${opacity}%`} min={30} step={5} value={opacity} onChange={setOpacity} />
              </span>
              <IconButton icon="xmark" label={t('Close options')} size={12} autoFocus onClick={() => setOptions(false)} />
            </div>
            <OutputList onChosen={() => setOptions(false)} />
          </motion.div>
        )}</AnimatePresence>
      </main>
    </MotionConfig>
  );
}
