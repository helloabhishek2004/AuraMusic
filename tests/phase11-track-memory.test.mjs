import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import ts from 'typescript';

const source = readFileSync(new URL('../src/features/player/services/track-memory.ts', import.meta.url), 'utf8');
const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } });
const { TrackMemory } = await import(`data:text/javascript;base64,${Buffer.from(outputText).toString('base64')}`);

const song = (id, title = `Song ${id}`) => ({ id, title });

test('A song keeps its name after the queue it came from is replaced', () => {
  const memory = new TrackMemory(10);
  memory.remember([song('a'), song('b')]);
  memory.remember([song('c')]);
  assert.equal(memory.find('a').title, 'Song a');
  assert.equal(memory.find('zzz'), undefined);
});

test('The oldest songs are dropped first, and nameless ones are never kept', () => {
  const memory = new TrackMemory(2);
  memory.remember([song('a'), song('b')]);
  memory.remember([song('a'), song('c'), song('d', '')]);
  assert.equal(memory.find('b'), undefined);
  assert.ok(memory.find('c'));
  assert.equal(memory.find('d'), undefined);
});
