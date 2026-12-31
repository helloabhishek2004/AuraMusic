import { create } from 'zustand';

const KEY = 'recent searches';
const MOST = 8;

function load(): string[] {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '[]');
  } catch {
    return [];
  }
}

export const useSearches = create<string[]>(load);

function keep(searches: string[]) {
  useSearches.setState(searches, true);
  localStorage.setItem(KEY, JSON.stringify(searches));
}

/** Called when a search led somewhere, so half-typed words are not kept. */
export function remember(words: string) {
  const text = words.trim();
  if (text) keep([text, ...useSearches.getState().filter((w) => w.toLowerCase() !== text.toLowerCase())].slice(0, MOST));
}

export const forgetSearches = () => keep([]);
