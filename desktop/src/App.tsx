import { AnimatePresence, motion, MotionConfig } from 'motion/react';
import { lazy, Suspense, useDeferredValue, useEffect, useLayoutEffect, useRef } from 'react';
import { Backdrop } from './Backdrop';
import { NowPlaying } from './NowPlaying';
import { useCurrentLyrics } from './currentLyrics';
import { CollectionPage, Files, Liked, PlaylistPage, Recent } from './pages/Library';
import { Home } from './pages/Home';
import { Search } from './pages/Search';
import { SettingsPage } from './pages/SettingsPage';
import { PlayerBar } from './PlayerBar';
import { Sidebar } from './Sidebar';
import { WindowButtons } from './WindowButtons';
import { Loading } from './Loading';
import { SongMenu } from './SongMenu';
import { OnlinePlayer } from './OnlinePlayer';
import { softScrolling } from './glide';
import { listenForInput } from './keys';
import { setNowPlaying, start, useRoute, useStore, type Route } from './store';
import { TopBar } from './TopBar';
import { useTongue, t } from './words';

// Rarely opened, so they are not read when the app starts.
const InfoPages = lazy(() => import('./pages/Info').then((m) => ({ default: m.InfoPages })));
const Downloads = lazy(() => import('./pages/Downloads').then((m) => ({ default: m.Downloads })));
const Listening = lazy(() => import('./pages/Listening').then((m) => ({ default: m.Listening })));
const Palette = lazy(() => import('./Palette').then((m) => ({ default: m.Palette })));
const Welcome = lazy(() => import('./pages/Welcome').then((m) => ({ default: m.Welcome })));

function Page({ route }: { route: Route }) {
  switch (route.page) {
    case 'home': return <Home />;
    case 'search': return <Search words={route.words} kind={route.kind} />;
    case 'recent': return <Recent />;
    case 'liked': return <Liked />;
    case 'files': return <Files />;
    case 'playlist': return <PlaylistPage key={route.id} id={route.id} />;
    case 'collection': return <CollectionPage key={route.id} id={route.id} />;
    case 'downloads': return <Suspense fallback={<Loading as="grid" />}><Downloads /></Suspense>;
    case 'listening': return <Suspense fallback={<Loading as="figures" />}><Listening /></Suspense>;
    case 'settings': return <SettingsPage at={route.at} />;
    default: return <Suspense fallback={<Loading as="settings" />}><InfoPages page={route.page} /></Suspense>;
  }
}

export function App() {
  // The page is made after the sidebar has answered the press, and never holds it up.
  const wanted = useStore((state) => state.place);
  const place = useDeferredValue(wanted);
  const route = useDeferredValue(useRoute());
  const playing = useStore((state) => !!state.player?.track);
  const open = useStore((state) => state.nowPlaying) && playing;
  const menu = useStore((state) => state.menu);
  const message = useStore((state) => state.message);
  const still = useStore((state) => state.settings?.reduceMotion ?? false);
  const solid = useStore((state) => state.settings?.reduceTransparency ?? false);
  const song = useStore((state) => state.player?.track);
  const lyrics = useCurrentLyrics();
  const welcoming = useStore((state) => state.welcoming || state.settings?.welcomed === false);
  const palette = useStore((state) => state.palette);
  const full = useStore((state) => state.full);
  // Everything below is written again when the language changes.
  useTongue();
  const page = useRef<HTMLElement>(null);

  useEffect(start, []);
  useEffect(listenForInput, []);
  useEffect(softScrolling, []);
  // The queue ran out, so there is nothing for Now Playing to show.
  useEffect(() => {
    if (!playing) setNowPlaying(false);
  }, [playing]);
  useLayoutEffect(() => {
    page.current!.scrollTo({ top: 0, behavior: 'instant' });
    // What had the focus is gone with its page. A screen reader goes on from here.
    if (document.activeElement === document.body) page.current!.focus({ preventScroll: true });
  }, [place]);

  return (
    <MotionConfig reducedMotion={still ? 'always' : 'user'}>
      <div className="app" data-still={still || undefined} data-solid={solid || undefined} data-full={full || undefined}>
        <Backdrop />
        <div className="shell" inert={open || welcoming}>
          <main id="page" ref={page} tabIndex={-1}>
            <div className="turning" data-leaving={place !== wanted || undefined}>
              <div key={place} className="page"><Page route={route} /></div>
            </div>
          </main>
          <Sidebar />
          <TopBar />
          <PlayerBar />
        </div>
        <AnimatePresence>{open && <NowPlaying key="now" lyrics={lyrics} />}</AnimatePresence>
        <AnimatePresence>{welcoming && <Suspense key="welcome"><Welcome /></Suspense>}</AnimatePresence>
        <AnimatePresence>{palette && !welcoming && <Suspense key="palette"><Palette /></Suspense>}</AnimatePresence>
        <WindowButtons />
        <OnlinePlayer />
        <p className="sr-only" role="status">{song ? t('Now playing {title} by {artist}', { title: song.title, artist: song.artist }) : ''}</p>
        <AnimatePresence>{menu && <SongMenu key={`${menu.track.id}-${menu.x}-${menu.y}`} menu={menu} />}</AnimatePresence>
        <div className="toasts" role="status">
          <AnimatePresence>
            {message && (
              <motion.p key={message} initial={{ opacity: 0, y: 16, scale: 0.95 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 8 }}>
                {message}
              </motion.p>
            )}
          </AnimatePresence>
        </div>
      </div>
    </MotionConfig>
  );
}
