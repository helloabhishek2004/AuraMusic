import React, { memo, useEffect } from 'react';
import { Pressable, StyleProp, StyleSheet, ViewStyle } from 'react-native';
import Animated, {
  interpolate,
  interpolateColor,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';
import { MotionSpring } from '@/src/design/motion';
import { palette } from '@/src/design/tokens';
import { useReducedMotionPreference } from '@/src/hooks/use-accessibility-preferences';
import * as Haptics from '@/src/utils/haptics';

export interface LiquidToggleProps {
  value: boolean;
  onChange: (value: boolean) => void;
  accessibilityLabel: string;
  accessibilityHint?: string;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
}

const TRACK_WIDTH = 52;
const TRACK_HEIGHT = 31;
const THUMB = 27;
const STRETCH = 6;
const GAP = 2;
const TRAVEL = TRACK_WIDTH - THUMB - GAP * 2;

/** The one switch. The thumb stretches under the finger and glides across. */
export const LiquidToggle = memo(function LiquidToggle({
  value,
  onChange,
  accessibilityLabel,
  accessibilityHint,
  disabled = false,
  style,
}: LiquidToggleProps) {
  const reduceMotion = useReducedMotionPreference();
  const on = useSharedValue(value ? 1 : 0);
  const pressed = useSharedValue(0);

  useEffect(() => {
    const target = value ? 1 : 0;
    on.value = reduceMotion ? target : withSpring(target, MotionSpring.SHEET);
  }, [on, reduceMotion, value]);

  const track = useAnimatedStyle(() => ({
    backgroundColor: interpolateColor(on.value, [0, 1], ['rgba(255,255,255,0.18)', palette.primaryMid]),
  }));
  const thumb = useAnimatedStyle(() => ({
    width: THUMB + pressed.value * STRETCH,
    transform: [{ translateX: interpolate(on.value, [0, 1], [0, TRAVEL - pressed.value * STRETCH]) }],
  }));
  const press = (to: number) => {
    if (!reduceMotion) pressed.value = withSpring(to, MotionSpring.PRESS);
  };

  return (
    <Pressable
      onPress={() => {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
        onChange(!value);
      }}
      onPressIn={() => press(1)}
      onPressOut={() => press(0)}
      disabled={disabled}
      accessibilityRole="switch"
      accessibilityLabel={accessibilityLabel}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ checked: value, disabled }}
      hitSlop={{ top: 9, bottom: 9, left: 12, right: 12 }}
      style={[disabled && styles.disabled, style]}
    >
      <Animated.View style={[styles.track, track]}>
        <Animated.View style={[styles.thumb, thumb]} />
      </Animated.View>
    </Pressable>
  );
});

const styles = StyleSheet.create({
  disabled: { opacity: 0.45 },
  track: { width: TRACK_WIDTH, height: TRACK_HEIGHT, borderRadius: TRACK_HEIGHT / 2, padding: GAP },
  thumb: { height: THUMB, borderRadius: THUMB / 2, backgroundColor: '#FFFFFF', elevation: 2 },
});
