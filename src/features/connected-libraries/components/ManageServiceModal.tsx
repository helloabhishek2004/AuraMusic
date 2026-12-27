import React, { useState } from 'react';
import { StyleSheet, View, Linking } from 'react-native';
import { ConnectedProviderId } from '../types/provider';
import { useConnectedLibrariesStore } from '../store/connected-libraries.store';
import { PROVIDER_METAS } from '../providers/base';
import { Alert, LiquidSheet, SheetAction, SheetGroup, useLastValue } from '@/src/components/ui/glass';
import { ServiceIcon } from './ServiceIcons';

const timeAgo = (at?: number | string | null) => {
  const minutes = at ? Math.floor((Date.now() - new Date(at).getTime()) / 60000) : NaN;
  if (Number.isNaN(minutes)) return 'Not updated yet';
  if (minutes < 1) return 'Updated just now';
  if (minutes < 60) return `Updated ${minutes} min ago`;
  if (minutes < 1440) return `Updated ${Math.floor(minutes / 60)} hr ago`;
  return `Updated ${new Date(at!).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}`;
};

interface ManageServiceModalProps {
  providerId: ConnectedProviderId | null;
  visible: boolean;
  onClose: () => void;
}

export function ManageServiceModal({ providerId: current, visible, onClose }: ManageServiceModalProps) {
  const { services, syncService, reconnectService, disconnectService } =
    useConnectedLibrariesStore();
  const providerId = useLastValue(current);
  const [isSyncing, setIsSyncing] = useState(false);
  const [isReconnecting, setIsReconnecting] = useState(false);

  if (!providerId) return null;

  const meta = PROVIDER_METAS[providerId];
  const serviceState = services[providerId];

  const playlistCount = serviceState?.playlists?.length || 0;

  const handleSyncNow = async () => {
    setIsSyncing(true);
    await syncService(providerId);
    setIsSyncing(false);
    onClose();
  };

  const handleReconnect = async () => {
    setIsReconnecting(true);
    const result = await reconnectService(providerId);
    setIsReconnecting(false);

    if (result.success) {
      onClose();
    } else {
      Alert.alert(
        "Couldn't Reconnect",
        result.error || 'Check your connection and try again.',
        [{ text: 'OK' }]
      );
    }
  };

  const handleOpenGoogleSecurity = () => {
    Linking.openURL('https://myaccount.google.com/permissions').catch((err) => {
      console.warn('[ManageServiceModal] Could not open Google permissions URL:', err);
    });
  };

  const handleConfirmDisconnect = () => {
    Alert.alert(
      `Disconnect ${meta.name}?`,
      providerId === 'ytmusic'
        ? `AuraMusic will lose access to your Google account, and its ${meta.name} playlists will leave this phone. Your own playlists and downloads stay.`
        : `Its ${meta.name} playlists will leave this phone. Your own playlists and downloads stay.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Disconnect',
          style: 'destructive',
          onPress: async () => {
            const result = await disconnectService(providerId);
            onClose();

            if (providerId === 'ytmusic' && !result.remotelyRevoked) {
              // Remote revocation could not be confirmed (device offline or network error).
              // Local session and data were wiped, but Google server could not confirm revocation.
              Alert.alert(
                'Disconnected on This Phone',
                "Your YouTube playlists and account details are gone from this phone, but Google could not be reached to end AuraMusic's access. You can end it yourself in your Google settings.",
                [
                  { text: 'OK' },
                  {
                    text: 'Open Google Settings',
                    onPress: handleOpenGoogleSecurity,
                  },
                ]
              );
            }
          },
        },
      ]
    );
  };

  return (
    <LiquidSheet
      visible={visible}
      onClose={onClose}
      title={meta.name}
      subtitle={`${playlistCount} ${playlistCount === 1 ? 'playlist' : 'playlists'} · ${timeAgo(serviceState?.lastSyncedAt)}`}
      leading={
        <View style={styles.icon}>
          <ServiceIcon providerId={providerId} size={34} />
        </View>
      }
    >
      <SheetGroup>
        <SheetAction
          icon="sync"
          label="Update Now"
          detail="Get new playlists and songs"
          busy={isSyncing}
          onPress={handleSyncNow}
        />
        <SheetAction
          icon="refresh"
          label="Reconnect"
          detail="Sign in again without losing anything"
          busy={isReconnecting}
          onPress={handleReconnect}
        />
        {/* Required by the YouTube API Services policy */}
        {providerId === 'ytmusic' && (
          <SheetAction
            icon="shield-checkmark-outline"
            label="Google Account Permissions"
            detail="See or end access in your Google settings"
            onPress={handleOpenGoogleSecurity}
          />
        )}
      </SheetGroup>
      <SheetGroup>
        <SheetAction
          icon="unlink-outline"
          label="Disconnect"
          detail="Its playlists will leave AuraMusic"
          destructive
          onPress={handleConfirmDisconnect}
        />
      </SheetGroup>
    </LiquidSheet>
  );
}

const styles = StyleSheet.create({
  icon: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
});
