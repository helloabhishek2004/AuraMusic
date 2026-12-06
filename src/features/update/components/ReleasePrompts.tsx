import AsyncStorage from '@react-native-async-storage/async-storage';
import { Ionicons } from '@expo/vector-icons';
import { usePathname, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { AppState, Linking, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeIn, FadeOut, ReduceMotion } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useUpdateStore } from '../store/update.store';

const repository = 'https://github.com/helloabhishek2004/AuraMusic';
const starPromptKey = 'auramusic.githubStarPrompt';
const promptCooldown = 30 * 24 * 60 * 60 * 1000;

export function ReleasePrompts() {
  const router = useRouter();
  const pathname = usePathname();
  const { bottom } = useSafeAreaInsets();
  const [foreground, setForeground] = useState(AppState.currentState === 'active');
  const [starVisible, setStarVisible] = useState(false);
  const release = useUpdateStore((state) => state.hasUpdate ? state.releaseInfo : null);
  const dismissedTag = useUpdateStore((state) => state.dismissedTag);
  const showRelease = Platform.OS === 'android' && foreground && pathname === '/' && !!release && release.tag !== dismissedTag;

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (next) => setForeground(next === 'active'));
    return () => subscription.remove();
  }, []);

  useEffect(() => {
    if (!foreground || pathname !== '/' || Platform.OS !== 'android') return;
    void useUpdateStore.getState().checkForUpdates();
  }, [foreground, pathname]);

  useEffect(() => {
    setStarVisible(false);
    if (!foreground || pathname !== '/' || showRelease) return;
    let active = true;
    const timer = setTimeout(async () => {
      try {
        const raw = await AsyncStorage.getItem(starPromptKey);
        const saved = raw ? JSON.parse(raw) : {};
        if (!active || saved.starred) return;
        const visits = (Number(saved.visits) || 0) + 1;
        const now = Date.now();
        const show = visits >= 3 && now - (Number(saved.shownAt) || 0) >= promptCooldown && Math.random() < 0.25;
        await AsyncStorage.setItem(starPromptKey, JSON.stringify({ visits, shownAt: show ? now : saved.shownAt }));
        if (active && show) setStarVisible(true);
      } catch {
        // The optional prompt stays hidden when preference storage is unavailable.
      }
    }, 5000);
    return () => { active = false; clearTimeout(timer); };
  }, [foreground, pathname, showRelease]);

  const dismissRelease = () => useUpdateStore.getState().dismissNotification();
  const highlights = release?.sections.find((section) => section.type === 'new')?.items ??
    release?.sections.flatMap((section) => section.items) ?? [];

  return (
    <>
      {starVisible && !showRelease && pathname === '/' && (
        <Animated.View entering={FadeIn.duration(160).reduceMotion(ReduceMotion.System)}
          exiting={FadeOut.duration(120).reduceMotion(ReduceMotion.System)}
          style={[styles.snackbar, { bottom: bottom + 164 }]}>
          <Text style={[styles.text, styles.snackText]}>Enjoying AuraMusic? Star it on GitHub.</Text>
          <Pressable accessibilityRole="link" accessibilityLabel="Open AuraMusic on GitHub" style={styles.tap} onPress={() => {
            setStarVisible(false);
            void Linking.openURL(repository).then(() => AsyncStorage.setItem(starPromptKey, JSON.stringify({ starred: true }))).catch(() => undefined);
          }}><Text style={styles.action}>GitHub</Text></Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel="Dismiss GitHub reminder" style={styles.tap} onPress={() => setStarVisible(false)}>
            <Ionicons name="close" size={20} color="#D1C8D5" />
          </Pressable>
        </Animated.View>
      )}
      <Modal visible={showRelease} transparent animationType="none" onRequestClose={dismissRelease}>
        <View style={styles.scrim}>
          <Animated.View accessibilityViewIsModal entering={FadeIn.duration(160).reduceMotion(ReduceMotion.System)} style={styles.dialog}>
            <Text accessibilityRole="header" style={styles.title}>AuraMusic {release?.version}</Text>
            <Text style={styles.text}>A new version is available.</Text>
            <ScrollView style={styles.notes} contentContainerStyle={styles.noteSpacing}>
              {highlights.slice(0, 6).map((item, index) => <Text key={index} style={styles.text}>• {item}</Text>)}
            </ScrollView>
            <View style={styles.actions}>
              <Pressable accessibilityRole="button" style={styles.tap} onPress={dismissRelease}>
                <Text style={styles.text}>Cancel</Text>
              </Pressable>
              <Pressable accessibilityRole="button" style={[styles.tap, styles.primary]} onPress={() => {
                dismissRelease();
                router.push('/software_update');
                void useUpdateStore.getState().startDownload();
              }}>
                <Text style={styles.primaryText}>Update</Text>
              </Pressable>
            </View>
          </Animated.View>
        </View>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  scrim: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 24, backgroundColor: 'rgba(9,8,12,0.7)' },
  dialog: { width: '100%', maxWidth: 420, backgroundColor: '#24202B', borderColor: '#413949', borderWidth: 1, borderRadius: 24, padding: 22, gap: 10 },
  title: { color: '#F4F0F6', fontSize: 25, fontWeight: '700', letterSpacing: -0.6 },
  text: { color: '#E4DCE8', fontSize: 15, lineHeight: 21 },
  notes: { maxHeight: 250 },
  noteSpacing: { gap: 8, paddingVertical: 6 },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 12, marginTop: 8 },
  tap: { minHeight: 46, minWidth: 48, paddingHorizontal: 8, alignItems: 'center', justifyContent: 'center' },
  action: { color: '#DECCE9', fontWeight: '700' },
  primary: { backgroundColor: '#C9B7D8', paddingHorizontal: 20, borderRadius: 12 },
  primaryText: { color: '#231C2B', fontWeight: '700' },
  snackbar: { position: 'absolute', left: 16, right: 16, zIndex: 200, elevation: 10, flexDirection: 'row', alignItems: 'center', backgroundColor: '#24202B', borderColor: '#413949', borderWidth: 1, borderRadius: 16, paddingLeft: 14 },
  snackText: { flex: 1 },
});
