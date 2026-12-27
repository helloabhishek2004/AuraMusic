export interface SearchEntity {
  type: 'song' | 'artist' | 'album' | 'playlist';
  id: string;
  title: string;
  artist?: string;
  art?: string;
  thumbnail?: string;
  duration?: string;
  year?: string;
  subscribers?: string;
  trackCount?: number;
  itemCount?: number;
  source?: string;
  album?: string;
  albumId?: string;
}

export interface UnifiedSearchResult {
  songs: SearchEntity[];
  artists: SearchEntity[];
  albums: SearchEntity[];
  playlists: SearchEntity[];
  query: string;
}

// Normalize string for comparison
export function normalizeString(str: string): string {
  if (!str) return '';
  return str
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/[^a-z0-9\s]/g, '');
}

