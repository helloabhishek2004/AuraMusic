import { useEffect, useRef, useState } from 'react';
import { IconButton } from './Controls';
import { Icon } from './Icon';
import { remember } from './searches';
import { searchFor, setPalette, step, useRoute, useStore } from './store';
import { t } from './words';

/** A search is sent only once typing has stopped, in milliseconds. The service refuses those who ask too often. */
const PAUSE = 600;

/** On Settings, the field looks through the settings instead of songs. */
function SettingsSearch() {
  const finding = useStore((state) => state.finding);
  const field = useRef<HTMLInputElement>(null);
  const find = (words: string) => {
    useStore.setState({ finding: words });
    document.getElementById('page')!.scrollTop = 0;
  };
  return (
    <div className="glass search-field" role="search">
      <Icon name="gear_alt_fill" size={15} />
      <input ref={field} type="search" aria-label={t('Search settings')} aria-keyshortcuts="Control+F" placeholder={t('Search Settings')} spellCheck={false} value={finding} onChange={(event) => find(event.target.value)} onKeyDown={(event) => {
        if (event.key !== 'Escape') return;
        event.stopPropagation();
        if (finding) find('');
        else field.current?.blur();
      }} />
      {finding && <IconButton icon="xmark_circle_fill" label={t('Clear search')} size={15} onClick={() => { find(''); field.current?.focus(); }} />}
    </div>
  );
}

export function TopBar() {
  const route = useRoute();
  const place = useStore((state) => state.place);
  const count = useStore((state) => state.history.length);
  const field = useRef<HTMLInputElement>(null);
  const waiting = useRef<ReturnType<typeof setTimeout>>(undefined);
  const [words, setWords] = useState('');
  const searched = route.page === 'search' ? route.words : null;

  // A suggestion, or going back, changes the words. Typing already has them.
  useEffect(() => {
    if (searched === null) return;
    setWords((typed) => (typed.trim() === searched ? typed : searched));
    if (!searched) field.current?.focus();
  }, [searched]);
  useEffect(() => () => clearTimeout(waiting.current), []);

  const type = (text: string) => {
    setWords(text);
    clearTimeout(waiting.current);
    waiting.current = setTimeout(() => searchFor(text.trim()), PAUSE);
  };

  return (
    <header className="topbar" data-tauri-drag-region>
      <div className="glass steps">
        <IconButton icon="chevron_left" label={t('Back')} size={15} disabled={place === 0} onClick={() => step(-1)} />
        <IconButton icon="chevron_right" label={t('Forward')} size={15} disabled={place === count - 1} onClick={() => step(1)} />
      </div>
      {route.page === 'settings' ? <SettingsSearch /> : <div className="glass search-field" role="search">
        <Icon name="search" size={15} />
        <input
          ref={field}
          type="search"
          aria-label={t('Search songs, artists, albums and playlists')}
          aria-keyshortcuts="Control+F"
          placeholder={t('Search')}
          spellCheck={false}
          value={words}
          onChange={(event) => type(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              clearTimeout(waiting.current);
              searchFor(words.trim());
              remember(words);
            }
            if (event.key === 'Escape') field.current?.blur();
            if (event.key === 'ArrowDown') {
              event.preventDefault();
              document.querySelector<HTMLElement>('#page .top-result button, #page .row, #page .open')?.focus();
            }
          }}
        />
        {!words && <button type="button" className="key" tabIndex={-1} title={t('Search everything')} onClick={() => setPalette(true)}>{t('Ctrl K')}</button>}
        {words && (
          <IconButton
            icon="xmark_circle_fill"
            label={t('Clear search')}
            size={15}
            onClick={() => {
              type('');
              field.current?.focus();
            }}
          />
        )}
      </div>}
    </header>
  );
}
