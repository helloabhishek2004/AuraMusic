import { useEffect, useState } from 'react';
import { core, type Collection, type ForYou, type Shelf, type Track } from '../core';
import { Loading } from '../Loading';
import { Card, Section, ShelfRow, SongCard, Trouble } from '../Shelves';
import { choose, keepHome, useStore } from '../store';
import { picksFor, type Pick } from '../taste';
import { t } from '../words';

/** How long the rows from the internet stay fresh, in milliseconds */
const FRESH = 3 * 60 * 60 * 1000;

/** Rows for the languages and genres chosen on the welcome pages */
const PICKED = 4;
/** Rows that are the same for everyone, until enough is known. A new listener's own choices come first. */
const GENERAL = 4;
/** How much must be known before Home asks for more, in songs played */
const LEVELS = [5, 15, 40, 80, 150];

const levelOf = (signal: number) => LEVELS.filter((needs) => signal >= needs).length;

/** Starts somewhere else each day, so a long list of tastes all get their turn. */
function today<T>(items: T[], count: number) {
  const start = items.length ? Math.floor(Date.now() / 86_400_000) % items.length : 0;
  return [...items.slice(start), ...items.slice(0, start)].slice(0, count);
}

/** Songs to play at once for the first two, then playlists to look through. */
async function rowFor({ title, search }: Pick, index: number): Promise<Shelf> {
  if (index < 2) return { title, songs: (await core.searchSongs(search)).slice(0, 15), collections: [] };
  return { title, songs: [], collections: (await core.searchCollections(search, 'playlists')).slice(0, 12) };
}

function greeting() {
  const hour = new Date().getHours();
  if (hour < 5) return t('Good Night');
  if (hour < 12) return t('Good Morning');
  return hour < 18 ? t('Good Afternoon') : t('Good Evening');
}

export function Home() {
  const home = useStore((state) => state.home);
  const library = useStore((state) => state.library);
  const ready = useStore((state) => state.settings?.welcomed ?? false);
  const name = useStore((state) => state.settings?.name);
  const artists = useStore((state) => state.settings?.artists);
  const [recent, setRecent] = useState<Track[]>([]);
  const [mixes, setMixes] = useState<Collection[]>([]);
  const [mine, setMine] = useState<ForYou | null>(null);
  const level = levelOf(mine?.signal ?? 0);
  const [error, setError] = useState('');

  const load = () => {
    const taste = useStore.getState().settings;
    if (!taste) return;
    setError('');
    const picked = today(picksFor(taste), PICKED + Math.floor(level / 2));
    const rows = picked.map(rowFor);
    // Home is still good without the extra rows.
    Promise.all([core.home(), Promise.allSettled(rows), core.discover().catch(() => [])]).then(
      ([shelves, answers, discovered]) => {
        const chosen = answers.flatMap((row) => (row.status === 'fulfilled' && row.value.songs.length + row.value.collections.length ? [row.value] : []));
        const own = [...discovered, ...chosen];
        keepHome([...own, ...(own.length && level < 2 ? shelves.slice(0, GENERAL) : shelves)], level);
      },
      (failure) => setError(String(failure)),
    );
  };

  useEffect(() => {
    if (ready && mine && (!home || Date.now() - home.at > FRESH || level > (home.level ?? 0))) load();
  }, [ready, home, mine, level]);

  useEffect(() => {
    // These come from this PC. Without them Home still has the rest.
    core.recent().then((tracks) => setRecent(tracks.slice(0, 12)), () => {});
    core.mixes().then(setMixes, () => {});
    core.forYou().then(setMine, () => setMine({ signal: 0, shelves: [] }));
  }, [library]);

  return (
    <>
      <h1>{greeting()}{name && `, ${name}`}</h1>
      {mixes.length > 0 && (
        <Section title={t('Made for You')}>
          {mixes.map((mix) => <Card key={mix.id} item={mix} large />)}
        </Section>
      )}
      {recent.length > 0 && (
        <Section title={t('Recently Played')}>
          {recent.map((track, index) => <SongCard key={track.id} track={track} onPlay={() => choose(recent, index)} />)}
        </Section>
      )}
      {mine?.shelves.map((shelf) => <ShelfRow key={shelf.title} shelf={shelf} />)}
      {!!artists?.length && (
        <Section title={t('Your Artists')}>
          {artists.map((artist) => <Card key={artist.id} item={artist} />)}
        </Section>
      )}
      {home?.shelves.map((shelf) => <ShelfRow key={shelf.title} shelf={shelf} />)}
      {!home && !error && <><Loading as="home" /><Loading /></>}
      {!home && error && <Trouble error={error} again={load} />}
    </>
  );
}
