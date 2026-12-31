import { open } from '@tauri-apps/plugin-dialog';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Artwork } from '../Artwork';
import { IconButton } from '../Controls';
import { Pick } from '../Pick';
import { core, type Collection } from '../core';
import { Icon } from '../Icon';
import logo from '../logo.svg';
import { importBackup, run, saveSettings, say, useStore } from '../store';
import { Toggle } from '../Slider';
import { GENRES, LANGUAGES, meet, suggestArtists } from '../taste';
import { t, TONGUES, tongue } from '../words';
import { chooseFolder } from './Library';

const STEPS = ['hello', 'tongue', 'about', 'restore', 'name', 'languages', 'genres', 'artists', 'pc', 'ready'] as const;
type Step = (typeof STEPS)[number];
/** The steps the progress bar counts */
const SETUP: Step[] = ['name', 'languages', 'genres', 'artists', 'pc'];
const MOST_ARTISTS = 15;

const FEATURES = [
  ['music_note', 'Free, with no ads of its own', 'Every song, from start to finish.'],
  ['folder_fill', 'Your files too', 'Play the music on this PC beside everything online.'],
  ['heart_fill', 'Shaped by your taste', 'Home grows with what you listen to.'],
  ['lock_fill', 'Private', 'No account. Your library and history stay on this PC.'],
];

const SPRING = { type: 'spring', bounce: 0, duration: 0.45 } as const;
const rise = (order: number) => ({
  initial: { opacity: 0, y: 18 },
  animate: { opacity: 1, y: 0 },
  transition: { ...SPRING, delay: Math.min(order, 14) * 0.03 },
});

function deviceLanguage() {
  const name = new Intl.DisplayNames('en', { type: 'language' }).of(navigator.language.split('-')[0]);
  return LANGUAGES.find((item) => item.name === name)?.id ?? 'english';
}


const flip = (list: string[], id: string) => (list.includes(id) ? list.filter((item) => item !== id) : [...list, id]);

function Heading({ title, text }: { title: string; text?: string }) {
  return (
    <header>
      <h1 tabIndex={-1}>{title}</h1>
      {text && <p>{text}</p>}
    </header>
  );
}

type TilesProps = { label: string; items: { id: string; name: string; native?: string }[]; chosen: string[]; onChange: (ids: string[]) => void };

function Tiles({ label, items, chosen, onChange }: TilesProps) {
  return (
    <div className="choices" role="group" aria-label={label}>
      {items.map((item, index) => (
        <motion.button key={item.id} type="button" className="choice" role="checkbox" aria-checked={chosen.includes(item.id)} aria-label={t(item.name)} {...rise(index)} whileTap={{ scale: 0.96 }} onClick={() => onChange(flip(chosen, item.id))}>
          <span className="names">
            <strong>{item.native ?? t(item.name)}</strong>
            {item.native && item.native !== t(item.name) && <span>{t(item.name)}</span>}
          </span>
          <span className="tick"><Icon name="checkmark" size={12} /></span>
        </motion.button>
      ))}
    </div>
  );
}

type ArtistsProps = { languages: string[]; genres: string[]; chosen: Collection[]; onChange: (change: (artists: Collection[]) => Collection[]) => void };

function Artists({ languages, genres, chosen, onChange }: ArtistsProps) {
  const [words, setWords] = useState('');
  const [suggested, setSuggested] = useState<Collection[] | null>(null);
  const [found, setFound] = useState<Collection[] | null>(null);
  const [error, setError] = useState('');
  const text = words.trim();

  useEffect(() => {
    let current = true;
    suggestArtists({ languages, genres }).then(
      // Those chosen before come first, so they can be seen and changed.
      (artists) => current && setSuggested([...chosen, ...artists.filter((artist) => !chosen.some((c) => c.id === artist.id))]),
      (failure) => current && setError(String(failure)),
    );
    return () => {
      current = false;
    };
  }, []);

  useEffect(() => {
    setFound(null);
    if (!text) return;
    let current = true;
    const timer = setTimeout(() => {
      core.searchCollections(text, 'artists').then(
        (artists) => current && setFound(artists.slice(0, 18)),
        (failure) => current && setError(String(failure)),
      );
    }, 600);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [text]);

  const choose = async (artist: Collection) => {
    if (chosen.some((item) => item.id === artist.id)) return onChange((list) => list.filter((item) => item.id !== artist.id));
    if (chosen.length >= MOST_ARTISTS) return say(t('{n} artists is enough to get started', { n: MOST_ARTISTS }));
    onChange((list) => [...list, artist]);
    // Similar ones appear beside it. If they can't be found, nothing is lost.
    const { photo, related } = await meet(artist).catch(() => ({ photo: null, related: [] }));
    const own = (item: Collection) => (photo && item.id === artist.id ? { ...item, artwork: photo } : item);
    onChange((list) => list.map(own));
    setSuggested((shown) => {
      const list = (shown ?? []).map(own);
      const fresh = related.filter((item) => !list.some((other) => other.id === item.id)).slice(0, 3);
      const at = list.findIndex((item) => item.id === artist.id) + 1;
      return at ? list.toSpliced(at, 0, ...fresh) : [own(artist), ...fresh, ...list];
    });
  };

  const shown = text ? found : suggested;
  return (
    <>
      <label className="field">
        <Icon name="search" size={15} />
        <input type="search" aria-label={t('Search for an artist')} placeholder={t('Search any artist')} spellCheck={false} value={words} onChange={(event) => setWords(event.target.value)} />
      </label>
      <div className="artist-choices" role="group" aria-label={t('Artists')} aria-busy={!shown && !error}>
        {!shown && !error && Array.from({ length: 12 }, (_, index) => <span key={index} className="artist-choice blank"><i className="bone pic round" /></span>)}
        {!shown && error && <p className="quiet">{error}</p>}
        {shown?.length === 0 && <p className="quiet">{t('No artists found. Try searching for one.')}</p>}
        {shown?.map((artist, index) => (
          <motion.button key={artist.id} layout="position" type="button" className="artist-choice" role="checkbox" aria-checked={chosen.some((item) => item.id === artist.id)} {...rise(index)} whileTap={{ scale: 0.94 }} onClick={() => run(choose(artist))}>
            <Artwork src={artist.artwork} size="card" round />
            <span className="tick"><Icon name="checkmark" size={13} /></span>
            <strong>{artist.title}</strong>
          </motion.button>
        ))}
      </div>
    </>
  );
}

function ThisPc() {
  const [folders, setFolders] = useState<string[]>([]);
  const [atLogin, setAtLogin] = useState(false);
  useEffect(() => {
    run(core.folders().then(setFolders));
    run(core.startsAtLogin().then(setAtLogin));
  }, []);
  return (
    <div className="box">
      <div className="setting">
        <Icon name="folder_fill" size={20} />
        <span>{t('Music on this PC')}<small>{folders.length ? folders.join(', ') : t('Choose the folder where you keep your files.')}</small></span>
        <button type="button" className="button" onClick={() => run(chooseFolder().then(() => core.folders()).then(setFolders))}>{folders.length ? t('Add Another') : t('Choose…')}</button>
      </div>
      <label className="setting">
        <Icon name="play_fill" size={20} />
        <span>{t('Open when I sign in')}<small>{t('AuraMusic waits beside the clock, ready to play.')}</small></span>
        <Toggle label={t('Open when I sign in')} on={atLogin} onChange={(on) => run(core.setStartsAtLogin(on).then(setAtLogin))} />
      </label>
    </div>
  );
}

export function Welcome() {
  const settings = useStore((state) => state.settings);
  // Opened again from Settings, it goes straight to the questions.
  const again = useStore((state) => state.settings?.welcomed ?? false);
  const first = again ? STEPS.indexOf('name') : 0;
  const [index, setIndex] = useState(first);
  const [forward, setForward] = useState(1);
  const [name, setName] = useState(settings?.name ?? '');
  const [languages, setLanguages] = useState(() => (settings?.languages.length ? settings.languages : [deviceLanguage()]));
  const [genres, setGenres] = useState(settings?.genres ?? []);
  const [artists, setArtists] = useState(settings?.artists ?? []);
  const body = useRef<HTMLDivElement>(null);
  const step = STEPS[index];
  const way = document.documentElement.dir === 'rtl' ? -1 : 1;

  useEffect(() => {
    // Read out by a screen reader, and where Tab goes on from.
    const page = body.current;
    (page?.querySelector<HTMLElement>('.your-name') ?? page?.querySelector('h1'))?.focus();
  }, [step]);

  const [earlier, setEarlier] = useState<string | null>(null);
  useEffect(() => run(core.backups().then((found) => setEarlier(found.earlier))), []);
  const move = (by: 1 | -1) => {
    setForward(by);
    setIndex(index + by);
  };
  const finish = () => {
    saveSettings({ welcomed: true, name: name.trim(), languages, genres, artists });
    useStore.setState({ welcoming: false, home: null });
  };
  const leave = () => (again ? useStore.setState({ welcoming: false }) : finish());
  const bring = async (path: string) => {
    await importBackup(path);
    // Its answers are already right, so the pages that ask for them start filled in.
    const kept = useStore.getState().settings!;
    setName(kept.name);
    setLanguages(kept.languages);
    setGenres(kept.genres);
    setArtists(kept.artists);
    move(1);
  };
  const restore = async () => {
    const path = await open({ filters: [{ name: t('AuraMusic backup'), extensions: ['json'] }] });
    if (!path) return;
    await bring(path);
  };

  const pages: Record<Step, () => ReactNode> = {
    hello: () => (
      <div className="hello">
        <motion.img src={logo} alt="" width={128} height={128} initial={{ opacity: 0, scale: 0.8 }} animate={{ opacity: 1, scale: 1 }} transition={{ type: 'spring', bounce: 0.2, duration: 0.8 }} />
        <motion.h1 tabIndex={-1} {...rise(8)}>{t('AuraMusic')}</motion.h1>
        <motion.p {...rise(13)}>{t('All your music. Nothing in the way.')}</motion.p>
      </div>
    ),
    tongue: () => (
      <>
        <Heading title={t('Choose your language')} text={t('For AuraMusic itself. You choose the languages of your music in a moment.')} />
        <Pick label={t('App language')} value={tongue()} choices={TONGUES} onChange={(language) => saveSettings({ language })} />
      </>
    ),
    about: () => (
      <>
        <Heading title={t('Music without the noise')} />
        <ul className="features">
          {FEATURES.map(([icon, title, text], order) => (
            <motion.li key={title} {...rise(order * 3)}><Icon name={icon} size={26} /><span><strong>{t(title)}</strong>{t(text)}</span></motion.li>
          ))}
        </ul>
      </>
    ),
    restore: () => (
      <>
        <Heading title={t('Been here before?')} text={t('If you have a backup from AuraMusic on this or another PC, your likes, playlists and history can come back with you.')} />
        {earlier && (
          <motion.button type="button" className="button wide found" {...rise(2)} onClick={() => run(bring(earlier))}><Icon name="checkmark_circle_fill" size={16} /> {t('Use the Backup in Your Documents')}</motion.button>
        )}
        <motion.button type="button" className="button wide" {...rise(3)} onClick={() => run(restore())}><Icon name="folder_fill" size={16} /> {t('Choose Backup File')}</motion.button>
      </>
    ),
    name: () => (
      <>
        <Heading title={t('What should we call you?')} text={t('Used for your greeting on Home. It never leaves this PC.')} />
        <form onSubmit={(event) => { event.preventDefault(); move(1); }}>
          <input className="your-name" aria-label={t('Your name')} placeholder={t('Your name')} maxLength={32} spellCheck={false} value={name} onChange={(event) => setName(event.target.value)} />
        </form>
      </>
    ),
    languages: () => <><Heading title={t('What do you listen in?')} text={t('Pick every language you enjoy songs in.')} /><Tiles label={t('Languages')} items={LANGUAGES} chosen={languages} onChange={setLanguages} /></>,
    genres: () => <><Heading title={t('What moves you?')} text={t('Choose a few. You can change them whenever you like.')} /><Tiles label={t('Genres')} items={GENRES} chosen={genres} onChange={setGenres} /></>,
    artists: () => <><Heading title={t('Who do you love?')} text={t('Choose one, and artists like them appear beside it.')} /><Artists languages={languages} genres={genres} chosen={artists} onChange={setArtists} /></>,
    pc: () => <><Heading title={t('Make it yours')} text={t('You can change both later in Settings.')} /><ThisPc /></>,
    ready: () => (
      <div className="hello">
        <div className="faces" aria-hidden="true">
          {artists.slice(0, 5).map((artist, order) => (
            <motion.span key={artist.id} initial={{ opacity: 0, scale: 0.4 }} animate={{ opacity: 1, scale: 1 }} transition={{ type: 'spring', bounce: 0.25, duration: 0.7, delay: order * 0.07 }}><Artwork src={artist.artwork} size="card" round /></motion.span>
          ))}
          {!artists.length && <img src={logo} alt="" width={110} height={110} />}
        </div>
        <motion.h1 tabIndex={-1} {...rise(6)}>{name.trim() ? t('Welcome, {name}', { name: name.trim() }) : t('Welcome')}</motion.h1>
        <motion.p {...rise(10)}>{t('Your music is ready.')}</motion.p>
      </div>
    ),
  };

  const empty = { restore: true, name: !name.trim(), languages: !languages.length, genres: !genres.length, artists: !artists.length }[step as string];
  const label = step === 'hello' ? 'Get Started' : step === 'ready' ? 'Start Listening' : empty ? 'Skip' : 'Continue';
  const at = SETUP.indexOf(step) + 1;

  return (
    <motion.div className="welcome" role="dialog" aria-modal="true" aria-label={t('Welcome to AuraMusic')} initial={false} exit={{ opacity: 0, scale: 1.04 }} transition={{ duration: 0.35 }}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && again) leave();
        // The app's own shortcuts wait until this is done.
        event.stopPropagation();
      }}
    >
      <div className="aurora" aria-hidden="true"><i /><i /><i /></div>
      <div className="drag" data-tauri-drag-region />
      <div className="welcome-top">
        {index > first ? <IconButton icon="chevron_left" label={t('Go back')} size={18} onClick={() => move(-1)} /> : <span />}
        {at > 0 && (
          <div className="steps-done" role="progressbar" aria-label={t('Step {at} of {all}', { at, all: SETUP.length })} aria-valuemin={0} aria-valuemax={SETUP.length} aria-valuenow={at}>
            <span style={{ transform: `scaleX(${at / SETUP.length})` }} />
          </div>
        )}
        {again ? <IconButton icon="xmark" label={t('Close without saving')} size={15} onClick={leave} /> : <span />}
      </div>
      <AnimatePresence mode="popLayout" custom={forward * way} initial={false}>
        <motion.div key={step} ref={body} className="welcome-page" custom={forward * way}
          variants={{ from: (way: number) => ({ opacity: 0, x: 64 * way }), here: { opacity: 1, x: 0 }, to: (way: number) => ({ opacity: 0, x: -44 * way }) }}
          initial="from" animate="here" exit="to" transition={SPRING}
        >
          {pages[step]()}
        </motion.div>
      </AnimatePresence>
      <motion.button type="button" className="button primary wide" whileTap={{ scale: 0.97 }} onClick={() => (step === 'ready' ? finish() : move(1))}>{t(label)}</motion.button>
    </motion.div>
  );
}
