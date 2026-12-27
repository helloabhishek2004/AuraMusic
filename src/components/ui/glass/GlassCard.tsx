import React, { memo } from 'react';
import { StyleProp, StyleSheet, View, ViewStyle } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { radius as radii } from '@/src/design/tokens';

interface GlassCardProps {
  children?: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  radius?: number;
  /** The current or chosen item */
  selected?: boolean;
  /** Skip the light on top, for rows repeated many times */
  flat?: boolean;
}

/**
 * Glass for content that scrolls. It has the same rim and light as the floating glass, but no
 * blur: there is nothing behind it to blur, and blurring moving cards costs frames and battery.
 */
export const GlassCard = memo(function GlassCard({
  children,
  style,
  radius = radii.lg,
  selected = false,
  flat = false,
}: GlassCardProps) {
  return (
    <View style={[styles.card, { borderRadius: radius }, selected && styles.selected, style]}>
      {!flat && (
        <LinearGradient
          pointerEvents="none"
          colors={['rgba(255,255,255,0.07)', 'rgba(255,255,255,0)']}
          style={styles.light}
        />
      )}
      <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.rim, { borderRadius: radius }]} />
      {children}
    </View>
  );
});

const styles = StyleSheet.create({
  card: { overflow: 'hidden', backgroundColor: 'rgba(255,255,255,0.065)' },
  selected: { backgroundColor: 'rgba(255,255,255,0.13)' },
  light: { position: 'absolute', top: 0, left: 0, right: 0, height: 72 },
  rim: {
    borderWidth: StyleSheet.hairlineWidth * 2,
    borderTopColor: 'rgba(255,255,255,0.20)',
    borderLeftColor: 'rgba(255,255,255,0.09)',
    borderRightColor: 'rgba(255,255,255,0.09)',
    borderBottomColor: 'rgba(255,255,255,0.05)',
  },
});
