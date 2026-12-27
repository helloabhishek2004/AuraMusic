import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import ts from 'typescript';

const source = readFileSync(new URL('../src/components/ui/artwork-size.ts', import.meta.url), 'utf8');
const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } });
const { sharpArtwork } = await import(`data:text/javascript;base64,${Buffer.from(outputText).toString('base64')}`);

const cover = (size) => `https://yt3.googleusercontent.com/abc=w${size}-h${size}-l90-rj`;

test('Large covers ask for a sharp picture and small rows keep the small one', () => {
  assert.equal(sharpArtwork(cover(160), 451), cover(544));
  assert.equal(sharpArtwork(cover(160), 970), cover(1080));
  assert.equal(sharpArtwork(cover(160), 138), cover(160));
});

test('Pictures are never made smaller, and other addresses are left alone', () => {
  assert.equal(sharpArtwork(cover(1080), 138), cover(1080));
  for (const uri of [
    'file:///data/art.jpg',
    'https://i.ytimg.com/vi/abc/hqdefault.jpg',
    'https://yt3.googleusercontent.com/abc=w1080-h1200-p-l90-rj',
    'https://example.com/a=w160-h160-l90',
  ]) assert.equal(sharpArtwork(uri, 1080), uri);
});
