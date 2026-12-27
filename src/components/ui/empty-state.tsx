import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { SheetButton } from '@/src/components/ui/glass';
import { palette } from '@/src/design/tokens';

interface EmptyStateProps {
  icon: React.ComponentProps<typeof Ionicons>['name'];
  title: string;
  text?: string;
  action?: { label: string; onPress: () => void; busy?: boolean };
}

/** What a page shows when it has nothing to list, and the way out of it. */
export function EmptyState({ icon, title, text, action }: EmptyStateProps) {
  return (
    <View style={styles.box} accessibilityLiveRegion="polite">
      <Ionicons name={icon} size={44} color={palette.inkDim} />
      <Text style={styles.title}>{title}</Text>
      {!!text && <Text style={styles.text}>{text}</Text>}
      {action && (
        <View style={styles.action}>
          <SheetButton kind="primary" label={action.label} busy={action.busy} onPress={action.onPress} />
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { alignItems: 'center', paddingVertical: 56, paddingHorizontal: 36 },
  title: { fontFamily: 'Manrope_700Bold', fontSize: 20, letterSpacing: -0.3, color: palette.ink, textAlign: 'center', marginTop: 16 },
  text: { fontFamily: 'Inter_400Regular', fontSize: 15, lineHeight: 21, color: palette.inkMuted, textAlign: 'center', marginTop: 6 },
  action: { marginTop: 22, minWidth: 180 },
});
