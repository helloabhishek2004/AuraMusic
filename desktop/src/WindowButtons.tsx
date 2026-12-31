import { getCurrentWindow } from '@tauri-apps/api/window';
import { useEffect, useState } from 'react';
import { run, useStore } from './store';
import { t } from './words';

/** Drawn like the ones Windows has, with lines one pixel wide at every scale. */
const LINES = {
  minimise: 'M0 5.5h10',
  maximise: 'M.5.5h9v9h-9z',
  restore: 'M.5 2.5h7v7h-7zM2.5 2.5v-2h7v7h-2',
  close: 'M.5.5l9 9M9.5.5l-9 9',
};

function Button({ line, label, onClick }: { line: keyof typeof LINES; label: string; onClick: () => void }) {
  return (
    <button type="button" aria-label={label} title={label} className={line === 'close' ? 'shut' : undefined} onClick={onClick}>
      <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" aria-hidden="true"><path d={LINES[line]} /></svg>
    </button>
  );
}

export function WindowButtons() {
  const frame = getCurrentWindow();
  const [large, setLarge] = useState(false);
  useEffect(() => {
    const look = () => {
      void getCurrentWindow().isMaximized().then(setLarge);
      // Windows can also end full screen by itself.
      void getCurrentWindow().isFullscreen().then((full) => full !== useStore.getState().full && useStore.setState({ full }));
    };
    look();
    window.addEventListener('resize', look);
    return () => window.removeEventListener('resize', look);
  }, []);
  return (
    <div className="caption">
      <Button line="minimise" label={t('Minimise')} onClick={() => run(frame.minimize())} />
      <Button line={large ? 'restore' : 'maximise'} label={large ? t('Restore') : t('Maximise')} onClick={() => run(frame.toggleMaximize())} />
      <Button line="close" label={t('Close')} onClick={() => run(frame.close())} />
    </div>
  );
}
