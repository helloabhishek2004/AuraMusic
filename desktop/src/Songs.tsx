import { useVirtualizer } from '@tanstack/react-virtual';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Artwork } from './Artwork';
import { IconButton } from './Controls';
import type { Track } from './core';
import { Icon } from './Icon';
import { choose, download, openMenu, run, toggleLike, useStore, type Menu } from './store';
import { clock } from './time';
import { t } from './words';

const ROW = 56;

type RowProps = { track: Track; onPlay: () => void; playlist?: Menu['playlist']; compact?: boolean };

export function SongRow({ track, onPlay, playlist, compact }: RowProps) {
  const current = useStore((state) => state.player?.track?.id === track.id);
  const playing = useStore((state) => current && state.player!.playing);
  const liked = useStore((state) => state.liked.has(track.id));
  const downloaded = useStore((state) => track.source === 'free' && state.downloaded.has(track.id));
  const menuAt = (x: number, y: number) => openMenu({ track, x, y, playlist });
  return (
    <div
      className={compact ? 'song compact' : 'song'}
      aria-current={current || undefined}
      onContextMenu={(event) => {
        event.preventDefault();
        // From the keyboard there is no pointer to open it at.
        const box = event.currentTarget.getBoundingClientRect();
        if (event.button === 2) menuAt(event.clientX, event.clientY);
        else menuAt(box.left + 64, box.bottom);
      }}
    >
      <button
        type="button"
        className="row"
        onClick={onPlay}
      >
        <span className="sr-only">{playing ? t('Pause') : t('Play')}</span>
        <span className="cover">
          <Artwork src={track.artwork} />
          <span className={playing ? 'over playing' : 'over'}>
            {playing && <span className="bars"><i /><i /><i /></span>}
            <Icon name={playing ? 'pause_fill' : 'play_fill'} size={18} />
          </span>
        </span>
        <span className="names">
          <strong>{track.title}</strong>
          <span>{track.artist}</span>
        </span>
        {!compact && <span className="album">{track.album}</span>}
      </button>
      {track.source === 'free' && (
        <IconButton
          icon={downloaded ? 'checkmark_circle_fill' : 'arrow_down_circle'}
          label={downloaded ? t('{title} is downloaded', { title: track.title }) : t('Download {title}', { title: track.title })}
          size={17}
          on={downloaded}
          onClick={() => run(download([track]))}
        />
      )}
      {!compact && (
        <IconButton
          className="like"
          icon={liked ? 'heart_fill' : 'heart'}
          label={liked ? t('Remove {title} from Liked Songs', { title: track.title }) : t('Add {title} to Liked Songs', { title: track.title })}
          size={15}
          on={liked}
          onClick={() => toggleLike(track)}
        />
      )}
      {!compact && <span className="time">{track.duration ? clock(track.duration) : ''}</span>}
      <IconButton
        icon="ellipsis"
        label={t('More for {title}', { title: track.title })}
        aria-haspopup="menu"
        size={16}
        onClick={(event) => {
          const box = event.currentTarget.getBoundingClientRect();
          menuAt(box.right, box.bottom + 4);
        }}
      />
    </div>
  );
}

type ListProps = { tracks: Track[]; label: string; playlist?: Menu['playlist']; onPlay?: (index: number) => void };

/** A long list of songs that scrolls with the page, drawing only the rows on show. */
export function SongList({ tracks, label, playlist, onPlay }: ListProps) {
  const list = useRef<HTMLDivElement>(null);
  const [top, setTop] = useState(0);
  const rows = useVirtualizer({
    count: tracks.length,
    getScrollElement: () => document.getElementById('page'),
    estimateSize: () => ROW,
    overscan: 10,
    scrollMargin: top,
  });
  // What is above the list can change height, such as when its picture arrives.
  useLayoutEffect(() => {
    if (list.current && list.current.offsetTop !== top) setTop(list.current.offsetTop);
  });

  // One song more or less: the others move over.
  const before = useRef(tracks);
  const moving = Math.abs(tracks.length - before.current.length) === 1;
  useEffect(() => {
    const timer = setTimeout(() => (before.current = tracks), moving ? 400 : 0);
    return () => clearTimeout(timer);
  }, [tracks, moving]);

  if (!tracks.length) return null;
  return (
    <div className="songs" data-moving={moving || undefined} ref={list} role="list" aria-label={label} data-rows style={{ height: rows.getTotalSize() }}>
      {rows.getVirtualItems().map(({ index, start }) => (
        <div
          key={tracks[index].id}
          className="place"
          role="listitem"
          aria-posinset={index + 1}
          aria-setsize={tracks.length}
          style={{ height: ROW, transform: `translateY(${start - top}px)` }}
        >
          <SongRow track={tracks[index]} playlist={playlist} onPlay={() => (onPlay ? onPlay(index) : choose(tracks, index))} />
        </div>
      ))}
    </div>
  );
}
