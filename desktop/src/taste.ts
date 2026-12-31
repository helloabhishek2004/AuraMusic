import { core, type Collection } from './core';

/** The same languages and genres as the Android app, with what to search for. */
export const LANGUAGES = [
  { id: 'english', name: 'English', native: 'English', search: 'Global Top Hits' },
  { id: 'hindi', name: 'Hindi', native: 'हिन्दी', search: 'Top Hindi Songs' },
  { id: 'malayalam', name: 'Malayalam', native: 'മലയാളം', search: 'Top Malayalam Songs' },
  { id: 'tamil', name: 'Tamil', native: 'தமிழ்', search: 'Top Tamil Hits' },
  { id: 'telugu', name: 'Telugu', native: 'తెలుగు', search: 'Top Telugu Songs' },
  { id: 'punjabi', name: 'Punjabi', native: 'ਪੰਜਾਬੀ', search: 'Top Punjabi Hits' },
  { id: 'kannada', name: 'Kannada', native: 'ಕನ್ನಡ', search: 'Top Kannada Songs' },
  { id: 'bengali', name: 'Bengali', native: 'বাংলা', search: 'Top Bengali Songs' },
  { id: 'marathi', name: 'Marathi', native: 'मराठी', search: 'Top Marathi Hits' },
  { id: 'gujarati', name: 'Gujarati', native: 'ગુજરાતી', search: 'Top Gujarati Songs' },
  { id: 'bhojpuri', name: 'Bhojpuri', native: 'भोजपुरी', search: 'Top Bhojpuri Hits' },
  { id: 'urdu', name: 'Urdu', native: 'اردو', search: 'Top Urdu Songs' },
  { id: 'arabic', name: 'Arabic', native: 'العربية', search: 'Top Arabic Hits' },
  { id: 'korean', name: 'K-Pop', native: '한국어', search: 'Top K-Pop Hits' },
  { id: 'japanese', name: 'Japanese', native: '日本語', search: 'J-Pop Hits' },
  { id: 'spanish', name: 'Spanish', native: 'Español', search: 'Top Latin Hits' },
  { id: 'french', name: 'French', native: 'Français', search: 'French Pop Hits' },
  { id: 'german', name: 'German', native: 'Deutsch', search: 'German Pop Hits' },
  { id: 'portuguese', name: 'Portuguese', native: 'Português', search: 'Top Portuguese Hits' },
  { id: 'turkish', name: 'Turkish', native: 'Türkçe', search: 'Top Turkish Hits' },
  { id: 'italian', name: 'Italian', native: 'Italiano', search: 'Italian Pop Hits' },
  { id: 'russian', name: 'Russian', native: 'Русский', search: 'Top Russian Hits' },
  { id: 'chinese', name: 'Mandarin', native: '中文', search: 'Top C-Pop Hits' },
];

export const GENRES = [
  { id: 'pop', name: 'Pop Hits', search: 'Top Pop Hits' },
  { id: 'hiphop', name: 'Hip-Hop & Rap', search: 'Top Hip Hop Rap Hits' },
  { id: 'indie', name: 'Indie & Alt', search: 'Indie Rock Alternative Hits' },
  { id: 'synthwave', name: 'Synthwave', search: 'Synthwave Retrowave Chill Electro' },
  { id: 'lofi', name: 'Lo-Fi Chill', search: 'Lofi Hip Hop Chill Beats to Relax Study' },
  { id: 'edm', name: 'EDM & Dance', search: 'Dance EDM Electronic Festival Hits' },
  { id: 'acoustic', name: 'Acoustic', search: 'Acoustic Pop Chill Coffeehouse' },
  { id: 'classical', name: 'Classical & Instrumental', search: 'Classical Piano Orchestral Instrumental' },
  { id: 'rnb', name: 'R&B & Soul', search: 'RnB Soul Chill Hits' },
  { id: 'rock', name: 'Rock & Metal', search: 'Rock Metal Classics Hits' },
  { id: 'bollywood', name: 'Bollywood & Film', search: 'Bollywood Chartbusters' },
  { id: 'devotional', name: 'Devotional & Ambient', search: 'Peaceful Devotional Ambient Music' },
];

export type Taste = { languages: string[]; genres: string[] };

export type Pick = { title: string; search: string };

/** What to search for, taking turns so neither languages nor genres fill it alone. */
export function picksFor({ languages, genres }: Taste): Pick[] {
  const find = (ids: string[], list: { id: string; name: string; search: string }[], ending = '') =>
    ids.flatMap((id) => list.find((item) => item.id === id) ?? []).map(({ name, search }) => ({ title: name + ending, search }));
  const [a, b] = [find(languages, LANGUAGES, ' Hits'), find(genres, GENRES)];
  const turns = Array.from({ length: Math.max(a.length, b.length) }, (_, index) => [a[index], b[index]]);
  return turns.flat().filter((pick): pick is Pick => !!pick);
}

// Labels and channels that are credited as if they were artists.
const NOT_ARTISTS = /\b(various artists|t-series|records|music (company|south|india)|zee music|sony music|saregama|entertainment|films?|studios?|official|channel|lyrics|jukebox)\b/i;
const MOST_ARTISTS = 18;

/** Artists behind popular songs of this taste, shown with one of their covers. */
export async function suggestArtists(taste: Taste): Promise<Collection[]> {
  const searches = picksFor(taste).slice(0, 4).map((pick) => pick.search);
  const answers = await Promise.allSettled((searches.length ? searches : ['Global Top Hits']).map(core.searchSongs));
  if (answers.every((answer) => answer.status === 'rejected')) throw answers[0].reason;
  const lists = answers.map((answer) => (answer.status === 'fulfilled' ? answer.value : []));
  const picked = new Map<string, Collection>();
  // They take turns, so one language cannot fill the page.
  for (let index = 0; picked.size < MOST_ARTISTS && lists.some((list) => index < list.length); index++) {
    for (const list of lists) {
      const song = list[index];
      const name = song?.artist.split(/, | & /)[0];
      if (!song?.artist_id || NOT_ARTISTS.test(name) || picked.has(song.artist_id)) continue;
      picked.set(song.artist_id, { id: song.artist_id, title: name, detail: 'Artist', artwork: song.artwork });
    }
  }
  return [...picked.values()];
}

/** The artist's own photo, and artists their listeners also like. */
export async function meet(artist: Collection) {
  const { artwork, shelves } = await core.openCollection(artist.id);
  return {
    photo: artwork,
    // Artist pages have ids that begin with UC.
    related: shelves.flatMap((shelf) => shelf.collections).filter((item) => item.id.startsWith('UC')),
  };
}
