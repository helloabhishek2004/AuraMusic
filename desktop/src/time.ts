import { place } from './words';

export function clock(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds || 0));
  const [hours, minutes] = [Math.floor(total / 3600), Math.floor((total % 3600) / 60)];
  const rest = String(total % 60).padStart(2, '0');
  return hours ? `${hours}:${String(minutes).padStart(2, '0')}:${rest}` : `${minutes}:${rest}`;
}

export function size(bytes: number) {
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const step = bytes ? Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024))) : 0;
  return `${(bytes / 1024 ** step).toFixed(step > 1 ? 1 : 0)} ${units[step]}`;
}

/** Milliseconds since 1970, as a date and time */
export const when = (at: number) => new Date(at).toLocaleString(place(), { dateStyle: 'medium', timeStyle: 'short' });

/** "1982-11-30" as a date. Only the year or month may be known. */
export function day(date: string) {
  const [year, month, number] = date.split('-').map(Number);
  if (!month) return String(year);
  return new Date(year, month - 1, number || 1).toLocaleDateString(place(), { year: 'numeric', month: 'long', day: number ? 'numeric' : undefined });
}
