import React, { memo, useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  Easing,
  SharedValue,
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import { palette } from '@/src/design/tokens';
import { useReducedMotionPreference } from '@/src/hooks/use-accessibility-preferences';

const OFFSETS = [0, 0.45, 0.8];

const Bar = ({ phase, offset, color }: { phase: SharedValue<number>; offset: number; color: string }) => {
  const style = useAnimatedStyle(() => ({
    transform: [{ scaleY: 0.35 + 0.65 * Math.abs(Math.sin((phase.value + offset) * Math.PI)) }],
  }));
  return <Animated.View style={[styles.bar, { backgroundColor: color }, style]} />;
};

/** Marks the current song in a list. The bars move only while music is playing. */
export const PlayingBars = memo(function PlayingBars({
  playing,
  color = palette.primary,
}: {
  playing: boolean;
  color?: string;
}) {
  const reduceMotion = useReducedMotionPreference();
  const phase = useSharedValue(0);

  useEffect(() => {
    if (!playing || reduceMotion) return undefined;
    phase.value = withRepeat(withTiming(1, { duration: 900, easing: Easing.linear }), -1);
    return () => {
      cancelAnimation(phase);
      phase.value = 0;
    };
  }, [phase, playing, reduceMotion]);

  return (
    <View style={styles.row} importantForAccessibility="no-hide-descendants">
      {OFFSETS.map((offset) => (
        <Bar key={offset} phase={phase} offset={offset} color={color} />
      ))}
    </View>
  );
});

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 2.5, height: 16 },
  bar: { width: 3, height: 15, borderRadius: 1.5 },
});
