// Checks that every text of the interface is there in every language, with its {places} intact.
import { readdirSync, readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const list = (path) => readdirSync(new URL(path, import.meta.url));
const code = ['../src/', '../src/pages/'].flatMap((folder) => list(folder).filter((file) => /\.tsx?$/.test(file) && file !== 'words.ts').map((file) => read(folder + file)));

const used = new Set();
const text = String.raw`'((?:[^'\\]|\\.)*)'`;
const forms = [
  new RegExp(String.raw`\bt\(${text}`, 'g'),
  new RegExp(String.raw`\bt\([^'()]+ \? ${text} : ${text}`, 'g'),
  new RegExp(String.raw`\bmany\([^']+?, ${text}, ${text}`, 'g'),
  // Rows of Settings translate what they are given.
  /<(?:Group|Switch|Row|Choice|Fact|Confirm)\b[^>]*?\b(?:title|label)="([^"]+)"/g,
  /<(?:Group|Switch|Row|Choice|Fact|Confirm)\b[^>]*?\b(?:detail|note|question)="([^"]+)"/g,
];
const NAMES = new Set(['AuraMusic', 'Windows', 'LRCLIB', 'KuGou', 'Lyrics.ovh']);
for (const source of code) for (const form of forms) for (const found of source.matchAll(form)) for (const word of found.slice(1)) if (word && !NAMES.has(word) && !/^(Ctrl|Esc)/.test(word)) used.add(word.replace(/\\'/g, "'"));

const places = (words) => [...words.matchAll(/\{\w+\}/g)].map(String).sort().join();
let wrong = 0;
const say = (...words) => {
  wrong++;
  console.error(...words);
};
const languages = list('../src/languages/').map((file) => [file, JSON.parse(read(`../src/languages/${file}`))]);
const all = new Set(languages.flatMap(([, words]) => Object.keys(words)));
for (const [file, words] of languages) {
  for (const key of new Set([...used, ...all])) if (!words[key]) say(`${file} has no text for: ${key}`);
  const { pluralCategories } = new Intl.PluralRules(file.slice(0, -5)).resolvedOptions();
  for (const [key, value] of Object.entries(words)) {
    // Forms of a number, split by |
    const forms = value.split('|');
    if (forms.length > 1 && forms.length !== pluralCategories.length) say(`${file} needs ${pluralCategories.length} forms in: ${key}`);
    if (forms.some((form) => places(key) !== places(form))) say(`${file} lost a place in: ${key}`);
  }
}
if (wrong) process.exit(1);
console.log(`${languages.length} languages, ${all.size} texts each`);
