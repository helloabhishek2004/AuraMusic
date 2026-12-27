import React, { memo, useEffect } from 'react';
import { StyleSheet, Text, View, type TextStyle } from 'react-native';
import Animated, {
  Easing,
  FadeIn,
  cancelAnimation,
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import { AuraArtwork } from '@/src/components/ui/aura-artwork';
import { palette } from '@/src/design/tokens';
import type { OnboardingArtist } from '@/src/features/taste-profile/types/taste-profile';

const SETTLE = { damping: 22, stiffness: 170, mass: 0.9 };

/** Rises, grows and fades in, a little after the one before it. */
export function riseIn(order: number, reduceMotion: boolean, { from = 26, scale = 1, delay = 90, gap = 60 } = {}) {
  if (reduceMotion) return FadeIn.duration(200);
  const wait = delay + order * gap;
  return () => {
    'worklet';
    return {
      initialValues: { opacity: 0, transform: [{ translateY: from }, { scale }] },
      animations: {
        opacity: withDelay(wait, withTiming(1, { duration: 300 })),
        transform: [
          { translateY: withDelay(wait, withSpring(0, SETTLE)) },
          { scale: withDelay(wait, withSpring(1, SETTLE)) },
        ],
      },
    };
  };
}

/** Text that arrives word by word, or letter by letter. Screen readers get it whole. */
export const RisingText = memo(({ text, by = 'word', style, delay = 60, gap = 45, reduceMotion }: {
  text: string;
  by?: 'word' | 'letter';
  style: TextStyle;
  delay?: number;
  gap?: number;
  reduceMotion: boolean;
}) => {
  let order = 0;
  return (
    <View accessible accessibilityRole="header" accessibilityLabel={text.replace(/\n/g, ' ')}>
      {text.split('\n').map((line, row) => (
        <View key={row} style={styles.line}>
          {(by === 'letter' ? [...line] : line.split(' ')).map((part, at, parts) => (
            <Animated.View key={at} entering={riseIn(order++, reduceMotion, { from: 18, delay, gap })}>
              <Text style={style} maxFontSizeMultiplier={1.3}>
                {by === 'word' && at < parts.length - 1 ? `${part}\u00A0` : part}
              </Text>
            </Animated.View>
          ))}
        </View>
      ))}
    </View>
  );
});
RisingText.displayName = 'RisingText';

const Bar = memo(({ at, run }: { at: number; run: boolean }) => {
  const level = useSharedValue(0.3);
  useEffect(() => {
    if (!run) return;
    const up = 260 + ((at * 97) % 170);
    level.value = withDelay(at * 80, withRepeat(withSequence(
      withTiming(0.55 + ((at * 37) % 45) / 100, { duration: up, easing: Easing.inOut(Easing.sin) }),
      withTiming(0.22, { duration: up + 60, easing: Easing.inOut(Easing.sin) })
    ), -1, true));
    return () => cancelAnimation(level);
  }, [at, level, run]);
  const motion = useAnimatedStyle(() => ({ transform: [{ scaleY: level.value }] }));
  return <Animated.View style={[styles.bar, motion]} />;
});
Bar.displayName = 'Bar';

/** Level bars that move like a song is playing, shown while the library is set up. */
export const LevelBars = memo(({ still }: { still: boolean }) => (
  <View style={styles.bars} importantForAccessibility="no-hide-descendants">
    {[0, 1, 2, 3, 4].map((at) => <Bar key={at} at={at} run={!still} />)}
  </View>
));
LevelBars.displayName = 'LevelBars';

/** Where the chosen artists sit around the middle of the page, as shares of its size. */
const PLACES = [
  { x: -0.31, y: -0.30, size: 92 },
  { x: 0.30, y: -0.25, size: 78 },
  { x: -0.02, y: -0.38, size: 66 },
  { x: 0.29, y: 0.27, size: 96 },
  { x: -0.29, y: 0.25, size: 74 },
  { x: 0.01, y: 0.36, size: 64 },
] as const;

const Floating = memo(({ artist, at, width, height, drift, reduceMotion }: {
  artist: OnboardingArtist;
  at: number;
  width: number;
  height: number;
  drift: SharedValue<number>;
  reduceMotion: boolean;
}) => {
  const { x, y, size } = PLACES[at];
  const arrived = useSharedValue(reduceMotion ? 1 : 0);
  useEffect(() => {
    if (!reduceMotion) arrived.value = withDelay(500 + at * 170, withSpring(1, { damping: 15, stiffness: 90 }));
  }, [arrived, at, reduceMotion]);
  const motion = useAnimatedStyle(() => {
    const out = arrived.value;
    const sway = Math.sin(drift.value * Math.PI * 2 + at * 1.7) * 7;
    return {
      opacity: interpolate(out, [0, 0.5], [0, 1], 'clamp'),
      transform: [
        { translateX: x * width * out },
        { translateY: y * height * out + sway },
        { scale: 0.3 + 0.7 * out },
      ],
    };
  });
  return (
    <Animated.View style={[styles.floating, { width: size, height: size, marginLeft: -size / 2, marginTop: -size / 2 }, motion]}>
      <AuraArtwork source={artist.artworkUrl} entityName={artist.name} entityType="artist" borderRadius={size / 2} style={StyleSheet.absoluteFill} />
    </Animated.View>
  );
});
Floating.displayName = 'Floating';

/** The artists just chosen, gathering around the welcome. */
export const ArtistOrbit = memo(({ artists, width, height, reduceMotion }: {
  artists: OnboardingArtist[];
  width: number;
  height: number;
  reduceMotion: boolean;
}) => {
  const drift = useSharedValue(0);
  useEffect(() => {
    if (reduceMotion) return;
    drift.value = withRepeat(withTiming(1, { duration: 9000, easing: Easing.linear }), -1);
    return () => cancelAnimation(drift);
  }, [drift, reduceMotion]);
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none" importantForAccessibility="no-hide-descendants">
      {artists.filter((artist) => artist.artworkUrl).slice(0, PLACES.length).map((artist, at) => (
        <Floating key={artist.id || artist.name} artist={artist} at={at} width={width} height={height} drift={drift} reduceMotion={reduceMotion} />
      ))}
    </View>
  );
});
ArtistOrbit.displayName = 'ArtistOrbit';

const styles = StyleSheet.create({
  line: { flexDirection: 'row', flexWrap: 'wrap' },
  bars: { height: 44, flexDirection: 'row', alignItems: 'center', gap: 6 },
  bar: { width: 6, height: 44, borderRadius: 3, backgroundColor: palette.ink },
  floating: { position: 'absolute', left: '50%', top: '50%' },
});
