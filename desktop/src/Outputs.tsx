import { AnimatePresence } from 'motion/react';
import { useEffect, useRef, useState } from 'react';
import { IconButton } from './Controls';
import { pickByKeys, stopAt } from './choices';
import { core, type Device } from './core';
import { Icon } from './Icon';
import { Loading } from './Loading';
import { Morph } from './Morph';
import { run, useStore } from './store';
import { t } from './words';

/** Where the music can be heard. */
export function OutputList({ onChosen }: { onChosen?: () => void }) {
  const chosen = useStore((state) => state.settings?.device ?? '');
  const online = useStore((state) => state.player?.track?.source === 'youtube');
  const [devices, setDevices] = useState<Device[] | null>(null);
  useEffect(() => run(core.outputDevices().then(setDevices)), []);
  const usual = { name: '', label: t('Same as Windows') };
  const lost = chosen && !!devices?.length && !devices.some((device) => device.name === chosen);
  return (
    <>
      <div className="outputs" role="radiogroup" aria-label={t('Play on')} onKeyDown={pickByKeys}>
        {[usual, ...(devices ?? [])].map((device) => (
          <button
            type="button"
            role="radio"
            key={device.name}
            aria-checked={device.name === chosen}
            tabIndex={stopAt(device.name === chosen || (!!lost && !device.name))}
            onClick={(event) => {
              run(core.setOutputDevice(device.name));
              // Arrow keys also press it, and should not close the list.
              if (event.detail) onChosen?.();
            }}
          >
            <Icon name={/head|ear|buds/i.test(device.label) ? 'headphones' : 'hifispeaker_fill'} size={16} />
            <span>{device.label}</span>
            {device.name === chosen && <Icon name="checkmark" size={13} />}
          </button>
        ))}
      </div>
      {!devices && <Loading as="text" />}
      {lost && <p className="quiet">{t('The device you chose is not connected, so the usual one plays.')}</p>}
      {online && (
        <p className="quiet">
          {t('This online song follows Windows.')} <button type="button" className="link" onClick={() => run(core.openSoundSettings())}>{t('Choose in Windows')}</button>
        </p>
      )}
    </>
  );
}

export function OutputButton() {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const elsewhere = useStore((state) => !!state.settings?.device);
  useEffect(() => {
    if (!open) return;
    box.current?.querySelector<HTMLElement>('[aria-checked=true]')?.focus();
    const away = (event: PointerEvent) => !box.current?.contains(event.target as Node) && setOpen(false);
    window.addEventListener('pointerdown', away);
    return () => window.removeEventListener('pointerdown', away);
  }, [open]);
  return (
    <div
      className="pop"
      ref={box}
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || !open) return;
        event.stopPropagation();
        setOpen(false);
        box.current?.querySelector('button')?.focus();
      }}
    >
      <IconButton icon="hifispeaker_fill" label={t('Choose where to play')} size={16} on={elsewhere} aria-expanded={open} onClick={() => setOpen(!open)} />
      <AnimatePresence>
        {open && (
          <div className="pop-box">
            <Morph width={270} corner={{ bottom: true, right: true }}>
              <OutputList onChosen={() => setOpen(false)} />
            </Morph>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
