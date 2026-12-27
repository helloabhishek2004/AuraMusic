import React, { memo, useEffect, useRef, useState } from 'react';
import { Keyboard, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LiquidSheet, SheetAction, SheetButton, SheetGroup } from '@/src/components/ui/glass';
import { IconButton } from '@/src/components/ui/icon-button';
import { PressScale } from '@/src/components/ui/press-scale';
import { palette } from '@/src/design/tokens';
import {
  clampCustomSleepMinutes,
  formatSleepTimerRemaining,
  MAX_CUSTOM_SLEEP_MINUTES,
  MIN_CUSTOM_SLEEP_MINUTES,
  SLEEP_TIMER_PRESETS_MINUTES,
  useSleepTimerStore,
} from '@/src/features/player/store/sleep-timer.store';
import * as Haptics from '@/src/utils/haptics';

export const SleepTimerSheet = memo(({ visible, onClose }: { visible: boolean; onClose: () => void }) => {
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

  const statusText = active
    ? mode === 'end_of_track'
      ? 'Stops when this song ends'
      : `${formatSleepTimerRemaining(remainingMs)} left`
    : 'Fades out, then stops the music';

  const handleClose = () => {
    Keyboard.dismiss();
    onClose();
  };

  const handleSelectMinutes = async (minutes: number) => {
    Keyboard.dismiss();
    await setDuration(clampCustomSleepMinutes(minutes) * 60 * 1000);
    onClose();
  };

  const handleStepCustom = (delta: number) => {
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
    await setDuration(mins * 60 * 1000);
    onClose();
  };

  const handleSelectEndOfTrack = async () => {
    Keyboard.dismiss();
    await setEndOfTrack();
    onClose();
  };

  const handleCancelTimer = async () => {
    Keyboard.dismiss();
    await cancel();
    onClose();
  };

  const handleToggleScreenOff = async () => {
    const target = screenOffPermissionGranted ? !turnOffScreen : true;
    await setTurnOffScreen(target);
  };

  const endOfTrack = active && mode === 'end_of_track';

  return (
    <LiquidSheet
      visible={visible}
      onClose={handleClose}
      title="Sleep Timer"
      subtitle={statusText}
      leading={<Ionicons name={active ? 'moon' : 'moon-outline'} size={26} color={active ? palette.primary : palette.ink} />}
    >
      <View style={styles.presets} accessibilityRole="radiogroup">
        {SLEEP_TIMER_PRESETS_MINUTES.map((minutes) => {
          const selected = active && mode === 'duration' && Math.abs(durationMs - minutes * 60_000) < 1500;
          return (
            <PressScale
              key={minutes}
              wrapperStyle={styles.presetSpot}
              style={[styles.preset, selected && styles.presetOn]}
              haptic={Haptics.ImpactFeedbackStyle.Light}
              onPress={() => handleSelectMinutes(minutes)}
              accessibilityRole="radio"
              accessibilityLabel={`${minutes} minutes`}
              accessibilityState={{ checked: selected }}
            >
              <Text style={[styles.presetText, selected && styles.presetTextOn]} maxFontSizeMultiplier={1.3}>{minutes} min</Text>
            </PressScale>
          );
        })}
      </View>

      <View style={styles.custom}>
        <IconButton
          icon="remove"
          label="One minute less"
          disabled={customMinutes <= MIN_CUSTOM_SLEEP_MINUTES}
          onPress={() => handleStepCustom(-1)}
        />
        <Pressable onPress={() => customInputRef.current?.focus()} style={styles.field} accessible={false}>
          <TextInput
            ref={customInputRef}
            value={customText}
            onChangeText={handleCustomTextChange}
            onSubmitEditing={handleApplyCustom}
            keyboardType="number-pad"
            returnKeyType="done"
            maxLength={3}
            selectTextOnFocus
            style={styles.input}
            placeholder="10"
            placeholderTextColor={palette.inkDim}
            maxFontSizeMultiplier={1.3}
            accessibilityLabel="Minutes"
          />
          <Text style={styles.unit} maxFontSizeMultiplier={1.3}>min</Text>
        </Pressable>
        <IconButton
          icon="add"
          label="One minute more"
          disabled={customMinutes >= MAX_CUSTOM_SLEEP_MINUTES}
          onPress={() => handleStepCustom(1)}
        />
        <SheetButton label="Start" onPress={handleApplyCustom} style={styles.start} />
      </View>

      <SheetGroup>
        <SheetAction icon="musical-note-outline" label="When This Song Ends" selected={endOfTrack} onPress={handleSelectEndOfTrack} />
        <SheetAction
          icon="phone-portrait-outline"
          label="Turn Off the Screen Too"
          detail={screenOffPermissionGranted ? 'Locks the phone when the timer ends' : 'Needs permission to lock the screen'}
          selected={turnOffScreen && screenOffPermissionGranted}
          onPress={handleToggleScreenOff}
        />
      </SheetGroup>

      {active && (
        <SheetGroup>
          <SheetAction icon="close-circle-outline" label="Turn Off Timer" destructive onPress={handleCancelTimer} />
        </SheetGroup>
      )}
    </LiquidSheet>
  );
});
SleepTimerSheet.displayName = 'SleepTimerSheet';

const styles = StyleSheet.create({
  presets: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  presetSpot: { flexGrow: 1, flexBasis: '30%' },
  preset: { minHeight: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center', overflow: 'hidden', backgroundColor: 'rgba(255,255,255,0.09)' },
  presetOn: { backgroundColor: palette.ink },
  presetText: { fontFamily: 'Inter_500Medium', fontSize: 16, color: palette.ink },
  presetTextOn: { color: '#17131F' },
  custom: { flexDirection: 'row', alignItems: 'center', gap: 2, paddingLeft: 4, borderRadius: 28, backgroundColor: 'rgba(255,255,255,0.07)' },
  field: { flex: 1, minHeight: 52, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5 },
  input: { minWidth: 38, paddingVertical: 0, textAlign: 'right', fontFamily: 'Inter_600SemiBold', fontSize: 19, color: palette.ink, fontVariant: ['tabular-nums'] },
  unit: { fontFamily: 'Inter_400Regular', fontSize: 16, color: palette.inkMuted },
  start: { minWidth: 88 },
});
