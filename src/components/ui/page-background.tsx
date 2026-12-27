import React, { memo } from 'react';
import { StyleSheet, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { palette } from '@/src/design/tokens';
import { hexToRgba } from '@/src/utils/color';

/**
 * The still backdrop behind every page. Nothing here moves, so an idle page draws nothing.
 * `color` (usually from artwork) adds a soft wash at the top.
 */
export const PageBackground = memo(function PageBackground({ color }: { color?: string }) {
  const tinted = !!color && /^#[0-9a-f]{6}$/i.test(color);
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.base]}>
      <LinearGradient
        colors={tinted ? [hexToRgba(color, 0.34), 'transparent'] : ['rgba(255,255,255,0.05)', 'transparent']}
        style={tinted ? styles.wash : styles.light}
      />
    </View>
  );
});

const styles = StyleSheet.create({
  base: { backgroundColor: palette.background },
  light: { height: 280 },
  wash: { height: 460 },
});
