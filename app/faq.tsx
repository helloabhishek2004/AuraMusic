import React, { memo, useEffect, useState } from 'react';
import { StatusBar, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Animated, { FadeIn, LinearTransition, useAnimatedScrollHandler, useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { GlassCard } from '@/src/components/ui/glass';
import { PAGE_BAR_HEIGHT, PageBar } from '@/src/components/ui/page-bar';
import { PageBackground } from '@/src/components/ui/page-background';
import { PressScale } from '@/src/components/ui/press-scale';
import { MotionSpring } from '@/src/design/motion';
import { palette } from '@/src/design/tokens';
import { useReducedMotionPreference } from '@/src/hooks/use-accessibility-preferences';
import { usePlaybackInsets } from '@/src/hooks/use-playback-insets';
import { useScreenLayout } from '@/src/hooks/use-screen-layout';
import * as Haptics from '@/src/utils/haptics';

const PAD = 20;

interface FAQItem {
  id: string;
  question: string;
  answer: string;
}

interface FAQCategory {
  title: string;
  items: FAQItem[];
}

const FAQ_DATA: FAQCategory[] = [
  {
    title: 'General',
    items: [
      {
        id: 'gen-1',
        question: 'What is AuraMusic?',
        answer:
          'AuraMusic is a modern, privacy-respecting audio streaming and offline playback client for Android. It combines Apple HIG-inspired Liquid Glass aesthetics with an Android-native Media3 audio engine.',
      },
      {
        id: 'gen-2',
        question: 'Does AuraMusic require an account or sign-up?',
        answer:
          'No. AuraMusic is 100% account-free. You do not need to register, provide an email address, or log in to stream music, download tracks, or create playlists.',
      },
      {
        id: 'gen-3',
        question: 'Where does music data come from?',
        answer:
          'Music catalog metadata, search results, and high-fidelity audio streams are retrieved directly from public YouTube Music and Google CDN endpoints on-device without any intermediary server.',
      },
    ],
  },
  {
    title: 'Playback Engine',
    items: [
      {
        id: 'play-1',
        question: 'How does playback work under the hood?',
        answer:
          'AuraMusic is powered by Android\'s official Media3 / ExoPlayer pipeline integrated with custom Kotlin background services. This delivers hardware-accelerated audio decoding, smooth track transitions, and native audio focus management.',
      },
      {
        id: 'play-2',
        question: 'Why does a song sometimes take a moment to start?',
        answer:
          'When you tap a track, AuraMusic resolves the optimal streaming audio format and buffers the initial audio chunk over your connection. On high-speed networks this is near-instant, but cellular latency can cause a brief initial buffer.',
      },
      {
        id: 'play-3',
        question: 'Does playback continue in the background and on lockscreen?',
        answer:
          'Yes. AuraMusic operates as a foreground audio service with a persistent Android MediaSession. You have full lockscreen controls, notification player controls, and Bluetooth headphone button support.',
      },
    ],
  },
  {
    title: 'Downloads & Offline',
    items: [
      {
        id: 'dl-1',
        question: 'How do downloads work?',
        answer:
          'AuraMusic downloads the audio and cover in the background and adds the song to your library on this phone. A notification shows the progress.',
      },
      {
        id: 'dl-2',
        question: 'Where are downloaded songs stored?',
        answer:
          'In AuraMusic\'s private storage, where other apps can\'t open them. Uninstalling AuraMusic removes them.',
      },
      {
        id: 'dl-3',
        question: 'Can downloaded music play completely offline?',
        answer:
          'Yes! All downloaded songs and your local audio library can be played without Wi-Fi or cellular data. AuraMusic automatically switches to local file playback when offline.',
      },
      {
        id: 'dl-4',
        question: 'Why might download metadata take a moment to appear?',
        answer:
          'During download, the app performs a fast metadata enrichment step to verify album titles, artists, and artwork thumbnails. Once finished, full details appear immediately in your Downloads list.',
      },
    ],
  },
  {
    title: 'Lyrics',
    items: [
      {
        id: 'lyr-1',
        question: 'How are lyrics retrieved?',
        answer:
          'AuraMusic looks for time-synced lyrics on LRCLIB and KuGou using the song\'s title, artist and length. If neither has them, it tries Lyrics.ovh for plain text. Lyrics you have opened are kept on your phone.',
      },
      {
        id: 'lyr-2',
        question: 'Why might lyrics be unavailable for some songs?',
        answer:
          'Lyrics come from community services. Unreleased singles, recent indie releases, instrumental tracks, or unique remixes may not yet have synchronized timestamps uploaded.',
      },
      {
        id: 'lyr-3',
        question: 'What happens when changing songs rapidly?',
        answer:
          'AuraMusic stops looking for the old song\'s lyrics as soon as a new song starts, so you always see the words for what is playing.',
      },
    ],
  },
  {
    title: 'Playlists & Library',
    items: [
      {
        id: 'lib-1',
        question: 'How do I create and manage playlists?',
        answer:
          'Navigate to the Library tab and tap "New Playlist". You can add songs to any playlist from search results, album views, the queue, or the Now Playing screen options menu.',
      },
      {
        id: 'lib-2',
        question: 'Can an entire playlist be downloaded?',
        answer:
          'Yes. Open any playlist and tap the arrow beside Shuffle. All tracks in the playlist will be queued and downloaded in the background.',
      },
      {
        id: 'lib-3',
        question: 'How does the Liked Songs playlist work?',
        answer:
          'Tapping the heart icon on any track automatically adds it to your "Liked Songs" collection, saved on your phone.',
      },
    ],
  },
  {
    title: 'Discover & Recommendations',
    items: [
      {
        id: 'disc-1',
        question: 'How are my mixes made?',
        answer:
          'Your Supermix and Daily Mixes come from what you play, finish, like and skip, worked out on your phone. Each Daily Mix keeps to one style. The weekly Discover mix has only songs you haven\'t played.',
      },
      {
        id: 'disc-2',
        question: 'Can I manually refresh recommendations?',
        answer:
          'Yes. Pull down on Home for new mixes, or tap the arrow beside Discover to change only that row.',
      },
    ],
  },
  {
    title: 'Backup',
    items: [
      {
        id: 'back-1',
        question: 'How do I back up my library?',
        answer:
          'Go to Settings → Backup. Turn on Back Up Automatically, or tap Back Up Now. The backup is saved in Documents/AuraMusic on your phone, so it stays if you uninstall the app. An older copy is kept beside it in case the newest is damaged.',
      },
      {
        id: 'back-2',
        question: 'What is in a backup?',
        answer:
          'Your playlists, liked songs, listening history, music taste and settings. Downloaded songs are not included, so download them again after moving to a new phone.',
      },
      {
        id: 'back-3',
        question: 'Will restoring replace what I have now?',
        answer:
          'No. Restoring adds to your library. Newer likes, songs you added to playlists and your downloads stay. Settings go back to the ones in the backup.',
      },
    ],
  },
  {
    title: 'Audio Quality',
    items: [
      {
        id: 'aud-1',
        question: 'What audio qualities are supported?',
        answer:
          'You can customize audio quality in Settings for both Wi-Fi and Cellular networks: Low (about 96 kbps), Normal (128 kbps), High (160 kbps) and Best (the highest quality available for the song).',
      },
    ],
  },
];

const Question = memo(({ item }: { item: FAQItem }) => {
  const [open, setOpen] = useState(false);
  const reduceMotion = useReducedMotionPreference();
  const turn = useSharedValue(0);
  useEffect(() => {
    turn.value = reduceMotion ? Number(open) : withSpring(open ? 1 : 0, MotionSpring.SHEET);
  }, [open, reduceMotion, turn]);
  const arrow = useAnimatedStyle(() => ({ transform: [{ rotate: `${turn.value * 90}deg` }] }));
  return (
    <View>
      <PressScale
        scaleTo={0.985}
        haptic={Haptics.ImpactFeedbackStyle.Light}
        onPress={() => setOpen((value) => !value)}
        style={styles.question}
        accessibilityRole="button"
        accessibilityLabel={item.question}
        accessibilityState={{ expanded: open }}
      >
        <Text style={styles.questionText}>{item.question}</Text>
        <Animated.View style={arrow}>
          <Ionicons name="chevron-forward" size={17} color={palette.inkDim} />
        </Animated.View>
      </PressScale>
      {open && <Animated.Text entering={FadeIn.duration(180)} style={styles.answer}>{item.answer}</Animated.Text>}
    </View>
  );
});
Question.displayName = 'Question';

export default function FAQScreen() {
  const insets = useSafeAreaInsets();
  const { bottomPadding } = usePlaybackInsets();
  const { gutter } = useScreenLayout();
  const reduceMotion = useReducedMotionPreference();
  const scrollY = useSharedValue(0);
  const onScroll = useAnimatedScrollHandler((event) => {
    scrollY.value = event.contentOffset.y;
  });
  const layout = reduceMotion ? undefined : LinearTransition.duration(220);

  return (
    <View style={styles.root}>
      <StatusBar barStyle="light-content" translucent backgroundColor="transparent" />
      <PageBackground />
      <Animated.ScrollView
        onScroll={onScroll}
        scrollEventThrottle={16}
        contentContainerStyle={{ paddingHorizontal: gutter, paddingTop: insets.top + PAGE_BAR_HEIGHT + 6, paddingBottom: bottomPadding }}
        showsVerticalScrollIndicator={false}
      >
        <Text style={styles.title} accessibilityRole="header">Help</Text>
        {FAQ_DATA.map((category) => (
          <Animated.View key={category.title} layout={layout}>
            <Text style={styles.section} accessibilityRole="header">{category.title}</Text>
            <GlassCard style={styles.card}>
              {category.items.map((item, index) => (
                <Animated.View key={item.id} layout={layout} style={index > 0 && styles.line}>
                  <Question item={item} />
                </Animated.View>
              ))}
            </GlassCard>
          </Animated.View>
        ))}
      </Animated.ScrollView>
      <PageBar title="Help" scrollY={scrollY} titleAt={36} />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: palette.background },
  title: { fontFamily: 'Manrope_700Bold', fontSize: 34, letterSpacing: -0.8, color: palette.ink },
  section: { fontFamily: 'Manrope_700Bold', fontSize: 20, letterSpacing: -0.4, color: palette.ink, marginTop: 26, marginBottom: 10 },
  card: { paddingHorizontal: 16 },
  line: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: palette.border },
  question: { minHeight: 54, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10 },
  questionText: { flex: 1, fontFamily: 'Inter_500Medium', fontSize: 16, lineHeight: 22, letterSpacing: -0.2, color: palette.ink },
  answer: { fontFamily: 'Inter_400Regular', fontSize: 15, lineHeight: 22, color: palette.inkMuted, paddingBottom: 16, paddingRight: 12 },
});
