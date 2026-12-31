import { openUrl } from '@tauri-apps/plugin-opener';
import { AnimatePresence, motion } from 'motion/react';
import { useState } from 'react';
import { core } from './core';
import { IconButton } from './Controls';
import { Icon } from './Icon';
import logo from './logo.svg';
import { placeKey } from './keys';
import { Pill } from './Pill';
import { UNFOLD } from './Unfold';
import { go, loadPlaylists, run, useRoute, useStore, type Route } from './store';
import { t } from './words';

/** Leads out of the app, to the listener's own browser. */
function Out({ to, icon, children }: { to: string; icon: string; children: string }) {
  return (
    <button type="button" role="link" className="nav-item" title={children} onClick={() => run(openUrl(to))}>
      <Icon name={icon} size={18} />
      <span>{children}</span>
    </button>
  );
}

function Item({ to, icon, children }: { to: Route; icon: string; children: string }) {
  const route = useRoute();
  const keys = to.page === 'settings' ? 'Ctrl ,' : placeKey(to.page) ? `Ctrl ${placeKey(to.page)}` : '';
  const here = route.page === to.page && (to.page !== 'playlist' || (route as typeof to).id === to.id);
  return (
    <button type="button" className="nav-item" title={children} aria-current={here ? 'page' : undefined} onClick={() => go(to)}>
      <Icon name={icon} size={18} />
      <span>{children}</span>
      {keys && <kbd aria-hidden="true">{keys}</kbd>}
    </button>
  );
}

export function Sidebar() {
  const playlists = useStore((state) => state.playlists);
  const ready = useStore((state) => state.update?.stage === 'ready');
  const route = useRoute();
  const [naming, setNaming] = useState(false);

  const create = async (name: string) => {
    setNaming(false);
    if (!name.trim()) return;
    const id = await core.createPlaylist(name);
    await loadPlaylists();
    go({ page: 'playlist', id });
  };

  return (
    <div className="glass sidebar" role="navigation" aria-label={t('Main')}>
      <Pill of="[aria-current]" at={route.page === 'playlist' ? `playlist ${route.id}` : route.page} className="nav-pill" />
      <div className="brand" data-tauri-drag-region><img src={logo} alt="" width={26} height={26} /><span>{t('AuraMusic')}</span></div>
      <div className="places">
        <Item to={{ page: 'search', words: '' }} icon="search">{t('Search')}</Item>
        <Item to={{ page: 'home' }} icon="house_fill">{t('Home')}</Item>
        <h2><span>{t('Library')}</span></h2>
        <Item to={{ page: 'recent' }} icon="clock_fill">{t('Recently Played')}</Item>
        <Item to={{ page: 'liked' }} icon="heart_fill">{t('Liked Songs')}</Item>
        <Item to={{ page: 'files' }} icon="folder_fill">{t('Local Files')}</Item>
        <Item to={{ page: 'downloads' }} icon="arrow_down_circle_fill">{t('Downloads')}</Item>
        <Item to={{ page: 'listening' }} icon="chart_bar_fill">{t('Your Listening')}</Item>
        <h2>
          <span>{t('Playlists')}</span>
          <IconButton icon="plus" label={t('New playlist')} size={13} onClick={() => setNaming(true)} />
        </h2>
        {naming && (
          <input
            autoFocus
            className="name-field"
            aria-label={t('Playlist name')}
            placeholder={t('Playlist name')}
            maxLength={100}
            onBlur={(event) => run(create(event.target.value))}
            onKeyDown={(event) => {
              if (event.key === 'Enter') event.currentTarget.blur();
              if (event.key === 'Escape') setNaming(false);
            }}
          />
        )}
        <div data-moves>
          {/* Those that are there from the start just stand there. */}
          <AnimatePresence initial={false} key={String(!!playlists.length)}>
            {playlists.map((playlist) => (
              <motion.div className="unfold" key={playlist.id} {...UNFOLD}>
                <Item to={{ page: 'playlist', id: playlist.id }} icon="music_note_list">{playlist.name}</Item>
              </motion.div>
            ))}
          </AnimatePresence>
        </div>
      </div>
      {ready && (
        <button type="button" className="nav-item update" title={t('Restart to Update')} onClick={() => run(core.installUpdate())}>
          <Icon name="arrow_up_circle_fill" size={18} />
          <span>{t('Restart to Update')}</span>
        </button>
      )}
      <div className="nav-end">
        <Out to="https://github.com/helloabhishek2004/AuraMusic" icon="star_fill">{t('Star on GitHub')}</Out>
        <Out to="https://listenwith-auramusic.vercel.app/" icon="globe">{t('Website')}</Out>
        <Item to={{ page: 'settings' }} icon="gear_alt_fill">{t('Settings')}</Item>
      </div>
    </div>
  );
}
