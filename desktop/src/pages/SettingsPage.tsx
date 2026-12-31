import { getVersion } from '@tauri-apps/api/app';
import { open, save } from '@tauri-apps/plugin-dialog';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { IconButton } from '../Controls';
import { core, type Backups, type Storage } from '../core';
import { Equalizer } from '../Equalizer';
import { Icon } from '../Icon';
import { Loading } from '../Loading';
import { OutputList } from '../Outputs';
import logo from '../logo.svg';
import { Pick } from '../Pick';
import { Segments } from '../Segments';
import { Choice, Confirm, Fact, Findable, Group, Row, Switch } from '../SettingRows';
import { go, importBackup, run, saveSettings, say, useStore, type InfoPage } from '../store';
import { size, when } from '../time';
import { Unfold } from '../Unfold';
import { updateText } from '../updates';
import { many, t, TONGUES, tongue } from '../words';
import { chooseFolder } from './Library';

const PAGES: [InfoPage, string, string][] = [
  ['help', 'question_circle_fill', 'Help'],
  ['health', 'waveform_path_ecg', 'Library Health'],
  ['shortcuts', 'keyboard', 'Keyboard and Mouse'],
  ['privacy', 'lock_fill', 'Privacy Policy'],
  ['terms', 'doc_text_fill', 'Terms of Service'],
  ['licences', 'star_fill', 'Acknowledgements'],
  ['creator', 'person_crop_circle_fill', 'About the Creator'],
];
const FILTERS = [{ name: t('AuraMusic backup'), extensions: ['json'] }];
const LIMITS = [['256', '256 MB'], ['1024', '1 GB'], ['4096', '4 GB'], ['0', 'Automatic']] as const;
const DOWNLOADS = [['high', 'High'], ['best', 'Best']] as const;
const STREAMS = [['low', 'Data Saver'], ['high', 'High'], ['best', 'Best']] as const;

const SCRIPTS = [['original', 'Original'], ['latin', 'English Letters']] as const;

function StorageGroup() {
  const limit = useStore((state) => state.settings!.cacheLimit);
  const library = useStore((state) => state.library);
  const [used, setUsed] = useState<Storage | null>(null);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const measure = useCallback(() => run(core.storage().then(setUsed)), []);
  useEffect(measure, [measure, library]);

  const clear = async () => {
    setBusy(true);
    await core.clearCache().finally(() => setBusy(false));
    say(t('Cache cleared'));
    measure();
  };
  const remove = async () => {
    setAsking(false);
    await core.removeDownloads(null);
    say(t('Downloads removed'));
  };
  const { downloads = 0, cache = 0 } = used ?? {};
  const whole = Math.max(downloads + cache, limit * 1024 ** 2, 1);
  return (
    <Group title="Storage" note="The cache holds artwork and parts of songs, so they load faster. A new limit is used the next time AuraMusic opens.">
      <Findable words={['Storage', 'Downloads', 'Cache']}><div className="setting storage">
        <div className="storage-bar" aria-hidden="true">
          <span style={{ width: `${(downloads / whole) * 100}%` }} />
          <span style={{ width: `${(cache / whole) * 100}%` }} />
        </div>
        <p><i /> {t('Downloads')} <b>{used ? size(downloads) : ''}</b> <i /> {t('Cache')} <b>{used ? size(cache) : ''}</b></p>
      </div></Findable>
      <Choice label="Cache Limit">
        <Segments label={t('Cache limit')} value={String(limit) as (typeof LIMITS)[number][0]} choices={LIMITS} onChange={(value) => saveSettings({ cacheLimit: Number(value) })} />
      </Choice>
      <Row icon="arrow_2_circlepath" label={busy ? 'Clearing…' : 'Clear Cache'} disabled={busy} onClick={() => run(clear())} />
      {asking ? (
        <Confirm question={t('Delete {size} of downloaded songs from this PC?', { size: size(downloads) })} button="Remove All" onYes={() => run(remove())} onNo={() => setAsking(false)} />
      ) : (
        <Row icon="trash" label="Remove All Downloads" danger disabled={!downloads} onClick={() => setAsking(true)} />
      )}
    </Group>
  );
}

function BackupGroup() {
  const automatic = useStore((state) => state.settings!.autoBackup);
  const [found, setFound] = useState<Backups | null>(null);
  const [looked, setLooked] = useState(false);
  const [clearing, setClearing] = useState(false);
  const load = useCallback(() => core.backups().then(setFound), []);
  useEffect(() => {
    run(load());
    const off = core.onBackup(() => run(load()));
    return () => void off.then((stop) => stop());
  }, [load]);

  const exportTo = async () => {
    const path = await save({ defaultPath: 'AuraMusic backup.json', filters: FILTERS });
    if (!path) return;
    await core.exportBackup(path);
    say(t('Backup saved'));
  };
  const importFrom = async () => {
    const path = await open({ filters: FILTERS });
    if (path) await importBackup(path);
  };
  const clearHistory = async () => {
    setClearing(false);
    await core.clearHistory();
    say(t('Listening history cleared'));
  };
  const last = found?.last;
  const note = last
    ? [t('Last backed up {when}.', { when: when(last.at) }), `${many(last.songs, '{n} song', '{n} songs')}, ${many(last.playlists, '{n} playlist', '{n} playlists')}, ${last.bytes < 1024 ** 2 ? '< 1 MB' : size(last.bytes)}.`, t('Kept in the AuraMusic folder in your Documents.')].join(' ')
    : 'Backups hold your likes, playlists, history, music taste and language. They are kept in the AuraMusic folder in your Documents.';
  return (
    <Group title="Backup" note={note}>
      <Switch icon="arrow_2_circlepath" label="Back Up Automatically" detail="Save changes to your library as they happen" on={automatic} onChange={(autoBackup) => saveSettings({ autoBackup })} />
      <Row icon="floppy_disk" label="Back Up Now" onClick={() => run(core.backUpNow().then(() => say(t('Library backed up'))))} />
      <Row icon="arrow_uturn_left" label="Restore Backup" detail="Adds to your library and removes nothing" onClick={() => run(importFrom())} />
      {looked && found?.earlier ? (
        <Fact icon="checkmark_circle_fill" label="Found a backup" detail={found.earlier}>
          <button type="button" className="button primary" onClick={() => run(importBackup(found.earlier!).then(() => setLooked(false)))}>{t('Restore')}</button>
        </Fact>
      ) : (
        <Row
          icon="search"
          label="Look for a Backup"
          onClick={() => run(core.backups().then((next) => {
            setFound(next);
            setLooked(true);
            if (!next.earlier) say(t('No earlier backup was found in your Documents'));
          }))}
        />
      )}
      <Row icon="arrow_up_right" label="Save a Copy…" onClick={() => run(exportTo())} />
      {clearing ? (
        <Confirm question="Clear your listening history for good?" button="Clear" onYes={() => run(clearHistory())} onNo={() => setClearing(false)} />
      ) : (
        <Row icon="clock_fill" label="Clear Listening History" danger onClick={() => setClearing(true)} />
      )}
    </Group>
  );
}

export function SettingsPage({ at }: { at?: string }) {
  const settings = useStore((state) => state.settings);
  const update = useStore((state) => state.update);
  const [folders, setFolders] = useState<string[]>([]);
  const [version, setVersion] = useState('');
  const [atLogin, setAtLogin] = useState(false);
  const finding = useStore((state) => state.finding.trim());
  const page = useRef<HTMLDivElement>(null);
  const [none, setNone] = useState(false);
  useLayoutEffect(() => setNone(!!finding && !page.current?.querySelector('.box > *')), [finding]);

  // Led here from somewhere else, to one of the settings
  useEffect(() => {
    if (!at || !settings) return;
    const row = page.current?.querySelector<HTMLElement>(`[data-setting="${CSS.escape(at)}"]`);
    if (!row) return;
    row.scrollIntoView({ block: 'center', behavior: settings.reduceMotion ? 'instant' : 'auto' });
    row.dataset.found = '';
    row.querySelector<HTMLElement>('input, button')?.focus({ preventScroll: true });
    const timer = setTimeout(() => delete row.dataset.found, 1800);
    return () => {
      clearTimeout(timer);
      delete row.dataset.found;
    };
  }, [at, !settings]);
  const loadFolders = () => core.folders().then(setFolders);

  useEffect(() => {
    run(loadFolders());
    run(core.startsAtLogin().then(setAtLogin));
    run(getVersion().then(setVersion));
  }, []);

  if (!settings) return <Loading as="settings" />;
  const taste = [
    settings.languages.length && many(settings.languages.length, '{n} language', '{n} languages'),
    settings.genres.length && many(settings.genres.length, '{n} genre', '{n} genres'),
    settings.artists.length && many(settings.artists.length, '{n} artist', '{n} artists'),
  ].filter(Boolean).join(', ');
  return (
    <div className="settings" ref={page} data-finding={finding ? '' : undefined}>
      <h1>{t('Settings')}</h1>
      {none && <div className="empty"><p>{t('No settings match.')}</p></div>}
      <Group title="Language" note="Songs, artists and what other services send stay in their own language. Help and the legal pages are in English.">
        <Findable words={['Language', ...TONGUES.flat()]}>
          <div className="setting" data-setting="App language">
            <Icon name="globe" size={18} />
            <span className="what">{t('App language')}</span>
            <Pick label={t('App language')} value={tongue()} choices={TONGUES} onChange={(language) => saveSettings({ language })} />
          </div>
        </Findable>
      </Group>
      <Group title="Playback" note="Normalize Volume and the equalizer work with downloaded songs and files on this PC. Online songs play as they are.">
        <Switch icon="speaker_2_fill" label="Normalize Volume" detail="Keep songs at a similar loudness" on={settings.normalize} onChange={(normalize) => saveSettings({ normalize })} />
        <Switch icon="infinite" label="Autoplay" detail="Keep playing similar songs when the queue ends" on={settings.autoplay} onChange={(autoplay) => saveSettings({ autoplay })} />
        <Switch icon="shuffle" label="Smart Shuffle" detail="Mix songs by how often you play them" on={settings.smartShuffle} onChange={(smartShuffle) => saveSettings({ smartShuffle })} />
        <Switch icon="slider_horizontal_3" label="Equalizer" on={settings.equalizer} onChange={(equalizer) => saveSettings({ equalizer })} />
        <Findable words={['Equalizer']}><Unfold open={settings.equalizer}><Equalizer bands={settings.bands} /></Unfold></Findable>
      </Group>
      <Group title="Play On" note="Used by downloads, free music and files on this PC. Other online songs play where Windows plays them.">
        <Findable words={['Play On', 'Speakers, headphones']}><OutputList /></Findable>
      </Group>
      <Group title="Lyrics" note="Lyrics inside a file, or beside it as an .lrc file, come first. The services are asked from the top until one has the song.">
        <Choice label="Write Lyrics In" detail="English letters show how the words sound. They are not a translation.">
          <Segments label={t('Write Lyrics In')} value={settings.lyricsScript} choices={SCRIPTS} onChange={(lyricsScript) => saveSettings({ lyricsScript })} />
        </Choice>
        <Switch icon="quote_bubble_fill" label="LRCLIB" detail="A free library, with timing for most songs" on={settings.lrclib} onChange={(lrclib) => saveSettings({ lrclib })} />
        <Switch icon="quote_bubble_fill" label="KuGou" detail="With timing, when LRCLIB has none" on={settings.kugou} onChange={(kugou) => saveSettings({ kugou })} />
        <Switch icon="quote_bubble_fill" label="Lyrics.ovh" detail="Words without timing, asked last" on={settings.lyricsOvh} onChange={(lyricsOvh) => saveSettings({ lyricsOvh })} />
      </Group>
      <Group title="Audio Quality" note="High is MP3. Best is FLAC when the song has one, and uses several times the data. Data Saver is a smaller MP3. Windows says which connections are metered.">
        <Choice label="Free Music" detail="On unmetered connections">
          <Segments label={t('Quality on unmetered connections')} value={settings.streamQuality} choices={STREAMS} onChange={(streamQuality) => saveSettings({ streamQuality })} />
        </Choice>
        <Choice label="Free Music" detail="On metered connections">
          <Segments label={t('Quality on metered connections')} value={settings.meteredQuality} choices={STREAMS} onChange={(meteredQuality) => saveSettings({ meteredQuality })} />
        </Choice>
        <Fact icon="wifi" label="Other Online Songs" detail="Follow the speed of your connection" value="Automatic" />
        <Fact icon="folder_fill" label="Files on This PC" value="Original" />
        <Choice label="Download Quality">
          <Segments label={t('Download quality')} value={settings.downloadQuality === 'best' ? 'best' : 'high'} choices={DOWNLOADS} onChange={(downloadQuality) => saveSettings({ downloadQuality })} />
        </Choice>
      </Group>
      <Group title="Downloads">
        <Switch icon="wifi" label="Unmetered Connections Only" detail="Don’t download when your data is limited" on={settings.unmeteredOnly} onChange={(unmeteredOnly) => saveSettings({ unmeteredOnly })} />
        <Switch icon="heart" label="Download Liked Songs" detail="Save free songs when you like them" on={settings.downloadLiked} onChange={(downloadLiked) => saveSettings({ downloadLiked })} />
        <Row icon="arrow_down_circle_fill" label="Open Downloads" onClick={() => go({ page: 'downloads' })} />
      </Group>
      <StorageGroup />
      <Group title="Music Folders">
        {folders.map((path) => (
          <Findable key={path} words={[path]}><div className="setting">
            <span className="path what">{path}</span>
            <IconButton icon="arrow_2_circlepath" label={t('Look for changes in {path}', { path })} size={15} onClick={() => run(core.addFolder(path).then(({ found }) => say(many(found, '{n} song found', '{n} songs found'))))} />
            <IconButton icon="trash" label={t('Remove {path} from the library', { path })} size={15} onClick={() => run(core.removeFolder(path).then(loadFolders))} />
          </div></Findable>
        ))}
        <Row icon="plus" label="Add a Folder" detail={folders.length ? undefined : 'Play the music that is already on this PC'} onClick={() => run(chooseFolder().then(loadFolders))} />
      </Group>
      <Group title="Personal">
        <Row icon="music_note" label="Music Taste" detail={taste || 'Choose languages, genres and artists'} onClick={() => useStore.setState({ welcoming: true })} />
        <Switch icon="circle_lefthalf_fill" label="Reduce Motion" detail="Fade instead of sliding and scaling" on={settings.reduceMotion} onChange={(reduceMotion) => saveSettings({ reduceMotion })} />
        <Switch icon="square_stack_fill" label="Reduce Transparency" detail="Use solid panels instead of glass" on={settings.reduceTransparency} onChange={(reduceTransparency) => saveSettings({ reduceTransparency })} />
      </Group>
      <Group title="Windows" note="Media keys, headset buttons, the volume panel and the taskbar preview control AuraMusic as well. To open sound files with it, right-click one and choose Play with AuraMusic.">
        <Switch icon="square_arrow_down" label="Keep Playing When Closed" detail="Closing the window leaves AuraMusic beside the clock" on={settings.closeToTray} onChange={(closeToTray) => saveSettings({ closeToTray })} />
        <Switch icon="bell_fill" label="Song Notifications" detail="Name each new song while you use another app" on={settings.notifications} onChange={(notifications) => saveSettings({ notifications })} />
        <Switch icon="person_fill" label="Open at Sign-In" detail="Wait beside the clock when you sign in to Windows" on={atLogin} onChange={(on) => run(core.setStartsAtLogin(on).then(setAtLogin))} />
        <Row icon="rectangle_on_rectangle" label="Mini Player" detail="A small window that stays on top" onClick={() => run(core.miniPlayer(true))} />
        <Switch icon="square_stack_fill" label="Clear Mini Player" detail="Its glass bends what is behind it. Screenshots then leave it out." on={settings.miniGlass} onChange={(miniGlass) => saveSettings({ miniGlass })} />
      </Group>
      <BackupGroup />
      <Group title="About">
        <Row icon="arrow_up_circle_fill" label="Software Update" detail={updateText(update)} onClick={() => go({ page: 'update' })} />
        {PAGES.map(([page, icon, label]) => <Row key={page} icon={icon} label={label} onClick={() => go({ page })} />)}
      </Group>
      <div className="signature">
        <img src={logo} alt="" width={64} height={64} />
        <strong>{t('AuraMusic')}</strong>
        <span className="quiet">{version && t('Version {version}', { version })}</span>
      </div>
    </div>
  );
}
