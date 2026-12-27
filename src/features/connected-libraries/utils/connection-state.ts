import type { ConnectedServiceState } from '../types/provider';

export type ConnectionAction = 'connect' | 'sign-in' | 'retry-connect' | 'retry-sync' | 'manage';

export interface ConnectionView {
  text: string;
  tone: 'quiet' | 'good' | 'problem';
  busy: boolean;
  /** The account is linked, so its playlists and likes can be shown */
  linked: boolean;
  action: ConnectionAction | null;
}

export function updatedAgo(at: number | undefined, now = Date.now()): string {
  if (!at) return 'Not updated yet';
  const minutes = Math.floor((now - at) / 60000);
  if (minutes < 1) return 'Updated just now';
  if (minutes < 60) return `Updated ${minutes} min ago`;
  if (minutes < 1440) return `Updated ${Math.floor(minutes / 60)} hr ago`;
  return `Updated ${new Date(at).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}`;
}

/** What is really going on with a connected app, in one place for every page that shows it. */
export function describeConnection(
  service: ConnectedServiceState | undefined,
  { offline = false, now = Date.now() }: { offline?: boolean; now?: number } = {}
): ConnectionView {
  const view = (text: string, rest: Partial<ConnectionView>): ConnectionView =>
    ({ text, tone: 'quiet', busy: false, linked: false, action: null, ...rest });
  const saved = service?.lastSyncedAt;

  switch (service?.status) {
    case 'connecting':
      return view('Waiting for you to sign in', { busy: true });
    case 'syncing':
      return view(saved ? 'Checking for changes' : 'Getting your library', { busy: true, linked: true });
    case 'auth_expired':
      return view('Signed out. Sign in again to bring your library back.', { tone: 'problem', action: 'sign-in' });
    case 'connected':
      if (offline) return view(`You're offline. ${updatedAgo(saved, now)}.`, { linked: true, action: 'manage' });
      if (service.error) return view(service.error, { tone: 'problem', linked: true, action: 'retry-sync' });
      return view([service.accountName, updatedAgo(saved, now)].filter(Boolean).join(' · '), {
        tone: 'good', linked: true, action: 'manage',
      });
    default:
      if (offline) return view('Connect to the internet to sign in', {});
      if (service?.error) return view(service.error, { tone: 'problem', action: 'retry-connect' });
      return view('Not connected', { action: 'connect' });
  }
}

/** A sign-in or update that was cut short by closing the app is not still running. */
export function settleInterrupted<T extends { status: ConnectedServiceState['status']; lastSyncedAt?: number }>(service: T): T {
  if (service.status === 'syncing') return { ...service, status: 'connected' };
  if (service.status === 'connecting') return { ...service, status: service.lastSyncedAt ? 'connected' : 'not_connected' };
  return service;
}
