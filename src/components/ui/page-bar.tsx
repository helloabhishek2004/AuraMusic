import React, { memo } from 'react';
import { StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, { SharedValue, interpolate, useAnimatedStyle } from 'react-native-reanimated';
import { PressScale } from '@/src/components/ui/press-scale';
import { palette } from '@/src/design/tokens';

export const PAGE_BAR_HEIGHT = 52;

interface PageBarProps {
  title: string;
  /** With a scroll position, the title appears once the large one has scrolled away. */
  scrollY?: SharedValue<number>;
  titleAt?: number;
  right?: React.ReactNode;
}

/** The top bar of a pushed page: back, a title that arrives on scroll, one action. */
export const PageBar = memo(({ title, scrollY, titleAt = 40, right }: PageBarProps) => {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const fill = useAnimatedStyle(() => ({
    opacity: scrollY ? interpolate(scrollY.value, [0, 24], [0, 1], 'clamp') : 0,
  }));
  const titleStyle = useAnimatedStyle(() => ({
    opacity: scrollY ? interpolate(scrollY.value, [titleAt, titleAt + 24], [0, 1], 'clamp') : 1,
  }));

  return (
    <View pointerEvents="box-none" style={[styles.bar, { height: insets.top + PAGE_BAR_HEIGHT, paddingTop: insets.top }]}>
      <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.fill, fill]} />
      <Animated.Text
        style={[styles.title, { top: insets.top }, titleStyle]}
        numberOfLines={1}
        maxFontSizeMultiplier={1.2}
        importantForAccessibility="no"
      >
        {title}
      </Animated.Text>
      <PressScale
        scaleTo={0.9}
        hitSlop={8}
        onPress={() => (router.canGoBack() ? router.back() : router.replace('/(tabs)'))}
        style={styles.back}
        accessibilityRole="button"
        accessibilityLabel="Go back"
      >
        <Ionicons name="chevron-back" size={22} color={palette.ink} style={styles.backGlyph} />
      </PressScale>
      {right}
    </View>
  );
});
PageBar.displayName = 'PageBar';

const styles = StyleSheet.create({
  bar: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
  },
  fill: {
    backgroundColor: 'rgba(16,16,22,0.97)',
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: palette.border,
  },
  title: {
    position: 'absolute',
    left: 92,
    right: 92,
    lineHeight: PAGE_BAR_HEIGHT,
    textAlign: 'center',
    fontFamily: 'Inter_600SemiBold',
    fontSize: 17,
    letterSpacing: -0.2,
    color: palette.ink,
  },
  back: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.10)',
  },
  backGlyph: { marginLeft: -2 },
});
