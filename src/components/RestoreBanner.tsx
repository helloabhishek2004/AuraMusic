import React, { useEffect, useState } from 'react';
import { StyleSheet, View, Text } from 'react-native';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { RestoreValidatorService, RestoreNotice } from '../services/restore-validator.service';
import { useTasteProfileStore } from '../features/taste-profile/store/taste-profile.store';
import { SheetButton } from './ui/glass';
import { MotionSpring } from '../design/motion';
import { palette } from '../design/tokens';

export function RestoreBanner() {
  const insets = useSafeAreaInsets();
  const onboardingCompleted = useTasteProfileStore(s => s.onboardingCompleted);
  const [notice, setNotice] = useState<RestoreNotice>({
    isRestored: false,
    missingDownloadsCount: 0,
    message: null,
  });

  const translateY = useSharedValue(-100);
  const opacity = useSharedValue(0);

  useEffect(() => {
    const unsubscribe = RestoreValidatorService.subscribe((n) => {
      setNotice(n);
      if (n.message) {
        translateY.value = withSpring(0, MotionSpring.SHEET);
        opacity.value = withTiming(1, { duration: 250 });
      } else {
        translateY.value = withTiming(-100, { duration: 200 });
        opacity.value = withTiming(0, { duration: 200 });
      }
    });

    return unsubscribe;
  }, []);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: translateY.value }],
    opacity: opacity.value,
  }));

  if (!notice.message || !onboardingCompleted) return null;

  return (
    <Animated.View
      style={[
        styles.container,
        { top: Math.max(insets.top, 12) + 8 },
        animatedStyle,
      ]}
      pointerEvents="box-none"
    >
      <View style={styles.banner} accessibilityLiveRegion="polite">
        <View style={styles.text}>
          <Text style={styles.title}>Library Restored</Text>
          <Text style={styles.message}>{notice.message}</Text>
        </View>
        <SheetButton label="OK" onPress={() => RestoreValidatorService.dismissNotice()} style={styles.button} />
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  container: { position: 'absolute', left: 16, right: 16, zIndex: 9999 },
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 12,
    paddingLeft: 18,
    borderRadius: 26,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.16)',
    backgroundColor: '#26242E',
  },
  text: { flex: 1 },
  title: { fontFamily: 'Inter_600SemiBold', fontSize: 16, color: palette.ink },
  message: { fontFamily: 'Inter_400Regular', fontSize: 14, lineHeight: 19, color: palette.inkMuted, marginTop: 2 },
  button: { minWidth: 72 },
});
