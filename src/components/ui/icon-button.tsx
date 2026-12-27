import React, { memo } from 'react';
import { ActivityIndicator, StyleProp, StyleSheet, ViewStyle } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { PressScale } from '@/src/components/ui/press-scale';
import { palette } from '@/src/design/tokens';
import * as Haptics from '@/src/utils/haptics';

interface IconButtonProps {
  icon: React.ComponentProps<typeof Ionicons>['name'];
  /** What it does, read aloud by TalkBack */
  label: string;
  onPress: () => void;
  size?: number;
  color?: string;
  /** Sits on a glass circle instead of straight on the page */
  round?: boolean;
  busy?: boolean;
  disabled?: boolean;
  selected?: boolean;
  /** Medium for actions that remove or start something; false when the action gives its own feedback */
  haptic?: Haptics.ImpactFeedbackStyle | false;
  style?: StyleProp<ViewStyle>;
}

/** An icon that can be pressed, always with a full-size touch target. */
export const IconButton = memo(function IconButton({
  icon,
  label,
  onPress,
  size = 20,
  color = palette.ink,
  round = false,
  busy = false,
  disabled = false,
  selected,
  haptic = Haptics.ImpactFeedbackStyle.Light,
  style,
}: IconButtonProps) {
  return (
    <PressScale
      scaleTo={0.86}
      haptic={haptic}
      disabled={disabled || busy}
      onPress={onPress}
      hitSlop={round ? 4 : 0}
      android_ripple={null}
      style={[round ? styles.round : styles.plain, disabled && styles.disabled, style]}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ busy, disabled: disabled || busy, selected }}
    >
      {busy ? (
        <ActivityIndicator size="small" color={color} />
      ) : (
        <Ionicons name={icon} size={size} color={color} style={icon === 'play' && styles.play} />
      )}
    </PressScale>
  );
});

const styles = StyleSheet.create({
  plain: { width: 44, height: 48, alignItems: 'center', justifyContent: 'center' },
  round: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.12)',
  },
  disabled: { opacity: 0.4 },
  play: { marginLeft: 2 },
});
