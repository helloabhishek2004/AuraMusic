import { open } from '@tauri-apps/plugin-dialog';
import { openUrl } from '@tauri-apps/plugin-opener';
import { AnimatePresence } from 'motion/react';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { AddSongs } from '../AddSongs';
import { Artwork } from '../Artwork';
import { core, type Opened, type Track } from '../core';
import { IconButton } from '../Controls';
import { Icon } from '../Icon';
import { Loading } from '../Loading';
import { ShelfRow, Trouble } from '../Shelves';
import { SongList } from '../Songs';
import { download, go, play, playShuffled, choose, run, say, showLocalFile, step, useStore } from '../store';
import { t, many, told } from '../words';

/** Loads something for a page. With `live`, again whenever the library changes. */
export function useLoaded<T>(load: () => Promise<T>, live = false) {
  const library = useStore((state) => (live ? state.library : 0));
  const [value, setValue] = useState<T | null>(null);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let current = true;
    setError('');
    load().then(
      (result) => current && setValue(result),
      (failure) => current && setError(String(failure)),
    );
    return () => {
      current = false;
    };
  }, [load, attempt, library]);
  return { value, error, again: useCallback(() => setAttempt((n) => n + 1), []) };
}

export function PlayButtons({ tracks, children }: { tracks: Track[]; children?: ReactNode }) {
  const downloaded = useStore((state) => state.downloaded);
  const eligible = tracks.filter((track) => track.source === 'free');
  const left = eligible.filter((track) => !downloaded.has(track.id));
  return (
    <div className="actions">
      <button type="button" className="button primary" disabled={!tracks.length} onClick={() => play(tracks)}>
        <Icon name="play_fill" size={15} /> {t('Play')}
      </button>
      <button type="button" className="button" disabled={!tracks.length} onClick={() => run(playShuffled(tracks))}>
        <Icon name="shuffle" size={15} /> {t('Shuffle')}
      </button>
      {eligible.length > 0 && (
        <button type="button" className="button" disabled={!left.length} onClick={() => run(download(left))}>
          <Icon name={left.length ? 'arrow_down_circle' : 'checkmark'} size={15} />
          {!left.length ? t('Downloaded') : eligible.length === tracks.length ? t('Download All') : t('Download') + ' (' + left.length + ')'}
        </button>
      )}
      {children}
    </div>
  );
}

export const songs = (count: number) => many(count, '{n} song', '{n} songs');

export function Liked() {
  // Unliking a song here takes it off the list.
  const liked = useStore((state) => state.liked);
  const { value, error, again } = useLoaded(core.likes, true);
  const tracks = value?.filter((track) => liked.has(track.id)) ?? [];
  return (
    <>
      <h1>{t('Liked Songs')}</h1>
      {value && <p className="detail">{songs(tracks.length)}</p>}
      {error ? <Trouble error={error} again={again} /> : <PlayButtons tracks={tracks} />}
      {!value && !error && <Loading as="songs" />}
      {value && !tracks.length && <div className="empty"><p>{t('Songs you like appear here.')}</p></div>}
      <SongList label={t('Liked Songs')} tracks={tracks} />
    </>
  );
}

export function Recent() {
  const { value, error, again } = useLoaded(core.recent, true);
  return (
    <>
      <h1>{t('Recently Played')}</h1>
      {error ? <Trouble error={error} again={again} /> : <PlayButtons tracks={value ?? []} />}
      {!value && !error && <Loading as="songs" />}
      {value && !value.length && <div className="empty"><p>{t('Songs you play appear here.')}</p></div>}
      <SongList label={t('Recently Played')} tracks={value ?? []} />
    </>
  );
}

export async function chooseFolder() {
  const path = await open({ directory: true, title: t('Choose a music folder') });
  if (!path) return;
  const { found, unreadable } = await core.addFolder(path);
  say([many(found, '{n} song found', '{n} songs found'), unreadable && many(unreadable, '{n} file could not be read', '{n} files could not be read')].filter(Boolean).join(', '));
}

export function Files() {
  const [words, setWords] = useState('');
  const [adding, setAdding] = useState(false);
  const load = useCallback(() => core.searchFiles(words), [words]);
  const { value, error, again } = useLoaded(load, true);
  // Files may have changed since the app looked.
  useEffect(() => run(core.rescan()), []);
  const add = async () => {
    setAdding(true);
    await chooseFolder().finally(() => setAdding(false));
  };
  return (
    <>
      <h1>{t('Local Files')}</h1>
      {value && <p className="detail">{songs(value.length)}</p>}
      {error && <Trouble error={error} again={again} />}
      <PlayButtons tracks={value ?? []}>
        <button type="button" className="button" disabled={adding} onClick={() => run(add())}>
          <Icon name="plus" size={14} /> {adding ? t('Reading…') : t('Add Folder')}
        </button>
        <input className="filter" type="search" aria-label={t('Filter files')} placeholder={t('Filter')} value={words} onChange={(event) => setWords(event.target.value)} />
      </PlayButtons>
      {!value && !error && <Loading as="songs" />}
      {value && !value.length && (
        <div className="empty"><p>{words ? t('No files match.') : t('Add a folder to play the music on this PC.')}</p></div>
      )}
      <SongList
        label={t('Local Files')}
        tracks={value ?? []}
        onPlay={(index) => {
          const now = useStore.getState().player;
          const pausing = now?.playing && now.track?.id === value![index].id;
          choose(value!, index);
          if (!pausing) showLocalFile();
        }}
      />
    </>
  );
}

export function PlaylistPage({ id }: { id: number }) {
  const playlist = useStore((state) => state.playlists.find((p) => p.id === id));
  const load = useCallback(() => core.playlist(id), [id]);
  const { value, error, again } = useLoaded(load, true);
  const [adding, setAdding] = useState(false);
  const [asking, setAsking] = useState(false);
  const tracks = value ?? [];

  const rename = async (name: string) => {
    if (!name.trim() || name === playlist?.name) return;
    await core.renamePlaylist(id, name);
  };
  const remove = async () => {
    await core.deletePlaylist(id);
    // Back would lead to a playlist that is gone.
    useStore.setState({ history: [{ page: 'home' }], place: 0 });
  };

  if (!playlist) return <div className="empty"><p>{t('This playlist no longer exists.')}</p></div>;
  return (
    <>
      <div className="hero">
        <Artwork src={playlist.artwork} size="large" />
        <div>
          <h1 className="sr-only">{playlist.name}</h1>
          <input
            key={playlist.name}
            className="title-field"
            aria-label={t('Playlist name')}
            maxLength={100}
            defaultValue={playlist.name}
            onBlur={(event) => run(rename(event.target.value))}
            onKeyDown={(event) => event.key === 'Enter' && event.currentTarget.blur()}
          />
          <p className="detail">{songs(tracks.length)}</p>
          <PlayButtons tracks={tracks}>
            <button type="button" className="button" onClick={() => setAdding(true)}>
              <Icon name="plus" size={14} /> {t('Add Songs')}
            </button>
            {asking ? (
              <>
                <button type="button" className="button danger" onClick={() => run(remove())}>{t('Delete Playlist')}</button>
                <button type="button" className="button" autoFocus onClick={() => setAsking(false)}>{t('Keep')}</button>
              </>
            ) : (
              <IconButton icon="trash" label={t('Delete playlist')} size={16} onClick={() => setAsking(true)} />
            )}
          </PlayButtons>
        </div>
      </div>
      {error && <Trouble error={error} again={again} />}
      {!value && !error && <Loading as="songs" />}
      {value && !tracks.length && (
        <div className="empty">
          <p>{t('This playlist is ready for its first song.')}</p>
          <button type="button" className="button primary" onClick={() => setAdding(true)}><Icon name="plus" size={14} /> {t('Add Songs')}</button>
        </div>
      )}
      <AnimatePresence>{adding && <AddSongs key="add" playlist={playlist} songs={tracks} onClose={() => setAdding(false)} />}</AnimatePresence>
      <SongList label={playlist.name} tracks={tracks} playlist={{ id, songs: tracks.map((track) => track.id) }} />
    </>
  );
}

export function CollectionPage({ id }: { id: string }) {
  const load = useCallback(() => core.openCollection(id), [id]);
  const { value, error, again } = useLoaded<Opened>(load);
  const artist = id.startsWith('UC');

  const save = async (opened: Opened) => {
    const made = await core.createPlaylist(opened.title);
    await core.addToPlaylist(made, opened.tracks.map((track) => track.id));
    say(t('Saved to your playlists as {name}', { name: opened.title }));
  };

  if (error) return <Trouble error={error} again={again} />;
  if (!value) return <Loading as={artist ? 'artist' : 'record'} />;
  return (
    <>
      <div className="hero">
        <Artwork src={value.artwork} size="large" round={artist} />
        <div>
          <h1>{told(value.title)}</h1>
          <p className="detail">{told(value.detail)}</p>
          <PlayButtons tracks={value.tracks}>
            {!artist && value.tracks.length > 0 && (
              <button type="button" className="button" onClick={() => run(save(value))}>
                <Icon name="plus" size={14} /> {t('Save as Playlist')}
              </button>
            )}
          </PlayButtons>
        </div>
      </div>
      {(value.about || value.link) && (
        <details className="record-about">
          <summary>{value.about ? value.about : t('About this record')}</summary>
          {value.about && <p>{value.about}</p>}
          {value.link && <button type="button" role="link" className="link" onClick={() => run(openUrl(value.link!))}>{t('See its page and licence')}</button>}
        </details>
      )}
      {artist && value.tracks.length > 0 && (
        <h2 className="with-link">
          {t('Top Songs')}
          {value.all_songs && (
            <button type="button" className="link" onClick={() => go({ page: 'collection', id: value.all_songs! })}>{t('See All')}</button>
          )}
        </h2>
      )}
      <SongList label={artist ? t('Top Songs') : value.title} tracks={value.tracks} />
      {value.shelves.map((shelf) => <ShelfRow key={shelf.title} shelf={shelf} />)}
      {!value.tracks.length && !value.shelves.length && (
        <div className="empty">
          <p>{t('There is nothing to play here.')}</p>
          <button type="button" className="button" onClick={() => step(-1)}>{t('Go Back')}</button>
        </div>
      )}
    </>
  );
}
