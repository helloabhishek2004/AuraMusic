import { AnimatePresence, motion } from 'motion/react';
import { useCallback, useEffect, useState } from 'react';
import { Artwork } from '../Artwork';
import { core, type Collection, type Job } from '../core';
import { IconButton } from '../Controls';
import { Icon } from '../Icon';
import { Loading } from '../Loading';
import { Card, Trouble } from '../Shelves';
import { SongList } from '../Songs';
import { run, useStore } from '../store';
import { Unfold, UNFOLD } from '../Unfold';
import { PlayButtons, songs, useLoaded } from './Library';
import { t, told } from '../words';

const STYLES = ['Ambient', 'Electronic', 'Techno', 'Jazz', 'Folk', 'Experimental', 'House', 'Piano'];

function JobRow({ job }: { job: Job }) {
  const { track, progress, error } = job;
  return (
    <motion.div className="unfold" {...UNFOLD}><div className="song job">
      <Artwork src={track.artwork} />
      <span className="names">
        <strong>{track.title}</strong>
        <span>{error ? told(error) : (progress ? `${Math.round(progress * 100)}%` : t('Waiting'))}</span>
        <span className="progress-line" aria-hidden="true"><span style={{ transform: `scaleX(${progress})` }} /></span>
      </span>
      {error && <IconButton icon="arrow_2_circlepath" label={t('Try {title} again', { title: track.title })} size={15} onClick={() => run(core.download([track.id]))} />}
      <IconButton icon="xmark" label={t('Cancel {title}', { title: track.title })} size={13} onClick={() => run(core.cancelDownload(track.id))} />
    </div></motion.div>
  );
}

/** Music that may be downloaded, by its makers' own choice */
function FreeMusic() {
  const [words, setWords] = useState('');
  const [found, setFound] = useState<Collection[] | null>(null);
  const [error, setError] = useState('');
  const [again, setAgain] = useState(0);
  useEffect(() => {
    let current = true;
    setError('');
    const timer = setTimeout(() => {
      core.searchFree(words).then((items) => current && setFound(items), (failure) => current && setError(String(failure)));
    }, words ? 600 : 0);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [words, again]);
  return (
    <section aria-label={t('Free to download')}>
      <h2>{t('Free to Download')}</h2>
      <p className="detail">{t('Records whose makers allow anyone to keep them, from the Internet Archive.')}</p>
      <div className="actions">
        <div className="chips">
          {STYLES.map((style) => (
            <button type="button" className="chip" key={style} aria-pressed={words === style} onClick={() => setWords(words === style ? '' : style)}>{t(style)}</button>
          ))}
        </div>
        <input className="filter" type="search" aria-label={t('Search free music')} placeholder={t('Search free music')} value={words} onChange={(event) => setWords(event.target.value)} />
      </div>
      {error ? <Trouble error={error} again={() => setAgain(again + 1)} /> : !found ? <Loading as="grid" /> : (
        <div className="grid">{found.map((item) => <Card key={item.id} item={item} />)}</div>
      )}
      {!error && found?.length === 0 && <div className="empty"><p>{t('No free music found for “{words}”.', { words })}</p></div>}
    </section>
  );
}

export function Downloads() {
  const jobs = useStore((state) => state.jobs);
  const { value, error, again } = useLoaded(useCallback(() => core.downloadSongs(), []), true);
  const tracks = value ?? [];
  return (
    <>
      <h1>{t('Downloads')}</h1>
      {value && <p className="detail">{tracks.length ? songs(tracks.length) : t('Songs you download play without a connection.')}</p>}
      {error && <Trouble error={error} again={again} />}
      {tracks.length > 0 && (
        <PlayButtons tracks={tracks}>
          <button type="button" className="button" onClick={() => run(core.showDownloads())}><Icon name="folder_fill" size={15} /> {t('Open Folder')}</button>
        </PlayButtons>
      )}
      <Unfold open={jobs.length > 0}>
        <section aria-label={t('In progress')}>
          <h2>{t('In Progress')}</h2>
          <div className="songs-plain"><AnimatePresence initial={false}>{jobs.map((job) => <JobRow key={job.track.id} job={job} />)}</AnimatePresence></div>
        </section>
      </Unfold>
      {!value && !error && <Loading as="few" />}
      <SongList label={t('Downloads')} tracks={tracks} />
      <FreeMusic />
    </>
  );
}
