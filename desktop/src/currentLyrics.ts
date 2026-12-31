import { useEffect, useMemo } from 'react';
import { core, type Sheet } from './core';
import { settled, useStore } from './store';

/** One request per song and set of preferences, shared across panel opens. */
export class CurrentLyrics {
  ready?: Sheet;
  private pending?: Promise<Sheet | null>;

  constructor(readonly id: string, readonly key: string) {}

  async load(preload = false): Promise<Sheet | null> {
    if (this.ready) return this.ready;
    if (this.pending) {
      const sheet = await this.pending;
      // A panel opened during a metered preload may request the missing words.
      if (sheet || preload) return sheet;
    }
    return this.pending ??= settled.then(() => core.lyrics(this.id, preload)).then((sheet) => {
      if (sheet) this.ready = sheet;
      return sheet;
    }).finally(() => { this.pending = undefined; });
  }
}

export function useCurrentLyrics() {
  const id = useStore((s) => s.player?.track?.id);
  const preferences = useStore(({ settings: s }) => s && [s.lyricsScript, s.lrclib, s.kugou, s.lyricsOvh].join(':'));
  const preload = useStore((s) => s.settings?.welcomed && s.player?.track?.source === 'local' && (s.player.playing || s.nowPlaying));
  const lyrics = useMemo(() => id && preferences ? new CurrentLyrics(id, id + ':' + preferences) : null, [id, preferences]);
  useEffect(() => {
    if (preload && lyrics) void lyrics.load(true).catch(() => {});
  }, [preload, lyrics]);
  return lyrics;
}
