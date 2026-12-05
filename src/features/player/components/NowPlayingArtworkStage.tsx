import React, { memo, useEffect, useRef, useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import Animated, {
  cancelAnimation,
  Easing as REasing,
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { LinearGradient } from 'expo-linear-gradient';
import { BlurView } from 'expo-blur';
import { AuraArtwork } from '@/src/components/ui/aura-artwork';
import { getDeterministicGradient, isGeneratedArtwork, resolveArtwork } from '@/src/features/player/utils/artwork-resolver';
import { PlayerTrack } from '@/src/features/player/types/player';
import { MotionSpring, MotionTiming } from '@/src/design/motion';

interface StageProps {
  track: PlayerTrack | null;
  transitionSeq: number;
  directionHint?: -1 | 0 | 1;
  skipAnimation?: boolean;
  reduceMotion: boolean;
}

/**
 * Dual-slot persistent artwork stage for Now Playing.
 * Avoids key-based Image unmounts during track changes, cancels in-flight animations
 * cleanly on rapid skips, and ignores stale load/error callbacks from superseded tracks.
 */
export const NowPlayingArtworkStage = memo(({
  track,
  transitionSeq,
  directionHint = 0,
  skipAnimation = false,
  reduceMotion,
}: StageProps) => {
  const [slots, setSlots] = useState<[PlayerTrack | null, PlayerTrack | null]>([track, null]);
  const [activeSlot, setActiveSlot] = useState<0 | 1>(0);
  const [slideDir, setSlideDir] = useState<-1 | 0 | 1>(0);

  const activeSlotRef = useRef<0 | 1>(0);
  const activeTrackIdRef = useRef<string | null>(track?.id ?? null);
  const latestSeqRef = useRef<number>(transitionSeq);
  const loadedSeqRef = useRef<number>(transitionSeq);

  const transitionProgress = useSharedValue(1);
  const activeSlotShared = useSharedValue<number>(0);
  const slideDirShared = useSharedValue<number>(0);
  const reduceMotionShared = useSharedValue<boolean>(reduceMotion);

  useEffect(() => {
    reduceMotionShared.value = reduceMotion;
  }, [reduceMotion, reduceMotionShared]);

  useEffect(() => {
    latestSeqRef.current = transitionSeq;
    const nextId = track?.id ?? null;
    const curSlot = activeSlotRef.current;

    if (nextId === activeTrackIdRef.current) {
      // Metadata/artwork patch for the same track without visual skip flash
      setSlots((prev) => {
        const copy: [PlayerTrack | null, PlayerTrack | null] = [prev[0], prev[1]];
        copy[curSlot] = track;
        return copy;
      });
      return;
    }

    activeTrackIdRef.current = nextId;
    const incomingSlot: 0 | 1 = curSlot === 0 ? 1 : 0;
    activeSlotRef.current = incomingSlot;

    setSlots((prev) => {
      const copy: [PlayerTrack | null, PlayerTrack | null] = [prev[0], prev[1]];
      copy[incomingSlot] = track;
      return copy;
    });
    setActiveSlot(incomingSlot);
    setSlideDir(directionHint);

    cancelAnimation(transitionProgress);
    activeSlotShared.value = incomingSlot;
    slideDirShared.value = directionHint;

    if (skipAnimation) {
      transitionProgress.value = 1;
      return;
    }

    transitionProgress.value = 0;

    if (reduceMotion) {
      transitionProgress.value = withTiming(1, {
        duration: MotionTiming.REDUCED,
        easing: REasing.out(REasing.quad),
      });
    } else {
      transitionProgress.value = withSpring(1, {
        damping: MotionSpring.MODAL.damping,
        stiffness: MotionSpring.MODAL.stiffness,
        mass: MotionSpring.MODAL.mass,
      });
    }
  }, [track, transitionSeq, directionHint, skipAnimation, reduceMotion, transitionProgress, activeSlotShared, slideDirShared]);

  const slot0Style = useAnimatedStyle(() => {
    const p = transitionProgress.value;
    const isIncoming = activeSlotShared.value === 0;
    const dir = slideDirShared.value;
    const reduced = reduceMotionShared.value;
    const progress = isIncoming ? p : 1 - p;
    const offsetSign = isIncoming ? dir : -dir;
    const tx = dir === 0 || reduced ? 0 : interpolate(progress, [0, 1], [offsetSign * 30, 0]);
    const scale = reduced || dir !== 0 ? 1 : interpolate(progress, [0, 1], [0.96, 1]);
    return {
      opacity: progress,
      transform: [{ translateX: tx }, { scale }],
      zIndex: isIncoming ? 2 : 1,
    };
  });

  const slot1Style = useAnimatedStyle(() => {
    const p = transitionProgress.value;
    const isIncoming = activeSlotShared.value === 1;
    const dir = slideDirShared.value;
    const reduced = reduceMotionShared.value;
    const progress = isIncoming ? p : 1 - p;
    const offsetSign = isIncoming ? dir : -dir;
    const tx = dir === 0 || reduced ? 0 : interpolate(progress, [0, 1], [offsetSign * 30, 0]);
    const scale = reduced || dir !== 0 ? 1 : interpolate(progress, [0, 1], [0.96, 1]);
    return {
      opacity: progress,
      transform: [{ translateX: tx }, { scale }],
      zIndex: isIncoming ? 2 : 1,
    };
  });

  const handleSlotLoad = (slot: 0 | 1, renderedId: string | undefined) => {
    if (activeSlotRef.current !== slot) return;
    if (activeTrackIdRef.current !== (renderedId ?? null)) return;
    loadedSeqRef.current = latestSeqRef.current;
  };

  return (
    <View style={styles.fill}>
      <Animated.View style={[styles.fill, slot0Style]}>
        <AuraArtwork
          source={slots[0] ? resolveArtwork(slots[0], 'player') : null}
          placeholderUri={slots[0] ? resolveArtwork(slots[0], 'card') : null}
          entityName={slots[0]?.title}
          entityType="song"
          borderRadius={0}
          style={styles.fill}
          contentFit="cover"
          transition={0}
          cachePolicy="memory-disk"
          onLoad={() => handleSlotLoad(0, slots[0]?.id)}
        />
      </Animated.View>
      <Animated.View style={[styles.fill, slot1Style]}>
        <AuraArtwork
          source={slots[1] ? resolveArtwork(slots[1], 'player') : null}
          placeholderUri={slots[1] ? resolveArtwork(slots[1], 'card') : null}
          entityName={slots[1]?.title}
          entityType="song"
          borderRadius={0}
          style={styles.fill}
          contentFit="cover"
          transition={0}
          cachePolicy="memory-disk"
          onLoad={() => handleSlotLoad(1, slots[1]?.id)}
        />
      </Animated.View>
    </View>
  );
});

interface BackdropProps {
  track: PlayerTrack | null;
  transitionSeq: number;
  skipAnimation?: boolean;
  reduceMotion: boolean;
}

/**
 * Dual-slot persistent atmospheric blurred backdrop stage for Now Playing.
 * Crossfades cleanly between track colors/artwork instead of flashing dark #0C0C14.
 */
export const NowPlayingBackdropStage = memo(({
  track,
  transitionSeq,
  skipAnimation = false,
  reduceMotion,
}: BackdropProps) => {
  const [slots, setSlots] = useState<[PlayerTrack | null, PlayerTrack | null]>([track, null]);
  const [activeSlot, setActiveSlot] = useState<0 | 1>(0);
  const activeSlotRef = useRef<0 | 1>(0);
  const activeTrackIdRef = useRef<string | null>(track?.id ?? null);
  const fadeProgress = useSharedValue(1);
  const activeSlotShared = useSharedValue<number>(0);

  useEffect(() => {
    const nextId = track?.id ?? null;
    const curSlot = activeSlotRef.current;

    if (nextId === activeTrackIdRef.current) {
      setSlots((prev) => {
        const copy: [PlayerTrack | null, PlayerTrack | null] = [prev[0], prev[1]];
        copy[curSlot] = track;
        return copy;
      });
      return;
    }

    activeTrackIdRef.current = nextId;
    const incomingSlot: 0 | 1 = curSlot === 0 ? 1 : 0;
    activeSlotRef.current = incomingSlot;

    setSlots((prev) => {
      const copy: [PlayerTrack | null, PlayerTrack | null] = [prev[0], prev[1]];
      copy[incomingSlot] = track;
      return copy;
    });
    setActiveSlot(incomingSlot);

    cancelAnimation(fadeProgress);
    activeSlotShared.value = incomingSlot;
    if (skipAnimation) {
      fadeProgress.value = 1;
      return;
    }
    fadeProgress.value = 0;
    fadeProgress.value = withTiming(1, {
      duration: reduceMotion ? MotionTiming.REDUCED : MotionTiming.MEDIUM,
      easing: REasing.out(REasing.quad),
    });
  }, [track, transitionSeq, skipAnimation, reduceMotion, fadeProgress, activeSlotShared]);

  const slot0Style = useAnimatedStyle(() => {
    const isIncoming = activeSlotShared.value === 0;
    return {
      opacity: isIncoming ? fadeProgress.value : 1 - fadeProgress.value,
      zIndex: isIncoming ? 2 : 1,
    };
  });

  const slot1Style = useAnimatedStyle(() => {
    const isIncoming = activeSlotShared.value === 1;
    return {
      opacity: isIncoming ? fadeProgress.value : 1 - fadeProgress.value,
      zIndex: isIncoming ? 2 : 1,
    };
  });

  const renderLayer = (layerTrack: PlayerTrack | null) => {
    const art = layerTrack ? resolveArtwork(layerTrack, 'card') : null;
    if (!art || isGeneratedArtwork(art)) {
      const [c1, c2] = getDeterministicGradient(layerTrack?.title || 'AuraMusic');
      return <LinearGradient colors={[c1, c2, '#0B0B10']} style={styles.fill} />;
    }
    return (
      <View style={styles.fill}>
        <AuraArtwork
          source={art}
          entityName={layerTrack?.title || 'Background'}
          hideFallbackGlyph
          borderRadius={0}
          style={styles.fill}
          contentFit="cover"
          transition={0}
          blurRadius={Platform.OS === 'android' ? 80 : 110}
          cachePolicy="memory-disk"
        />
        {Platform.OS === 'ios' && <BlurView intensity={85} tint="dark" style={styles.fill} />}
      </View>
    );
  };

  return (
    <View style={styles.fill} pointerEvents="none">
      <Animated.View style={[styles.fill, slot0Style]}>{renderLayer(slots[0])}</Animated.View>
      <Animated.View style={[styles.fill, slot1Style]}>{renderLayer(slots[1])}</Animated.View>
    </View>
  );
});

const styles = StyleSheet.create({
  fill: {
    ...StyleSheet.absoluteFillObject,
  },
});
