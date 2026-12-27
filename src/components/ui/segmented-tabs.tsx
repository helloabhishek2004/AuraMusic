import React, { memo, useCallback, useEffect, useRef, useState } from 'react';
import { ScrollView, StyleProp, StyleSheet, Text, View, ViewStyle } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { PressScale } from '@/src/components/ui/press-scale';
import { MotionSpring } from '@/src/design/motion';
import { palette } from '@/src/design/tokens';
import { useReducedMotionPreference } from '@/src/hooks/use-accessibility-preferences';
import * as Haptics from '@/src/utils/haptics';

interface SegmentedTabsProps<T extends string> {
  tabs: readonly T[];
  selected: T;
  onSelect: (tab: T) => void;
  style?: StyleProp<ViewStyle>;
  /** Side padding, for rows that run to the screen edges */
  inset?: number;
}

/** A row of choices with one light pill that glides to the chosen one. */
function SegmentedTabsBase<T extends string>({ tabs, selected, onSelect, style, inset = 0 }: SegmentedTabsProps<T>) {
  const [frames, setFrames] = useState<Record<string, { x: number; width: number }>>({});
  const scroller = useRef<ScrollView>(null);
  const placed = useRef(false);
  const reduceMotion = useReducedMotionPreference();
  const x = useSharedValue(0);
  const width = useSharedValue(0);
  const frame = frames[selected];

  useEffect(() => {
    if (!frame) return;
    if (!placed.current || reduceMotion) {
      x.value = frame.x;
      width.value = frame.width;
    } else {
      x.value = withSpring(frame.x, MotionSpring.SHEET);
      width.value = withSpring(frame.width, MotionSpring.SHEET);
    }
    placed.current = true;
    scroller.current?.scrollTo({ x: Math.max(0, frame.x - 72), animated: !reduceMotion });
  }, [frame, reduceMotion, width, x]);

  const pill = useAnimatedStyle(() => ({ width: width.value, transform: [{ translateX: x.value }] }));

  const choose = useCallback((tab: T) => {
    if (tab === selected) return;
    Haptics.selectionAsync();
    onSelect(tab);
  }, [onSelect, selected]);

  return (
    <ScrollView
      ref={scroller}
      horizontal
      showsHorizontalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
      style={[styles.scroll, style]}
      contentContainerStyle={{ paddingHorizontal: inset }}
    >
      <View style={styles.row} accessibilityRole="tablist">
        <Animated.View pointerEvents="none" style={[styles.pill, pill]} />
        {tabs.map((tab) => (
          <View
            key={tab}
            onLayout={({ nativeEvent: { layout } }) =>
              setFrames((all) =>
                all[tab]?.x === layout.x && all[tab]?.width === layout.width
                  ? all
                  : { ...all, [tab]: { x: layout.x, width: layout.width } }
              )
            }
          >
            <PressScale
              onPress={() => choose(tab)}
              style={styles.tab}
              hitSlop={{ top: 4, bottom: 4 }}
              android_ripple={null}
              accessibilityRole="tab"
              accessibilityLabel={tab}
              accessibilityState={{ selected: tab === selected }}
            >
              <Text style={[styles.label, tab === selected && styles.chosen]} maxFontSizeMultiplier={1.3}>{tab}</Text>
            </PressScale>
          </View>
        ))}
      </View>
    </ScrollView>
  );
}

export const SegmentedTabs = memo(SegmentedTabsBase) as typeof SegmentedTabsBase;

const styles = StyleSheet.create({
  scroll: { flexGrow: 0 },
  row: {
    flexDirection: 'row',
    padding: 3,
    borderRadius: 22,
    backgroundColor: 'rgba(255,255,255,0.08)',
  },
  pill: {
    position: 'absolute',
    top: 3,
    bottom: 3,
    left: 0,
    borderRadius: 19,
    backgroundColor: palette.ink,
  },
  tab: { minHeight: 38, paddingHorizontal: 17, justifyContent: 'center' },
  label: { fontFamily: 'Inter_600SemiBold', fontSize: 14, color: palette.inkMuted },
  chosen: { color: '#17131F' },
});
