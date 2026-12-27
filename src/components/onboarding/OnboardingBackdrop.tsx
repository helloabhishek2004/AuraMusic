import React, { memo, useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import { palette } from '@/src/design/tokens';

const ART = require('@/assets/images/untitled_blend.jpg');

/**
 * One picture behind every step. It drifts while `vivid`, then softens and
 * settles once there is something to read or choose on top of it.
 */
export const OnboardingBackdrop = memo(({ vivid, reduceMotion }: { vivid: boolean; reduceMotion: boolean }) => {
  const drift = useSharedValue(0);
  const calm = useSharedValue(vivid ? 0 : 1);

  useEffect(() => {
    calm.value = withTiming(vivid ? 0 : 1, { duration: 700, easing: Easing.inOut(Easing.cubic) });
    if (vivid && !reduceMotion) {
      drift.value = withRepeat(withTiming(1, { duration: 14000, easing: Easing.inOut(Easing.sin) }), -1, true);
    } else {
      cancelAnimation(drift);
    }
    return () => cancelAnimation(drift);
  }, [calm, drift, reduceMotion, vivid]);

  const picture = useAnimatedStyle(() => ({
    transform: [{ scale: 1.16 }, { translateX: (drift.value - 0.5) * 44 }, { translateY: (0.5 - drift.value) * 26 }],
  }));
  const soft = useAnimatedStyle(() => ({ opacity: calm.value }));
  const shade = useAnimatedStyle(() => ({ opacity: calm.value * 0.62 }));

  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.base]}>
      <Animated.View style={[StyleSheet.absoluteFill, picture]}>
        <Image source={ART} style={StyleSheet.absoluteFill} contentFit="cover" />
        <Animated.View style={[StyleSheet.absoluteFill, soft]}>
          <Image source={ART} style={StyleSheet.absoluteFill} contentFit="cover" blurRadius={22} />
        </Animated.View>
      </Animated.View>
      <Animated.View style={[StyleSheet.absoluteFill, styles.shade, shade]} />
      <LinearGradient
        colors={['rgba(7,7,12,0.45)', 'rgba(7,7,12,0.12)', 'rgba(7,7,12,0.70)', 'rgba(7,7,12,0.96)']}
        locations={[0, 0.3, 0.72, 1]}
        style={StyleSheet.absoluteFill}
      />
    </View>
  );
});
OnboardingBackdrop.displayName = 'OnboardingBackdrop';

const styles = StyleSheet.create({
  base: { backgroundColor: palette.background, overflow: 'hidden' },
  shade: { backgroundColor: palette.background },
});
