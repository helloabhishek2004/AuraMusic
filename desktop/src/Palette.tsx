import { motion } from 'motion/react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Artwork } from './Artwork';
import { core, type Settings, type Track } from './core';
import { Icon } from './Icon';
import { placeKey } from './keys';
import { Pill } from './Pill';
import { Loading } from './Loading';
import { DIALOG } from './Unfold';
import { remember } from './searches';
import { fits } from './SettingRows';
import { choose, cycleRepeat, go, playShuffled, run, saveSettings, searchFor, setNowPlaying, setPalette, toggle, toggleFull, toggleLike, toggleShuffle, useStore, type Route } from './store';
import { t, TONGUES } from './words';

type Entry = { key: string; icon: string; label: string; detail?: string; hint?: string; on?: boolean; song?: Track; act: () => void; /** Also found by these */ words?: string[] };
type Part = { title: string; entries: Entry[] };

const PLACES: [Route, string, string][] = [
  [{ page: 'home' }, 'house_fill', 'Home'],
  [{ page: 'search', words: '' }, 'search', 'Search'],
  [{ page: 'recent' }, 'clock_fill', 'Recently Played'],
  [{ page: 'liked' }, 'heart_fill', 'Liked Songs'],
  [{ page: 'files' }, 'folder_fill', 'Local Files'],
  [{ page: 'downloads' }, 'arrow_down_circle_fill', 'Downloads'],
  [{ page: 'listening' }, 'chart_bar_fill', 'Your Listening'],
  [{ page: 'settings' }, 'gear_alt_fill', 'Settings'],
  [{ page: 'help' }, 'question_circle_fill', 'Help'],
  [{ page: 'shortcuts' }, 'keyboard', 'Keyboard and Mouse'],
  [{ page: 'health' }, 'waveform_path_ecg', 'Library Health'],
  [{ page: 'update' }, 'arrow_up_circle_fill', 'Software Update'],
  [{ page: 'privacy' }, 'lock_fill', 'Privacy Policy'],
  [{ page: 'terms' }, 'doc_text_fill', 'Terms of Service'],
  [{ page: 'licences' }, 'star_fill', 'Acknowledgements'],
  [{ page: 'creator' }, 'person_crop_circle_fill', 'About the Creator'],
];

type Flag = { [K in keyof Settings]: Settings[K] extends boolean ? K : never }[keyof Settings];
/** Settings that are on or off, and change right here */
const SWITCHES: [Flag, string, string][] = [
  ['normalize', 'speaker_2_fill', 'Normalize Volume'],
  ['autoplay', 'infinite', 'Autoplay'],
  ['smartShuffle', 'shuffle', 'Smart Shuffle'],
  ['equalizer', 'slider_horizontal_3', 'Equalizer'],
  ['lrclib', 'quote_bubble_fill', 'LRCLIB'],
  ['kugou', 'quote_bubble_fill', 'KuGou'],
  ['lyricsOvh', 'quote_bubble_fill', 'Lyrics.ovh'],
  ['unmeteredOnly', 'wifi', 'Unmetered Connections Only'],
  ['downloadLiked', 'heart', 'Download Liked Songs'],
  ['reduceMotion', 'circle_lefthalf_fill', 'Reduce Motion'],
  ['reduceTransparency', 'square_stack_fill', 'Reduce Transparency'],
  ['closeToTray', 'square_arrow_down', 'Keep Playing When Closed'],
  ['notifications', 'bell_fill', 'Song Notifications'],
  ['autoBackup', 'arrow_2_circlepath', 'Back Up Automatically'],
  ['autoUpdate', 'arrow_up_circle_fill', 'Update Automatically'],
];
/** The others, which are opened on their page. Each name is that of a row or group there. */
const OPENED: [string, string][] = [
  ['Language', 'globe'], ['Play On', 'hifispeaker_fill'], ['Write Lyrics In', 'textformat'], ['Audio Quality', 'waveform_path_ecg'],
  ['Download Quality', 'arrow_down_circle'], ['Cache Limit', 'floppy_disk'], ['Clear Cache', 'arrow_2_circlepath'], ['Remove All Downloads', 'trash'],
  ['Music Folders', 'folder_fill'], ['Music Taste', 'music_note'], ['Open at Sign-In', 'person_fill'], ['Back Up Now', 'floppy_disk'],
  ['Restore Backup', 'arrow_uturn_left'], ['Clear Listening History', 'clock_fill'],
];

const MOST = 6;
/** Online songs are asked for once typing has stopped, as in the search field. */
const PAUSE = 600;

export function Palette() {
  const dialog = useRef<HTMLDialogElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const [words, setWords] = useState('');
  const [at, setAt] = useState(0);
  const [files, setFiles] = useState<Track[]>([]);
  const [online, setOnline] = useState<Track[] | null>([]);
  const track = useStore((state) => state.player?.track);
  const playing = useStore((state) => state.player?.playing);
  const shuffled = useStore((state) => state.player?.shuffle);
  const repeat = useStore((state) => state.player?.repeat);
  const liked = useStore((state) => !!state.player?.track && state.liked.has(state.player.track.id));
  const settings = useStore((state) => state.settings);
  const playlists = useStore((state) => state.playlists);
  const text = words.trim();

  // The browser keeps the focus inside, and gives it back when this closes.
  useEffect(() => dialog.current!.showModal(), []);

  useEffect(() => {
    let current = true;
    setAt(0);
    if (!text) {
      setFiles([]);
      setOnline([]);
      return;
    }
    setOnline(null);
    core.searchFiles(text).then((found) => current && setFiles(found.slice(0, MOST)), () => {});
    const timer = setTimeout(() => core.searchSongs(text).then((found) => current && setOnline(found.slice(0, MOST)), () => current && setOnline([])), PAUSE);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [text]);

  const parts = useMemo((): Part[] => {
    const controls: Entry[] = [
      ...(track ? [
        { key: 'toggle', icon: playing ? 'pause_fill' : 'play_fill', label: playing ? 'Pause' : 'Play', detail: track.title, hint: 'Space', act: toggle },
        { key: 'next', icon: 'forward_fill', label: 'Next', hint: 'Ctrl →', act: () => run(core.next()) },
        { key: 'previous', icon: 'backward_fill', label: 'Previous', hint: 'Ctrl ←', act: () => run(core.previous()) },
        { key: 'like', icon: liked ? 'heart_fill' : 'heart', label: liked ? 'Remove from Liked Songs' : 'Add to Liked Songs', hint: 'Ctrl Shift L', act: () => toggleLike(track) },
        { key: 'now', icon: 'quote_bubble_fill', label: 'Now Playing', words: ['Lyrics', 'Up Next'], hint: 'Ctrl P', act: () => setNowPlaying(true) },
      ] : []),
      { key: 'shuffle', icon: 'shuffle', label: 'Shuffle', on: shuffled, hint: 'Ctrl Shift S', act: toggleShuffle },
      { key: 'repeat', icon: repeat === 'one' ? 'repeat_1' : 'repeat', label: 'Repeat', on: repeat !== 'off', hint: 'Ctrl Shift R', act: cycleRepeat },
      { key: 'liked', icon: 'heart_fill', label: 'Shuffle Liked Songs', act: () => run(core.likes().then((songs) => (songs.length ? playShuffled(songs) : undefined))) },
      { key: 'full', icon: 'viewfinder', label: 'Full screen', hint: 'F11', act: () => run(toggleFull()) },
      { key: 'mini', icon: 'rectangle_on_rectangle', label: 'Mini Player', hint: 'Ctrl M', act: () => run(core.miniPlayer(true)) },
      { key: 'quit', icon: 'xmark', label: 'Quit AuraMusic', hint: 'Ctrl Q', act: () => run(core.quit()) },
    ];
    const pages = PLACES.map(([route, icon, label]): Entry => ({
      key: route.page, icon, label, hint: route.page === 'settings' ? 'Ctrl ,' : placeKey(route.page) ? `Ctrl ${placeKey(route.page)}` : undefined, act: () => go(route),
    }));
    const choices: Entry[] = !settings ? [] : [
      ...SWITCHES.map(([key, icon, label]) => ({ key, icon, label, on: settings[key], act: () => saveSettings({ [key]: !useStore.getState().settings![key] }) })),
      ...OPENED.map(([label, icon]) => ({ key: label, icon, label, words: label === 'Language' ? TONGUES.flat() : [], act: () => go({ page: 'settings', at: label }) })),
    ];
    const lists = playlists.map((playlist): Entry => ({ key: String(playlist.id), icon: 'music_note_list', label: playlist.name, act: () => go({ page: 'playlist', id: playlist.id }) }));
    if (!text) return [{ title: 'Controls', entries: controls }, { title: 'Go To', entries: pages.slice(0, 8) }];

    const fitting = (entries: Entry[]) => entries.filter((entry) => fits(text, [entry.label, ...(entry.words ?? [])])).slice(0, MOST);
    const songs = (tracks: Track[], all: boolean) => tracks.map((song, index): Entry => ({
      key: song.id, icon: 'music_note', label: song.title, detail: song.artist, song,
      act: () => {
        remember(text);
        // A file is followed by the others. An online song starts its own radio.
        if (all) choose(tracks, index);
        else choose([song]);
      },
    }));
    return [
      { title: 'Go To', entries: fitting(pages) },
      { title: 'Controls', entries: fitting(controls) },
      { title: 'Settings', entries: fitting(choices) },
      { title: 'Playlists', entries: fitting(lists) },
      { title: 'On This PC', entries: songs(files, true) },
      { title: 'Songs', entries: songs(online ?? [], false) },
      { title: 'Search', entries: [{ key: 'search', icon: 'search', label: t('Search for “{words}”', { words: text }), act: () => { remember(text); searchFor(text); } }] },
    ].filter((part) => part.entries.length);
  }, [text, files, online, track, playing, shuffled, repeat, liked, settings, playlists]);

  const all = parts.flatMap((part) => part.entries);
  const chosen = Math.min(at, all.length - 1);
  useEffect(() => {
    list.current?.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' });
  }, [chosen]);

  const take = (entry: Entry | undefined) => {
    if (!entry) return;
    entry.act();
    // A switch stays in sight, to be seen changing.
    if (entry.on === undefined) setPalette(false);
  };
  let index = -1;
  return (
    <motion.dialog
      ref={dialog}
      className="sheet palette"
      aria-label={t('Search everything')}
      {...DIALOG}
      onCancel={(event) => {
        event.preventDefault();
        setPalette(false);
      }}
      onPointerDown={(event) => event.target === dialog.current && setPalette(false)}
    >
      <label className="palette-field">
        <Icon name="search" size={18} />
        <input
          autoFocus
          role="combobox"
          aria-expanded="true"
          aria-controls="palette-list"
          aria-activedescendant={`palette-${chosen}`}
          aria-label={t('Search everything')}
          placeholder={t('Search songs, pages, settings and controls')}
          spellCheck={false}
          value={words}
          onChange={(event) => setWords(event.target.value)}
          onKeyDown={(event) => {
            const by = { ArrowDown: 1, ArrowUp: -1 }[event.key];
            if (by) setAt((chosen + by + all.length) % all.length);
            else if (event.key === 'Enter' && !event.nativeEvent.isComposing) take(all[chosen]);
            else return;
            event.preventDefault();
          }}
        />
        <kbd>{t('Esc')}</kbd>
      </label>
      <p className="sr-only" role="status">{online ? '' : t('Loading')}</p>
      <div className="palette-list" id="palette-list" role="listbox" aria-label={t('Results')} ref={list}>
        <Pill of="[aria-selected=true]" at={`${text} ${chosen}`} className="row-pill" />
        {parts.map((part) => (
          <div role="group" aria-label={t(part.title)} key={part.title}>
            <h3 aria-hidden="true">{t(part.title)}</h3>
            {part.entries.map((entry) => {
              index += 1;
              const own = index;
              return (
                <div role="option" id={`palette-${own}`} key={entry.key} className="palette-row" aria-selected={own === chosen} onPointerMove={() => own !== chosen && setAt(own)} onClick={() => take(entry)}>
                  {entry.song ? <Artwork src={entry.song.artwork} /> : <Icon name={entry.icon} size={17} />}
                  <span className="names"><strong>{t(entry.label)}</strong>{entry.detail && <span>{entry.detail}</span>}</span>
                  {entry.on !== undefined && <span className={entry.on ? 'state on' : 'state'}>{entry.on ? t('On') : t('Off')}</span>}
                  {entry.hint && <kbd>{entry.hint}</kbd>}
                </div>
              );
            })}
          </div>
        ))}
        {!online && <div aria-hidden="true"><Loading as="few" /></div>}
      </div>
    </motion.dialog>
  );
}
