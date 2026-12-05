import React, { memo, useEffect, useRef, useState } from 'react';
import {
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import Animated, {
  Easing as REasing,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { BlurView } from 'expo-blur';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from '@/src/utils/haptics';
import { MotionTiming } from '@/src/design/motion';
import {
  clampCustomSleepMinutes,
  formatSleepTimerRemaining,
  MAX_CUSTOM_SLEEP_MINUTES,
  MIN_CUSTOM_SLEEP_MINUTES,
  SLEEP_TIMER_PRESETS_MINUTES,
  useSleepTimerStore,
} from '@/src/features/player/store/sleep-timer.store';

interface SleepTimerSheetProps {
  visible: boolean;
  onClose: () => void;
  accentColor: string;
  reduceMotion?: boolean;
}

export const SleepTimerSheet = memo(({
  visible,
  onClose,
  accentColor,
  reduceMotion = false,
}: SleepTimerSheetProps) => {
  const active = useSleepTimerStore((s) => s.active);
  const mode = useSleepTimerStore((s) => s.mode);
  const durationMs = useSleepTimerStore((s) => s.durationMs);
  const remainingMs = useSleepTimerStore((s) => s.remainingMs);
  const turnOffScreen = useSleepTimerStore((s) => s.turnOffScreen);
  const screenOffPermissionGranted = useSleepTimerStore((s) => s.screenOffPermissionGranted);
  const setDuration = useSleepTimerStore((s) => s.setDuration);
  const setEndOfTrack = useSleepTimerStore((s) => s.setEndOfTrack);
  const cancel = useSleepTimerStore((s) => s.cancel);
  const setTurnOffScreen = useSleepTimerStore((s) => s.setTurnOffScreen);

  const [customMinutes, setCustomMinutes] = useState<number>(10);
  const [customText, setCustomText] = useState<string>('10');
  const customInputRef = useRef<TextInput>(null);

  useEffect(() => {
    if (visible && active && mode === 'duration' && durationMs > 0) {
      const mins = clampCustomSleepMinutes(Math.round(durationMs / 60000));
      setCustomMinutes(mins);
      setCustomText(String(mins));
    }
  }, [visible, active, mode, durationMs]);

  const modalTranslateY = useSharedValue(reduceMotion ? 0 : 90);
  const modalOpacity = useSharedValue(0);

  useEffect(() => {
    const duration = reduceMotion ? MotionTiming.REDUCED : MotionTiming.MEDIUM;
    modalTranslateY.value = withTiming(visible ? 0 : reduceMotion ? 0 : 90, {
      duration,
      easing: REasing.out(REasing.quad),
    });
    modalOpacity.value = withTiming(visible ? 1 : 0, {
      duration,
      easing: REasing.out(REasing.quad),
    });
  }, [visible, reduceMotion, modalTranslateY, modalOpacity]);

  const modalStyle = useAnimatedStyle(() => ({
    opacity: modalOpacity.value,
    transform: [{ translateY: modalTranslateY.value }],
  }));

  const backdropStyle = useAnimatedStyle(() => ({
    opacity: modalOpacity.value,
  }));

  const statusText = active
    ? mode === 'end_of_track'
      ? 'Pauses cleanly at end of current track'
      : `${formatSleepTimerRemaining(remainingMs)} remaining`
    : 'Fade out and pause playback automatically';

  const handleClose = () => {
    Keyboard.dismiss();
    onClose();
  };

  const handleSelectMinutes = async (minutes: number) => {
    Keyboard.dismiss();
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    await setDuration(clampCustomSleepMinutes(minutes) * 60 * 1000);
    onClose();
  };

  const handleStepCustom = (delta: number) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    const parsed = parseInt(customText, 10);
    const base = Number.isFinite(parsed) ? parsed : customMinutes;
    const next = clampCustomSleepMinutes(base + delta);
    setCustomMinutes(next);
    setCustomText(String(next));
  };

  const handleCustomTextChange = (text: string) => {
    const cleaned = text.replace(/[^0-9]/g, '');
    setCustomText(cleaned);
    if (cleaned.length > 0) {
      const parsed = parseInt(cleaned, 10);
      if (Number.isFinite(parsed)) {
        setCustomMinutes(clampCustomSleepMinutes(parsed));
      }
    }
  };

  const handleApplyCustom = async () => {
    Keyboard.dismiss();
    const parsed = parseInt(customText, 10);
    const mins = clampCustomSleepMinutes(Number.isFinite(parsed) ? parsed : customMinutes);
    setCustomMinutes(mins);
    setCustomText(String(mins));
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    await setDuration(mins * 60 * 1000);
    onClose();
  };

  const handleSelectEndOfTrack = async () => {
    Keyboard.dismiss();
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    await setEndOfTrack();
    onClose();
  };

  const handleCancelTimer = async () => {
    Keyboard.dismiss();
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    await cancel();
    onClose();
  };

  const handleToggleScreenOff = async () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    const target = screenOffPermissionGranted ? !turnOffScreen : true;
    await setTurnOffScreen(target);
  };

  const screenOffActive = turnOffScreen && screenOffPermissionGranted;

  return (
    <Animated.View
      style={[StyleSheet.absoluteFill, styles.container]}
      pointerEvents={visible ? 'auto' : 'none'}
    >
      <Animated.View style={[StyleSheet.absoluteFill, backdropStyle]}>
        <TouchableOpacity style={StyleSheet.absoluteFill} activeOpacity={1} onPress={handleClose}>
          {Platform.OS === 'ios' && <BlurView intensity={20} tint="dark" style={StyleSheet.absoluteFill} />}
          <View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(0,0,0,0.55)' }]} />
        </TouchableOpacity>
      </Animated.View>

      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={styles.kavWrap}
        pointerEvents="box-none"
      >
        <Animated.View style={[styles.modalCard, modalStyle]}>
          <View style={StyleSheet.absoluteFill} pointerEvents="none">
            {Platform.OS === 'ios' && <BlurView intensity={65} tint="dark" style={StyleSheet.absoluteFill} />}
            <View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(20, 20, 28, 0.96)' }]} />
          </View>

          <ScrollView bounces={false} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
            <View style={styles.header}>
              <View
                style={[
                  styles.iconWrap,
                  { backgroundColor: 'rgba(191,90,242,0.16)', borderColor: 'rgba(191,90,242,0.35)' },
                ]}
              >
                <Ionicons name={active ? 'moon' : 'moon-outline'} size={22} color={accentColor} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.title}>Sleep Timer</Text>
                <Text style={[styles.subtitle, active && { color: accentColor }]}>{statusText}</Text>
              </View>
            </View>

            <View style={styles.body}>
              <View style={styles.presetGrid}>
                {SLEEP_TIMER_PRESETS_MINUTES.map((minutes) => {
                  const targetMs = minutes * 60 * 1000;
                  const isSelected = active && mode === 'duration' && Math.abs(durationMs - targetMs) < 1500;
                  return (
                    <TouchableOpacity
                      key={minutes}
                      onPress={() => handleSelectMinutes(minutes)}
                      style={[
                        styles.presetPill,
                        isSelected && { backgroundColor: 'rgba(191,90,242,0.20)', borderColor: accentColor },
                      ]}
                      accessibilityRole="button"
                      accessibilityLabel={`Sleep timer ${minutes} minutes`}
                    >
                      <Text style={[styles.presetText, isSelected && { color: accentColor }]}>
                        {minutes} min
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              <View style={styles.customCard}>
                <Text style={styles.customLabel}>Custom duration</Text>
                <View style={styles.customRow}>
                  <TouchableOpacity
                    onPress={() => handleStepCustom(-1)}
                    disabled={customMinutes <= MIN_CUSTOM_SLEEP_MINUTES}
                    style={[
                      styles.stepBtn,
                      customMinutes <= MIN_CUSTOM_SLEEP_MINUTES && styles.stepBtnDisabled,
                    ]}
                    accessibilityRole="button"
                    accessibilityLabel="Decrease custom minutes"
                  >
                    <Ionicons name="remove" size={18} color="#FFF" />
                  </TouchableOpacity>

                  <Pressable
                    onPress={() => customInputRef.current?.focus()}
                    style={styles.inputWrap}
                    accessible={false}
                  >
                    <TextInput
                      ref={customInputRef}
                      value={customText}
                      onChangeText={handleCustomTextChange}
                      onSubmitEditing={handleApplyCustom}
                      keyboardType="number-pad"
                      returnKeyType="done"
                      maxLength={3}
                      selectTextOnFocus
                      style={styles.customInput}
                      placeholder="10"
                      placeholderTextColor="rgba(255,255,255,0.35)"
                      accessibilityLabel="Custom sleep timer minutes"
                    />
                    <Text style={styles.unitLabel}>min</Text>
                  </Pressable>

                  <TouchableOpacity
                    onPress={() => handleStepCustom(1)}
                    disabled={customMinutes >= MAX_CUSTOM_SLEEP_MINUTES}
                    style={[
                      styles.stepBtn,
                      customMinutes >= MAX_CUSTOM_SLEEP_MINUTES && styles.stepBtnDisabled,
                    ]}
                    accessibilityRole="button"
                    accessibilityLabel="Increase custom minutes"
                  >
                    <Ionicons name="add" size={18} color="#FFF" />
                  </TouchableOpacity>

                  <TouchableOpacity
                    onPress={handleApplyCustom}
                    style={[styles.applyBtn, { borderColor: accentColor, backgroundColor: 'rgba(191,90,242,0.22)' }]}
                    accessibilityRole="button"
                    accessibilityLabel="Start custom sleep timer"
                  >
                    <Text style={[styles.applyBtnText, { color: '#F2DCFF' }]}>Set</Text>
                  </TouchableOpacity>
                </View>
              </View>

              <TouchableOpacity
                onPress={handleSelectEndOfTrack}
                style={[
                  styles.optionRow,
                  active && mode === 'end_of_track' && { backgroundColor: 'rgba(191,90,242,0.18)', borderColor: accentColor },
                ]}
                accessibilityRole="button"
                accessibilityLabel="Sleep timer end of track"
              >
                <Ionicons
                  name="stop-circle-outline"
                  size={20}
                  color={active && mode === 'end_of_track' ? accentColor : '#FFF'}
                />
                <Text
                  style={[
                    styles.optionText,
                    active && mode === 'end_of_track' && { color: accentColor },
                  ]}
                >
                  End of Track
                </Text>
                {active && mode === 'end_of_track' && (
                  <Ionicons name="checkmark-circle" size={18} color={accentColor} />
                )}
              </TouchableOpacity>

              <TouchableOpacity
                onPress={handleToggleScreenOff}
                style={[
                  styles.optionRow,
                  screenOffActive && { backgroundColor: 'rgba(191,90,242,0.14)', borderColor: 'rgba(191,90,242,0.45)' },
                ]}
                accessibilityRole="switch"
                accessibilityState={{ checked: screenOffActive }}
                accessibilityLabel="Turn off screen when sleep timer ends"
              >
                <Ionicons
                  name="power-outline"
                  size={20}
                  color={screenOffActive ? accentColor : 'rgba(255,255,255,0.85)'}
                />
                <View style={{ flex: 1 }}>
                  <Text style={styles.optionText}>Turn off screen on end</Text>
                  <Text style={styles.optionHint}>
                    {screenOffPermissionGranted
                      ? screenOffActive
                        ? 'Screen turns off & locks on expiry'
                        : 'Playback pauses without locking'
                      : 'Tap to enable Screen Lock permission'}
                  </Text>
                </View>
                <View
                  style={[
                    styles.switchTrack,
                    screenOffActive && { backgroundColor: accentColor, borderColor: accentColor },
                  ]}
                >
                  <View style={[styles.switchThumb, screenOffActive && styles.switchThumbOn]} />
                </View>
              </TouchableOpacity>

              {active && (
                <TouchableOpacity
                  onPress={handleCancelTimer}
                  style={styles.cancelRow}
                  accessibilityRole="button"
                  accessibilityLabel="Turn off sleep timer"
                >
                  <Ionicons name="close-circle-outline" size={20} color="#FF453A" />
                  <Text style={styles.cancelText}>Turn Off Timer</Text>
                </TouchableOpacity>
              )}

              <TouchableOpacity onPress={handleClose} style={styles.closeRow}>
                <Text style={styles.closeText}>Close</Text>
              </TouchableOpacity>
            </View>
          </ScrollView>
        </Animated.View>
      </KeyboardAvoidingView>
    </Animated.View>
  );
});

const styles = StyleSheet.create({
  container: {
    zIndex: 1005,
    justifyContent: 'center',
    alignItems: 'center',
  },
  kavWrap: {
    width: '100%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalCard: {
    width: '86%',
    maxWidth: 356,
    maxHeight: '90%',
    borderRadius: 24,
    overflow: 'hidden',
    borderWidth: 0.75,
    borderColor: 'rgba(255,255,255,0.2)',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 18,
    paddingVertical: 15,
    borderBottomWidth: 0.5,
    borderBottomColor: 'rgba(255,255,255,0.08)',
  },
  iconWrap: {
    width: 40,
    height: 40,
    borderRadius: 13,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    fontSize: 17,
    fontWeight: '800',
    color: '#FFF',
    letterSpacing: -0.4,
  },
  subtitle: {
    fontSize: 12,
    color: 'rgba(255,255,255,0.62)',
    marginTop: 1,
    fontWeight: '500',
  },
  body: {
    paddingHorizontal: 14,
    paddingVertical: 12,
    gap: 8,
  },
  presetGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 7,
  },
  presetPill: {
    width: '31%',
    paddingVertical: 9,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.10)',
    backgroundColor: 'rgba(255,255,255,0.04)',
  },
  presetText: {
    fontSize: 13,
    fontWeight: '700',
    color: 'rgba(255,255,255,0.9)',
  },
  customCard: {
    borderRadius: 15,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.10)',
    backgroundColor: 'rgba(255,255,255,0.04)',
    padding: 10,
    gap: 8,
  },
  customLabel: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.4,
    textTransform: 'uppercase',
    color: 'rgba(255,255,255,0.56)',
  },
  customRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  stepBtn: {
    width: 38,
    height: 38,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.14)',
    backgroundColor: 'rgba(255,255,255,0.08)',
  },
  stepBtnDisabled: {
    opacity: 0.35,
  },
  inputWrap: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    height: 38,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.12)',
    backgroundColor: 'rgba(0,0,0,0.28)',
    paddingHorizontal: 8,
    gap: 4,
  },
  customInput: {
    flex: 1,
    minHeight: 36,
    fontSize: 16,
    fontWeight: '800',
    color: '#FFF',
    textAlign: 'right',
    paddingVertical: 0,
    paddingRight: 4,
    fontVariant: ['tabular-nums'],
  },
  unitLabel: {
    flex: 0.7,
    fontSize: 12,
    fontWeight: '600',
    color: 'rgba(255,255,255,0.52)',
  },
  applyBtn: {
    height: 38,
    paddingHorizontal: 14,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  applyBtnText: {
    fontSize: 13,
    fontWeight: '800',
  },
  optionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 15,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.10)',
    backgroundColor: 'rgba(255,255,255,0.04)',
  },
  optionText: {
    flex: 1,
    fontSize: 14,
    fontWeight: '600',
    color: 'rgba(255,255,255,0.92)',
  },
  optionHint: {
    fontSize: 11,
    color: 'rgba(255,255,255,0.52)',
    marginTop: 1,
  },
  switchTrack: {
    width: 40,
    height: 22,
    borderRadius: 11,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.18)',
    backgroundColor: 'rgba(255,255,255,0.10)',
    justifyContent: 'center',
    paddingHorizontal: 2,
  },
  switchThumb: {
    width: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: 'rgba(255,255,255,0.85)',
  },
  switchThumbOn: {
    alignSelf: 'flex-end',
    backgroundColor: '#FFF',
  },
  cancelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderRadius: 15,
    borderWidth: 0.75,
    borderColor: 'rgba(255,69,58,0.32)',
    backgroundColor: 'rgba(255,69,58,0.10)',
  },
  cancelText: {
    fontSize: 13.5,
    fontWeight: '700',
    color: '#FF453A',
  },
  closeRow: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 6,
  },
  closeText: {
    fontSize: 13,
    fontWeight: '600',
    color: 'rgba(255,255,255,0.58)',
  },
});
