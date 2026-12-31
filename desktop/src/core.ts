// Everything the interface can ask the Rust core to do.
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';

export type Track = {
  id: string;
  /** `free` songs have a licence that allows downloading */
  source: 'local' | 'youtube' | 'free';
  title: string;
  artist: string;
  album: string;
  /** Seconds, or 0 when not known until it plays */
  duration: number;
  artwork: string | null;
  artist_id: string | null;
  album_id: string | null;
};
export type CollectionKind = 'albums' | 'artists' | 'playlists';
export type Collection = { id: string; title: string; detail: string; artwork: string | null };
export type Shelf = { title: string; songs: Track[]; collections: Collection[] };
export type Opened = {
  title: string;
  detail: string;
  artwork: string | null;
  tracks: Track[];
  shelves: Shelf[];
  all_songs: string | null;
  about: string;
  link: string | null;
};
export type Words = { text: string; source: string; link: string | null };
export type About = {
  released: string;
  genres: string[];
  song: Words | null;
  artist: Words | null;
  photo: string | null;
  more: Track[];
  file: string[];
};
export type ForYou = { signal: number; shelves: Shelf[] };
export type Insights = {
  /** Seconds */
  week: number;
  ever: number;
  plays: number;
  streak: number;
  artists: { name: string; plays: number; id: string | null; artwork: string | null }[];
  songs: Track[];
  hours: number[];
};
export type Job = { track: Track; progress: number; error: string | null };
export type Storage = { downloads: number; cache: number };
export type Backups = { last: { at: number; songs: number; playlists: number; bytes: number } | null; earlier: string | null };
export type UpdateStatus = {
  stage: 'idle' | 'checking' | 'available' | 'downloading' | 'ready';
  version: string | null;
  notes: string;
  progress: number;
  checked: number | null;
  error: string | null;
};
export type FileCopy = { id: string; title: string; artist: string; duration: number; path: string; bytes: number };
export type Health = { files: number; bytes: number; seconds: number; missing: string[]; duplicates: FileCopy[][] };
export type Playlist = { id: number; name: string; count: number; artwork: string | null };
export type Queue = { tracks: Track[]; index: number | null };
export type Line = { at: number | null; text: string };
/** `source` is the service, or null for lyrics that came with the file */
export type Sheet = { source: string | null; lines: Line[] };
export type FileFacts = { facts: [string, string][]; sound: string[] };
export type Repeat = 'off' | 'all' | 'one';
export type PlayerState = {
  track: Track | null;
  playing: boolean;
  position: number;
  duration: number;
  volume: number;
  repeat: Repeat;
  shuffle: boolean;
  sleep: { when: 'off' | 'song' } | { when: 'time'; at: number };
  error: string | null;
  /** Changes whenever the queue does */
  queue: number;
};
export type Settings = {
  autoplay: boolean;
  normalize: boolean;
  equalizer: boolean;
  bands: number[];
  reduceMotion: boolean;
  reduceTransparency: boolean;
  /** Whether the welcome pages are done */
  welcomed: boolean;
  name: string;
  languages: string[];
  genres: string[];
  artists: Collection[];
  smartShuffle: boolean;
  downloadQuality: 'high' | 'best';
  downloadLiked: boolean;
  unmeteredOnly: boolean;
  /** Megabytes, or 0 for automatic */
  cacheLimit: number;
  autoBackup: boolean;
  autoUpdate: boolean;
  closeToTray: boolean;
  notifications: boolean;
  /** Empty to follow Windows */
  device: string;
  /** Percent */
  miniOpacity: number;
  miniGlass: boolean;
  streamQuality: Quality;
  meteredQuality: Quality;
  /** Empty to follow Windows */
  language: string;
  lyricsScript: 'original' | 'latin';
  lrclib: boolean;
  kugou: boolean;
  lyricsOvh: boolean;
};
export type Quality = 'low' | 'high' | 'best';
export type Device = { name: string; label: string };
export type VideoCommand = { do: 'play' | 'pause' } | { do: 'seek' | 'load' | 'volume'; value: number };
export type VideoEvent =
  | { event: 'playing' | 'paused' | 'ended' }
  | { event: 'progress'; position: number; duration: number }
  | { event: 'failed'; reason: string };

/** The core moves one window into the other. Only one move at a time. */
let switching = false;
async function miniPlayer(open: boolean) {
  if (switching) return;
  switching = true;
  try {
    await invoke<void>('mini_player', { open });
  } finally {
    switching = false;
  }
}

export const core = {
  addFolder: (path: string) => invoke<{ found: number; unreadable: number }>('add_folder', { path }),
  folders: () => invoke<string[]>('folders'),
  removeFolder: (path: string) => invoke<void>('remove_folder', { path }),
  searchFiles: (words: string) => invoke<Track[]>('search_library', { words }),

  home: () => invoke<Shelf[]>('home'),
  suggestSongs: (playlist: number) => invoke<Track[]>('suggest_songs', { playlist }),
  rescan: () => invoke<void>('rescan'),
  health: () => invoke<Health>('library_health'),
  showFile: (id: string) => invoke<void>('show_file', { id }),
  searchFree: (words: string) => invoke<Collection[]>('search_free', { words }),
  forYou: () => invoke<ForYou>('for_you'),
  discover: () => invoke<Shelf[]>('discover'),
  insights: () => invoke<Insights>('insights'),
  about: (id: string) => invoke<About>('song_about', { id }),
  mixes: () => invoke<Collection[]>('mixes'),
  searchSongs: (words: string) => invoke<Track[]>('search_songs', { words }),
  searchCollections: (words: string, kind: CollectionKind) =>
    invoke<Collection[]>('search_collections', { words, kind }),
  suggest: (words: string) => invoke<string[]>('suggest', { words }),
  openCollection: (id: string) => invoke<Opened>('open_collection', { id }),
  lyrics: (id: string, preload: boolean) => invoke<Sheet | null>('song_lyrics', { id, preload }),
  /** What a file on this PC says about itself */
  fileFacts: (id: string) => invoke<FileFacts>('file_facts', { id }),
  /** Whether files were opened from Windows since this was last asked */
  takeOpened: () => invoke<boolean>('take_opened'),

  likes: () => invoke<Track[]>('likes'),
  setLiked: (id: string, liked: boolean) => invoke<void>('set_liked', { id, liked }),
  playlists: () => invoke<Playlist[]>('playlists'),
  playlist: (id: number) => invoke<Track[]>('playlist', { id }),
  createPlaylist: (name: string) => invoke<number>('create_playlist', { name }),
  renamePlaylist: (id: number, name: string) => invoke<void>('rename_playlist', { id, name }),
  deletePlaylist: (id: number) => invoke<void>('delete_playlist', { id }),
  addToPlaylist: (id: number, songs: string[]) => invoke<number>('add_to_playlist', { id, songs }),
  removeFromPlaylist: (id: number, song: string) => invoke<void>('remove_from_playlist', { id, song }),
  orderPlaylist: (id: number, songs: string[]) => invoke<void>('order_playlist', { id, songs }),
  recent: () => invoke<Track[]>('recent'),
  clearHistory: () => invoke<void>('clear_history'),

  play: (ids: string[], start: number) => invoke<void>('play', { ids, start }),
  addToQueue: (ids: string[], next: boolean) => invoke<void>('add_to_queue', { ids, next }),
  queue: () => invoke<Queue>('queue'),
  playAt: (index: number) => invoke<void>('play_at', { index }),
  removeFromQueue: (index: number) => invoke<void>('remove_from_queue', { index }),
  moveInQueue: (from: number, to: number) => invoke<void>('move_in_queue', { from, to }),
  state: () => invoke<PlayerState>('player_state'),
  toggle: () => invoke<void>('toggle'),
  next: () => invoke<void>('next'),
  previous: () => invoke<void>('previous'),
  seek: (seconds: number) => invoke<void>('seek', { seconds }),
  setVolume: (volume: number) => invoke<void>('set_volume', { volume }),
  setRepeat: (repeat: Repeat) => invoke<void>('set_repeat', { repeat }),
  setShuffle: (on: boolean) => invoke<void>('set_shuffle', { on }),
  /** Minutes, 0 for the end of the song, null for off */
  setSleep: (minutes: number | null) => invoke<void>('set_sleep', { minutes }),
  videoEvent: (id: string, event: VideoEvent) => invoke<void>('video_event', { id, event }),

  download: (ids: string[]) => invoke<number>('download', { ids }),
  cancelDownload: (id: string) => invoke<void>('cancel_download', { id }),
  downloadJobs: () => invoke<Job[]>('download_jobs'),
  downloadSongs: () => invoke<Track[]>('download_songs'),
  /** Ids of free songs that are here, and of the files they became */
  downloaded: () => invoke<string[]>('downloaded'),
  /** One song, or all of them with null */
  removeDownloads: (id: string | null) => invoke<void>('remove_downloads', { id }),
  showDownloads: () => invoke<void>('show_downloads'),
  storage: () => invoke<Storage>('storage'),
  clearCache: () => invoke<void>('clear_cache'),

  updateStatus: () => invoke<UpdateStatus>('update_status'),
  checkUpdate: () => invoke<void>('check_update'),
  installUpdate: () => invoke<void>('install_update'),
  backups: () => invoke<Backups>('backups'),
  backUpNow: () => invoke<void>('back_up_now'),

  outputDevices: () => invoke<Device[]>('output_devices'),
  setOutputDevice: (name: string) => invoke<void>('set_output_device', { name }),
  openSoundSettings: () => invoke<void>('open_sound_settings'),
  /** The picture behind the mini player: its width and height, then its points. Waits for a change. */
  behind: (first: boolean) => invoke<ArrayBuffer>('behind', { first }),
  nameTray: (words: string[]) => invoke<void>('name_tray', { words }),
  setMiniOpacity: (percent: number) => invoke<void>('set_mini_opacity', { percent }),
  /** Swaps this window for the mini player, or back */
  miniPlayer,
  miniDrawn: () => invoke<void>('mini_drawn'),
  clearUpcoming: () => invoke<void>('clear_upcoming'),
  quit: () => invoke<void>('quit'),

  startsAtLogin: () => invoke<boolean>('starts_at_login'),
  setStartsAtLogin: (on: boolean) => invoke<boolean>('set_starts_at_login', { on }),
  settings: () => invoke<Settings>('settings'),
  saveSettings: (settings: Settings) => invoke<void>('save_settings', { settings }),
  exportBackup: (path: string) => invoke<void>('export_backup', { path }),
  importBackup: (path: string) => invoke<void>('import_backup', { path }),

  onState: (listener: (state: PlayerState) => void) => listen<PlayerState>('player', (event) => listener(event.payload)),
  /** Likes, playlists, history or files changed */
  onLibrary: (listener: () => void) => listen('library', listener),
  onJobs: (listener: (jobs: Job[]) => void) => listen<Job[]>('downloads', (event) => listener(event.payload)),
  onUpdate: (listener: (status: UpdateStatus) => void) => listen<UpdateStatus>('update', (event) => listener(event.payload)),
  onSettings: (listener: (settings: Settings) => void) => listen<Settings>('settings', (event) => listener(event.payload)),
  onSay: (listener: (words: string) => void) => listen<string>('say', (event) => listener(event.payload)),
  onOpened: (listener: () => void) => listen('opened', listener),
  onBackup: (listener: () => void) => listen('backup', listener),
  /** A cover was found for a file that had none */
  onCover: (listener: (address: string) => void) => listen<string>('cover', (event) => listener(event.payload)),
  onVideo: (listener: (command: VideoCommand) => void) => listen<VideoCommand>('video', (event) => listener(event.payload)),
};
