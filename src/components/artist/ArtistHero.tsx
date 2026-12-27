import React, { memo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import Animated, { SharedValue, interpolate, useAnimatedStyle } from 'react-native-reanimated';
import { AuraArtwork } from '@/src/components/ui/aura-artwork';
import { PressScale } from '@/src/components/ui/press-scale';
import { palette } from '@/src/design/tokens';
import { isGeneratedArtwork, resolveArtwork } from '@/src/features/player/utils/artwork-resolver';
import * as Haptics from '@/src/utils/haptics';

/** A tall crop made for the page, rather than the small square used in lists. */
function heroArtwork(thumbnail: string, name: string) {
  const url = resolveArtwork({ art: thumbnail, artist: name, type: 'artist' }, 'player');
  if (isGeneratedArtwork(url) || !/(googleusercontent|ggpht)\.com/.test(url)) return url;
  return `${url.split('=')[0]}=w1080-h1200-p-l90-rj`;
}

interface ArtistHeroProps {
  name: string;
  thumbnail: string;
  listeners?: string;
  height: number;
  scrollY: SharedValue<number>;
  reduceMotion: boolean;
  onPlay?: () => void;
}

export const ArtistHero = memo(({ name, thumbnail, listeners, height, scrollY, reduceMotion, onPlay }: ArtistHeroProps) => {
  // The picture moves slower than the page and sinks into it
  const picture = useAnimatedStyle(() => ({
    opacity: interpolate(scrollY.value, [0, height * 0.9], [1, 0.25], 'clamp'),
    transform: [{ translateY: reduceMotion ? 0 : Math.max(0, scrollY.value) * 0.42 }],
  }));

  return (
    <View style={[styles.hero, { height }]}>
      <Animated.View style={[StyleSheet.absoluteFill, picture]}>
        {thumbnail ? (
          <AuraArtwork
            source={heroArtwork(thumbnail, name)}
            placeholderUri={resolveArtwork({ art: thumbnail, artist: name, type: 'artist' }, 'card')}
            entityName={name}
            entityType="artist"
            borderRadius={0}
            contentPosition="top center"
            transition={320}
            style={StyleSheet.absoluteFill}
          />
        ) : null}
      </Animated.View>
      <LinearGradient
        pointerEvents="none"
        colors={['rgba(7,7,12,0.42)', 'transparent', 'transparent', 'rgba(7,7,12,0.72)', palette.background]}
        locations={[0, 0.24, 0.48, 0.84, 1]}
        style={StyleSheet.absoluteFill}
      />
      <View style={styles.footer}>
        <View style={styles.titles}>
          <Text style={styles.name} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.7} accessibilityRole="header">{name}</Text>
          {!!listeners && <Text style={styles.listeners} numberOfLines={1}>{listeners}</Text>}
        </View>
        {onPlay && (
          <PressScale
            scaleTo={0.9}
            haptic={Haptics.ImpactFeedbackStyle.Medium}
            onPress={onPlay}
            style={styles.play}
            accessibilityRole="button"
            accessibilityLabel={`Play ${name}`}
          >
            <Ionicons name="play" size={24} color={palette.ink} style={styles.playGlyph} />
          </PressScale>
        )}
      </View>
    </View>
  );
});
ArtistHero.displayName = 'ArtistHero';

const styles = StyleSheet.create({
  hero: { width: '100%', overflow: 'hidden', justifyContent: 'flex-end', backgroundColor: '#14141B' },
  footer: { flexDirection: 'row', alignItems: 'flex-end', gap: 16, paddingHorizontal: 20, paddingBottom: 18 },
  titles: { flex: 1, gap: 2 },
  name: { fontFamily: 'Manrope_700Bold', fontSize: 38, lineHeight: 45, letterSpacing: -1, color: palette.ink },
  listeners: { fontFamily: 'Inter_400Regular', fontSize: 14, lineHeight: 19, color: palette.inkMuted },
  play: {
    width: 54,
    height: 54,
    borderRadius: 27,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: palette.primaryMid,
  },
  playGlyph: { marginLeft: 3 },
});
