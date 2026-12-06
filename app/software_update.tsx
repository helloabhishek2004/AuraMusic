import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import * as Updates from 'expo-updates';
import { useEffect } from 'react';
import { ActivityIndicator, AppState, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useUpdateStore } from '@/src/features/update/store/update.store';

export default function SoftwareUpdateScreen() {
  const router = useRouter();
  const state = useUpdateStore();
  const { isUpdatePending } = Updates.useUpdates();
  const { checkForUpdates, revertToReady } = state;

  useEffect(() => {
    void checkForUpdates();
    const subscription = AppState.addEventListener('change', (status) => {
      if (status === 'active' && useUpdateStore.getState().phase === 'INSTALLING') revertToReady();
    });
    return () => subscription.remove();
  }, [checkForUpdates, revertToReady]);

  const downloading = state.phase === 'DOWNLOADING';
  const ready = state.phase === 'READY_TO_INSTALL' || state.phase === 'INSTALLING';
  const release = state.hasUpdate ? state.releaseInfo : null;

  return (
    <SafeAreaView style={styles.root}>
      <View style={styles.header}>
        <Pressable accessibilityRole="button" accessibilityLabel="Back" style={styles.icon} onPress={() => router.back()}>
          <Ionicons name="chevron-back" color="#EEEAF0" size={24} />
        </Pressable>
        <Text style={styles.heading}>Software Update</Text>
      </View>
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.card}>
          <Text style={styles.label}>Installed version</Text>
          <Text style={styles.title}>AuraMusic {state.installedVersion}</Text>
          {state.errorMessage ? (
            <Text accessibilityLiveRegion="polite" style={styles.body}>{state.errorMessage}</Text>
          ) : (
            <Text accessibilityLiveRegion="polite" style={styles.body}>
              {state.isChecking ? 'Checking for updates…' : release ? `Version ${release.version} is available.` : 'Your app is up to date.'}
            </Text>
          )}
          {state.isChecking && <ActivityIndicator style={styles.spinner} color="#C9B7D8" />}
          <Button
            title="Check for Updates"
            disabled={state.isChecking || downloading || ready}
            onPress={() => void checkForUpdates(true)}
          />
        </View>

        {isUpdatePending && (
          <View style={styles.card}>
            <Text style={styles.title}>App update ready</Text>
            <Text style={styles.body}>Restart AuraMusic when you’re ready to apply it.</Text>
            <Button primary title="Restart AuraMusic" onPress={() => void Updates.reloadAsync().catch(console.warn)} />
          </View>
        )}

        {release && (
          <View style={styles.card}>
            <Text style={styles.title}>What’s new</Text>
            {release.sections.map((section) => (
              <View key={section.title} style={styles.section}>
                <Text style={styles.label}>{section.title}</Text>
                {section.items.map((item, index) => <Text key={index} style={styles.body}>• {item}</Text>)}
              </View>
            ))}
            {downloading && (
              <Text accessibilityLiveRegion="polite" style={styles.body}>
                Downloading {Math.round(state.downloadProgress.percentage)}%
              </Text>
            )}
            <Button
              primary
              title={downloading ? 'Cancel download' : ready ? 'Install update' : 'Download update'}
              disabled={state.phase === 'INSTALLING'}
              onPress={() => void (downloading ? state.cancelDownload() : ready ? state.installUpdate() : state.startDownload())}
            />
            {state.isPermissionModalVisible && (
              <View style={styles.section}>
                <Text style={styles.body}>Android needs permission to install the update from AuraMusic.</Text>
                <Button title="Open Android settings" onPress={() => {
                  state.setPermissionModalVisible(false);
                  void state.requestInstallPermission();
                }} />
              </View>
            )}
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function Button({ title, primary, disabled, onPress }: {
  title: string;
  primary?: boolean;
  disabled?: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress}
      style={({ pressed }) => [styles.button, primary && styles.primary, (pressed || disabled) && styles.dimmed]}>
      <Text style={[styles.buttonText, primary && styles.primaryText]}>{title}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#111015' },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, gap: 8 },
  icon: { width: 44, height: 48, alignItems: 'center', justifyContent: 'center' },
  heading: { color: '#F4F0F6', fontSize: 20, fontWeight: '700' },
  content: { padding: 20, gap: 14, paddingBottom: 42 },
  card: { backgroundColor: '#211E27', borderWidth: 1, borderColor: '#38333E', borderRadius: 24, padding: 18, gap: 10 },
  label: { color: '#D1C4D7', fontSize: 14, fontWeight: '600' },
  title: { color: '#F4F0F6', fontSize: 24, fontWeight: '700', letterSpacing: -0.5 },
  body: { color: '#D1C8D5', fontSize: 15, lineHeight: 22 },
  spinner: { alignSelf: 'flex-start' },
  section: { gap: 6, marginVertical: 4 },
  button: { minHeight: 48, alignItems: 'center', justifyContent: 'center', borderRadius: 14, paddingHorizontal: 12, backgroundColor: '#34303C' },
  primary: { backgroundColor: '#C9B7D8' },
  dimmed: { opacity: 0.65 },
  buttonText: { color: '#F4F0F6', fontSize: 15, fontWeight: '600' },
  primaryText: { color: '#231C2B' },
});
