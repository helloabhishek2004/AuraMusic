import { PermissionsAndroid, Platform, type Permission } from 'react-native';

/**
 * Asks with Android's own dialogs, one after another: notifications for playback and downloads,
 * then the music on this phone. The app works without either, so a "no" never holds anyone up.
 */
export async function askForStartupPermissions(): Promise<void> {
  if (Platform.OS !== 'android') return;
  const { POST_NOTIFICATIONS, READ_MEDIA_AUDIO, READ_EXTERNAL_STORAGE } = PermissionsAndroid.PERMISSIONS;
  const wanted: Permission[] = Number(Platform.Version) >= 33
    ? [POST_NOTIFICATIONS, READ_MEDIA_AUDIO]
    : [READ_EXTERNAL_STORAGE];
  try {
    await PermissionsAndroid.requestMultiple(wanted);
  } catch (error) {
    console.warn('[Permissions] Could not ask:', error);
  }
}
