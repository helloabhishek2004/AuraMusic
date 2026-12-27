import React, { useState } from 'react';
import { StyleSheet, View, Linking } from 'react-native';
import { ConnectedProviderId } from '../types/provider';
import { useConnectedLibrariesStore } from '../store/connected-libraries.store';
import { PROVIDER_METAS } from '../providers/base';
import { Alert, LiquidSheet, SheetAction, SheetGroup, useLastValue } from '@/src/components/ui/glass';
import { describeConnection, updatedAgo } from '../utils/connection-state';
import { useNetworkStore } from '@/src/features/network/store/network.store';
import { ServiceIcon } from './ServiceIcons';

interface ManageServiceModalProps {
  providerId: ConnectedProviderId | null;
  visible: boolean;
  onClose: () => void;
}

export function ManageServiceModal({ providerId: current, visible, onClose }: ManageServiceModalProps) {
  const { services, syncService, reconnectService, disconnectService } =
    useConnectedLibrariesStore();
  const offline = useNetworkStore((state) => state.isOffline);
  const providerId = useLastValue(current);
  const [isSyncing, setIsSyncing] = useState(false);
  const [isReconnecting, setIsReconnecting] = useState(false);

  if (!providerId) return null;

  const meta = PROVIDER_METAS[providerId];
  const serviceState = services[providerId];

  const view = describeConnection(serviceState, { offline });
  const playlistCount = serviceState?.playlists?.length || 0;
  const summary = view.linked && !view.busy && view.tone !== 'problem' ? `${playlistCount} ${playlistCount === 1 ? 'playlist' : 'playlists'} · ${updatedAgo(serviceState?.lastSyncedAt)}` : view.text;

  const handleSyncNow = async () => {
    setIsSyncing(true);
    await syncService(providerId);
    setIsSyncing(false);
    // When it did not work, the sheet stays open and says why
    const after = useConnectedLibrariesStore.getState().services[providerId];
    if (after?.status === 'connected' && !after.error) onClose();
  };

  const handleReconnect = async () => {
    setIsReconnecting(true);
    const result = await reconnectService(providerId);
    setIsReconnecting(false);

    if (result.success) {
      onClose();
    } else if (!result.cancelled) {
      Alert.alert(
        "Couldn't Sign In",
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
      subtitle={summary}
      leading={
        <View style={styles.icon}>
          <ServiceIcon providerId={providerId} size={34} />
        </View>
      }
    >
      <SheetGroup>
        {view.linked && <SheetAction
          icon="sync"
          label="Update Now"
          detail="Get new playlists and songs"
          busy={isSyncing || view.busy}
          onPress={handleSyncNow}
        />}
        <SheetAction
          icon="refresh"
          label={view.linked ? 'Reconnect' : 'Sign In Again'}
          detail={view.linked ? 'Fixes an account that has stopped updating' : 'Brings your playlists and likes back'}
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
