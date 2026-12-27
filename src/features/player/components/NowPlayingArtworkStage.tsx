import React, { memo, useCallback, useEffect, useRef, useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { LinearGradient } from 'expo-linear-gradient';
import { AuraArtwork } from '@/src/components/ui/aura-artwork';
import {
  getDeterministicGradient,
  isGeneratedArtwork,
  resolveArtwork,
} from '@/src/features/player/utils/artwork-resolver';
import { PlayerTrack } from '@/src/features/player/types/player';
import { MotionTiming } from '@/src/design/motion';

type Size = 'card' | 'player';
type Track = PlayerTrack | null;

/** A picture that never arrives must not hold the screen on the last song. */
const LOAD_PATIENCE_MS = 700;

/**
 * Two layers that take turns. The next picture loads behind the current one
 * and only then takes its place. Only the upper layer ever fades and the lower
 * one stays solid, so nothing behind them can show through.
 */
function useLayers(track: Track, size: Size, duration: number, onShown?: (trackId: string) => void) {
  const [layers, setLayers] = useState<[Track, Track]>([track, null]);
  const current = useRef<[Track, Track]>([track, null]);
  const loaded = useRef<[string, string]>(['', '']);
  const front = useRef<0 | 1>(0);
  const waiting = useRef<0 | 1 | null>(null);
  const fading = useRef(false);
  const latest = useRef(track);
  const settings = useRef({ duration, onShown });
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const revealWhenLoaded = useRef<() => void>(() => undefined);

  /** Opacity of the upper layer (layer 1) */
  const upper = useSharedValue(0);

  useEffect(() => {
    settings.current = { duration, onShown };
  }, [duration, onShown]);

  const urlOf = useCallback((item: Track) => (item ? resolveArtwork(item, size) : ''), [size]);

  const put = useCallback((layer: 0 | 1, item: Track) => {
    const next: [Track, Track] = [current.current[0], current.current[1]];
    next[layer] = item;
    current.current = next;
    setLayers(next);
  }, []);

  const later = useCallback((task: () => void, ms: number) => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(task, ms);
  }, []);

  const advance = useCallback(() => {
    const next = latest.current;
    if (next?.id === current.current[front.current]?.id) {
      waiting.current = null;
      put(front.current, next);
      return;
    }
    if (fading.current) return;

    const layer = front.current === 0 ? 1 : 0;
    const show = () => {
      if (waiting.current !== layer) return;
      waiting.current = null;
      front.current = layer;
      const { duration: ms, onShown: shown } = settings.current;
      if (ms > 0) {
        fading.current = true;
        upper.value = withTiming(layer, { duration: ms, easing: Easing.inOut(Easing.quad) });
        later(() => {
          fading.current = false;
          advance();
        }, ms + 16);
      } else {
        upper.value = layer;
      }
      const id = current.current[layer]?.id;
      if (id) shown?.(id);
    };

    waiting.current = layer;
    put(layer, next);
    const url = urlOf(next);
    const ready = !url || isGeneratedArtwork(url) || loaded.current[layer] === url;
    later(show, ready ? 32 : LOAD_PATIENCE_MS);
    revealWhenLoaded.current = show;
  }, [later, put, upper, urlOf]);

  useEffect(() => {
    latest.current = track;
    advance();
  }, [track, advance]);

  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  const onLoad = useCallback((layer: 0 | 1, url: string) => {
    loaded.current[layer] = url;
    if (waiting.current === layer && urlOf(current.current[layer]) === url) revealWhenLoaded.current();
  }, [urlOf]);

  const upperStyle = useAnimatedStyle(() => ({ opacity: upper.value }));
  return { layers, upperStyle, onLoad, urlOf };
}

interface StageProps {
  track: Track;
  /** Swap without a fade, for a picture that is already on screen */
  instant?: boolean;
  reduceMotion: boolean;
  onShown?: (trackId: string) => void;
}

export const NowPlayingArtworkStage = memo(({
  track,
  instant = false,
  reduceMotion,
  onShown,
}: StageProps) => {
  const { layers, upperStyle, onLoad, urlOf } = useLayers(
    track,
    'player',
    instant ? 0 : reduceMotion ? MotionTiming.REDUCED : MotionTiming.MEDIUM,
    onShown
  );

  return (
    <View style={styles.fill}>
      {([0, 1] as const).map((layer) => {
        const item = layers[layer];
        const url = urlOf(item);
        return (
          <Animated.View key={layer} style={[styles.fill, layer === 1 && upperStyle]}>
            {item && (
              <AuraArtwork
                source={url}
                placeholderUri={resolveArtwork(item, 'card')}
                entityName={item.title}
                entityType="song"
                borderRadius={0}
                style={styles.fill}
                transition={0}
                onLoad={() => onLoad(layer, url)}
              />
            )}
          </Animated.View>
        );
      })}
    </View>
  );
});
NowPlayingArtworkStage.displayName = 'NowPlayingArtworkStage';

/** The blurred artwork behind the player. */
export const NowPlayingBackdropStage = memo(({ track, reduceMotion }: { track: Track; reduceMotion: boolean }) => {
  const { layers, upperStyle, onLoad, urlOf } = useLayers(
    track,
    'card',
    reduceMotion ? MotionTiming.REDUCED : 480
  );

  return (
    <View style={styles.fill} pointerEvents="none">
      {([0, 1] as const).map((layer) => {
        const item = layers[layer];
        const url = urlOf(item);
        const [from, to] = getDeterministicGradient(item?.title || 'AuraMusic');
        return (
          <Animated.View key={layer} style={[styles.fill, layer === 1 && upperStyle]}>
            {item && (isGeneratedArtwork(url) || !url ? (
              <LinearGradient colors={[from, to, '#0B0B10']} style={styles.fill} />
            ) : (
              <AuraArtwork
                source={url}
                entityName={item.title}
                hideFallbackGlyph
                borderRadius={0}
                style={styles.fill}
                transition={0}
                blurRadius={Platform.OS === 'android' ? 80 : 110}
                onLoad={() => onLoad(layer, url)}
              />
            ))}
          </Animated.View>
        );
      })}
    </View>
  );
});
NowPlayingBackdropStage.displayName = 'NowPlayingBackdropStage';

const styles = StyleSheet.create({
  fill: { ...StyleSheet.absoluteFillObject },
});
