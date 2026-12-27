import React from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { palette, sheet } from '@/src/design/tokens';
import { PressScale } from '@/src/components/ui/press-scale';
import * as Haptics from '@/src/utils/haptics';

/** Plain explanatory copy inside a sheet. */
export function SheetText({ children }: { children: React.ReactNode }) {
  return <Text style={styles.copy}>{children}</Text>;
}

type IconName = React.ComponentProps<typeof Ionicons>['name'];

/** A rounded group of rows with hairlines between them. */
export function SheetGroup({ children }: { children: React.ReactNode }) {
  const rows = React.Children.toArray(children);
  return (
    <View style={styles.group}>
      {rows.map((row, index) => (
        <React.Fragment key={index}>
          {index > 0 && <View style={styles.divider} />}
          {row}
        </React.Fragment>
      ))}
    </View>
  );
}

export function SheetAction({
  icon,
  leading,
  label,
  detail,
  onPress,
  destructive = false,
  selected,
  disabled = false,
  busy = false,
  color,
}: {
  icon?: IconName;
  /** Custom icon, used instead of `icon` */
  leading?: React.ReactNode;
  label: string;
  detail?: string;
  onPress: () => void;
  destructive?: boolean;
  /** Set for choices; shows a tick on the chosen one */
  selected?: boolean;
  disabled?: boolean;
  busy?: boolean;
  color?: string;
}) {
  const ink = destructive ? palette.coral : palette.ink;
  return (
    <Pressable
      accessibilityRole={selected === undefined ? 'button' : 'radio'}
      accessibilityLabel={detail ? `${label}, ${detail}` : label}
      accessibilityState={{ disabled: disabled || busy, busy, checked: selected }}
      disabled={disabled || busy}
      onPress={() => {
        Haptics.impactAsync(destructive ? Haptics.ImpactFeedbackStyle.Medium : Haptics.ImpactFeedbackStyle.Light);
        onPress();
      }}
      style={({ pressed }) => [styles.action, pressed && styles.pressed, disabled && styles.disabled]}
    >
      <View style={styles.icon}>
        {leading ?? (icon && <Ionicons name={icon} size={22} color={color ?? (selected ? palette.primary : ink)} />)}
      </View>
      <View style={styles.text}>
        <Text style={[styles.label, { color: ink }]}>{label}</Text>
        {detail && <Text style={styles.detail}>{detail}</Text>}
      </View>
      {busy ? (
        <ActivityIndicator size="small" color={palette.primary} />
      ) : selected ? (
        <Ionicons name="checkmark" size={22} color={palette.primary} />
      ) : null}
    </Pressable>
  );
}

export function SheetButton({
  label,
  onPress,
  kind = 'secondary',
  disabled = false,
  busy = false,
  style,
}: {
  label: string;
  onPress: () => void;
  kind?: 'primary' | 'secondary' | 'destructive';
  disabled?: boolean;
  busy?: boolean;
  style?: { flex?: number; minWidth?: number; width?: '100%' };
}) {
  return (
    <PressScale
      wrapperStyle={style}
      style={[styles.button, styles[kind], disabled && styles.disabled]}
      scaleTo={0.97}
      haptic={kind === 'secondary' ? Haptics.ImpactFeedbackStyle.Light : Haptics.ImpactFeedbackStyle.Medium}
      disabled={disabled || busy}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: disabled || busy, busy }}
    >
      {busy ? (
        <ActivityIndicator size="small" color={palette.ink} />
      ) : (
        <Text style={[styles.buttonText, kind === 'destructive' && { color: palette.coral }]}>{label}</Text>
      )}
    </PressScale>
  );
}

const styles = StyleSheet.create({
  copy: {
    fontFamily: 'Inter_400Regular',
    fontSize: 15,
    lineHeight: 22,
    color: palette.inkMuted,
    paddingHorizontal: 4,
  },
  group: {
    borderRadius: sheet.innerRadius,
    overflow: 'hidden',
    backgroundColor: 'rgba(255,255,255,0.07)',
  },
  divider: { height: StyleSheet.hairlineWidth, marginLeft: 56, backgroundColor: 'rgba(255,255,255,0.14)' },
  action: {
    minHeight: sheet.rowHeight,
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    paddingHorizontal: 16,
    gap: 14,
  },
  pressed: { backgroundColor: 'rgba(255,255,255,0.12)' },
  disabled: { opacity: 0.4 },
  icon: { width: 26, alignItems: 'center' },
  text: { flex: 1, gap: 1 },
  label: { fontFamily: 'Inter_500Medium', fontSize: 16, lineHeight: 22 },
  detail: { fontFamily: 'Inter_400Regular', fontSize: 13, lineHeight: 18, color: palette.inkMuted },
  button: {
    minHeight: sheet.rowHeight,
    borderRadius: sheet.rowHeight / 2,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
    paddingHorizontal: 18,
    overflow: 'hidden',
  },
  primary: { backgroundColor: palette.primaryMid },
  secondary: { backgroundColor: 'rgba(255,255,255,0.12)' },
  destructive: { backgroundColor: 'rgba(255,122,138,0.18)' },
  buttonText: { fontFamily: 'Inter_500Medium', fontSize: 16, lineHeight: 22, color: palette.ink, textAlign: 'center' },
});
