import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import ts from 'typescript';

const source = readFileSync(new URL('../src/features/player/utils/lyric-rows.ts', import.meta.url), 'utf8');
const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } });
const { buildLyricRows } = await import(`data:text/javascript;base64,${Buffer.from(outputText).toString('base64')}`);

const line = (time, endTime, text, extra = {}) => ({ time, endTime, text, words: [], isWordLevel: false, ...extra });

test('Long gaps in lyrics become interludes, and short blank lines disappear', () => {
  const rows = buildLyricRows([
    line(8000, 10000, 'First'),
    line(10000, 11000, ''),
    line(11000, 13000, 'Second'),
    line(13000, 25000, ''),
    line(25000, 27000, 'Third'),
  ], true);
  assert.deepEqual(rows.map((row) => (row.interlude ? `gap ${row.time}-${row.endTime}` : row.text)), [
    'gap 0-8000', 'First', 'Second', 'gap 13000-25000', 'Third',
  ]);
});

test('Words light up one by one only when the lyrics carry real word times', () => {
  const words = [{ word: 'Hi', time: 0, endTime: 400 }];
  const [real, guessed] = buildLyricRows([
    line(0, 1000, 'Hi', { words, isWordLevel: true }),
    line(1000, 2000, 'Hi', { words }),
  ], true);
  assert.equal(real.words, words);
  assert.equal(guessed.words, undefined);
});

test('Lyrics without times or without any words are safe', () => {
  assert.deepEqual(buildLyricRows([line(0, 0, 'One'), line(0, 0, '')], false).map((row) => row.text), ['One', '']);
  assert.deepEqual(buildLyricRows([line(0, 9000, '')], true), []);
});
