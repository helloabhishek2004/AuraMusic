import React, { useCallback } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Constants from 'expo-constants';
import { Image } from 'expo-image';
import * as Linking from 'expo-linking';
import { StatusBar } from 'expo-status-bar';
import * as WebBrowser from 'expo-web-browser';
import { Ionicons } from '@expo/vector-icons';
import Animated, { FadeInDown, useAnimatedScrollHandler, useSharedValue } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Alert } from '@/src/components/ui/glass';
import { PAGE_BAR_HEIGHT, PageBar } from '@/src/components/ui/page-bar';
import { PressScale } from '@/src/components/ui/press-scale';
import { palette } from '@/src/design/tokens';
import { useReducedMotionPreference } from '@/src/hooks/use-accessibility-preferences';
import { usePlaybackInsets } from '@/src/hooks/use-playback-insets';
import { useScreenLayout } from '@/src/hooks/use-screen-layout';
import * as Haptics from '@/src/utils/haptics';

export const CREATOR_PROFILE = {
  name: '@bh!shek',
  role: 'Creator & Developer',
  subtitle: 'AuraMusic Architecture & Design',
  intro:
    'AuraMusic is an independent music player crafted by @bh!shek — combining a love for music, deep software engineering, and thoughtful Liquid Glass design.',
  websiteUrl: 'https://aboutabhishek.runs-on.dev',
  githubUrl: 'https://github.com/helloabishek2004',
  linkedInUrl: 'https://linkedin.com/in/abhisheks20',
  buyMeACoffeeUrl: 'https://buymeacoffee.com/helloabhisy',
};

const LINKS: { icon: React.ComponentProps<typeof Ionicons>['name']; label: string; detail: string; url: string }[] = [
  { icon: 'globe-outline', label: 'Website', detail: 'aboutabhishek.runs-on.dev', url: CREATOR_PROFILE.websiteUrl },
  { icon: 'logo-github', label: 'GitHub', detail: 'helloabishek2004', url: CREATOR_PROFILE.githubUrl },
  { icon: 'logo-linkedin', label: 'LinkedIn', detail: 'abhisheks20', url: CREATOR_PROFILE.linkedInUrl },
];

export default function AboutCreatorScreen() {
  const insets = useSafeAreaInsets();
  // Leaves room for the mini player, so the last thing on the page is never under it
  const { bottomPadding } = usePlaybackInsets();
  const { gutter } = useScreenLayout();
  const reduceMotion = useReducedMotionPreference();
  const scrollY = useSharedValue(0);
  const onScroll = useAnimatedScrollHandler((event) => {
    scrollY.value = event.contentOffset.y;
  });

  const open = useCallback(async (url: string) => {
    try {
      await WebBrowser.openBrowserAsync(url).catch(() => Linking.openURL(url));
    } catch {
      Alert.alert('Could Not Open Link', `Visit ${url} in your browser.`);
    }
  }, []);

  const enter = (index: number) =>
    reduceMotion
      ? undefined
      : FadeInDown.duration(420).delay(index * 50).withInitialValues({ transform: [{ translateY: 16 }] });

  return (
    <View style={styles.page}>
      <StatusBar style="light" />
      <Animated.ScrollView
        onScroll={onScroll}
        scrollEventThrottle={16}
        showsVerticalScrollIndicator={false}
        overScrollMode="never"
        contentContainerStyle={{ paddingTop: insets.top + PAGE_BAR_HEIGHT + 12, paddingBottom: bottomPadding, paddingHorizontal: gutter }}
      >
        <Animated.View entering={enter(0)} style={styles.hero}>
          <Image
            source={require('../assets/images/AVATAR.png')}
            style={styles.avatar}
            contentFit="cover"
            transition={240}
            accessibilityLabel={`Portrait of ${CREATOR_PROFILE.name}`}
          />
          <Text style={styles.name} accessibilityRole="header">{CREATOR_PROFILE.name}</Text>
          <Text style={styles.role}>{CREATOR_PROFILE.role}</Text>
          <Text style={styles.intro}>{CREATOR_PROFILE.intro}</Text>
        </Animated.View>

        <Animated.View entering={enter(1)}>
          <PressScale
            scaleTo={0.97}
            haptic={Haptics.ImpactFeedbackStyle.Medium}
            onPress={() => void open(CREATOR_PROFILE.buyMeACoffeeUrl)}
            style={styles.coffee}
            accessibilityRole="link"
            accessibilityLabel="Buy me a coffee"
          >
            <Ionicons name="cafe" size={21} color={palette.ink} />
            <Text style={styles.coffeeText} maxFontSizeMultiplier={1.3}>Buy me a coffee</Text>
          </PressScale>
        </Animated.View>

        <Animated.View entering={enter(2)} style={styles.group}>
          {LINKS.map((link, index) => (
            <PressScale
              key={link.label}
              scaleTo={0.985}
              onPress={() => void open(link.url)}
              style={styles.link}
              accessibilityRole="link"
              accessibilityLabel={`${link.label}, ${link.detail}`}
            >
              <Ionicons name={link.icon} size={21} color={palette.ink} style={styles.linkIcon} />
              <View style={[styles.linkBody, index > 0 && styles.divided]}>
                <Text style={styles.linkLabel}>{link.label}</Text>
                <Text style={styles.linkDetail} numberOfLines={1}>{link.detail}</Text>
                <Ionicons name="chevron-forward" size={16} color={palette.inkDim} />
              </View>
            </PressScale>
          ))}
        </Animated.View>

        <Animated.View entering={enter(3)} style={styles.story}>
          <Text style={styles.storyTitle}>Built with curiosity</Text>
          <Text style={styles.storyText}>
            AuraMusic started as an experiment in building a player the way I wanted to experience music — fast, personal, beautiful, and completely free.
          </Text>
        </Animated.View>

        <Text style={styles.footnote}>
          Made with care by {CREATOR_PROFILE.name}
          {Constants.expoConfig?.version ? ` · AuraMusic ${Constants.expoConfig.version}` : ''}
        </Text>
      </Animated.ScrollView>
      <PageBar title={CREATOR_PROFILE.name} scrollY={scrollY} titleAt={150} />
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: palette.background },
  hero: { alignItems: 'center' },
  avatar: { width: 116, height: 116, borderRadius: 58, backgroundColor: '#1C1A24' },
  name: { marginTop: 16, fontFamily: 'Manrope_700Bold', fontSize: 30, lineHeight: 38, letterSpacing: -0.6, color: palette.ink },
  role: { marginTop: 2, fontFamily: 'Inter_500Medium', fontSize: 15, lineHeight: 20, color: palette.inkMuted },
  intro: { marginTop: 16, fontFamily: 'Inter_400Regular', fontSize: 15, lineHeight: 22, color: palette.inkMuted, textAlign: 'center' },
  coffee: {
    marginTop: 24,
    minHeight: 54,
    borderRadius: 27,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 9,
    backgroundColor: palette.primaryMid,
  },
  coffeeText: { fontFamily: 'Inter_600SemiBold', fontSize: 17, lineHeight: 22, color: palette.ink },
  group: { marginTop: 24, borderRadius: 22, overflow: 'hidden', backgroundColor: 'rgba(255,255,255,0.065)' },
  link: { flexDirection: 'row', alignItems: 'center', minHeight: 54, paddingLeft: 18 },
  linkIcon: { width: 36 },
  linkBody: { flex: 1, minHeight: 54, flexDirection: 'row', alignItems: 'center', gap: 10, paddingRight: 16 },
  divided: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: palette.border },
  linkLabel: { fontFamily: 'Inter_500Medium', fontSize: 16, lineHeight: 21, color: palette.ink },
  linkDetail: { flex: 1, textAlign: 'right', fontFamily: 'Inter_400Regular', fontSize: 14, lineHeight: 19, color: palette.inkDim },
  story: { marginTop: 32, gap: 8 },
  storyTitle: { fontFamily: 'Manrope_700Bold', fontSize: 21, lineHeight: 27, letterSpacing: -0.3, color: palette.ink },
  storyText: { fontFamily: 'Inter_400Regular', fontSize: 16, lineHeight: 24, color: palette.inkMuted },
  footnote: { marginTop: 32, textAlign: 'center', fontFamily: 'Inter_400Regular', fontSize: 13, lineHeight: 18, color: palette.inkDim },
});
