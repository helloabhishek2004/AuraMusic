import React, { memo, useEffect } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { AuraArtwork } from '@/src/components/ui/aura-artwork';
import { PressScale } from '@/src/components/ui/press-scale';
import { palette } from '@/src/design/tokens';
import type { OnboardingArtist } from '@/src/features/taste-profile/types/taste-profile';

/** A tick that springs in when chosen. */
const Tick = memo(({ on, style }: { on: boolean; style?: any }) => {
  const shown = useSharedValue(on ? 1 : 0);
  useEffect(() => {
    shown.value = withSpring(on ? 1 : 0, { damping: 20, stiffness: 320 });
  }, [on, shown]);
  const motion = useAnimatedStyle(() => ({
    opacity: Math.min(1, Math.max(0, shown.value)),
    transform: [{ scale: 0.6 + shown.value * 0.4 }],
  }));
  return (
    <Animated.View style={[styles.tick, style, motion]}>
      <Ionicons name="checkmark" size={14} color={palette.ink} />
    </Animated.View>
  );
});
Tick.displayName = 'Tick';

interface ChoiceTileProps {
  id: string;
  title: string;
  subtitle?: string;
  icon?: string;
  selected: boolean;
  width: number;
  onToggle: (id: string) => void;
}

export const ChoiceTile = memo(({ id, title, subtitle, icon, selected, width, onToggle }: ChoiceTileProps) => (
  <PressScale
    scaleTo={0.96}
    onPress={() => onToggle(id)}
    style={[styles.tile, { width }, selected && styles.tileOn]}
    accessibilityRole="checkbox"
    accessibilityLabel={subtitle ? `${title}, ${subtitle}` : title}
    accessibilityState={{ checked: selected }}
  >
    {icon ? <Ionicons name={icon as any} size={20} color={selected ? palette.ink : palette.inkMuted} /> : null}
    <View style={styles.tileText}>
      <Text style={styles.tileTitle} numberOfLines={2} maxFontSizeMultiplier={1.3}>{title}</Text>
      {!!subtitle && subtitle !== title && <Text style={styles.tileSubtitle} numberOfLines={1} maxFontSizeMultiplier={1.3}>{subtitle}</Text>}
    </View>
    <Tick on={selected} />
  </PressScale>
));
ChoiceTile.displayName = 'ChoiceTile';

interface ArtistChoiceProps {
  artist: OnboardingArtist;
  selected: boolean;
  width: number;
  onToggle: (artist: OnboardingArtist) => void;
}

export const ArtistChoice = memo(({ artist, selected, width, onToggle }: ArtistChoiceProps) => {
  const size = Math.min(104, width - 12);
  return (
    <PressScale
      scaleTo={0.94}
      onPress={() => onToggle(artist)}
      style={[styles.artist, { width }]}
      android_ripple={{ color: 'transparent' }}
      accessibilityRole="checkbox"
      accessibilityLabel={artist.name}
      accessibilityState={{ checked: selected }}
    >
      <View style={[styles.ring, { width: size + 8, height: size + 8, borderRadius: size }, selected && styles.ringOn]}>
        <AuraArtwork
          source={artist.artworkUrl}
          entityName={artist.name}
          entityType="artist"
          borderRadius={size / 2}
          style={{ width: size, height: size }}
        />
        <Tick on={selected} style={styles.artistTick} />
      </View>
      <Text style={[styles.artistName, selected && styles.artistNameOn]} numberOfLines={2} maxFontSizeMultiplier={1.3}>{artist.name}</Text>
    </PressScale>
  );
});
ArtistChoice.displayName = 'ArtistChoice';

export const ArtistPlaceholder = memo(({ width }: { width: number }) => {
  const size = Math.min(104, width - 12);
  return (
    <View style={[styles.artist, { width }]} importantForAccessibility="no-hide-descendants">
      <View style={[styles.blank, { width: size, height: size, borderRadius: size / 2, margin: 4 }]} />
      <View style={[styles.blank, styles.blankName]} />
    </View>
  );
});
ArtistPlaceholder.displayName = 'ArtistPlaceholder';

const styles = StyleSheet.create({
  tick: { width: 22, height: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center', backgroundColor: palette.primaryMid },
  tile: {
    minHeight: 62,
    borderRadius: 18,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    paddingLeft: 15,
    paddingRight: 11,
    paddingVertical: 10,
    borderWidth: 1,
    borderColor: 'transparent',
    backgroundColor: 'rgba(255,255,255,0.09)',
  },
  tileOn: { backgroundColor: 'rgba(255,255,255,0.18)', borderColor: 'rgba(255,255,255,0.34)' },
  tileText: { flex: 1 },
  tileTitle: { fontFamily: 'Inter_600SemiBold', fontSize: 15, lineHeight: 20, color: palette.ink },
  tileSubtitle: { fontFamily: 'Inter_400Regular', fontSize: 13, lineHeight: 17, color: palette.inkMuted },
  artist: { alignItems: 'center', paddingBottom: 18 },
  ring: { alignItems: 'center', justifyContent: 'center', borderWidth: 2.5, borderColor: 'transparent' },
  ringOn: { borderColor: palette.ink },
  artistTick: { position: 'absolute', right: 2, bottom: 2, width: 26, height: 26, borderRadius: 13 },
  artistName: { marginTop: 7, textAlign: 'center', fontFamily: 'Inter_500Medium', fontSize: 13, lineHeight: 17, color: palette.inkMuted },
  artistNameOn: { color: palette.ink },
  blank: { backgroundColor: 'rgba(255,255,255,0.09)' },
  blankName: { marginTop: 10, width: 64, height: 11, borderRadius: 6 },
});
