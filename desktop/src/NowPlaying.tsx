import { AnimatePresence, motion, Reorder, type PanInfo } from 'motion/react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AboutSong } from './AboutSong';
import { Artwork, sized } from './Artwork';
import { Backdrop } from './Backdrop';
import { IconButton, LikeButton, RepeatButton, ShuffleButton, Transport, Volume } from './Controls';
import { core, type FileFacts, type Queue, type Sheet, type Track } from './core';
import type { CurrentLyrics } from './currentLyrics';
import { project } from './gestures';
import { glideTo } from './glide';
import { Glass } from './Glass';
import { OutputButton } from './Outputs';
import { Icon } from './Icon';
import { Loading } from './Loading';
import { Morph } from './Morph';
import { Progress } from './Progress';
import { EARLY, SungLine } from './SungLine';
import { go, openMenu, run, saveSettings, say, seek, setFilled, setNowPlaying, toggleFull, useStore } from './store';
import { t, place } from './words';
import { clock } from './time';

const SLEEP: [number | null, string][] = [
  [null, 'Off'],
  [15, '15 min'],
  [30, '30 min'],
  [60, '1 hour'],
  [0, 'End of song'],
];
/** Draw long queues in batches so opening the panel stays fast. */
const QUEUE_BATCH = 80;

function Lyrics({ lyrics }: { lyrics: CurrentLyrics }) {
  const [sheet, setSheet] = useState<Sheet | null>(lyrics.ready ?? null);
  const lines = sheet?.lines;
  const positioned = useRef(false);
  const [failed, setFailed] = useState(false);
  const list = useRef<HTMLDivElement>(null);
  const timed = !!lines?.length && lines[0].at !== null;
  // A little early, so a line lights up as it is sung.
  const active = useStore((state) =>
    timed ? lines!.findLastIndex((line) => line.at! <= (state.player?.position ?? 0) + EARLY) : -1,
  );

  useEffect(() => {
    let current = true;
    lyrics.load().then((found) => current && setSheet(found), () => current && setFailed(true));
    return () => {
      current = false;
    };
  }, [lyrics]);

  useLayoutEffect(() => {
    const line = list.current?.children[active] as HTMLElement | undefined;
    if (!line) {
      if (timed) list.current?.scrollTo({ top: 0, behavior: 'instant' });
      return;
    }
    const middle = line.offsetTop - list.current!.clientHeight * 0.4;
    if (positioned.current) glideTo(list.current!, middle);
    else list.current!.scrollTo({ top: middle, behavior: 'instant' });
    positioned.current = true;
  }, [active, timed]);

  if (failed) return <p className="quiet">{t('Lyrics could not be loaded.')}</p>;
  if (!lines) return <Loading as="lyrics" />;
  if (!lines.length) return <p className="quiet">{t('No lyrics for this song.')}</p>;
  return (
    <div className={timed ? 'lyrics timed' : 'lyrics'} ref={list}>
      {lines.map((line, index) =>
        timed ? (
          <button type="button" key={index} dir="auto" aria-current={index === active || undefined} onClick={() => seek(line.at!)}>
            {index === active && line.text ? <SungLine text={line.text} at={line.at!} next={lines[index + 1]?.at ?? undefined} /> : line.text || '♪'}
          </button>
        ) : (
          <p key={index}>{line.text}</p>
        ),
      )}
      <p className="from">{sheet?.source ? t('Lyrics from {name}', { name: sheet.source }) : t('Lyrics from the file')}</p>
    </div>
  );
}

/** Switches between the song's own script and English letters. */
function ScriptButton() {
  const latin = useStore((state) => state.settings?.lyricsScript === 'latin');
  return <IconButton icon="textformat" label={t('Lyrics in English letters')} size={16} on={latin} onClick={() => saveSettings({ lyricsScript: latin ? 'original' : 'latin' })} />;
}

/** The album, year and format of a file on this PC */
function FileLine({ track, file }: { track: Track; file: FileFacts | null }) {
  const year = file?.facts.find(([name]) => name === 'Year')?.[1];
  // The format and its rate say enough here. The rest is under About This Song.
  const parts = [track.album, year, ...(file?.sound.slice(0, 1) ?? []), file?.sound.find((part) => part.endsWith('kHz'))];
  return <span className="file-line">{parts.filter(Boolean).join(' • ')}</span>;
}

/** How long the pointer rests before the controls leave, in milliseconds */
const REST = 2600;

/** The artwork over the whole window, with the controls only while the pointer moves */
function Filled({ track }: { track: Track }) {
  const [idle, setIdle] = useState(false);
  useEffect(() => {
    let timer = setTimeout(() => setIdle(true), REST);
    const wake = () => {
      setIdle(false);
      clearTimeout(timer);
      timer = setTimeout(() => setIdle(true), REST);
    };
    window.addEventListener('pointermove', wake);
    window.addEventListener('keydown', wake);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('pointermove', wake);
      window.removeEventListener('keydown', wake);
    };
  }, []);
  return (
    <motion.div className="filled" data-idle={idle || undefined} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }}>
      <Backdrop />
      <motion.button type="button" autoFocus layoutId="playing" className="cover-filled" aria-label={t('Make the artwork small again')} transition={{ type: 'spring', bounce: 0, duration: 0.5 }} onClick={() => setFilled(false)}>
        <Artwork key={track.id} src={track.artwork} size="large" />
      </motion.button>
      <div className="filled-controls">
        <div className="names"><strong>{track.title}</strong><span>{track.artist}</span></div>
        <Glass radius={20} className="capsule"><Progress /></Glass>
        <div className="buttons">
          <LikeButton />
          <Transport large />
          <IconButton icon="viewfinder" label={t('Full screen')} size={18} onClick={() => run(toggleFull())} />
        </div>
      </div>
    </motion.div>
  );
}

type QueueRow = { key: string; track: Track };

function UpNext({ queue }: { queue: Queue }) {
  const from = (queue.index ?? -1) + 1;
  const [limit, setLimit] = useState(QUEUE_BATCH);
  // A song can be queued twice, so each row also carries which one it is.
  const rows = useMemo(() => {
    const seen = new Map<string, number>();
    return queue.tracks.slice(from, from + limit).map((track): QueueRow => {
      const times = seen.get(track.id) ?? 0;
      seen.set(track.id, times + 1);
      return { key: `${track.id}-${times}`, track };
    });
  }, [queue, from, limit]);
  const [order, setOrder] = useState(rows);
  // Letting go of a row also counts as a click on it, which must not play it.
  const dragged = useRef(false);
  useLayoutEffect(() => setOrder(rows), [rows]);

  const [moved, setMoved] = useState(0);
  const placeOf = (row: QueueRow) => rows.findIndex((r) => r.key === row.key);
  const move = (row: QueueRow, to: number) => {
    const before = placeOf(row);
    if (before < 0 || before === to || !rows[to]) return;
    const next = rows.filter((r) => r !== rows[before]);
    next.splice(to, 0, rows[before]);
    setOrder(next);
    run(core.moveInQueue(from + before, from + to));
    setMoved(to + 1);
  };

  if (!order.length) return <p className="quiet">{t('Nothing is waiting to play.')}</p>;
  return (
    <>
    <p className="sr-only" role="status">{moved ? t('Moved to place {n}', { n: moved }) : ''}</p>
    <Reorder.Group axis="y" values={order} onReorder={setOrder} className="up-next" layoutScroll data-rows aria-label={t('Up next')}>
      {order.map((row, index) => (
        <Reorder.Item
          key={row.key}
          value={row}
          whileDrag={{ scale: 1.03, zIndex: 2, backgroundColor: 'rgba(120, 100, 150, 0.55)', boxShadow: '0 12px 30px rgba(0, 0, 0, 0.35)' }}
          transition={{ type: 'spring', bounce: 0, duration: 0.3 }}
          onDragStart={() => {
            dragged.current = true;
          }}
          onDragEnd={() => {
            const before = placeOf(row);
            if (before >= 0 && before !== index && rows[index]) run(core.moveInQueue(from + before, from + index));
            setTimeout(() => {
              dragged.current = false;
            });
          }}
          onKeyDown={(event) => {
            const by = { ArrowUp: -1, ArrowDown: 1 }[event.key];
            if (!event.altKey || !by) return;
            event.preventDefault();
            move(row, index + by);
          }}
        >
          <span className="grip" aria-hidden="true"><Icon name="line_horizontal_3" size={15} /></span>
          <button
            type="button"
            className="row"
            aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown"
            onClick={() => !dragged.current && run(core.playAt(from + placeOf(row)))}
          >
            <span className="sr-only">{t('Play')}</span>
            <Artwork src={row.track.artwork} />
            <span className="names">
              <strong>{row.track.title}</strong>
              <span>{row.track.artist}</span>
            </span>
            <span className="time">{row.track.duration ? clock(row.track.duration) : ''}</span>
          </button>
          <IconButton icon="xmark" label={t('Remove {title}', { title: row.track.title })} size={12} onClick={() => run(core.removeFromQueue(from + placeOf(row)))} />
        </Reorder.Item>
      ))}
    </Reorder.Group>
    {from + limit < queue.tracks.length && (
      <button type="button" className="link" onClick={() => setLimit((n) => n + QUEUE_BATCH)}>{t('More')}</button>
    )}
    </>
  );
}

function SleepTimer() {
  const sleep = useStore((state) => state.player?.sleep);
  const [open, setOpen] = useState(false);
  const on = !!sleep && sleep.when !== 'off';
  const until = sleep?.when === 'time' ? new Date(sleep.at).toLocaleTimeString(place(), { hour: 'numeric', minute: '2-digit' }) : '';
  return (
    <div
      className="sleep"
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || !open) return;
        event.stopPropagation();
        setOpen(false);
        event.currentTarget.querySelector('button')?.focus();
      }}
    >
      <IconButton icon="moon_fill" label={until ? t('Sleep timer, until {time}', { time: until }) : t('Sleep timer')} size={17} on={on} aria-expanded={open} onClick={() => setOpen(!open)} />
      <AnimatePresence>
        {open && (
          <div className="sleep-choices">
            <Morph key="choices" width={150} corner={{ bottom: true }}>
            {SLEEP.map(([minutes, label]) => (
              <button
                type="button"
                key={label}
                onClick={() => {
                  run(core.setSleep(minutes));
                  setOpen(false);
                }}
              >
                {t(label)}
              </button>
            ))}
            </Morph>
          </div>
        )}
      </AnimatePresence>
      {!open && on && <span className="until">{until ? t('Until {time}', { time: until }) : t('After this song')}</span>}
    </div>
  );
}

const RISE = { type: 'spring', bounce: 0, duration: 0.4 } as const;
/** From here on there is room for one panel beside the artwork, and for both. */
const ONE = 860;
const BOTH = 1120;
/** How far a throw must reach to skip or close, in pixels */
const FAR = 150;

type Panel = 'lyrics' | 'queue';

function useWidth() {
  const [width, setWidth] = useState(window.innerWidth);
  useEffect(() => {
    const look = () => setWidth(window.innerWidth);
    window.addEventListener('resize', look);
    return () => window.removeEventListener('resize', look);
  }, []);
  return width;
}

function Side({ panel, title, tools, children }: { panel: Panel; title: string; tools?: ReactNode; children: ReactNode }) {
  return (
    <motion.div layout="position" className={`side ${panel}-side`} initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.96 }} transition={RISE}>
      <div className={`glass panel ${panel}-panel`} role="region" aria-label={title}>
        <div className="panel-top"><h2>{title}</h2>{tools}</div>
        {children}
      </div>
    </motion.div>
  );
}

function QueueTools({ queue }: { queue: Queue }) {
  const left = queue.tracks.length - (queue.index ?? -1) - 1;
  const save = async () => {
    const name = t('Queue, {date}', { date: new Date().toLocaleDateString(place(), { month: 'short', day: 'numeric' }) });
    const id = await core.createPlaylist(name);
    await core.addToPlaylist(id, queue.tracks.map((track) => track.id));
    say(t('Saved as the playlist “{name}”', { name }));
  };
  return (
    <>
      <span className="quiet">{left || ''}</span>
      <IconButton icon="music_note_list" label={t('Save the queue as a playlist')} size={15} disabled={!queue.tracks.length} onClick={() => run(save())} />
      <IconButton icon="trash" label={t('Clear Up Next')} size={14} disabled={!left} onClick={() => run(core.clearUpcoming())} />
    </>
  );
}

export function NowPlaying({ lyrics }: { lyrics: CurrentLyrics | null }) {
  const track = useStore((state) => state.player?.track);
  const version = useStore((state) => state.player?.queue);
  const width = useWidth();
  const filled = useStore((state) => state.filled);
  const full = useStore((state) => state.full);
  // The latest one comes last, and stays when there is room for only one.
  const fileOpen = useStore((state) => state.fileOpen);
  const local = track?.source === 'local';
  const [wanted, setWanted] = useState<Panel[]>(() => (!local && window.innerWidth >= ONE ? ['lyrics', 'queue'] : []));
  const panels = width >= BOTH ? wanted : wanted.slice(-1);
  const [queue, setQueue] = useState<Queue | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (local) {
      setWanted([]);
      scroller.current?.scrollTo({ top: 0, behavior: 'instant' });
    }
  }, [fileOpen, local]);
  useEffect(() => {
    let current = true;
    run(core.queue().then((next) => { if (current) setQueue(next); }));
    return () => { current = false; };
  }, [version]);

  const localId = local ? track.id : undefined;
  const [facts, setFacts] = useState<{ id: string; file: FileFacts } | null>(null);
  const file = facts?.id === localId ? facts?.file ?? null : null;
  useEffect(() => {
    if (!localId) return;
    let current = true;
    core.fileFacts(localId).then((file) => current && setFacts({ id: localId, file }), () => {});
    return () => { current = false; };
  }, [localId]);

  // Fetched now, so the next cover is there the moment its song starts.
  const following = queue?.tracks[(queue.index ?? -1) + 1]?.artwork;
  useEffect(() => {
    if (following) new Image().src = sized(following, 'large');
  }, [following]);

  // Back to where it was opened, for those who don't use a mouse.
  useEffect(() => () => void setTimeout(() => document.activeElement === document.body && document.querySelector<HTMLElement>('.player .now')?.focus()), []);

  if (!track) return null;

  // Judged by where the throw would land, not where it was let go.
  const thrown = (_: unknown, { offset, velocity }: PanInfo) => {
    const x = offset.x + project(velocity.x);
    const y = offset.y + project(velocity.y);
    if (Math.abs(x) > Math.abs(y)) {
      if (x < -FAR) run(core.next());
      if (x > FAR) run(core.previous());
    } else if (y > FAR) setNowPlaying(false);
  };
  const more = () => glideTo(scroller.current!, scroller.current!.clientHeight * 0.86);
  const show = (panel: Panel) => {
    const others = wanted.filter((other) => other !== panel);
    setWanted(panels.includes(panel) ? others.filter((other) => panels.includes(other)) : [...others, panel]);
  };

  return (
    <motion.div
      className="now-screen"
      role="dialog"
      aria-modal="true"
      aria-label={t('Now Playing')}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.25 }}
    >
      <Backdrop />
      <div className="drag" data-tauri-drag-region />
      <div className="close">
        <IconButton icon="chevron_down" label={t('Close Now Playing')} size={20} autoFocus onClick={() => setNowPlaying(false)} />
        <IconButton icon={full ? 'arrow_down_right_arrow_up_left' : 'viewfinder'} label={full ? t('Leave full screen') : t('Full screen')} size={17} onClick={() => run(toggleFull())} />
      </div>
      <div className="now-scroll" ref={scroller}>
        <div className="now-playing" data-panel={panels.at(-1)}>
          <AnimatePresence mode="popLayout" initial={false}>
            {panels.includes('lyrics') && <Side key="lyrics" panel="lyrics" title={t('Lyrics')} tools={<ScriptButton />}>{lyrics && <Lyrics key={lyrics.key} lyrics={lyrics} />}</Side>}
          </AnimatePresence>
          <div className="stage">
            {filled ? <div className="cover-large" /> : <motion.div layoutId="playing" className="cover-large" style={{ borderRadius: 20 }} transition={{ type: 'spring', bounce: 0, duration: 0.45 }}>
              <motion.div
                className="throw"
                drag
                dragDirectionLock
                dragSnapToOrigin
                dragElastic={0.55}
                dragConstraints={{ left: 0, right: 0, top: 0, bottom: 0 }}
                dragTransition={{ bounceStiffness: 320, bounceDamping: 34 }}
                whileDrag={{ scale: 0.97 }}
                role="button"
                aria-label={t('Fill the window with the artwork')}
                title={t('Fill the window')}
                onTap={() => setFilled(true)}
                onDragEnd={thrown}
              >
                <Artwork key={track.id} src={track.artwork} size="large" />
              </motion.div>
            </motion.div>}
            <motion.div layout="position" className="heading" transition={RISE}>
              <div className="names">
                <strong>{track.title}</strong>
                <button type="button" disabled={!track.artist_id} onClick={() => go({ page: 'collection', id: track.artist_id! })}>{track.artist}</button>
                {local && <FileLine track={track} file={file} />}
              </div>
              <LikeButton />
              <IconButton
                icon="ellipsis"
                label={t('More for this song')}
                aria-haspopup="menu"
                onClick={(event) => {
                  const { left, bottom } = event.currentTarget.getBoundingClientRect();
                  openMenu({ track, x: left, y: bottom + 6 });
                }}
              />
            </motion.div>
            <motion.div layout="position" className="controls" transition={RISE}>
              <Glass radius={20} className="capsule"><Progress /></Glass>
              <div className="buttons">
                <ShuffleButton />
                <Transport large />
                <RepeatButton />
              </div>
              <Glass radius={20} className="capsule"><Volume /></Glass>
              <div className="tools">
                <IconButton icon="quote_bubble_fill" label={t('Lyrics')} size={17} on={panels.includes('lyrics')} onClick={() => show('lyrics')} />
                <OutputButton />
                <SleepTimer />
                <IconButton icon="slider_horizontal_3" label={t('Equalizer')} size={17} onClick={() => go({ page: 'settings', at: 'Equalizer' })} />
                <IconButton icon="rectangle_on_rectangle" label={t('Mini Player')} size={16} onClick={() => run(core.miniPlayer(true))} />
                <IconButton icon="info_circle_fill" label={t('About this song')} size={17} onClick={more} />
                <IconButton icon="line_horizontal_3" label={t('Up Next')} size={18} on={panels.includes('queue')} onClick={() => show('queue')} />
              </div>
            </motion.div>
          </div>
          <AnimatePresence mode="popLayout" initial={false}>
            {panels.includes('queue') && <Side key="queue" panel="queue" title={t('Up Next')} tools={queue && <QueueTools queue={queue} />}>{queue ? <UpNext queue={queue} /> : <Loading as="songs" />}</Side>}
          </AnimatePresence>
          <button type="button" className="more-below" tabIndex={-1} aria-hidden="true" onClick={more}><Icon name="chevron_down" size={14} /></button>
        </div>
        <AboutSong track={track} file={file} />
      </div>
      <AnimatePresence>{filled && <Filled key="filled" track={track} />}</AnimatePresence>
    </motion.div>
  );
}
