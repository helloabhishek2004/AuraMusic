import React, { memo, useEffect } from 'react';
import { DimensionValue, StyleProp, ViewStyle } from 'react-native';
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import { useReducedMotionPreference } from '@/src/hooks/use-accessibility-preferences';

interface SkeletonProps {
  width: DimensionValue;
  height: number;
  radius?: number;
  style?: StyleProp<ViewStyle>;
}

/** A gently breathing block that holds the place of content still loading. */
export const Skeleton = memo(function Skeleton({ width, height, radius = 8, style }: SkeletonProps) {
  const reduceMotion = useReducedMotionPreference();
  const opacity = useSharedValue(1);

  useEffect(() => {
    if (reduceMotion) return undefined;
    opacity.value = withRepeat(withTiming(0.45, { duration: 900, easing: Easing.inOut(Easing.quad) }), -1, true);
    return () => {
      cancelAnimation(opacity);
      opacity.value = 1;
    };
  }, [opacity, reduceMotion]);

  const breathing = useAnimatedStyle(() => ({ opacity: opacity.value }));
  return (
    <Animated.View
      importantForAccessibility="no-hide-descendants"
      style={[{ width, height, borderRadius: radius, backgroundColor: 'rgba(255,255,255,0.09)' }, style, breathing]}
    />
  );
});
