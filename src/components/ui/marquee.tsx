import React, { memo, useEffect, useState } from 'react';
import { StyleProp, StyleSheet, View, ViewStyle } from 'react-native';
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import { useReducedMotionPreference } from '@/src/hooks/use-accessibility-preferences';

export interface MarqueeProps {
  /** A single line of text. */
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  /** Rest at the beginning before each pass, in ms */
  delay?: number;
  /** ms per pixel */
  speed?: number;
  /** Space between the end of the text and its next copy */
  gap?: number;
  enabled?: boolean;
}

// Text is only ever as wide as its parent, so it is laid out in a very wide one.
const ROOM = 4000;

/** Scrolls a line that does not fit: rest, glide to the start again, rest. */
export const Marquee = memo(({
  children,
  style,
  delay = 3000,
  speed = 26,
  gap = 44,
  enabled = true,
}: MarqueeProps) => {
  const reduceMotion = useReducedMotionPreference();
  const [box, setBox] = useState({ width: 0, height: 0 });
  const [textWidth, setTextWidth] = useState(0);
  const x = useSharedValue(0);

  const overflows = box.width > 0 && textWidth > box.width + 2;
  const moving = overflows && enabled && !reduceMotion;

  useEffect(() => {
    cancelAnimation(x);
    x.value = 0;
    if (!moving) return;
    const distance = textWidth + gap;
    x.value = withRepeat(
      withSequence(
        withDelay(delay, withTiming(-distance, { duration: distance * speed, easing: Easing.inOut(Easing.sin) })),
        withTiming(0, { duration: 0 })
      ),
      -1
    );
    return () => cancelAnimation(x);
  }, [moving, textWidth, delay, speed, gap, x]);

  const slide = useAnimatedStyle(() => ({ transform: [{ translateX: x.value }] }));

  return (
    <View
      style={[styles.container, style]}
      onLayout={({ nativeEvent: { layout } }) => {
        if (Math.abs(layout.width - box.width) > 0.5) setBox({ width: layout.width, height: layout.height });
      }}
    >
      {overflows && moving ? (
        // Keeps the line's height while the moving copies are laid out freely
        <View style={styles.hidden} importantForAccessibility="no-hide-descendants">{children}</View>
      ) : children}
      <Animated.View
        pointerEvents={moving ? 'box-none' : 'none'}
        importantForAccessibility={moving ? 'auto' : 'no-hide-descendants'}
        style={[styles.track, !moving && styles.hidden, slide]}
      >
        <View onLayout={({ nativeEvent: { layout } }) => {
          if (Math.abs(layout.width - textWidth) > 0.5) setTextWidth(layout.width);
        }}>
          {children}
        </View>
        {moving && (
          <View style={{ marginLeft: gap }} importantForAccessibility="no-hide-descendants">{children}</View>
        )}
      </Animated.View>
    </View>
  );
});

Marquee.displayName = 'Marquee';

const styles = StyleSheet.create({
  container: { width: '100%', overflow: 'hidden' },
  track: { position: 'absolute', top: 0, left: 0, width: ROOM, flexDirection: 'row', alignItems: 'center' },
  hidden: { opacity: 0 },
});
