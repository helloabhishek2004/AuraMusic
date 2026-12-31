import { getVersion } from '@tauri-apps/api/app';
import { useEffect, useState } from 'react';
import { core } from '../core';
import { Loading } from '../Loading';
import logo from '../logo.svg';
import { Group, Switch } from '../SettingRows';
import { run, saveSettings, useStore } from '../store';
import { when } from '../time';
import { updateText } from '../updates';
import { t, told } from '../words';

/** Release notes are written in Markdown, with headings and lists only. */
function Notes({ text }: { text: string }) {
  const tidy = (line: string) => line.replace(/^[#*\-\s]+/, '').replace(/[`*]/g, '');
  return (
    <div className="prose">
      {text.split('\n').filter((line) => line.trim()).map((line, index) =>
        line.startsWith('#') ? <h3 key={index}>{tidy(line)}</h3> : <p key={index}>{tidy(line)}</p>,
      )}
    </div>
  );
}

export function UpdatePage() {
  const update = useStore((state) => state.update);
  const automatic = useStore((state) => state.settings?.autoUpdate ?? true);
  const [version, setVersion] = useState('');
  useEffect(() => run(getVersion().then(setVersion)), []);
  const stage = update?.stage ?? 'idle';
  const busy = stage === 'checking' || stage === 'downloading';
  return (
    <>
      <div className="creator">
        <img src={logo} alt="" width={96} height={96} className="plain" />
        <h1>{t('Software Update')}</h1>
        <p className="detail" role="status">{update?.error ? told(update.error) : updateText(update)}</p>
        {stage === 'checking' && <Loading as="text" />}
        {stage === 'downloading' && (
          <div className="progress-line" role="progressbar" aria-label={t('Download')} aria-valuenow={Math.round(update!.progress * 100)}>
            <span style={{ transform: `scaleX(${update!.progress})` }} />
          </div>
        )}
        {stage === 'ready' ? (
          <button type="button" className="button primary" onClick={() => run(core.installUpdate())}>{t('Restart to Update')}</button>
        ) : (
          <button type="button" className="button primary" disabled={busy} onClick={() => run(core.checkUpdate().catch(() => {}))}>{stage === 'available' ? t('Download') : t('Check for Updates')}</button>
        )}
        <p className="quiet">{t('Installed version {version}', { version })}{update?.checked ? `. ${t('Checked {when}.', { when: when(update.checked) })}` : ''}</p>
      </div>
      {update?.notes && <Group title={t('What’s new in {version}', { version: update.version })}><Notes text={update.notes} /></Group>}
      <Group title="Automatic Updates" note="A new version is downloaded while you listen, and put in place when you quit AuraMusic. Your library and settings stay as they are.">
        <Switch icon="arrow_down_circle_fill" label="Update Automatically" on={automatic} onChange={(autoUpdate) => saveSettings({ autoUpdate })} />
      </Group>
    </>
  );
}
