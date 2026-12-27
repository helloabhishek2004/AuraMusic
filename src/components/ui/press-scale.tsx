import React, { memo, useCallback } from 'react';
import {
  GestureResponderEvent,
  Pressable,
  PressableProps,
  StyleProp,
  ViewStyle,
} from 'react-native';
import * as Haptics from '@/src/utils/haptics';
import { MotionSpring } from '@/src/design/motion';
import { useReducedMotionPreference } from '@/src/hooks/use-accessibility-preferences';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withSpring,
} from 'react-native-reanimated';

type PressScaleProps = PressableProps & {
  children: React.ReactNode;
  wrapperStyle?: StyleProp<ViewStyle>;
  scaleTo?: number;
  haptic?: Haptics.ImpactFeedbackStyle | false;
};

function PressScaleComponent({
  children,
  wrapperStyle,
  scaleTo = 0.96,
  haptic = false,
  onPressIn,
  onPressOut,
  onPress,
  disabled,
  ...pressableProps
}: PressScaleProps) {
  const scale = useSharedValue(1);
  const reduceMotion = useReducedMotionPreference();

  const animateTo = useCallback(
    (value: number) => {
      if (reduceMotion) return;
      scale.value = withSpring(value, MotionSpring.PRESS);
    },
    [reduceMotion, scale]
  );

  const handlePressIn = useCallback(
    (event: GestureResponderEvent) => {
      if (!disabled) {
        animateTo(scaleTo);
      }
      onPressIn?.(event);
    },
    [animateTo, disabled, onPressIn, scaleTo]
  );

  // On the press itself, so starting a scroll on a button stays silent
  const handlePress = useCallback(
    (event: GestureResponderEvent) => {
      if (haptic) Haptics.impact(haptic);
      onPress?.(event);
    },
    [haptic, onPress]
  );

  const handlePressOut = useCallback(
    (event: GestureResponderEvent) => {
      if (!disabled) animateTo(1);
      onPressOut?.(event);
    },
    [animateTo, disabled, onPressOut]
  );

  const animatedStyle = useAnimatedStyle(() => {
    return {
      transform: [{ scale: scale.value }],
    };
  });

  return (
    <Animated.View style={[wrapperStyle, animatedStyle]}>
      <Pressable
        {...({ unstable_pressDelay: 90 } as any)}
        {...pressableProps}
        disabled={disabled}
        onPress={onPress ? handlePress : undefined}
        onPressIn={handlePressIn}
        onPressOut={handlePressOut}
        android_ripple={pressableProps.android_ripple !== undefined ? pressableProps.android_ripple : { color: 'rgba(255,255,255,0.08)', borderless: false }}
      >
        {children}
      </Pressable>
    </Animated.View>
  );
}

export const PressScale = memo(PressScaleComponent);

