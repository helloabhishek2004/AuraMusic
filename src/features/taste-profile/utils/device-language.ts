/** Locale codes for the languages offered in the taste profile. */
const LANGUAGES: Record<string, string> = {
  en: 'english', hi: 'hindi', ml: 'malayalam', ta: 'tamil', te: 'telugu', pa: 'punjabi', kn: 'kannada', bn: 'bengali',
  mr: 'marathi', gu: 'gujarati', bho: 'bhojpuri', ur: 'urdu', ar: 'arabic', ko: 'korean', ja: 'japanese', es: 'spanish',
  fr: 'french', de: 'german', pt: 'portuguese', tr: 'turkish', it: 'italian', ru: 'russian', zh: 'chinese',
};

/** The phone's own language, where songs in it can be suggested. */
export function deviceLanguage(locale?: string): string {
  try {
    const tag = locale ?? Intl.DateTimeFormat().resolvedOptions().locale;
    return LANGUAGES[tag.split(/[-_]/)[0].toLowerCase()] ?? 'english';
  } catch {
    return 'english';
  }
}
