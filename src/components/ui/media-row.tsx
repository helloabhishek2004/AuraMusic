import React, { memo } from 'react';
import { StyleProp, StyleSheet, Text, View, ViewStyle } from 'react-native';
import { AuraArtwork } from '@/src/components/ui/aura-artwork';
import { PlayingBars } from '@/src/components/ui/playing-bars';
import { PressScale } from '@/src/components/ui/press-scale';
import { palette } from '@/src/design/tokens';
import { usePlayerStore } from '@/src/features/player/store/player.store';
import * as Haptics from '@/src/utils/haptics';

interface MediaRowProps {
  title: string;
  subtitle?: React.ReactNode;
  artwork: React.ComponentProps<typeof AuraArtwork>['source'];
  /** Shown instead of the artwork */
  leading?: React.ReactNode;
  kind?: 'song' | 'artist' | 'album' | 'playlist';
  size?: number;
  /** The song now in the player */
  current?: boolean;
  onPress?: () => void;
  onLongPress?: () => void;
  accessibilityLabel?: string;
  accessibilityHint?: string;
  /** Between the title and the artwork's far edge, e.g. a duration */
  detail?: string;
  /** Buttons after the row; they are separate stops for TalkBack */
  children?: React.ReactNode;
  style?: StyleProp<ViewStyle>;
}

const CurrentMark = () => <PlayingBars playing={usePlayerStore((state) => state.isPlaying)} />;

/** One song, artist, album or playlist in a list. */
export const MediaRow = memo(function MediaRow({
  title,
  subtitle,
  artwork,
  leading,
  kind = 'song',
  size = 50,
  current = false,
  onPress,
  onLongPress,
  accessibilityLabel,
  accessibilityHint,
  detail,
  children,
  style,
}: MediaRowProps) {
  const corner = kind === 'artist' ? size / 2 : 10;
  return (
    <View style={[styles.row, style]}>
      <PressScale
        wrapperStyle={styles.fill}
        style={[styles.main, { minHeight: size + 16 }]}
        haptic={Haptics.ImpactFeedbackStyle.Light}
        scaleTo={0.98}
        disabled={!onPress}
        onPress={onPress}
        onLongPress={onLongPress}
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel ?? (typeof subtitle === 'string' ? `${title}, ${subtitle}` : title)}
        accessibilityHint={accessibilityHint}
        accessibilityState={{ selected: current }}
      >
        {leading ?? <AuraArtwork
          source={artwork}
          entityName={title}
          entityType={kind}
          style={{ width: size, height: size, borderRadius: corner }}
          contentFit="cover"
          transition={180}
          cachePolicy="memory-disk"
          borderRadius={corner}
        />}
        <View style={styles.fill}>
          <Text style={[styles.title, current && styles.current]} numberOfLines={1}>{title}</Text>
          {typeof subtitle === 'string'
            ? !!subtitle && <Text style={styles.subtitle} numberOfLines={1}>{subtitle}</Text>
            : subtitle}
        </View>
        {current && <CurrentMark />}
        {!!detail && <Text style={styles.detail}>{detail}</Text>}
      </PressScale>
      {children}
    </View>
  );
});

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
  fill: { flex: 1, minWidth: 0 },
  main: { flexDirection: 'row', alignItems: 'center', gap: 13 },
  title: { fontFamily: 'Inter_500Medium', fontSize: 16, lineHeight: 21, letterSpacing: -0.2, color: palette.ink },
  current: { color: palette.primary },
  subtitle: { fontFamily: 'Inter_400Regular', fontSize: 13.5, lineHeight: 18, color: palette.inkMuted, marginTop: 2 },
  detail: { fontFamily: 'Inter_400Regular', fontSize: 13, color: palette.inkDim, fontVariant: ['tabular-nums'] },
});
