export type Device = 'windows' | 'android' | 'ubuntu' | 'linux' | 'mac';

export interface Release {
  version: string;
  tag: string;
  name: string;
  url: string;
  size: string;
  /** Year, month and day */
  date: string;
  /** Checksum from GitHub, or empty */
  sha256: string;
}

export type Releases = Partial<Record<Device, Release>>;
export function pickReleases(releases: unknown[]): Releases;
