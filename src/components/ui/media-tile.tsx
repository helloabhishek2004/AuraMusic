import React, { memo } from 'react';
import { StyleProp, StyleSheet, Text, View, ViewStyle } from 'react-native';
import { AuraArtwork } from '@/src/components/ui/aura-artwork';
import { PlayingBars } from '@/src/components/ui/playing-bars';
import { PressScale } from '@/src/components/ui/press-scale';
import { palette } from '@/src/design/tokens';
import * as Haptics from '@/src/utils/haptics';

interface MediaTileProps {
  title: string;
  subtitle?: string;
  artwork: React.ComponentProps<typeof AuraArtwork>['source'];
  kind: 'song' | 'artist' | 'album' | 'playlist';
  width: number;
  onPress: () => void;
  onLongPress?: () => void;
  /** Now playing: shows moving bars on the artwork */
  playing?: boolean;
  /** 0 to 1, for something left part way through */
  progress?: number;
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
}

/** Artwork with a name under it, for shelves and grids. */
export const MediaTile = memo(function MediaTile({
  title, subtitle, artwork, kind, width, onPress, onLongPress, playing = false, progress, accessibilityLabel, style,
}: MediaTileProps) {
  const round = kind === 'artist';
  const corner = round ? width / 2 : 14;
  return (
    <PressScale
      wrapperStyle={[{ width }, style]}
      haptic={Haptics.ImpactFeedbackStyle.Light}
      onPress={onPress}
      onLongPress={onLongPress}
      android_ripple={null}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? [title, subtitle].filter(Boolean).join(', ')}
      accessibilityState={{ selected: playing }}
    >
      <View style={{ width, height: width }}>
        <AuraArtwork
          source={artwork}
          entityName={title}
          entityType={kind}
          style={{ width, height: width, borderRadius: corner }}
          contentFit="cover"
          transition={180}
          cachePolicy="memory-disk"
          borderRadius={corner}
        />
        {playing && (
          <View style={[StyleSheet.absoluteFill, styles.playing, { borderRadius: corner }]}>
            <PlayingBars playing color={palette.ink} />
          </View>
        )}
        {!!progress && progress > 0.01 && (
          <View style={styles.track}>
            <View style={[styles.fill, { width: `${Math.min(1, progress) * 100}%` }]} />
          </View>
        )}
      </View>
      <Text style={[styles.title, round && styles.centred]} numberOfLines={1}>{title}</Text>
      {!!subtitle && <Text style={[styles.subtitle, round && styles.centred]} numberOfLines={1}>{subtitle}</Text>}
    </PressScale>
  );
});

const styles = StyleSheet.create({
  playing: { alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.42)' },
  track: { position: 'absolute', left: 10, right: 10, bottom: 9, height: 3.5, borderRadius: 2, overflow: 'hidden', backgroundColor: 'rgba(0,0,0,0.45)' },
  fill: { height: '100%', borderRadius: 2, backgroundColor: palette.ink },
  title: { fontFamily: 'Inter_500Medium', fontSize: 15, letterSpacing: -0.2, color: palette.ink, marginTop: 9 },
  subtitle: { fontFamily: 'Inter_400Regular', fontSize: 13.5, color: palette.inkMuted, marginTop: 2 },
  centred: { textAlign: 'center' },
});
