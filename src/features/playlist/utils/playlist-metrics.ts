/**
 * AuraMusic Playlist Metrics Utilities
 *
 * SINGLE SOURCE OF TRUTH for all playlist-derived calculations.
 * Used by: Library, Playlist Detail, Download page, Search, AddToPlaylistSheet.
 * NEVER compute these inline in UI components.
 */

import type { Playlist } from '../types/playlist';

// ─── Stats Line ───────────────────────────────────────────────────────────────

/**
 * Short stats for list cells (Library grid, AddToPlaylistSheet).
 * Example: "12 songs"
 */
export function getShortStats(playlist: Playlist): string {
  const count = playlist.trackIds.length;
  return `${count} ${count === 1 ? 'song' : 'songs'}`;
}

// ─── Gradient Generation ──────────────────────────────────────────────────────

// 8 curated gradient pairs aligned to AuraMusic palette
const GRADIENT_PRESETS: [string, string][] = [
  ['#8E7AA6', '#4C4060'],
  ['#6F8BB0', '#36475F'],
  ['#6E9A95', '#34504D'],
  ['#B07F86', '#5D3F45'],
  ['#A98BA6', '#574357'],
  ['#7F9F84', '#3F5443'],
  ['#A99876', '#574D3A'],
  ['#8088A8', '#414660'],
];

/**
 * Deterministic gradient from playlist name using FNV-1a hash.
 * Same name always produces the same gradient pair.
 */
export function generateGradientColors(name: string): [string, string] {
  let hash = 2166136261;
  for (let i = 0; i < name.length; i++) {
    hash ^= name.charCodeAt(i);
    hash = (hash * 16777619) >>> 0;
  }
  return GRADIENT_PRESETS[hash % GRADIENT_PRESETS.length];
}

