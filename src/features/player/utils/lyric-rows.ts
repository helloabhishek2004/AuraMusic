import type { LyricLine, LyricWord } from './lyrics-parser';

export interface LyricRow {
  time: number;
  endTime: number;
  text: string;
  /** Only when the lyrics really carry a time for every word */
  words?: LyricWord[];
  /** A stretch of music without words */
  interlude?: boolean;
}

const INTERLUDE_MS = 5000;

/** Turns parsed lyrics into what the page shows: blank lines go, long gaps become interludes. */
export function buildLyricRows(lines: LyricLine[], synced: boolean): LyricRow[] {
  if (!synced) return lines.map(({ text }) => ({ time: 0, endTime: 0, text }));

  const rows: LyricRow[] = [];
  const firstSung = lines.find((line) => line.text);
  if (!firstSung) return rows;
  if (firstSung.time >= INTERLUDE_MS) {
    rows.push({ time: 0, endTime: firstSung.time, text: '', interlude: true });
  }
  for (const line of lines) {
    if (line.text) {
      rows.push({ time: line.time, endTime: line.endTime, text: line.text, words: line.isWordLevel ? line.words : undefined });
    } else if (line.time > firstSung.time && line.endTime - line.time >= INTERLUDE_MS) {
      rows.push({ time: line.time, endTime: line.endTime, text: '', interlude: true });
    }
  }
  return rows;
}
