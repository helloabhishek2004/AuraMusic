import React, { useState, useCallback } from 'react';
import {
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { ConnectedProviderId } from '../types/provider';
import { useConnectedLibrariesStore } from '../store/connected-libraries.store';
import { PROVIDER_METAS } from '../providers/base';
import { describeConnection } from '../utils/connection-state';
import { palette } from '@/src/design/tokens';
import { Alert, LiquidSheet, SheetAction, SheetButton, SheetGroup, SheetText } from '@/src/components/ui/glass';
import { ServiceIcon } from './ServiceIcons';

interface ServiceHubModalProps {
  visible: boolean;
  onClose: () => void;
  onOpenManage?: (providerId: ConnectedProviderId) => void;
}

export function ServiceHubModal({ visible, onClose, onOpenManage }: ServiceHubModalProps) {
  const { services, connectService } = useConnectedLibrariesStore();
  const [selectedProvider, setSelectedProvider] = useState<ConnectedProviderId | null>(null);
  const [isConnecting, setIsConnecting] = useState(false);

  const handleCancelConfirm = useCallback(() => {
    setSelectedProvider(null);
  }, []);

  const handleExecuteConnect = useCallback(async () => {
    if (!selectedProvider) return;

    setIsConnecting(true);

    const result = await connectService(selectedProvider);
    setIsConnecting(false);

    if (result.success) {
      setSelectedProvider(null);
      onClose();
    } else if (result.cancelled) {
      // Clean return on user cancellation or modal dismissal
      setSelectedProvider(null);
    } else {
      Alert.alert(
        `Couldn't Connect ${PROVIDER_METAS[selectedProvider]?.name || 'the App'}`,
        result.error || 'Signing in did not finish. Please try again.',
        [{ text: 'OK', onPress: () => setSelectedProvider(null) }]
      );
    }
  }, [selectedProvider, connectService, onClose]);

  const providerList: ConnectedProviderId[] = ['spotify', 'ytmusic'];

  const renderServiceCard = (id: ConnectedProviderId) => {
    const meta = PROVIDER_METAS[id];
    const serviceState = services[id];
    const view = describeConnection(serviceState);
    const isConnected = view.linked || serviceState?.status === 'auth_expired';

    return (
      <SheetAction
        key={id}
        leading={<ServiceIcon providerId={id} size={26} />}
        label={meta.name}
        detail={isConnected || view.busy ? view.text : meta.subtitle}
        busy={view.busy}
        onPress={() => {
          if (isConnected) {
            onClose();
            onOpenManage?.(id);
          } else {
            setSelectedProvider(id);
          }
        }}
      />
    );
  };

  const selectedMeta = selectedProvider ? PROVIDER_METAS[selectedProvider] : null;

  if (selectedProvider && selectedMeta) {
    return (
      <LiquidSheet
        visible={visible}
        onClose={handleCancelConfirm}
        title={`Connect ${selectedMeta.name}`}
        leading={
          <ServiceIcon providerId={selectedProvider} size={28} />
        }
      >
        <SheetText>
          AuraMusic will ask for read-only access to your public and saved playlists. You sign in on the official
          service, not here.
        </SheetText>
        <View style={styles.perksCard}>
          <Perk icon="checkmark" text="View playlists, saved tracks and details" />
          <Perk icon="checkmark" text="Keep them in sync in the background" />
          <Perk icon="lock-closed" text="No passwords or audio files are stored" />
        </View>
        <SheetButton kind="primary" label="Continue" busy={isConnecting} onPress={handleExecuteConnect} />
        <SheetButton label="Not Now" onPress={handleCancelConfirm} />
      </LiquidSheet>
    );
  }

  return (
    <LiquidSheet
      visible={visible}
      onClose={onClose}
      closeButton
      title="Connect an App"
      subtitle="See your playlists from other services in one place. No audio files are copied."
    >
      <SheetGroup>{providerList.map(renderServiceCard)}</SheetGroup>
    </LiquidSheet>
  );
}

function Perk({ icon, text }: { icon: 'checkmark' | 'lock-closed'; text: string }) {
  return (
    <View style={styles.perkRow}>
      <Ionicons name={icon} size={18} color={palette.inkMuted} />
      <Text style={styles.perkText}>{text}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  perksCard: { borderRadius: 22, backgroundColor: 'rgba(255,255,255,0.07)', padding: 16, gap: 12 },
  perkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  perkText: { flex: 1, fontFamily: 'Inter_400Regular', fontSize: 15, lineHeight: 21, color: palette.ink },
});
