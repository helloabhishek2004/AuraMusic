import React, { useEffect } from 'react';
import { Dimensions, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import { usePlaybackInsets } from '@/src/hooks/use-playback-insets';

const { width: SW } = Dimensions.get('window');
const PAD = 20;

/**
 * HomeSkeleton
 * iOS Liquid Glass obsidian shimmer placeholders rendered cleanly while initial
 * analytics / personalized music recommendations hydrate.
 * Uses a single UI-thread opacity pulse so scrolling/transitions remain zero-lag.
 */
export const HomeSkeleton = React.memo(function HomeSkeleton() {
  const insets = useSafeAreaInsets();
  const { bottomPadding } = usePlaybackInsets();
  const pulse = useSharedValue(0.45);

  useEffect(() => {
    pulse.value = withRepeat(
      withSequence(
        withTiming(0.88, { duration: 780, easing: Easing.inOut(Easing.sin) }),
        withTiming(0.42, { duration: 780, easing: Easing.inOut(Easing.sin) })
      ),
      -1,
      true
    );
  }, [pulse]);

  const shimmerStyle = useAnimatedStyle(() => ({
    opacity: pulse.value,
  }));

  const rowItems = [0, 1, 2];

  return (
    <ScrollView
      scrollEnabled={false}
      showsVerticalScrollIndicator={false}
      contentContainerStyle={[
        styles.container,
        { paddingTop: insets.top + 14, paddingBottom: bottomPadding },
      ]}
    >
      {/* Greeting Skeleton */}
      <Animated.View style={[styles.welcomeBlock, shimmerStyle]}>
        <View style={styles.greetingBar} />
        <View style={styles.subtitleBar} />
      </Animated.View>

      {/* Hero Featured Playlist Glass Skeleton */}
      <Animated.View style={[styles.heroCard, shimmerStyle]}>
        <View style={styles.heroSpecular} />
        <View style={styles.heroInner}>
          <View style={styles.heroArtwork} />
          <View style={styles.heroMeta}>
            <View style={styles.pillTag} />
            <View style={styles.heroTitle} />
            <View style={styles.heroSub} />
          </View>
        </View>
      </Animated.View>

      {/* Listen Again / Quick Shelf Skeleton */}
      <Animated.View style={[styles.section, shimmerStyle]}>
        <View style={styles.sectionHeaderBar} />
        <View style={styles.hzRow}>
          {rowItems.map((i) => (
            <View key={`sk-a-${i}`} style={styles.squareCardWrap}>
              <View style={styles.squareCard} />
              <View style={styles.cardLineLong} />
              <View style={styles.cardLineShort} />
            </View>
          ))}
        </View>
      </Animated.View>

      {/* Mixes & Discover Shelf Skeleton */}
      <Animated.View style={[styles.section, shimmerStyle]}>
        <View style={[styles.sectionHeaderBar, { width: 170 }]} />
        <View style={styles.hzRow}>
          {rowItems.map((i) => (
            <View key={`sk-b-${i}`} style={styles.squareCardWrap}>
              <View style={styles.squareCard} />
              <View style={styles.cardLineLong} />
              <View style={styles.cardLineShort} />
            </View>
          ))}
        </View>
      </Animated.View>

      {/* Track List Shelf Skeleton */}
      <Animated.View style={[styles.section, shimmerStyle]}>
        <View style={[styles.sectionHeaderBar, { width: 132 }]} />
        {[0, 1, 2].map((i) => (
          <View key={`sk-row-${i}`} style={styles.listRow}>
            <View style={styles.listThumb} />
            <View style={styles.listTextCol}>
              <View style={styles.cardLineLong} />
              <View style={styles.cardLineShort} />
            </View>
          </View>
        ))}
      </Animated.View>
    </ScrollView>
  );
});

const GLASS_FILL = 'rgba(255, 255, 255, 0.06)';
const GLASS_FILL_SOFT = 'rgba(255, 255, 255, 0.045)';
const GLASS_BORDER = 'rgba(255, 255, 255, 0.10)';

const styles = StyleSheet.create({
  container: {
    paddingHorizontal: PAD,
    gap: 24,
  },
  welcomeBlock: {
    gap: 8,
    marginBottom: 4,
  },
  greetingBar: {
    width: Math.min(230, SW * 0.58),
    height: 28,
    borderRadius: 12,
    backgroundColor: GLASS_FILL,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: GLASS_BORDER,
  },
  subtitleBar: {
    width: Math.min(275, SW * 0.7),
    height: 14,
    borderRadius: 7,
    backgroundColor: GLASS_FILL_SOFT,
  },
  heroCard: {
    width: '100%',
    borderRadius: 28,
    padding: 16,
    backgroundColor: 'rgba(22, 22, 30, 0.72)',
    borderWidth: 1,
    borderColor: GLASS_BORDER,
    overflow: 'hidden',
  },
  heroSpecular: {
    position: 'absolute',
    top: 0,
    left: 28,
    right: 28,
    height: 1,
    backgroundColor: 'rgba(255, 255, 255, 0.14)',
  },
  heroInner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
  },
  heroArtwork: {
    width: 112,
    height: 112,
    borderRadius: 20,
    backgroundColor: GLASS_FILL,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: GLASS_BORDER,
  },
  heroMeta: {
    flex: 1,
    gap: 10,
  },
  pillTag: {
    width: 96,
    height: 20,
    borderRadius: 10,
    backgroundColor: GLASS_FILL,
  },
  heroTitle: {
    width: '88%',
    height: 20,
    borderRadius: 8,
    backgroundColor: GLASS_FILL,
  },
  heroSub: {
    width: '72%',
    height: 13,
    borderRadius: 6,
    backgroundColor: GLASS_FILL_SOFT,
  },
  section: {
    gap: 14,
  },
  sectionHeaderBar: {
    width: 148,
    height: 20,
    borderRadius: 9,
    backgroundColor: GLASS_FILL,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: GLASS_BORDER,
  },
  hzRow: {
    flexDirection: 'row',
    gap: 14,
  },
  squareCardWrap: {
    width: 142,
    gap: 8,
  },
  squareCard: {
    width: 142,
    height: 142,
    borderRadius: 22,
    backgroundColor: 'rgba(22, 22, 30, 0.72)',
    borderWidth: 1,
    borderColor: GLASS_BORDER,
  },
  cardLineLong: {
    width: '84%',
    height: 13,
    borderRadius: 6,
    backgroundColor: GLASS_FILL,
  },
  cardLineShort: {
    width: '56%',
    height: 11,
    borderRadius: 5,
    backgroundColor: GLASS_FILL_SOFT,
  },
  listRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 12,
    borderRadius: 18,
    backgroundColor: 'rgba(22, 22, 30, 0.65)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: GLASS_BORDER,
  },
  listThumb: {
    width: 50,
    height: 50,
    borderRadius: 12,
    backgroundColor: GLASS_FILL,
  },
  listTextCol: {
    flex: 1,
    gap: 7,
  },
});
