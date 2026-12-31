import { useCallback, useState } from 'react';
import { Artwork } from '../Artwork';
import { core } from '../core';
import { Loading } from '../Loading';
import { Section, Trouble } from '../Shelves';
import { SongList } from '../Songs';
import { go, searchFor } from '../store';
import { useLoaded } from './Library';
import { t, many, number, place } from '../words';

const plays = (count: number) => many(count, '{n} play', '{n} plays');

function time(seconds: number) {
  const minutes = Math.round(seconds / 60);
  return minutes < 60 ? t('{m} min', { m: minutes }) : t('{h} h {m} min', { h: number(Math.floor(minutes / 60)), m: minutes % 60 });
}

const hourName = (hour: number) => new Date(2026, 0, 1, hour).toLocaleTimeString(place(), { hour: 'numeric' });

/** Songs played in each hour of the day */
function Hours({ hours }: { hours: number[] }) {
  const [shown, setShown] = useState<number | null>(null);
  const most = Math.max(...hours, 1);
  const best = hours.indexOf(Math.max(...hours));
  const at = shown ?? best;
    return (
    <section aria-label={t('When you listen')}>
      <h2>{t('When You Listen')}</h2>
      <p className="detail">{shown === null ? t('Most around {hour}', { hour: hourName(at) }) : hourName(at)}, {plays(hours[at])}</p>
      <div className="hours" aria-hidden="true" onPointerLeave={() => setShown(null)}>
        {hours.map((count, hour) => (
          <span key={hour} data-on={hour === at || undefined} onPointerEnter={() => setShown(hour)}>
            <i style={{ height: count ? `max(4px, ${(count / most) * 100}%)` : 0 }} />
            <small>{hour % 6 === 0 ? hourName(hour) : ''}</small>
          </span>
        ))}
      </div>
      <table className="sr-only">
        <caption>{t('Songs played in each hour of the day')}</caption>
        <tbody>{hours.map((count, hour) => <tr key={hour}><th scope="row">{hourName(hour)}</th><td>{count}</td></tr>)}</tbody>
      </table>
    </section>
  );
}

export function Listening() {
  const { value, error, again } = useLoaded(useCallback(() => core.insights(), []), true);
  if (error) return <Trouble error={error} again={again} />;
  if (!value) return <Loading as="figures" />;
  return (
    <>
      <h1>{t('Your Listening')}</h1>
      <p className="detail">{t('Worked out on this PC, and kept here.')}</p>
      {!value.plays ? <div className="empty"><p>{t('Play some music, and your figures appear here.')}</p></div> : (
        <>
          <dl className="figures">
            <div><dt>{t('Last 7 days')}</dt><dd>{time(value.week)}</dd></div>
            <div><dt>{t('Since you started')}</dt><dd>{time(value.ever)}</dd></div>
            <div><dt>{t('Songs played')}</dt><dd>{number(value.plays)}</dd></div>
            <div><dt>{t('Days in a row')}</dt><dd>{value.streak}</dd></div>
          </dl>
          {value.artists.length > 0 && (
            <Section title={t('Top Artists')}>
              {value.artists.map((artist) => (
                <div className="card" key={artist.name}>
                  <button type="button" className="open" onClick={() => (artist.id ? go({ page: 'collection', id: artist.id }) : searchFor(artist.name))}>
                    <Artwork src={artist.artwork} size="card" round />
                    <strong>{artist.name}</strong>
                    <span>{plays(artist.plays)}</span>
                  </button>
                </div>
              ))}
            </Section>
          )}
          <Hours hours={value.hours} />
          <h2>{t('Top Songs')}</h2>
          <SongList label={t('Top Songs')} tracks={value.songs} />
        </>
      )}
    </>
  );
}
