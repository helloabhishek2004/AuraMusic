import React, { useEffect, useRef } from 'react';
import { StyleSheet, View } from 'react-native';
import { Image } from 'expo-image';
import Svg, { Defs, RadialGradient, Rect, Stop } from 'react-native-svg';
import Animated, {
  Easing,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withSequence,
  withTiming,
} from 'react-native-reanimated';

interface AnimatedSplashRevealProps {
  visible: boolean;
  reduceMotion?: boolean;
  onReadyToHideNative?: () => void;
  onFinish: () => void;
}

const WHITE_ICON = require('@/assets/images/splash-icon.png');

/**
 * AnimatedSplashReveal
 * Seamless continuation of the native #000000 pure-black white-glyph splash:
 * - Zero circular Views or background containers around the logo.
 * - Uses a feathered SVG RadialGradient fading completely to stopOpacity="0" for a true soft glow.
 * - Matches Android's SplashScreen icon size so only one continuous transparent white icon is seen.
 */
export const AnimatedSplashReveal = React.memo(function AnimatedSplashReveal({
  visible,
  reduceMotion = false,
  onReadyToHideNative,
  onFinish,
}: AnimatedSplashRevealProps) {
  const containerOpacity = useSharedValue(1);
  const iconScale = useSharedValue(1.0);
  const iconOpacity = useSharedValue(1.0);
  const glowScale = useSharedValue(0.75);
  const glowOpacity = useSharedValue(0);

  const startedRef = useRef(false);
  const finishedRef = useRef(false);

  const notifyFinish = () => {
    if (finishedRef.current) return;
    finishedRef.current = true;
    onFinish();
  };

  useEffect(() => {
    if (!visible || startedRef.current) return;
    startedRef.current = true;

    if (reduceMotion) {
      containerOpacity.value = withDelay(
        180,
        withTiming(0, { duration: 220, easing: Easing.out(Easing.quad) }, (done) => {
          if (done) runOnJS(notifyFinish)();
        })
      );
      return;
    }

    const revealCurve = Easing.bezier(0.22, 1, 0.36, 1);

    // Feathered radial glow blooms subtly behind the single transparent white icon
    glowOpacity.value = withSequence(
      withTiming(0.85, { duration: 420, easing: revealCurve }),
      withTiming(0.25, { duration: 240, easing: Easing.out(Easing.quad) })
    );
    glowScale.value = withTiming(1.18, { duration: 640, easing: revealCurve });

    iconScale.value = withDelay(
      460,
      withTiming(1.04, { duration: 360, easing: Easing.inOut(Easing.cubic) })
    );

    // Smooth fade-out of the pure black canvas + white icon into the Home UI
    containerOpacity.value = withDelay(
      520,
      withTiming(0, { duration: 380, easing: Easing.inOut(Easing.cubic) }, (done) => {
        if (done) runOnJS(notifyFinish)();
      })
    );
  }, [
    visible,
    reduceMotion,
    containerOpacity,
    iconScale,
    iconOpacity,
    glowScale,
    glowOpacity,
  ]);

  const containerStyle = useAnimatedStyle(() => ({
    opacity: containerOpacity.value,
  }));

  const iconStyle = useAnimatedStyle(() => ({
    opacity: iconOpacity.value,
    transform: [{ scale: iconScale.value }],
  }));

  const glowStyle = useAnimatedStyle(() => ({
    opacity: glowOpacity.value,
    transform: [{ scale: glowScale.value }],
  }));

  if (!visible) return null;

  return (
    <Animated.View
      onLayout={onReadyToHideNative}
      pointerEvents="none"
      style={[styles.overlay, containerStyle]}
    >
      <View style={styles.centerStage}>
        <Animated.View style={[styles.glowLayer, glowStyle]} pointerEvents="none">
          <Svg width="280" height="280" viewBox="0 0 280 280">
            <Defs>
              <RadialGradient id="auraSplashGlow" cx="50%" cy="50%" r="50%">
                <Stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.28" />
                <Stop offset="38%" stopColor="#FFFFFF" stopOpacity="0.10" />
                <Stop offset="75%" stopColor="#FFFFFF" stopOpacity="0.02" />
                <Stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
              </RadialGradient>
            </Defs>
            <Rect x="0" y="0" width="280" height="280" fill="url(#auraSplashGlow)" />
          </Svg>
        </Animated.View>
        <Animated.View style={[styles.iconWrap, iconStyle]}>
          <Image
            source={WHITE_ICON}
            style={styles.icon}
            contentFit="contain"
            tintColor="#FFFFFF"
            cachePolicy="memory"
          />
        </Animated.View>
      </View>
    </Animated.View>
  );
});

const styles = StyleSheet.create({
  overlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: '#000000',
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 9999,
  },
  centerStage: {
    width: 280,
    height: 280,
    justifyContent: 'center',
    alignItems: 'center',
  },
  glowLayer: {
    position: 'absolute',
    width: 280,
    height: 280,
    justifyContent: 'center',
    alignItems: 'center',
  },
  iconWrap: {
    width: 176,
    height: 176,
    justifyContent: 'center',
    alignItems: 'center',
  },
  icon: {
    width: '100%',
    height: '100%',
  },
});
