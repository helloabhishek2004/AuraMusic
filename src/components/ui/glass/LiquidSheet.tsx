import React, { Component, useEffect, useMemo, useRef, useState } from 'react';
import {
  Keyboard,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { Gesture, GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler';
import Animated, {
  Easing,
  interpolate,
  runOnJS,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { MotionSpring, MotionTiming } from '@/src/design/motion';
import { palette, sheet } from '@/src/design/tokens';
import { useReducedMotionPreference } from '@/src/hooks/use-accessibility-preferences';
import * as Haptics from '@/src/utils/haptics';
import { GlassMaterial } from './GlassMaterial';
import { closeDuration, rubberBand, shouldDismiss } from './sheet-motion';

export interface LiquidSheetProps {
  visible: boolean;
  onClose: () => void;
  /** Runs once the sheet has fully left the screen */
  onClosed?: () => void;
  title?: string;
  subtitle?: string;
  /** Artwork or icon shown beside the title */
  leading?: React.ReactNode;
  /** Shows a round close button in the header */
  closeButton?: boolean;
  /** false: only the sheet's own buttons can close it */
  dismissible?: boolean;
  /** Full-width, near full-height sheet whose children bring their own list */
  tall?: boolean;
  accentColor?: string;
  children: React.ReactNode;
}

/** Keeps the last real value, so a sheet's subject survives being cleared as it closes. */
export function useLastValue<T>(value: T | null | undefined): T | null | undefined {
  const [last, setLast] = useState(value);
  if (value != null && value !== last) setLast(value);
  return value ?? last;
}

/** Holds the last visible content so nothing blanks out while the sheet slides away. */
class SheetContent extends Component<{ visible: boolean; children: React.ReactNode }> {
  shouldComponentUpdate(next: { visible: boolean }) {
    return next.visible;
  }
  render() {
    return this.props.children;
  }
}

/** How much of the screen's bottom the keyboard covers. Android leaves the button bar out of its number. */
function useKeyboardCover(active: boolean, bottomInset: number) {
  const [cover, setCover] = useState(0);
  useEffect(() => {
    if (!active) return;
    const ios = Platform.OS === 'ios';
    const show = Keyboard.addListener(ios ? 'keyboardWillShow' : 'keyboardDidShow', (event) => {
      setCover(event.endCoordinates.height + (ios ? 0 : bottomInset));
    });
    const hide = Keyboard.addListener(ios ? 'keyboardWillHide' : 'keyboardDidHide', () => setCover(0));
    return () => {
      show.remove();
      hide.remove();
      setCover(0);
    };
  }, [active, bottomInset]);
  return cover;
}

export function LiquidSheet({
  visible,
  onClose,
  onClosed,
  title,
  subtitle,
  leading,
  closeButton = false,
  dismissible = true,
  tall = false,
  accentColor,
  children,
}: LiquidSheetProps) {
  const insets = useSafeAreaInsets();
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const reduceMotion = useReducedMotionPreference();
  const [mounted, setMounted] = useState(visible);
  const [measured, setMeasured] = useState(false);
  if (visible && !mounted) setMounted(true);

  const keyboard = useKeyboardCover(mounted, insets.bottom);
  const lift = useSharedValue(0);
  useEffect(() => {
    lift.value = withTiming(keyboard, { duration: reduceMotion ? 0 : MotionTiming.STANDARD, easing: Easing.out(Easing.cubic) });
  }, [keyboard, lift, reduceMotion]);

  const height = useSharedValue(windowHeight);
  const offset = useSharedValue(windowHeight);
  const fade = useSharedValue(0);
  const flick = useSharedValue(0);
  const scrollY = useSharedValue(0);
  const canDrag = useSharedValue(false);

  useEffect(() => {
    if (!mounted) return;
    if (visible) {
      if (!measured) return;
      flick.value = 0;
      fade.value = withTiming(1, { duration: reduceMotion ? MotionTiming.REDUCED : MotionTiming.STANDARD });
      offset.value = reduceMotion ? 0 : withSpring(0, MotionSpring.SHEET);
      return;
    }
    const duration = reduceMotion
      ? MotionTiming.REDUCED
      : closeDuration(height.value - offset.value, flick.value);
    fade.value = withTiming(0, { duration });
    if (!reduceMotion) {
      offset.value = withTiming(height.value, { duration, easing: Easing.out(Easing.quad) });
    }
    // A timer rather than the animation's own callback, so a dropped callback can't leave the sheet stuck
    const timer = setTimeout(() => {
      setMounted(false);
      setMeasured(false);
      onClosed?.();
    }, duration + 30);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, mounted, measured, reduceMotion]);

  const visibleRef = useRef(visible);
  useEffect(() => {
    visibleRef.current = visible;
  }, [visible]);

  const scrollGesture = useMemo(() => Gesture.Native(), []);
  const close = () => {
    if (dismissible) onClose();
  };
  const dragClose = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    onClose();
    // Some sheets step back a page instead of closing, so return to rest if still open
    setTimeout(() => {
      if (visibleRef.current) offset.value = withSpring(0, MotionSpring.SHEET);
    }, 60);
  };

  const pan = Gesture.Pan()
    .activeOffsetY([-10, 10])
    .failOffsetX([-24, 24])
    .simultaneousWithExternalGesture(scrollGesture)
    .onStart(() => {
      canDrag.value = scrollY.value <= 0;
    })
    .onUpdate((event) => {
      if (!canDrag.value) return;
      if (event.translationY >= 0) {
        offset.value = dismissible ? event.translationY : rubberBand(event.translationY, height.value * 0.3);
      } else {
        offset.value = -rubberBand(-event.translationY, 60);
      }
    })
    .onEnd((event) => {
      if (!canDrag.value) return;
      if (dismissible && shouldDismiss(offset.value, event.velocityY, height.value)) {
        flick.value = Math.max(0, event.velocityY);
        runOnJS(dragClose)();
      } else {
        offset.value = withSpring(0, { ...MotionSpring.SHEET, velocity: event.velocityY });
      }
    });

  const onScroll = useAnimatedScrollHandler((event) => {
    scrollY.value = event.contentOffset.y;
  });

  const scrimStyle = useAnimatedStyle(() => ({
    opacity: fade.value * interpolate(offset.value, [0, height.value], [1, 0.2], 'clamp'),
  }));
  const dockStyle = useAnimatedStyle(() => ({ paddingBottom: lift.value }));
  const sheetStyle = useAnimatedStyle(() => ({
    opacity: reduceMotion ? fade.value : 1,
    transform: [{ translateY: offset.value }],
  }));

  if (!mounted) return null;

  const gap = tall ? 0 : sheet.margin;
  const bottomGap = tall ? 0 : keyboard > 0 ? sheet.margin : Math.max(insets.bottom, sheet.margin);
  const maxHeight = windowHeight - keyboard - insets.top - bottomGap - (tall ? 12 : 24);
  const shape = tall
    ? { borderTopLeftRadius: sheet.radius, borderTopRightRadius: sheet.radius }
    : { borderRadius: sheet.radius };

  const header = (
    <SheetContent visible={visible}>
    <View style={styles.header}>
      <View style={[styles.handle, !dismissible && styles.hidden]} />
      {(title || leading) && (
        <View style={styles.titleRow}>
          {leading}
          <View style={styles.titleText}>
            {title && <Text accessibilityRole="header" numberOfLines={2} style={styles.title}>{title}</Text>}
            {subtitle && <Text numberOfLines={2} style={styles.subtitle}>{subtitle}</Text>}
          </View>
          {closeButton && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close"
              hitSlop={8}
              onPress={close}
              style={({ pressed }) => [styles.close, pressed && styles.closePressed]}
            >
              <Ionicons name="close" size={18} color={palette.ink} />
            </Pressable>
          )}
        </View>
      )}
    </View>
    </SheetContent>
  );

  return (
    <Modal
      visible
      transparent
      statusBarTranslucent
      navigationBarTranslucent
      animationType="none"
      onRequestClose={close}
    >
      <GestureHandlerRootView style={StyleSheet.absoluteFill}>
        <Animated.View style={[StyleSheet.absoluteFill, styles.scrim, scrimStyle]}>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={close}
            accessible={dismissible}
            accessibilityRole="button"
            accessibilityLabel="Dismiss"
          />
        </Animated.View>
        <Animated.View pointerEvents="box-none" style={[styles.dock, dockStyle]}>
          <Animated.View
            accessibilityViewIsModal
            onLayout={(event) => {
              const next = event.nativeEvent.layout.height + bottomGap;
              height.value = next;
              if (!measured) {
                offset.value = reduceMotion ? 0 : next;
                setMeasured(true);
              }
            }}
            style={[
              styles.sheet,
              shape,
              { width: Math.min(windowWidth - gap * 2, sheet.maxWidth), marginBottom: bottomGap, maxHeight },
              tall && { height: maxHeight },
              sheetStyle,
            ]}
          >
            <GlassMaterial
              over="window"
              weight="thick"
              borderRadius={sheet.radius}
              accentColor={accentColor}
            />
            {tall ? (
              <>
                <GestureDetector gesture={pan}>
                  <View collapsable={false}>{header}</View>
                </GestureDetector>
                <View style={styles.fill}>
                  <SheetContent visible={visible}>{children}</SheetContent>
                </View>
              </>
            ) : (
              <GestureDetector gesture={pan}>
                <View collapsable={false} style={styles.shrink}>
                  {header}
                  <GestureDetector gesture={scrollGesture}>
                    <Animated.ScrollView
                      bounces={false}
                      overScrollMode="never"
                      keyboardShouldPersistTaps="handled"
                      showsVerticalScrollIndicator={false}
                      onScroll={onScroll}
                      scrollEventThrottle={16}
                      style={styles.shrink}
                      contentContainerStyle={styles.body}
                    >
                      <SheetContent visible={visible}>{children}</SheetContent>
                    </Animated.ScrollView>
                  </GestureDetector>
                </View>
              </GestureDetector>
            )}
          </Animated.View>
        </Animated.View>
      </GestureHandlerRootView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  scrim: { backgroundColor: 'rgba(0,0,0,0.42)' },
  dock: { flex: 1, justifyContent: 'flex-end' },
  sheet: { alignSelf: 'center', overflow: 'hidden' },
  shrink: { flexShrink: 1 },
  fill: { flex: 1 },
  hidden: { opacity: 0 },
  header: { paddingTop: 8 },
  handle: {
    alignSelf: 'center',
    width: 36,
    height: 5,
    borderRadius: 3,
    backgroundColor: 'rgba(255,255,255,0.32)',
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingHorizontal: sheet.padding + 4,
    paddingTop: 14,
    paddingBottom: 6,
  },
  titleText: { flex: 1, gap: 2 },
  title: {
    fontFamily: 'Manrope_700Bold',
    fontSize: 20,
    lineHeight: 26,
    letterSpacing: -0.3,
    color: palette.ink,
  },
  subtitle: { fontFamily: 'Inter_400Regular', fontSize: 14, lineHeight: 19, color: palette.inkMuted },
  close: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.12)',
  },
  closePressed: { backgroundColor: 'rgba(255,255,255,0.24)' },
  body: { padding: sheet.padding, paddingTop: 10, gap: 12 },
});
