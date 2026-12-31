import { openUrl } from '@tauri-apps/plugin-opener';
import { useEffect, useRef, useState } from 'react';
import { Artwork } from './Artwork';
import { core, type About, type FileFacts, type Track, type Words } from './core';
import { Loading } from './Loading';
import { SongRow } from './Songs';
import { choose, go, run, searchFor } from './store';
import { clock, day } from './time';
import { t } from './words';

/** Text longer than this is folded, in letters */
const LONG = 420;

function Story({ words }: { words: Words }) {
  const [whole, setWhole] = useState(false);
  const long = words.text.length > LONG;
  return (
    <>
      <p className={long && !whole ? 'story folded' : 'story'}>{words.text}</p>
      <p className="story-links">
        {long && <button type="button" className="link" aria-expanded={whole} onClick={() => setWhole(!whole)}>{whole ? t('Less') : t('More')}</button>}
        {words.link
          ? <button type="button" role="link" className="link" onClick={() => run(openUrl(words.link!))}>{words.source}</button>
          : <span className="quiet">{words.source}</span>}
      </p>
    </>
  );
}

/** What is below Now Playing. Asked for only when someone scrolls to it. */
export function AboutSong({ track, file }: { track: Track; file: FileFacts | null }) {
  const place = useRef<HTMLElement>(null);
  const [near, setNear] = useState(false);
  const [about, setAbout] = useState<About | null>(null);
  const [looking, setLooking] = useState(true);
  useEffect(() => {
    const observer = new IntersectionObserver(([entry]) => entry.isIntersecting && setNear(true));
    observer.observe(place.current!);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    if (!near) return;
    let current = true;
    setAbout(null);
    setLooking(true);
    // What the song itself says is still shown when nothing more is found.
    core.about(track.id).then((found) => current && setAbout(found), () => {}).finally(() => current && setLooking(false));
    return () => {
      current = false;
    };
  }, [near, track.id]);

  const own = new Map(file?.facts);
  const genre = own.get('Genre') ?? about?.genres.map((name) => name.charAt(0).toUpperCase() + name.slice(1)).join(', ');
  const facts = [
    ['Album', track.album],
    ['Released', own.get('Year') ?? (about?.released && day(about.released))],
    ['Genre', genre],
    ['Length', track.duration ? clock(track.duration) : ''],
    ...[...own].filter(([name]) => name !== 'Year' && name !== 'Genre'),
    ['Recording', (file?.sound ?? about?.file)?.join(' • ')],
  ].filter(([, value]) => value);
  const artist = track.artist.split(', ')[0];
  const known = artist !== 'Unknown Artist';
  return (
    <section className="about-song" ref={place} aria-label={t('About {title}', { title: track.title })}>
      <div className="glass about-card">
        <h2>{t('About This Song')}</h2>
        <div className="about-top">
          <Artwork src={track.artwork} size="card" />
          <span className="names"><strong>{track.title}</strong><span>{track.artist}</span></span>
        </div>
        <dl>{facts.map(([name, value]) => <div key={name}><dt>{t(name!)}</dt><dd>{value}</dd></div>)}</dl>
        {looking && <Loading as="text" />}
        {about?.song && <Story words={about.song} />}
      </div>
      {known && (
        <div className="glass about-card">
          <h2>{t('About the Artist')}</h2>
          <div className="about-top">
            <Artwork src={about?.photo} size="card" round />
            <span className="names">
              <strong>{artist}</strong>
              <button type="button" className="link" onClick={() => (track.artist_id ? go({ page: 'collection', id: track.artist_id }) : searchFor(artist, 'artists'))}>{t('See Artist')}</button>
            </span>
          </div>
          {looking && <Loading as="text" />}
          {about?.artist && <Story words={about.artist} />}
        </div>
      )}
      {!!about?.more.length && (
        <div className="glass about-card wide" data-rows>
          <h2>{t('More by {artist}', { artist })}</h2>
          {about.more.map((song) => <SongRow key={song.id} compact track={song} onPlay={() => choose([song])} />)}
        </div>
      )}
    </section>
  );
}
