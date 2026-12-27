import React, { useEffect, useRef } from 'react';
import { Image, StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import Animated, {
  Easing,
  ReduceMotion,
  interpolate,
  runOnJS,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';

interface AnimatedSplashRevealProps {
  visible: boolean;
  reduceMotion?: boolean;
  onReadyToHideNative?: () => void;
  onFinish: () => void;
}

/** The logo box and its canvas, in dp. Android's own splash draws the same logo at this size. */
const SIZE = 186;
const CANVAS = 288;
const UNIT = SIZE / 500;
const EDGE = (CANVAS - SIZE) / 2;

/** How bright the unlit logo is. The native splash image is drawn with the same value. */
const UNLIT = 0.18;

const ARCH =
  'M250,85C260,85 270,92 276,102L401,328C409,342 403,358 388,363C380,365 370,363 363,352L250,152L137,352C130,363 120,365 112,363C97,358 91,342 99,328L224,102C230,92 240,85 250,85Z';
const ARCH_TOP = 85 * UNIT;
const ARCH_HEIGHT = 280 * UNIT;

/** Centre, top and bottom of each bar in the 500-unit logo, and how far it is from the middle. */
const BARS = [
  { x: 191, top: 337, bottom: 372, step: 3 },
  { x: 212, top: 315, bottom: 393, step: 2 },
  { x: 233, top: 293, bottom: 416, step: 1 },
  { x: 254, top: 269, bottom: 421, step: 0 },
  { x: 275, top: 293, bottom: 416, step: 1 },
  { x: 296, top: 315, bottom: 393, step: 2 },
  { x: 317, top: 337, bottom: 372, step: 3 },
];

/** Milliseconds. Each part glows first and starts filling a moment later. */
const LEAD = 130;
const BAR_STEP = 90;
const BAR_FILL = 340;
const LEFT_AT = 260;
const RIGHT_AT = 390;
const LEG_FILL = 480;
/** The right leg starts later and is quicker, so both reach the top together. */
const RIGHT_FILL = LEG_FILL - (RIGHT_AT - LEFT_AT);
const FADE_AT = 1160;
const END = 1480;

const ease = Easing.bezier(0.33, 0, 0.2, 1);
const easeFn = ease.factory();

function fillOf(time: number, start: number, length: number) {
  'worklet';
  return easeFn(Math.min(1, Math.max(0, (time - start - LEAD) / length)));
}

function glowOf(time: number, start: number, length: number) {
  'worklet';
  return interpolate(
    time,
    [start, start + LEAD, start + LEAD + length, start + LEAD + length + 260],
    [0, 1, 0.9, 0.4],
    'clamp'
  );
}

interface PartProps {
  clock: SharedValue<number>;
}

function Bar({ clock, bar }: PartProps & { bar: (typeof BARS)[number] }) {
  const start = bar.step * BAR_STEP;
  const height = (bar.bottom - bar.top) * UNIT;
  const glow = useAnimatedStyle(() => ({ opacity: glowOf(clock.value, start, BAR_FILL) }));
  const fill = useAnimatedStyle(() => ({
    transform: [{ translateY: height * (1 - fillOf(clock.value, start, BAR_FILL)) }],
  }));
  const place = { left: (bar.x - 5) * UNIT, top: bar.top * UNIT, height };

  return (
    <>
      <Animated.View style={[styles.bar, styles.barGlow, place, glow]} />
      <View style={[styles.bar, styles.barUnlit, place]}>
        <Animated.View style={[styles.barFill, fill]} />
      </View>
    </>
  );
}

function Leg({ clock, side }: PartProps & { side: 'left' | 'right' }) {
  const right = side === 'right';
  const start = right ? RIGHT_AT : LEFT_AT;
  const length = right ? RIGHT_FILL : LEG_FILL;
  const glow = useAnimatedStyle(() => ({ opacity: glowOf(clock.value, start, length) }));
  // The window slides up while its content slides down, so the light rises through a still logo
  const windowStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: ARCH_HEIGHT * (1 - fillOf(clock.value, start, length)) }],
  }));
  const contentStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: -ARCH_HEIGHT * (1 - fillOf(clock.value, start, length)) }],
  }));

  return (
    <>
      <Animated.View style={[styles.legGlow, right && styles.mirrored, glow]}>
        <Image source={require('@/assets/images/splash-glow.png')} style={styles.legGlowImage} fadeDuration={0} />
      </Animated.View>
      <View style={[styles.leg, right && styles.legRight]}>
        <Animated.View style={[styles.legWindow, windowStyle]}>
          <Animated.View style={contentStyle}>
            <Svg
              width={SIZE / 2}
              height={ARCH_HEIGHT}
              viewBox={`${right ? 250 : 0} 85 250 280`}
            >
              <Path d={ARCH} fill="#FFFFFF" />
            </Svg>
          </Animated.View>
        </Animated.View>
      </View>
    </>
  );
}

/**
 * Takes over from Android's splash, which shows the same logo unlit. The bars light up from the
 * middle outwards and the two legs fill from their feet until they meet at the top.
 */
export const AnimatedSplashReveal = React.memo(function AnimatedSplashReveal({
  visible,
  reduceMotion = false,
  onReadyToHideNative,
  onFinish,
}: AnimatedSplashRevealProps) {
  const systemReduceMotion = useReducedMotion();
  const still = reduceMotion || systemReduceMotion;
  // With reduced motion the logo is simply lit from the start and fades away
  const clock = useSharedValue(still ? FADE_AT : 0);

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
    clock.value = withDelay(
      160,
      withTiming(
        END,
        { duration: still ? END - FADE_AT : END, easing: Easing.linear, reduceMotion: ReduceMotion.Never },
        (done) => {
          if (done) runOnJS(notifyFinish)();
        }
      ),
      ReduceMotion.Never
    );
  }, [visible, still, clock]);

  const overlayStyle = useAnimatedStyle(() => ({
    opacity: interpolate(clock.value, [FADE_AT, END], [1, 0], 'clamp'),
  }));
  const stageStyle = useAnimatedStyle(() => ({
    transform: [{ scale: still ? 1 : interpolate(clock.value, [FADE_AT - 120, END], [1, 1.05], 'clamp') }],
  }));

  if (!visible) return null;

  return (
    <Animated.View onLayout={onReadyToHideNative} pointerEvents="none" style={[styles.overlay, overlayStyle]}>
      <Animated.View style={[styles.stage, stageStyle]}>
        <Svg width={SIZE} height={SIZE} viewBox="0 0 500 500" style={styles.unlitArch}>
          <Path d={ARCH} fill="#FFFFFF" fillOpacity={UNLIT} />
        </Svg>
        <Leg clock={clock} side="left" />
        <Leg clock={clock} side="right" />
        {BARS.map((bar) => (
          <Bar key={bar.x} clock={clock} bar={bar} />
        ))}
      </Animated.View>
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
  stage: {
    width: SIZE,
    height: SIZE,
  },
  unlitArch: {
    position: 'absolute',
  },
  bar: {
    position: 'absolute',
    width: 10 * UNIT,
    borderRadius: 5 * UNIT,
  },
  barUnlit: {
    backgroundColor: `rgba(255,255,255,${UNLIT})`,
    overflow: 'hidden',
  },
  barFill: {
    flex: 1,
    backgroundColor: '#FFFFFF',
    borderRadius: 5 * UNIT,
  },
  barGlow: {
    boxShadow: '0px 0px 14px 1px rgba(255,255,255,0.55)',
  },
  leg: {
    position: 'absolute',
    left: 0,
    top: ARCH_TOP,
    width: SIZE / 2,
    height: ARCH_HEIGHT,
    overflow: 'hidden',
  },
  legRight: {
    left: SIZE / 2,
  },
  legWindow: {
    width: SIZE / 2,
    height: ARCH_HEIGHT,
    overflow: 'hidden',
  },
  legGlow: {
    position: 'absolute',
    left: -EDGE,
    top: -EDGE,
    width: CANVAS,
    height: CANVAS,
  },
  legGlowImage: {
    width: CANVAS,
    height: CANVAS,
  },
  mirrored: {
    transform: [{ scaleX: -1 }],
  },
});
