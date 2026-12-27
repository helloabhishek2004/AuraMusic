import React, { memo } from 'react';
import { StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Animated, { SharedValue, interpolate, useAnimatedStyle } from 'react-native-reanimated';
import { CollectionDownloadButton } from '@/src/components/ui/collection-download-button';
import { PressScale } from '@/src/components/ui/press-scale';
import { Skeleton } from '@/src/components/ui/skeleton';
import { palette } from '@/src/design/tokens';
import { PlayerTrack } from '@/src/features/player/types/player';
import { useReducedMotionPreference } from '@/src/hooks/use-accessibility-preferences';
import * as Haptics from '@/src/utils/haptics';

/** The width of the cover on album and playlist pages. */
export function useCoverSize() {
  const { width, height } = useWindowDimensions();
  return Math.round(Math.min(width * 0.64, height * 0.36, 340));
}

interface CollectionHeaderProps {
  /** Drawn at `useCoverSize()` */
  cover: React.ReactNode;
  title: string;
  byline?: string;
  onByline?: () => void;
  detail?: string;
  about?: string;
  tracks: PlayerTrack[];
  playing: boolean;
  shuffling: boolean;
  onPlay: () => void;
  onShuffle: () => void;
  scrollY: SharedValue<number>;
  children?: React.ReactNode;
}

/** Cover, name and the play controls at the top of an album or playlist. */
export const CollectionHeader = memo(function CollectionHeader({
  cover, title, byline, onByline, detail, about, tracks, playing, shuffling, onPlay, onShuffle, scrollY, children,
}: CollectionHeaderProps) {
  const size = useCoverSize();
  const reduceMotion = useReducedMotionPreference();
  const coverMotion = useAnimatedStyle(() => ({
    transform: reduceMotion ? [] : [
      { translateY: interpolate(scrollY.value, [0, size], [0, size * 0.16], 'clamp') },
      { scale: interpolate(scrollY.value, [0, size], [1, 0.88], 'clamp') },
    ],
  }));

  return (
    <View style={styles.header}>
      <Animated.View style={[styles.cover, { width: size, height: size }, coverMotion]}>{cover}</Animated.View>
      <Text style={styles.title} accessibilityRole="header">{title}</Text>
      {!!byline && (
        <PressScale
          disabled={!onByline}
          onPress={onByline}
          haptic={Haptics.ImpactFeedbackStyle.Light}
          style={styles.bylineBox}
          accessibilityRole={onByline ? 'link' : 'text'}
          accessibilityLabel={byline}
        >
          <Text style={styles.byline}>{byline}</Text>
          {onByline && <Ionicons name="chevron-forward" size={15} color={palette.inkMuted} />}
        </PressScale>
      )}
      {!!detail && <Text style={styles.detail}>{detail}</Text>}
      {tracks.length > 0 && (
        <View style={styles.controls}>
          <PressScale
            wrapperStyle={styles.fill}
            style={[styles.button, styles.play]}
            haptic={Haptics.ImpactFeedbackStyle.Medium}
            onPress={onPlay}
            accessibilityRole="button"
            accessibilityLabel={playing ? 'Pause' : `Play ${title}`}
          >
            <Ionicons name={playing ? 'pause' : 'play'} size={19} color="#17131F" />
            <Text style={[styles.buttonText, styles.playText]} maxFontSizeMultiplier={1.2}>{playing ? 'Pause' : 'Play'}</Text>
          </PressScale>
          <PressScale
            wrapperStyle={styles.fill}
            style={[styles.button, shuffling && styles.on]}
            haptic={Haptics.ImpactFeedbackStyle.Medium}
            onPress={onShuffle}
            accessibilityRole="button"
            accessibilityLabel="Shuffle"
            accessibilityState={{ selected: shuffling }}
          >
            <Ionicons name="shuffle" size={20} color={shuffling ? palette.primary : palette.ink} />
            <Text style={styles.buttonText} maxFontSizeMultiplier={1.2}>Shuffle</Text>
          </PressScale>
          <CollectionDownloadButton tracks={tracks} />
        </View>
      )}
      {!!about && <Text style={styles.about}>{about}</Text>}
      {children}
    </View>
  );
});

/** Stands in for the header and first songs while they load. */
export function CollectionSkeleton() {
  const size = useCoverSize();
  return (
    <View style={styles.header} accessible accessibilityLabel="Loading">
      <Skeleton width={size} height={size} radius={18} style={styles.coverGap} />
      <Skeleton width={size * 0.8} height={24} />
      <Skeleton width={size * 0.5} height={16} style={styles.skeletonLine} />
      <View style={styles.controls}>
        <Skeleton width="48%" height={50} radius={25} />
        <Skeleton width="48%" height={50} radius={25} />
      </View>
      {[0.62, 0.48, 0.7, 0.55].map((share) => (
        <View key={share} style={styles.skeletonRow}>
          <Skeleton width={50} height={50} radius={10} />
          <View style={styles.skeletonText}>
            <Skeleton width={`${share * 100}%`} height={14} />
            <Skeleton width={`${share * 60}%`} height={12} />
          </View>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  header: { alignItems: 'center', paddingBottom: 14 },
  fill: { flex: 1 },
  cover: {
    marginBottom: 22,
    borderRadius: 18,
    backgroundColor: palette.backgroundRaised,
    elevation: 14,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 12 },
    shadowOpacity: 0.4,
    shadowRadius: 22,
  },
  coverGap: { marginBottom: 22 },
  title: { fontFamily: 'Manrope_700Bold', fontSize: 25, lineHeight: 31, letterSpacing: -0.6, color: palette.ink, textAlign: 'center' },
  bylineBox: { minHeight: 34, flexDirection: 'row', alignItems: 'center', gap: 3 },
  byline: { fontFamily: 'Inter_500Medium', fontSize: 17, letterSpacing: -0.2, color: palette.ink, textAlign: 'center' },
  detail: { fontFamily: 'Inter_400Regular', fontSize: 14, lineHeight: 20, color: palette.inkMuted, textAlign: 'center' },
  about: { alignSelf: 'stretch', fontFamily: 'Inter_400Regular', fontSize: 15, lineHeight: 21, color: palette.inkMuted, marginTop: 18 },
  controls: { alignSelf: 'stretch', flexDirection: 'row', justifyContent: 'space-between', gap: 10, marginTop: 20 },
  button: { height: 50, borderRadius: 25, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, backgroundColor: 'rgba(255,255,255,0.10)' },
  on: { backgroundColor: 'rgba(255,255,255,0.18)' },
  play: { backgroundColor: palette.ink },
  buttonText: { fontFamily: 'Inter_600SemiBold', fontSize: 16, color: palette.ink },
  playText: { color: '#17131F' },
  skeletonLine: { marginTop: 10 },
  skeletonRow: { alignSelf: 'stretch', flexDirection: 'row', alignItems: 'center', gap: 13, height: 66, marginTop: 6 },
  skeletonText: { flex: 1, gap: 8 },
});
