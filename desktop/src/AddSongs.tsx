import { motion } from 'motion/react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Artwork } from './Artwork';
import { IconButton } from './Controls';
import { core, type Track } from './core';
import { Icon } from './Icon';
import { Loading } from './Loading';
import { DIALOG } from './Unfold';
import { run } from './store';
import { t } from './words';

type Props = { playlist: { id: number; name: string }; songs: Track[]; onClose: () => void };

/** Suggests songs for a playlist, and finds others. Each is added with one press. */
export function AddSongs({ playlist, songs, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [words, setWords] = useState('');
  const [found, setFound] = useState<Track[] | null>(null);
  const [error, setError] = useState('');
  const [again, setAgain] = useState(0);
  const inside = useMemo(() => new Set(songs.map((song) => song.id)), [songs]);

  useEffect(() => {
    // The browser keeps the focus inside, and gives it back when this closes.
    dialog.current!.showModal();
  }, []);

  useEffect(() => {
    let current = true;
    const text = words.trim();
    const load = async () => {
      if (!text) return core.suggestSongs(playlist.id);
      const [files, online] = await Promise.allSettled([core.searchFiles(text), core.searchSongs(text)]);
      const mine = files.status === 'fulfilled' ? files.value.slice(0, 5) : [];
      if (online.status === 'rejected' && !mine.length) throw online.reason;
      return [...mine, ...(online.status === 'fulfilled' ? online.value : [])];
    };
    const timer = setTimeout(() => {
      load().then(
        (tracks) => {
          if (!current) return;
          setFound(tracks);
          setError('');
        },
        (failure) => {
          if (!current) return;
          setFound(null);
          setError(String(failure));
        },
      );
    }, text ? 600 : 0);
    return () => {
      current = false;
      clearTimeout(timer);
    };
    // Adding a song must not change the list under the pointer.
  }, [words, again, playlist.id]);

  const change = (track: Track) =>
    run(inside.has(track.id) ? core.removeFromPlaylist(playlist.id, track.id) : core.addToPlaylist(playlist.id, [track.id]));

  return (
    <motion.dialog
      ref={dialog}
      className="sheet"
      aria-label={t('Add songs to {name}', { name: playlist.name })}
      {...DIALOG}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onPointerDown={(event) => event.target === dialog.current && onClose()}
    >
      <div className="sheet-body">
        <header>
          <h2>{t('Add Songs')}</h2>
          <button type="button" className="button primary" onClick={onClose}>{t('Done')}</button>
        </header>
        <label className="field">
          <Icon name="search" size={15} />
          <input autoFocus type="search" aria-label={t('Search for songs to add')} placeholder={t('Search for songs')} spellCheck={false} value={words} onChange={(event) => setWords(event.target.value)} />
        </label>
        <div className="sheet-title">
          <h3>{words.trim() ? t('Results') : t('Suggested for this playlist')}</h3>
          {!words.trim() && <IconButton icon="arrow_2_circlepath" label={t('Other suggestions')} size={15} onClick={() => setAgain(again + 1)} />}
        </div>
        <div className="sheet-list" role="list">
          {error && <p className="quiet">{error}</p>}
          {!found && !error && <Loading as="songs" />}
          {found?.length === 0 && <p className="quiet">{t('Nothing found.')}</p>}
          {found?.map((track) => {
            const added = inside.has(track.id);
            return (
              <div role="listitem" key={track.id}>
                <button type="button" className="row" aria-pressed={added} aria-label={t(added ? 'Remove {title}' : 'Add {title}', { title: `${track.title}, ${track.artist}` })} onClick={() => change(track)}>
                  <Artwork src={track.artwork} />
                  <span className="names">
                    <strong>{track.title}</strong>
                    <span>{track.artist}</span>
                  </span>
                  <motion.span key={String(added)} className={added ? 'add added' : 'add'} initial={{ scale: 0.6 }} animate={{ scale: 1 }} transition={{ type: 'spring', bounce: 0.2, duration: 0.35 }}>
                    <Icon name={added ? 'checkmark' : 'plus'} size={14} />
                  </motion.span>
                </button>
              </div>
            );
          })}
        </div>
      </div>
    </motion.dialog>
  );
}
