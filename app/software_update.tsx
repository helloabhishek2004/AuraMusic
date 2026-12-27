import * as Updates from 'expo-updates';
import { useEffect } from 'react';
import { AppState, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { GlassCard, SheetButton } from '@/src/components/ui/glass';
import { PAGE_BAR_HEIGHT, PageBar } from '@/src/components/ui/page-bar';
import { PageBackground } from '@/src/components/ui/page-background';
import { palette } from '@/src/design/tokens';
import { usePlaybackInsets } from '@/src/hooks/use-playback-insets';
import { useScreenLayout } from '@/src/hooks/use-screen-layout';
import { useUpdateStore } from '@/src/features/update/store/update.store';

export default function SoftwareUpdateScreen() {
  const insets = useSafeAreaInsets();
  const { bottomPadding } = usePlaybackInsets();
  const { gutter } = useScreenLayout();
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
    <View style={styles.root}>
      <PageBackground />
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingHorizontal: gutter, paddingTop: insets.top + PAGE_BAR_HEIGHT + 6, paddingBottom: bottomPadding }}
      >
        <Text style={styles.heading} accessibilityRole="header">Software Update</Text>
        <GlassCard style={styles.card}>
          <Text style={styles.label}>Installed version</Text>
          <Text style={styles.title}>AuraMusic {state.installedVersion}</Text>
          {state.errorMessage ? (
            <Text accessibilityLiveRegion="polite" style={styles.body}>{state.errorMessage}</Text>
          ) : (
            <Text accessibilityLiveRegion="polite" style={styles.body}>
              {state.isChecking ? 'Checking for updates…' : release ? `Version ${release.version} is available.` : 'Your app is up to date.'}
            </Text>
          )}
          <SheetButton
            label="Check for Updates"
            busy={state.isChecking}
            disabled={downloading || ready}
            onPress={() => void checkForUpdates(true)}
          />
        </GlassCard>

        {isUpdatePending && (
          <GlassCard style={styles.card}>
            <Text style={styles.title}>App update ready</Text>
            <Text style={styles.body}>Restart AuraMusic when you’re ready to apply it.</Text>
            <SheetButton kind="primary" label="Restart AuraMusic" onPress={() => void Updates.reloadAsync().catch(console.warn)} />
          </GlassCard>
        )}

        {release && (
          <GlassCard style={styles.card}>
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
            <SheetButton
              kind="primary"
              label={downloading ? 'Cancel Download' : ready ? 'Install Update' : 'Download Update'}
              disabled={state.phase === 'INSTALLING'}
              onPress={() => void (downloading ? state.cancelDownload() : ready ? state.installUpdate() : state.startDownload())}
            />
            {state.isPermissionModalVisible && (
              <View style={styles.section}>
                <Text style={styles.body}>Android needs permission to install the update from AuraMusic.</Text>
                <SheetButton label="Open Android Settings" onPress={() => {
                  state.setPermissionModalVisible(false);
                  void state.requestInstallPermission();
                }} />
              </View>
            )}
          </GlassCard>
        )}
      </ScrollView>
      <PageBar title="" />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: palette.background },
  heading: { fontFamily: 'Manrope_700Bold', fontSize: 34, letterSpacing: -0.8, color: palette.ink },
  card: { padding: 18, gap: 10, marginTop: 16 },
  label: { fontFamily: 'Inter_500Medium', fontSize: 15, color: palette.inkMuted },
  title: { fontFamily: 'Manrope_700Bold', fontSize: 21, letterSpacing: -0.4, color: palette.ink },
  body: { fontFamily: 'Inter_400Regular', fontSize: 15, lineHeight: 22, color: palette.inkMuted },
  section: { gap: 6, marginVertical: 4 },
});
