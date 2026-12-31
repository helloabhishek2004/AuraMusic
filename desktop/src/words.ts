// The app's own languages. Every text is written in English in the code, and looked up here.
import { create } from 'zustand';

type Words = Record<string, string>;

/** The code, the language's own name, and how it is called in English. Each has a file in `languages`, but English. */
export const TONGUES = [
  ['en', 'English', 'English'],
  ['ar', 'العربية', 'Arabic'],
  ['bn', 'বাংলা', 'Bengali'],
  ['zh-Hans', '简体中文', 'Chinese, Simplified'],
  ['zh-Hant', '繁體中文', 'Chinese, Traditional'],
  ['nl', 'Nederlands', 'Dutch'],
  ['fr', 'Français', 'French'],
  ['de', 'Deutsch', 'German'],
  ['gu', 'ગુજરાતી', 'Gujarati'],
  ['he', 'עברית', 'Hebrew'],
  ['hi', 'हिन्दी', 'Hindi'],
  ['id', 'Bahasa Indonesia', 'Indonesian'],
  ['it', 'Italiano', 'Italian'],
  ['ja', '日本語', 'Japanese'],
  ['kn', 'ಕನ್ನಡ', 'Kannada'],
  ['ko', '한국어', 'Korean'],
  ['ml', 'മലയാളം', 'Malayalam'],
  ['mr', 'मराठी', 'Marathi'],
  ['fa', 'فارسی', 'Persian'],
  ['pl', 'Polski', 'Polish'],
  ['pt', 'Português', 'Portuguese'],
  ['pa', 'ਪੰਜਾਬੀ', 'Punjabi'],
  ['ru', 'Русский', 'Russian'],
  ['es', 'Español', 'Spanish'],
  ['ta', 'தமிழ்', 'Tamil'],
  ['te', 'తెలుగు', 'Telugu'],
  ['th', 'ไทย', 'Thai'],
  ['tr', 'Türkçe', 'Turkish'],
  ['uk', 'Українська', 'Ukrainian'],
  ['ur', 'اردو', 'Urdu'],
  ['vi', 'Tiếng Việt', 'Vietnamese'],
] as const;

/** Written from right to left */
const LEFTWARD = new Set(['ar', 'he', 'fa', 'ur']);
/** The order of the forms that a text about a number has in a file, split by | */
const FORMS = ['zero', 'one', 'two', 'few', 'many', 'other'];

// Only the chosen one is ever read.
const files = import.meta.glob<Words>('./languages/*.json', { import: 'default' });

let words: Words = {};
/** Which of a language's forms a number takes. Russian has three, and Arabic six. */
let formOf = (_: number) => 0;
/** Texts from the Rust core with a name inside, such as "Songs by {name}" */
let patterns: [RegExp, string][] = [];

export const useTongue = create<{ language: string }>(() => ({ language: 'en' }));

/** The closest language to the one Windows uses */
export function systemTongue() {
  for (const wanted of navigator.languages) {
    const { language, script } = new Intl.Locale(wanted).maximize();
    const known = TONGUES.find(([code]) => code === language || code === `${language}-${script}`);
    if (known) return known[0];
  }
  return 'en';
}

/** Changes the language of the whole app. An empty name follows Windows. */
export async function speak(wanted: string) {
  const language = TONGUES.some(([code]) => code === wanted) ? wanted : systemTongue();
  if (language === useTongue.getState().language) return;
  words = language === 'en' ? {} : await files[`./languages/${language}.json`]();
  patterns = Object.keys(words).filter((key) => key.includes('{')).map((key) => {
    const parts = key.split(/\{\w+\}/).map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    return [new RegExp(`^${parts.join('(.+?)')}$`), key];
  });
  Object.assign(document.documentElement, { lang: language, dir: LEFTWARD.has(language) ? 'rtl' : 'ltr' });
  const rules = new Intl.PluralRules(language);
  const forms = FORMS.filter((form) => (rules.resolvedOptions().pluralCategories as string[]).includes(form));
  formOf = (count) => forms.indexOf(rules.select(count));
  useTongue.setState({ language });
}

const fill = (text: string, values: Record<string, unknown>) => text.replace(/\{(\w+)\}/g, (whole, name) => (name in values ? String(values[name]) : whole));

/** The text in the app's language. What has not been translated stays in English. */
export function t(text: string, values?: Record<string, unknown>) {
  const found = words[text] ?? text;
  return values ? fill(found, values) : found;
}

/** The same for a number of things. `{n}` is where the number goes. */
export function many(count: number, one: string, more: string) {
  const forms = words[more]?.split('|') ?? [];
  const text = forms.length > 1 ? (forms[formOf(count)] ?? forms.at(-1)!) : t(count === 1 ? one : more);
  return fill(text, { n: number(count) });
}

/** Texts that the Rust core has already put a name into */
export function told(text: string) {
  if (words[text]) return words[text];
  for (const [shape, key] of patterns) {
    const found = shape.exec(text);
    // Two names side by side can't be told apart.
    if (!found || !/[^\s{}]/.test(key.replace(/\{\w+\}/g, ''))) continue;
    const names = [...key.matchAll(/\{(\w+)\}/g)].map(([, name]) => name);
    return fill(words[key], Object.fromEntries(names.map((name, index) => [name, words[found[index + 1]] ?? found[index + 1]])));
  }
  return text;
}

export const tongue = () => useTongue.getState().language;
/** For dates, times and numbers. The digits are those the player's clock shows. */
export const place = () => `${tongue()}-u-nu-latn`;
export const number = (value: number) => value.toLocaleString(place());
