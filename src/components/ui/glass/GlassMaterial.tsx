import React, { memo } from 'react';
import { StyleSheet, View } from 'react-native';
import { BlurView } from 'expo-blur';
import { LinearGradient } from 'expo-linear-gradient';
import { glassMaterial } from '@/src/design/tokens';
import { hexToRgba } from '@/src/utils/color';
import { CAN_BLUR, useGlassTarget } from './blur-target';

interface GlassMaterialProps {
  /** What the glass floats over: the page, or the whole window */
  over: 'content' | 'window';
  borderRadius: number;
  /** Bigger surfaces read as thicker glass */
  weight?: keyof typeof glassMaterial;
  accentColor?: string;
}

/** The one glass background. Put it first inside a rounded parent with overflow: 'hidden'. */
export const GlassMaterial = memo(function GlassMaterial({
  over,
  borderRadius,
  weight = 'thin',
  accentColor,
}: GlassMaterialProps) {
  const target = useGlassTarget(over);
  const material = glassMaterial[weight];
  const blurs = CAN_BLUR && !!target;

  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, { borderRadius, overflow: 'hidden' }]}>
      {blurs && (
        <BlurView
          intensity={material.blur}
          tint="dark"
          blurTarget={target}
          blurMethod="dimezisBlurViewSdk31Plus"
          style={StyleSheet.absoluteFill}
        />
      )}
      <View style={[StyleSheet.absoluteFill, { backgroundColor: blurs ? material.tint : material.solid }]} />
      {accentColor && (
        <LinearGradient
          colors={[hexToRgba(accentColor, 0.14), 'transparent']}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={StyleSheet.absoluteFill}
        />
      )}
      {/* Light falling on the top of the glass */}
      <LinearGradient
        colors={['rgba(255,255,255,0.11)', 'rgba(255,255,255,0.02)', 'transparent']}
        locations={[0, 0.35, 1]}
        style={StyleSheet.absoluteFill}
      />
      <View style={[StyleSheet.absoluteFill, styles.rim, { borderRadius }]} />
    </View>
  );
});

const styles = StyleSheet.create({
  rim: {
    borderWidth: 1,
    borderTopColor: 'rgba(255,255,255,0.26)',
    borderLeftColor: 'rgba(255,255,255,0.12)',
    borderRightColor: 'rgba(255,255,255,0.12)',
    borderBottomColor: 'rgba(255,255,255,0.07)',
  },
});
