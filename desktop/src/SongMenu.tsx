import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { core } from './core';
import { Icon } from './Icon';
import { download, go, openMenu, run, say, toggleLike, useStore, type Menu } from './store';
import { Morph } from './Morph';
import { t } from './words';

const GAP = 12;
const WIDTH = 230;

export function SongMenu({ menu }: { menu: Menu }) {
  const { track, playlist } = menu;
  const box = useRef<HTMLDivElement>(null);
  const playlists = useStore((state) => state.playlists);
  const liked = useStore((state) => state.liked.has(track.id));
  const downloaded = useStore((state) => state.downloaded.has(track.id));
  const [choosing, setChoosing] = useState(false);
  const [at, setAt] = useState({ left: menu.x, top: menu.y, height: 0 });

  useLayoutEffect(() => {
    const { offsetHeight } = box.current!.querySelector<HTMLElement>('.menu')!;
    setAt({
      left: Math.max(GAP, Math.min(menu.x, window.innerWidth - WIDTH - GAP)),
      top: Math.max(GAP, Math.min(menu.y, window.innerHeight - offsetHeight - GAP)),
      height: offsetHeight,
    });
  }, [menu, choosing, playlists.length]);

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    const away = (event: Event) => {
      if (!box.current?.contains(event.target as Node)) openMenu(null);
    };
    window.addEventListener('pointerdown', away);
    window.addEventListener('wheel', away);
    return () => {
      window.removeEventListener('pointerdown', away);
      window.removeEventListener('wheel', away);
      before?.focus();
    };
  }, []);

  useEffect(() => {
    box.current?.querySelector('button')?.focus({ preventScroll: true });
  }, [choosing]);

  const item = (icon: string, label: string, action: () => void) => (
    <button
      type="button"
      role="menuitem"
      onClick={() => {
        action();
        openMenu(null);
      }}
    >
      <Icon name={icon} size={15} />
      <span>{label}</span>
    </button>
  );
  const queue = (next: boolean) =>
    run(core.addToQueue([track.id], next).then(() => say(next ? t('{title} plays next', { title: track.title }) : t('{title} added to the queue', { title: track.title }))));
  const addTo = async (id: number, name: string) => {
    const added = await core.addToPlaylist(id, [track.id]);
    say(added ? t('Added to {name}', { name }) : t('Already in {name}', { name }));
  };
  const place = playlist?.songs.indexOf(track.id) ?? -1;
  const moveTo = async (to: number) => {
    const songs = playlist!.songs.filter((id) => id !== track.id);
    songs.splice(to, 0, track.id);
    await core.orderPlaylist(playlist!.id, songs);
  };

  return (
    <div
      ref={box}
      className="popover song-menu"
      role="region"
      aria-label={track.title}
      style={at}
      onKeyDown={(event) => {
        const items = [...box.current!.querySelectorAll('button')];
        const by = { ArrowDown: 1, ArrowUp: -1 }[event.key];
        const end = { Home: 0, End: items.length - 1 }[event.key];
        if (event.key === 'Tab') openMenu(null);
        else if (end !== undefined) items[end].focus();
        if (!by) return;
        event.preventDefault();
        items[(items.indexOf(document.activeElement as HTMLButtonElement) + by + items.length) % items.length]?.focus();
      }}
    >
      <Morph width={WIDTH} corner={{ right: at.left < menu.x - 1, bottom: at.top < menu.y - 1 }} role="menu" aria-label={track.title}>
        {choosing ? (
          <>
            <button type="button" role="menuitem" onClick={() => setChoosing(false)}>
              <Icon name="chevron_left" size={13} />
              <span>{t('Back')}</span>
            </button>
            <hr />
            {item('plus', t('New Playlist'), () => run(core.createPlaylist(track.title).then((id) => addTo(id, track.title))))}
            {playlists.map((p) => (
              <span key={p.id} className="contents">{item('music_note_list', p.name, () => run(addTo(p.id, p.name)))}</span>
            ))}
          </>
        ) : (
          <>
            {item('text_insert', t('Play Next'), () => queue(true))}
            {item('text_append', t('Add to Queue'), () => queue(false))}
            <hr />
            {item(liked ? 'heart_fill' : 'heart', liked ? t('Remove from Liked Songs') : t('Add to Liked Songs'), () => toggleLike(track))}
            <button type="button" role="menuitem" aria-haspopup="true" onClick={() => setChoosing(true)}>
              <Icon name="music_note_list" size={15} />
              <span>{t('Add to Playlist')}</span>
              <Icon name="chevron_right" size={11} />
            </button>
            {track.source === 'free' && !downloaded && item('arrow_down_circle', t('Download'), () => run(download([track])))}
            {track.source === 'local' && downloaded && item('trash', t('Remove Download'), () => run(core.removeDownloads(track.id).then(() => say(t('{title} was removed from this PC', { title: track.title })))))}
            {(track.artist_id || track.album_id) && <hr />}
            {track.artist_id && item('person_fill', t('Go to Artist'), () => go({ page: 'collection', id: track.artist_id! }))}
            {track.album_id && item('square_stack_fill', t('Go to Album'), () => go({ page: 'collection', id: track.album_id! }))}
            {playlist && <hr />}
            {place > 0 && item('arrow_up', t('Move Up'), () => run(moveTo(place - 1)))}
            {playlist && place < playlist.songs.length - 1 && item('arrow_down', t('Move Down'), () => run(moveTo(place + 1)))}
            {playlist &&
              item('trash', t('Remove from Playlist'), () =>
                run(core.removeFromPlaylist(playlist.id, track.id)),
              )}
          </>
        )}
      </Morph>
    </div>
  );
}
