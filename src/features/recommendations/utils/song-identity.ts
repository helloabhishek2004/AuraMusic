const VERSION_WORDS =
  /\b(official|video|audio|lyrics?|lyrical|visuali[sz]er|live|remaster(ed)?|acoustic|unplugged|cover|karaoke|instrumental|slowed|reverb|sped up|remix|reprise|full song|hd|4k|version|edit|from)\b/i;

const plain = (value: string) => value.toLowerCase().replace(/[^\p{L}\p{N}\p{M}]+/gu, ' ').trim();

export function primaryArtist(artist?: string | null): string {
  return plain((artist || '').replace(/\s-\sTopic$/i, '').split(/,|&|\/|\s(?:feat|ft|vs|x)\.?\s/i)[0]);
}

/**
 * Names a song the way a listener would, so the official video, the lyric
 * video and the live take of one song all share a key.
 */
export function songKey(track: { title?: string | null; artist?: string | null; artistName?: string | null }): string {
  const names = track.artist || track.artistName || '';
  const known = `${track.title || ''}\n${names}`;
  let key = keys.get(known);
  if (key === undefined) {
    if (keys.size >= 4000) keys.clear();
    key = makeSongKey(track.title || '', names);
    keys.set(known, key);
  }
  return key;
}

const keys = new Map<string, string>();

function makeSongKey(fullTitle: string, names: string): string {
  const artist = primaryArtist(names);
  let title = fullTitle
    .replace(/[([{](?![^)\]}]*\b(?:part|pt|vol)\b)[^)\]}]*[)\]}]/gi, ' ')
    .replace(/\s(?:feat|ft)\.?\s.*$/i, ' ')
    .split('|')[0];
  const parts = title.split(/\s[-–—]\s/);
  if (parts.length > 1) {
    const kept = parts.filter((part, index) =>
      plain(part) !== artist && !(index > 0 && VERSION_WORDS.test(part)));
    title = kept.join(' ') || parts[0];
  }
  const name = plain(title) || plain(fullTitle);
  return name ? `${name}|${artist}` : '';
}

/** One cover at two sizes is still one cover. */
export function coverKey(url?: string | null): string {
  if (!url) return '';
  const video = url.match(/\/vi(?:_webp)?\/([^/]+)/);
  if (video) return video[1];
  return url.replace(/=[wsh]\d[^/]*$/, '');
}
