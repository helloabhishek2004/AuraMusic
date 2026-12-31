import { getCurrentWindow } from '@tauri-apps/api/window';
import { create } from 'zustand';
import { found } from './covers';
import { core, type CollectionKind, type Job, type PlayerState, type Playlist, type Repeat, type Settings, type Shelf, type Track, type UpdateStatus } from './core';
import { speak, told, t, many, useTongue } from './words';

export type InfoPage = 'update' | 'creator' | 'help' | 'health' | 'shortcuts' | 'privacy' | 'terms' | 'licences';
export type SearchKind = 'all' | 'songs' | CollectionKind | 'files' | 'free';

export type Route =
  | { page: 'home' | 'recent' | 'liked' | 'files' | 'downloads' | 'listening' | InfoPage }
  /** `at` is the setting to show */
  | { page: 'settings'; at?: string }
  | { page: 'search'; words: string; kind?: SearchKind }
  | { page: 'playlist'; id: number }
  | { page: 'collection'; id: string };

export type Menu = {
  track: Track;
  x: number;
  y: number;
  /** The playlist the song is shown in, with its order */
  playlist?: { id: number; songs: string[] };
};

type Store = {
  player: PlayerState | null;
  liked: Set<string>;
  playlists: Playlist[];
  settings: Settings | null;
  history: Route[];
  place: number;
  nowPlaying: boolean;
  fileOpen: number;
  menu: Menu | null;
  message: string;
  /** `level` is how much was known about the listener when the rows were made */
  home: { shelves: Shelf[]; at: number; level?: number } | null;
  /** Whether the welcome pages were opened again from Settings */
  welcoming: boolean;
  /** Goes up when likes, playlists, history or files change, so pages can follow */
  library: number;
  jobs: Job[];
  /** Ids of songs that were downloaded */
  downloaded: Set<string>;
  update: UpdateStatus | null;
  /** Goes up when a cover turns up for a file that had none */
  covers: number;
  /** The search over everything */
  palette: boolean;
  /** What is typed in the search on Settings */
  finding: string;
  /** The artwork fills the window */
  filled: boolean;
  /** The window fills the screen */
  full: boolean;
};

const HOME = 'home';

/** Last time's rows, so Home is full from the first moment. */
function savedHome(): Store['home'] {
  try {
    return JSON.parse(localStorage.getItem(HOME) ?? 'null');
  } catch {
    return null;
  }
}

export function keepHome(shelves: Shelf[], level: number) {
  const home = { shelves, at: Date.now(), level };
  set({ home });
  localStorage.setItem(HOME, JSON.stringify(home));
}

export const useStore = create<Store>(() => ({
  player: null,
  liked: new Set(),
  playlists: [],
  settings: null,
  history: [{ page: 'home' }],
  place: 0,
  nowPlaying: false,
  fileOpen: 0,
  menu: null,
  message: '',
  home: savedHome(),
  welcoming: false,
  library: 0,
  jobs: [],
  downloaded: new Set(),
  update: null,
  covers: 0,
  palette: false,
  finding: '',
  filled: false,
  full: false,
}));

const { getState: get, setState: set } = useStore;

let fading: ReturnType<typeof setTimeout> | undefined;

export function say(message: string) {
  clearTimeout(fading);
  set({ message: told(message) });
  if (message) fading = setTimeout(() => set({ message: '' }), 5000);
}

/** Runs something for the listener, and tells them if it fails. */
export function run(action: Promise<unknown>) {
  action.catch((error) => say(String(error)));
}

export const useRoute = () => useStore((state) => state.history[state.place]);

export function go(route: Route) {
  const { history, place } = get();
  const same = JSON.stringify(history[place]) === JSON.stringify(route);
  const next = same ? history : [...history.slice(0, place + 1), route].slice(-50);
  set({ history: next, place: next.length - 1, nowPlaying: false, filled: false, palette: false, finding: '', menu: null });
}

/** Follows typing without filling the history with half-written words. */
export function searchFor(words: string, kind?: SearchKind) {
  const { history, place } = get();
  const here = history[place];
  if (here.page !== 'search') return go({ page: 'search', words, kind });
  if (here.words === words && (!kind || here.kind === kind)) return;
  const next = history.slice(0, place + 1);
  next[place] = { ...here, words, kind: kind ?? here.kind };
  set({ history: next, nowPlaying: false, menu: null });
}

export function step(by: 1 | -1) {
  const { history, place } = get();
  if (history[place + by]) set({ place: place + by, nowPlaying: false, filled: false, finding: '', menu: null });
}

export const setNowPlaying = (nowPlaying: boolean) => set({ nowPlaying, filled: false, menu: null });
export const showLocalFile = () => set({ nowPlaying: true, fileOpen: get().fileOpen + 1, filled: false, menu: null });
export const setFilled = (filled: boolean) => set({ filled, menu: null });
export const setPalette = (palette: boolean) => set({ palette, menu: null });

/** Fills the screen with the window, or goes back. */
export async function toggleFull() {
  const frame = getCurrentWindow();
  const full = !(await frame.isFullscreen());
  await frame.setFullscreen(full);
  set({ full });
}
export const openMenu = (menu: Menu | null) => set({ menu });

/** The menu of the icon beside the clock is drawn by Windows, so it is given its words. */
const nameTray = () => run(core.nameTray([t('Open AuraMusic'), t('Mini Player'), t('Play or Pause'), t('Next'), t('Previous'), t('Quit')]));

export function start() {
  useTongue.subscribe(nameTray);
  run(core.state().then((player) => set({ player })));
  run(core.settings().then((settings) => {
    // Rows and searches from before a new start belong to someone the app no longer knows.
    if (!settings.welcomed) localStorage.clear();
    // Shown once its words are here, so it never starts in another language.
    return speak(settings.language).finally(() => set(settings.welcomed ? { settings } : { settings, home: null }));
  }));
  run(loadLikes());
  run(loadPlaylists());
  run(loadDownloaded());
  run(core.downloadJobs().then((jobs) => set({ jobs })));
  run(core.updateStatus().then((update) => set({ update })));
  let said: string | null = null;
  const stop = core.onState((player) => {
    set({ player });
    if (player.error !== said) {
      said = player.error;
      if (said) say(said);
    }
  });
  const live = core.onLibrary(() => {
    set({ library: get().library + 1 });
    run(loadLikes());
    run(loadPlaylists());
    run(loadDownloaded());
  });
  // Files opened from Windows are shown in full. They may have come before the window did.
  const opened = () => run(core.takeOpened().then((yes) => { if (yes) showLocalFile(); }));
  // Listen first so an Explorer open cannot fall between the initial check and registration.
  const opening = core.onOpened(opened);
  run(opening.then(opened));
  const others = [
    opening,
    core.onSettings((settings) => {
      set({ settings });
      run(speak(settings.language));
    }),
    core.onSay(say),
    core.onJobs((jobs) => set({ jobs })),
    core.onUpdate((update) => {
      if (update.stage === 'ready' && get().update?.stage !== 'ready') say(t('Version {version} is ready. It is installed when you quit AuraMusic.', { version: update.version }));
      set({ update });
    }),
    core.onCover((address) => {
      found(address);
      set({ covers: get().covers + 1 });
    }),
  ];
  // Files may have come or gone while the app was closed. Opening comes first.
  const later = setTimeout(() => run(core.rescan()), 4000);
  return () => {
    clearTimeout(later);
    void stop.then((off) => off());
    void live.then((off) => off());
    for (const other of others) void other.then((off) => off());
  };
}

/** What the mini player needs to know, which is less. */
export function startMini() {
  run(core.state().then((player) => set({ player })));
  const listen = (settings: Settings) => {
    set({ settings });
    run(speak(settings.language));
  };
  run(core.settings().then(listen));
  run(loadLikes());
  const news = [
    core.onState((player) => set({ player })),
    core.onLibrary(() => run(loadLikes())),
    core.onSettings(listen),
  ];
  return () => {
    for (const stop of news) void stop.then((off) => off());
  };
}

/** Shows a change at once. The core's own news follows. */
function change(part: Partial<PlayerState>) {
  const { player } = get();
  if (player) set({ player: { ...player, ...part } });
}

export const toggle = () => run(core.toggle());

export function seek(position: number) {
  change({ position });
  run(core.seek(position));
}

export function setVolume(volume: number) {
  change({ volume });
  run(core.setVolume(volume));
}

const AFTER: Record<Repeat, Repeat> = { off: 'all', all: 'one', one: 'off' };

export function cycleRepeat() {
  const repeat = AFTER[get().player?.repeat ?? 'off'];
  change({ repeat });
  run(core.setRepeat(repeat));
}

export function toggleShuffle() {
  const shuffle = !get().player?.shuffle;
  change({ shuffle });
  run(core.setShuffle(shuffle));
}

export const play = (tracks: Track[], index = 0) => run(core.play(tracks.map((track) => track.id), index));

/** What pressing a song does: the one that is already on pauses or goes on, and never starts again. */
export function choose(tracks: Track[], index = 0) {
  if (get().player?.track?.id === tracks[index].id) toggle();
  else play(tracks, index);
}

export async function playShuffled(tracks: Track[]) {
  await core.setShuffle(true);
  await core.play(tracks.map((track) => track.id), Math.floor(Math.random() * tracks.length));
}

export async function loadLikes() {
  const likes = await core.likes();
  set({ liked: new Set(likes.map((track) => track.id)) });
}

export const loadDownloaded = async () => set({ downloaded: new Set(await core.downloaded()) });

export const loadPlaylists = async () => set({ playlists: await core.playlists() });

export function toggleLike(track: Track) {
  const liked = new Set(get().liked);
  const like = !liked.has(track.id);
  if (like) liked.add(track.id);
  else liked.delete(track.id);
  set({ liked });
  run(core.setLiked(track.id, like).catch(async (error) => {
    await loadLikes();
    throw error;
  }));
}

/** Done once the core knows the latest settings */
export let settled: Promise<unknown> = Promise.resolve();

export function saveSettings(part: Partial<Settings>) {
  const { settings } = get();
  if (!settings) return;
  const next = { ...settings, ...part };
  set({ settings: next });
  if ('language' in part) run(speak(next.language));
  const saving = core.saveSettings(next);
  settled = saving.catch(() => {});
  run(saving);
}

export async function importBackup(path: string) {
  await core.importBackup(path);
  // A backup also brings the listener's taste.
  const settings = await core.settings();
  await speak(settings.language);
  set({ settings, home: null });
  say(t('Your library is back'));
}

export async function download(tracks: Track[]) {
  const added = await core.download(tracks.map((track) => track.id));
  say(added ? t('Downloading {name}', { name: added === 1 ? tracks[0].title : many(added, '{n} song', '{n} songs') }) : t('Already downloaded'));
}
