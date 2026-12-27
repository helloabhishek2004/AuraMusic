import React, { memo, useCallback, useEffect } from 'react';
import {
  StyleSheet,
  Text,
  View,
  ActivityIndicator,
} from 'react-native';
import Reanimated, {
  useSharedValue,
  useAnimatedStyle,
  withSpring,
  interpolate,
  Extrapolate,
  SharedValue,
} from 'react-native-reanimated';
import { GestureDetector } from 'react-native-gesture-handler';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from '@/src/utils/haptics';
import { GlassMaterial } from '@/src/components/ui/glass';
import { PressScale } from '@/src/components/ui/press-scale';
import { IconButton } from '@/src/components/ui/icon-button';

import { useWindowDimensions } from 'react-native';
import { useMusicControls, useNowPlayingTrack } from '@/src/context/MusicContext';
import { usePlayerStore } from '../features/player/store/player.store';
import { usePlayerUIStore } from '../features/player/store/player-ui.store';
import { impact } from '@/src/utils/haptics';
import { openNowPlaying } from '@/src/navigation/music-navigation';
import { playbackProgress } from '@/src/features/player/services/playback-progress';
import { resolveArtwork } from '@/src/features/player/utils/artwork-resolver';
import { AuraArtwork } from '@/src/components/ui/aura-artwork';
import { Marquee } from '@/src/components/ui/marquee';
import { MotionTiming, MotionSpring } from '@/src/design/motion';
import { getBottomOffset, miniPlayerWidth } from '@/src/constants/navigation';

const formatArtistDisplay = (artistStr?: string): string => {
  if (!artistStr || typeof artistStr !== 'string' || artistStr.trim() === '') return "—";
  return artistStr.trim();
};

interface MiniPlayerProps {
  expandProgress?: SharedValue<number>;
  panGesture?: any;
  bottomOffset?: number;
}

function MiniPlayer({ expandProgress, panGesture, bottomOffset }: MiniPlayerProps) {
  const barWidth = miniPlayerWidth(useWindowDimensions().width);
  const progressWidth = barWidth - 48;
  const track = useNowPlayingTrack();
  const { isPlaying, play, pause, next } = useMusicControls();
  const status = usePlayerStore(s => s.status);
  const isBuffering = usePlayerStore(s => s.isBuffering);
  const isExpanded = usePlayerUIStore(s => s.isExpanded);
  const router = useRouter();
  const insets = useSafeAreaInsets();

  // Presence state for smooth entry/exit animations when playback starts/stops
  const presence = useSharedValue(0);
  useEffect(() => {
    if (track) {
      presence.value = withSpring(1, MotionSpring.SHEET);
    } else {
      presence.value = withSpring(0, MotionSpring.SHEET);
    }
  }, [track]);

  const progressBarStyle = useAnimatedStyle(() => {
    const duration = playbackProgress.durationMs.value;
    const share = duration > 0 ? Math.min(1, Math.max(0, playbackProgress.positionMs.value / duration)) : 0;
    return { transform: [{ translateX: (share - 1) * progressWidth }] };
  });

  const miniPlayerStyle = useAnimatedStyle(() => {
    // entry/exit animation: translates down by 100px and fades
    const presenceY = interpolate(presence.value, [0, 1], [100, 0], Extrapolate.CLAMP);
    const presenceOpacity = interpolate(presence.value, [0, 1], [0, 1], Extrapolate.CLAMP);

    // expansion transition: fades out and scales down slightly
    const p = expandProgress ? expandProgress.value : 0;
    const expandOpacity = interpolate(p, [0, 0.25], [1, 0], Extrapolate.CLAMP);
    const expandScale = interpolate(p, [0, 0.25], [1, 0.95], Extrapolate.CLAMP);

    const isHidden = p >= 0.99 || presence.value <= 0.01;

    return {
      opacity: presenceOpacity * expandOpacity,
      transform: [
        { translateY: presenceY },
        { scale: expandScale }
      ],
      display: isHidden ? 'none' : 'flex',
    };
  });

  const miniArtStyle = useAnimatedStyle(() => {
    const p = expandProgress ? expandProgress.value : 0;
    return {
      opacity: interpolate(p, [0, 0.05], [1, 0], Extrapolate.CLAMP),
    };
  });

  const bottom = bottomOffset ?? getBottomOffset(true, insets);

  const handleOpenNowPlaying = useCallback(() => {
    if (!track) return;
    impact(Haptics.ImpactFeedbackStyle.Light);
    openNowPlaying(router, track.id, 'mini-player');
  }, [router, track]);

  const handlePlayPause = useCallback(() => {
    if (isPlaying) pause();
    else play();
  }, [isPlaying, pause, play]);

  const renderContent = () => {
    if (!track) return null;

    const renderInnerContent = () => (
      <>
        <Reanimated.View style={[styles.artWrap, miniArtStyle]}>
          <AuraArtwork 
            key={track?.id ? `mini-${track.id}` : 'mini-empty'}
            source={resolveArtwork(track, 'card')} 
            entityName={track.title}
            entityType="song"
            style={styles.art} 
            contentFit="cover" 
            transition={MotionTiming.QUICK}
            cachePolicy="memory-disk"
          />
          {isBuffering && <View style={[StyleSheet.absoluteFill, styles.bufferingOverlay]}><ActivityIndicator size="small" color="#FFF" /></View>}
          {status === 'error' && <View style={[StyleSheet.absoluteFill, styles.errorOverlay]}><Ionicons name="alert-circle" size={20} color="#FFF" /></View>}
          <View pointerEvents="none" style={[StyleSheet.absoluteFillObject, styles.artRim]} />
        </Reanimated.View>
        <View style={styles.meta}>
          <Marquee enabled={!isExpanded}>
            <Text allowFontScaling maxFontSizeMultiplier={1.25} style={styles.title} numberOfLines={1}>{track.title}</Text>
          </Marquee>
          <Marquee enabled={!isExpanded} style={{ marginTop: 2 }}>
            <Text allowFontScaling maxFontSizeMultiplier={1.25} style={styles.artist} numberOfLines={1}>
              {formatArtistDisplay(track.artist || (track as any)?.artistName || (track as any)?.author)}
            </Text>
          </Marquee>
        </View>
      </>
    );

    return (
      <View style={styles.glassContainer}>
        <GlassMaterial over="content" borderRadius={28} />

        <View style={styles.content}>
          {panGesture ? (
            <GestureDetector gesture={panGesture}>
              <View style={styles.gestureActiveArea} accessibilityRole="button" accessibilityLabel={`Now Playing: ${track.title} by ${track.artist}. Double tap or drag up to expand.`}>
                {renderInnerContent()}
              </View>
            </GestureDetector>
          ) : (
            <PressScale haptic={false} scaleTo={0.984} style={styles.gestureActiveArea} onPress={handleOpenNowPlaying} accessibilityRole="button" accessibilityLabel={`Now Playing: ${track.title} by ${track.artist}. Tap to expand.`}>
              {renderInnerContent()}
            </PressScale>
          )}
          <IconButton
            icon={isPlaying ? 'pause' : 'play'}
            size={24}
            haptic={Haptics.ImpactFeedbackStyle.Medium}
            label={isPlaying ? 'Pause' : 'Play'}
            onPress={handlePlayPause}
          />
          <IconButton icon="play-forward" size={24} label="Next song" onPress={next} />
        </View>
        <View pointerEvents="none" style={styles.progressTrack}>
          <Reanimated.View style={[styles.progressFill, progressBarStyle]} />
        </View>
      </View>
    );
  };

  return (
    <Reanimated.View style={[styles.container, { bottom, width: barWidth }, miniPlayerStyle]}>
      {renderContent()}
    </Reanimated.View>
  );
}

export default memo(MiniPlayer);

const styles = StyleSheet.create({
  container: {
    position: 'absolute',
    alignSelf: 'center',
    zIndex: 40,
    elevation: 18,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.38,
    shadowRadius: 20,
  },
  glassContainer: {
    minHeight: 68,
    borderRadius: 28,
    overflow: 'hidden',
    backgroundColor: 'transparent',
  },
  content: { minHeight: 68, flexDirection: 'row', alignItems: 'center', paddingLeft: 11, paddingRight: 8, paddingVertical: 10 },
  gestureActiveArea: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 11, minHeight: 48 },
  artWrap: { width: 48, height: 48, borderRadius: 13, overflow: 'hidden', backgroundColor: '#050507', elevation: 4 },
  art: { width: '100%', height: '100%' },
  artRim: { borderRadius: 13, borderWidth: 0.75, borderTopColor: 'rgba(255,255,255,0.22)', borderLeftColor: 'rgba(255,255,255,0.07)', borderRightColor: 'rgba(255,255,255,0.07)', borderBottomColor: 'rgba(255,255,255,0.04)', backgroundColor: 'transparent' },
  bufferingOverlay: { backgroundColor: 'rgba(0,0,0,0.48)', justifyContent: 'center', alignItems: 'center' },
  errorOverlay: { backgroundColor: 'rgba(0,0,0,0.60)', justifyContent: 'center', alignItems: 'center' },
  meta: { flex: 1, minWidth: 0 },
  title: { color: '#FFFFFF', fontSize: 15, lineHeight: 19, fontFamily: 'Inter_600SemiBold', letterSpacing: -0.2 },
  artist: { marginTop: 2, color: 'rgba(255,255,255,0.68)', fontSize: 13, lineHeight: 16, fontFamily: 'Inter_400Regular' },
  progressTrack: { position: 'absolute', left: 24, right: 24, bottom: 0, height: 2.5, borderRadius: 2, overflow: 'hidden', backgroundColor: 'rgba(255,255,255,0.14)' },
  progressFill: { width: '100%', height: '100%', borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.85)' },
});
