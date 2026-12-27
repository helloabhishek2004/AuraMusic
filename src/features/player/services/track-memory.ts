interface Named {
  id: string;
  title?: string;
}

/** Remembers the most recently seen songs, oldest dropped first. */
export class TrackMemory<T extends Named> {
  private readonly tracks = new Map<string, T>();
  private readonly limit: number;

  constructor(limit: number) {
    this.limit = limit;
  }

  remember(tracks: readonly T[]) {
    for (const track of tracks) {
      if (!track?.id || !track.title) continue;
      this.tracks.delete(track.id);
      this.tracks.set(track.id, track);
    }
    for (const id of this.tracks.keys()) {
      if (this.tracks.size <= this.limit) break;
      this.tracks.delete(id);
    }
  }

  find(id: string): T | undefined {
    return this.tracks.get(id);
  }
}
