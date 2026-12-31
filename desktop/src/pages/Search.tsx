import { motion } from 'motion/react';
import { useEffect, useRef, useState } from 'react';
import { Artwork } from '../Artwork';
import { core, type Collection, type CollectionKind, type Track } from '../core';
import { Icon } from '../Icon';
import { forgetSearches, remember, useSearches } from '../searches';
import { Segments } from '../Segments';
import { Loading } from '../Loading';
import { Card, Section, Trouble } from '../Shelves';
import { SongList, SongRow } from '../Songs';
import { choose, go, searchFor, useStore, type SearchKind } from '../store';
import { t } from '../words';

const KINDS = [
  ['all', 'All'],
  ['songs', 'Songs'],
  ['artists', 'Artists'],
  ['albums', 'Albums'],
  ['playlists', 'Playlists'],
  ['files', 'Local Files'],
  ['free', 'Free Music'],
] as const;

const BROWSE = ['Pop', 'Hip-Hop', 'Bollywood', 'Electronic', 'Rock', 'Chill', 'Workout', 'Focus', 'Romance', 'Party', 'Jazz', 'Classical'];

/** Answers already seen, so changing tabs or going back shows them at once */
const kept = new Map<string, Promise<unknown>>();
const MOST_KEPT = 80;

function ask<T>(key: string, load: () => Promise<T>): Promise<T> {
  const known = kept.get(key) as Promise<T> | undefined;
  if (known) return known;
  const answer = load();
  kept.set(key, answer);
  answer.catch(() => kept.delete(key));
  if (kept.size > MOST_KEPT) kept.delete(kept.keys().next().value!);
  return answer;
}

const songsFor = (words: string) => ask(`songs ${words}`, () => core.searchSongs(words));
const collectionsFor = (words: string, kind: CollectionKind) => ask(`${kind} ${words}`, () => core.searchCollections(words, kind));

type Answer<T> = { value: T | null; error: string };

/** Keeps the last answer on show until the next one is here, so typing doesn't flicker. */
function useAnswer<T>(load: (() => Promise<T>) | null, key: string): Answer<T> {
  const [answer, setAnswer] = useState<Answer<T>>({ value: null, error: '' });
  useEffect(() => {
    let current = true;
    load?.().then(
      (value) => current && setAnswer({ value, error: '' }),
      (error) => current && setAnswer({ value: null, error: String(error) }),
    );
    return () => {
      current = false;
    };
  }, [key]);
  return answer;
}

/** A row that is only asked for when it is about to be seen. */
function MoreOf({ title, kind, words }: { title: string; kind: CollectionKind; words: string }) {
  const place = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState('');
  const { value, error } = useAnswer(near === words ? () => collectionsFor(words, kind) : null, near === words ? words : '');
  useEffect(() => {
    const observer = new IntersectionObserver(([entry]) => entry.isIntersecting && setNear(words), { rootMargin: '0px 0px -60px' });
    observer.observe(place.current!);
    return () => observer.disconnect();
  }, [words]);
  if (near === words && error) return null;
  return (
    <div ref={place} className="more-of">
      {near !== words || !value ? <Loading /> : value.length > 0 && <Section title={title}>{value.slice(0, 12).map((item) => <Card key={item.id} item={item} />)}</Section>}
    </div>
  );
}

type Best = { score: number; song?: Track; item?: Collection; label: string };

const plain = (text: string) => text.toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N} ]/gu, '').replace(/\s+/g, ' ').trim();

/** From 0 to 1: how surely this is what the words mean. */
function likeness(words: string, title: string, detail: string) {
  const [asked, name] = [plain(words), plain(title)];
  if (asked === name) return 1;
  const all = `${name} ${plain(detail)}`;
  const parts = asked.split(' ');
  const covered = parts.filter((part) => all.includes(part)).length / parts.length;
  return covered * (name.startsWith(asked) ? 0.95 : asked.startsWith(name) ? 0.92 : 0.8);
}

function best(words: string, songs: Track[], artists: Collection[]): Best | null {
  const found: Best[] = [
    ...artists.slice(0, 2).map((item) => ({ score: likeness(words, item.title, '') + 0.03, item, label: 'Artist' })),
    ...songs.slice(0, 3).map((song, index) => ({ score: likeness(words, song.title, song.artist) + 0.02 - index * 0.01, song, label: 'Song' })),
  ];
  return found.reduce<Best | null>((top, next) => (!top || next.score > top.score ? next : top), null);
}

function TopResult({ found, words }: { found: Best; words: string }) {
  const { song, item, label } = found;
  const playing = useStore((state) => !!song && state.player?.track?.id === song.id && state.player.playing);
  const title = song?.title ?? item!.title;
  const artist = label === 'Artist';
  return (
    <motion.div className="top-result" whileTap={{ scale: 0.985 }} transition={{ type: 'spring', bounce: 0, duration: 0.3 }}>
      <button
        type="button"
        onClick={() => {
          remember(words);
          if (song) choose([song]);
          else go({ page: 'collection', id: item!.id });
        }}
      >
        {song && <span className="sr-only">{playing ? t('Pause') : t('Play')}</span>}
        <Artwork key={title} src={song?.artwork ?? item?.artwork} size="card" round={artist} />
        <span className="names">
          <span className="kind">{t(label)}</span>
          <strong>{title}</strong>
          <span>{song?.artist ?? (artist ? '' : item!.detail)}</span>
        </span>
        <span className="go"><Icon name={song ? (playing ? 'pause_fill' : 'play_fill') : 'chevron_right'} size={20} /></span>
      </button>
    </motion.div>
  );
}

function Everything({ words }: { words: string }) {
  const [attempt, setAttempt] = useState(0);
  const key = `${words} ${attempt}`;
  const songs = useAnswer(() => songsFor(words), key);
  const artists = useAnswer(() => collectionsFor(words, 'artists'), key);
  const files = useAnswer(() => core.searchFiles(words), words);
  const top = best(words, songs.value ?? [], artists.value ?? []);
  const rows = songs.value?.filter((song) => song.id !== (top && top.song?.id)).slice(0, 4) ?? [];
  const answers = [songs, artists];

  const waiting = [...answers, files].some((answer) => !answer.value && !answer.error);
  if (!waiting && !top && !files.value?.length && answers.some((answer) => answer.error)) {
    return <Trouble error={songs.error || artists.error} again={() => setAttempt(attempt + 1)} />;
  }
  if (!waiting && !top && !files.value?.length) return <div className="empty"><p>{t('Nothing found for “{words}”.', { words })}</p></div>;
  if (!top && !files.value?.length) return <Loading as="found" />;
  return (
    <>
      {top && <div className="best">
        {top && (
          <section aria-label={t('Top result')}>
            <h2>{t('Top Result')}</h2>
            <TopResult found={top} words={words} />
          </section>
        )}
        {rows.length > 0 && (
          <section aria-label={t('Songs')} data-rows>
            <h2>{t('Songs')}</h2>
            {rows.map((song) => (
              <SongRow
                key={song.id}
                track={song}
                onPlay={() => {
                  remember(words);
                  choose([song]);
                }}
              />
            ))}
          </section>
        )}
      </div>}
      {!!files.value?.length && (
        <Section title={t('On This PC')}>
          <div className="song-grid" data-rows>
            {files.value.slice(0, 12).map((song, index) => <SongRow key={song.id} compact track={song} onPlay={() => choose(files.value!, index)} />)}
          </div>
        </Section>
      )}
      {waiting && !top && <Loading as="few" />}
      {!!artists.value?.length && <Section title={t('Artists')}>{artists.value.slice(0, 12).map((item) => <Card key={item.id} item={item} />)}</Section>}
      {songs.value && <MoreOf title={t('Albums')} kind="albums" words={words} />}
      {songs.value && <MoreOf title={t('Playlists')} kind="playlists" words={words} />}
    </>
  );
}

function OneKind({ words, kind }: { words: string; kind: Exclude<SearchKind, 'all'> }) {
  const [attempt, setAttempt] = useState(0);
  const key = `${words} ${attempt}`;
  const songs = kind === 'songs' || kind === 'files';
  const tracks = useAnswer(songs ? () => (kind === 'files' ? core.searchFiles(words) : songsFor(words)) : null, key);
  const items = useAnswer(songs ? null : () => kind === 'free' ? ask('free ' + words, () => core.searchFree(words)) : collectionsFor(words, kind as CollectionKind), key);
  const { value, error } = songs ? tracks : items;
  if (error) return <Trouble error={error} again={() => setAttempt(attempt + 1)} />;
  if (!value) return <Loading as={songs ? 'songs' : 'grid'} />;
  if (!value.length) return <div className="empty"><p>{t('Nothing found for “{words}”.', { words })}</p></div>;
  if (songs) {
    // An online song starts its own radio. A file is followed by the other files.
    return <SongList label={t('Songs')} tracks={tracks.value!} onPlay={kind === 'songs' ? (index) => choose([tracks.value![index]]) : undefined} />;
  }
  return <div className="grid">{items.value!.map((item) => <Card key={item.id} item={item} />)}</div>;
}

function Start() {
  const searches = useSearches();
  return (
    <>
      <h1>{t('Search')}</h1>
      {searches.length > 0 && (
        <section className="recent-searches" aria-label={t('Recent searches')}>
          <h2 className="with-link">
            {t('Recent')}
            <button type="button" className="link" onClick={forgetSearches}>{t('Clear')}</button>
          </h2>
          <div className="chips">
            {searches.map((words) => (
              <button type="button" className="chip" key={words} onClick={() => searchFor(words)}><Icon name="clock_fill" size={13} />{words}</button>
            ))}
          </div>
        </section>
      )}
      <section aria-label={t('Browse')}>
        <h2>{t('Browse')}</h2>
        <div className="tiles">
          {BROWSE.map((name, index) => (
            <motion.button
              type="button"
              key={name}
              className="tile"
              style={{ '--hue': 265 + index * 27 } as React.CSSProperties}
              whileHover={{ scale: 1.02 }}
              whileTap={{ scale: 0.96 }}
              transition={{ type: 'spring', bounce: 0, duration: 0.3 }}
              onClick={() => searchFor(name, 'playlists')}
            >
              {t(name)}
            </motion.button>
          ))}
        </div>
      </section>
    </>
  );
}

export function Search({ words, kind = 'all' }: { words: string; kind?: SearchKind }) {
  const external = kind !== 'free' && kind !== 'files';
  const suggestions = useAnswer(words && external ? () => ask(`suggest ${words}`, () => core.suggest(words)) : null, external ? words : '');
  if (!words) return <Start />;
  const others = !external ? [] : suggestions.value?.filter((text) => text.toLowerCase() !== words.toLowerCase()).slice(0, 8) ?? [];
  return (
    <>
      <h1 className="sr-only">{t('Results for {words}', { words })}</h1>
      <div className="chips" role="group" aria-label={t('Suggestions')}>
        {others.map((text) => (
          <button
            type="button"
            className="chip"
            key={text}
            onClick={() => {
              remember(text);
              searchFor(text);
            }}
          >
            <Icon name="search" size={12} />{text}
          </button>
        ))}
      </div>
      <Segments label={t('Kind of result')} value={kind} choices={KINDS} onChange={(next) => searchFor(words, next)} />
      {kind === 'all' ? <Everything words={words} /> : <OneKind key={kind} words={words} kind={kind} />}
    </>
  );
}
