import type { UpdateStatus } from './core';
import { t } from './words';

/** The state of updates in a few words */
export function updateText(update: UpdateStatus | null): string {
  switch (update?.stage) {
    case 'checking': return t('Checking for updates…');
    case 'available': return t('Version {version} is available', { version: update.version });
    case 'downloading': return t('Downloading version {version}, {part}%', { version: update.version, part: Math.round(update.progress * 100) });
    case 'ready': return t('Version {version} is ready to install', { version: update.version });
    default: return update?.checked ? t('Up to date') : t('See what is new');
  }
}
