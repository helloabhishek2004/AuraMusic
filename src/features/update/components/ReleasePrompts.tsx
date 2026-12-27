import AsyncStorage from '@react-native-async-storage/async-storage';
import { Ionicons } from '@expo/vector-icons';
import { usePathname, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { AppState, Linking, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeIn, FadeOut, ReduceMotion } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { LiquidSheet, SheetButton, SheetText } from '@/src/components/ui/glass';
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
      <LiquidSheet visible={showRelease} onClose={dismissRelease} title={`AuraMusic ${release?.version ?? ''}`} subtitle="A new version is available.">
        {highlights.length > 0 && <SheetText>{highlights.slice(0, 6).map((item) => `• ${item}`).join('\n')}</SheetText>}
        <View style={styles.actions}>
          <SheetButton style={styles.button} kind="primary" label="Update now" onPress={() => {
            dismissRelease();
            router.push('/software_update');
            void useUpdateStore.getState().startDownload();
          }} />
          <Pressable accessibilityRole="button" style={styles.skip} onPress={dismissRelease}><Text style={styles.secondary}>Maybe later</Text></Pressable>
        </View>
      </LiquidSheet>
    </>
  );
}

const styles = StyleSheet.create({
  text: { color: '#E4DCE8', fontSize: 15, lineHeight: 21 },
  actions: { gap: 4, marginTop: 6 },
  button: { width: '100%' },
  skip: { minHeight: 48, justifyContent: 'center', alignItems: 'center' },
  secondary: { color: '#C2B7CC', fontSize: 14 },
  tap: { minHeight: 46, minWidth: 48, paddingHorizontal: 8, alignItems: 'center', justifyContent: 'center' },
  action: { color: '#DECCE9', fontWeight: '700' },
  snackbar: { position: 'absolute', left: 16, right: 16, zIndex: 200, elevation: 10, flexDirection: 'row', alignItems: 'center', backgroundColor: '#24202B', borderColor: '#413949', borderWidth: 1, borderRadius: 16, paddingLeft: 14 },
  snackText: { flex: 1 },
});
