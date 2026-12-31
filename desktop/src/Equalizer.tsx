import { useEffect, useRef, useState } from 'react';
import { Slider } from './Slider';
import { saveSettings, useStore } from './store';
import { t } from './words';

const BANDS = ['31', '62', '125', '250', '500', '1K', '2K', '4K', '8K', '16K'];
const PRESETS: Record<string, number[]> = {
  Flat: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  'Bass Boost': [6, 5, 4, 2, 0, 0, 0, 0, 0, 0],
  'Treble Boost': [0, 0, 0, 0, 0, 1, 2, 4, 5, 6],
  Vocal: [-2, -2, -1, 1, 3, 4, 3, 2, 0, -1],
  Rock: [4, 3, 2, 0, -1, 0, 1, 3, 4, 4],
  Electronic: [5, 4, 1, 0, -2, 1, 0, 1, 4, 5],
  Acoustic: [3, 3, 2, 1, 1, 1, 2, 2, 2, 1],
};

export function Equalizer({ bands }: { bands: number[] }) {
  // Moves at once. The sound follows a moment later, while still dragging.
  const [shown, setShown] = useState(bands);
  const waiting = useRef<ReturnType<typeof setTimeout>>(undefined);
  const online = useStore((state) => state.player?.track?.source === 'youtube');
  useEffect(() => setShown(bands), [bands]);
  const preset = Object.keys(PRESETS).find((name) => PRESETS[name].every((gain, index) => gain === shown[index]));
  const change = (next: number[]) => {
    setShown(next);
    clearTimeout(waiting.current);
    waiting.current = setTimeout(() => saveSettings({ bands: next }), 120);
  };
  return (
    <>
      <div className="setting chips" role="group" aria-label={t('Preset')}>
        {Object.keys(PRESETS).map((name) => (
          <button type="button" className="chip" key={name} aria-pressed={name === preset} onClick={() => change(PRESETS[name])}>{t(name)}</button>
        ))}
      </div>
      <div className="equalizer" dir="ltr">
        {BANDS.map((band, index) => (
          <div key={band}>
            <output aria-hidden="true">{shown[index] > 0 ? `+${shown[index]}` : shown[index]}</output>
            <Slider vertical label={t('{n} hertz', { n: band })} text={t('{n} decibels', { n: shown[index] })} min={-12} max={12} value={shown[index]} onChange={(gain) => change(shown.with(index, gain))} />
            <span aria-hidden="true">{band}</span>
          </div>
        ))}
      </div>
      {online && <p className="setting quiet">{t('An online song is playing, so you won’t hear a change until you play a downloaded song or a file from this PC.')}</p>}
    </>
  );
}
