import React, { memo, useCallback, useEffect, useMemo, useRef } from 'react';
import { ActivityIndicator, LayoutChangeEvent, Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, {
  Easing,
  SharedValue,
  scrollTo,
  useAnimatedReaction,
  useAnimatedRef,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useDerivedValue,
  useSharedValue,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { palette } from '@/src/design/tokens';
import { PressScale } from '@/src/components/ui/press-scale';
import * as Haptics from '@/src/utils/haptics';
import { usePlayerStore } from '../store/player.store';
import { playbackProgress } from '../services/playback-progress';
import { PlaybackService } from '../services/playback.service';
import { LyricRow, buildLyricRows } from '../utils/lyric-rows';
import type { LyricWord } from '../utils/lyrics-parser';
import type { PlayerTrack } from '../types/player';

/** Where the artwork comes to rest while the lyrics are open. */
export const LYRICS_ART = { size: 56, left: 24, top: 14 };

/** Position reports arrive a few times a second, so light each line slightly early. */
const LEAD_MS = 180;
/** How far down the page the current line sits. */
const REST_AT = 0.24;
const RESUME_AFTER_MS = 2500;
const GLIDE = { damping: 21, stiffness: 95, mass: 1 };
const FADE = { duration: 380, easing: Easing.out(Easing.cubic) };

const Word = memo(({ word, active }: { word: LyricWord; active: SharedValue<boolean> }) => {
  const sung = useDerivedValue(
    () => !active.value || playbackProgress.positionMs.value + LEAD_MS >= word.startTime
  );
  const style = useAnimatedStyle(() => {
    const timing = { duration: active.value ? Math.max(140, word.endTime - word.startTime) : 200 };
    return {
      opacity: withTiming(sung.value ? 1 : 0.4, timing),
      transform: [{ translateY: withTiming(active.value && sung.value ? -1.5 : 0, timing) }],
    };
  });
  return <Animated.Text style={[styles.line, style]}>{word.text} </Animated.Text>;
});
Word.displayName = 'LyricWord';

/** Three dots that fill up while the music plays on without words. */
const Interlude = memo(({ row, active }: { row: LyricRow; active: SharedValue<boolean> }) => {
  const breath = useSharedValue(1);
  useAnimatedReaction(() => active.value, (now, before) => {
    if (now === before) return;
    breath.value = now
      ? withRepeat(withSequence(
          withTiming(1.12, { duration: 1100, easing: Easing.inOut(Easing.sin) }),
          withTiming(0.96, { duration: 1100, easing: Easing.inOut(Easing.sin) })
        ), -1)
      : withTiming(0.7, { duration: 220 });
  });
  const step = useDerivedValue(() => {
    const length = Math.max(1, row.endTime - row.time);
    return Math.floor(((playbackProgress.positionMs.value - row.time) / length) * 3.2);
  });
  const wrap = useAnimatedStyle(() => ({ transform: [{ scale: breath.value }] }));
  const first = useAnimatedStyle(() => ({ opacity: withTiming(step.value >= 0 ? 1 : 0.35, FADE) }));
  const second = useAnimatedStyle(() => ({ opacity: withTiming(step.value >= 1 ? 1 : 0.35, FADE) }));
  const third = useAnimatedStyle(() => ({ opacity: withTiming(step.value >= 2 ? 1 : 0.35, FADE) }));
  return (
    <Animated.View style={[styles.dots, wrap]} accessible accessibilityLabel="Instrumental">
      <Animated.View style={[styles.dot, first]} />
      <Animated.View style={[styles.dot, second]} />
      <Animated.View style={[styles.dot, third]} />
    </Animated.View>
  );
});
Interlude.displayName = 'LyricInterlude';

interface LineProps {
  row: LyricRow;
  index: number;
  current: SharedValue<number>;
  browsing: SharedValue<boolean>;
  onPress: (row: LyricRow) => void;
  onMeasure: (index: number, top: number) => void;
}

const Line = memo(({ row, index, current, browsing, onPress, onMeasure }: LineProps) => {
  const active = useDerivedValue(() => current.value === index);
  const strength = useDerivedValue(() => {
    if (active.value) return 1;
    if (row.interlude) return 0;
    if (browsing.value) return 0.6;
    const distance = index - current.value;
    return distance < 0 ? 0.24 : Math.max(0.2, 0.46 - distance * 0.06);
  });
  const style = useAnimatedStyle(() => ({
    opacity: withTiming(strength.value, FADE),
    transform: [{ scale: withTiming(active.value ? 1 : 0.95, FADE) }],
  }));

  return (
    <Pressable
      onPress={() => onPress(row)}
      onLayout={(event: LayoutChangeEvent) => onMeasure(index, event.nativeEvent.layout.y)}
      accessibilityRole="button"
      accessibilityLabel={row.interlude ? 'Instrumental' : row.text}
      accessibilityHint="Plays from this line"
      style={styles.row}
    >
      <Animated.View style={[styles.lineOrigin, style]}>
        {row.interlude ? (
          <Interlude row={row} active={active} />
        ) : row.words ? (
          <View style={styles.words}>
            {row.words.map((word, at) => <Word key={at} word={word} active={active} />)}
          </View>
        ) : (
          <Text style={styles.line}>{row.text}</Text>
        )}
      </Animated.View>
    </Pressable>
  );
});
Line.displayName = 'LyricLine';

const SyncedLyrics = memo(({ rows, visible, reduceMotion }: { rows: LyricRow[]; visible: boolean; reduceMotion: boolean }) => {
  const list = useAnimatedRef<Animated.ScrollView>();
  const viewport = useSharedValue(0);
  const offset = useSharedValue(0);
  const glide = useSharedValue(0);
  const placed = useSharedValue(false);
  const browsing = useSharedValue(false);
  const tops = useSharedValue<number[]>([]);

  const measured = useRef<number[]>([]);
  const frame = useRef<number | null>(null);
  const resume = useRef<ReturnType<typeof setTimeout> | null>(null);

  const measure = useCallback((index: number, top: number) => {
    measured.current[index] = top;
    if (frame.current !== null) return;
    frame.current = requestAnimationFrame(() => {
      frame.current = null;
      tops.value = Array.from(measured.current, (value) => value ?? 0);
    });
  }, [tops]);

  useEffect(() => () => {
    if (frame.current !== null) cancelAnimationFrame(frame.current);
    if (resume.current) clearTimeout(resume.current);
  }, []);

  const times = useMemo(() => rows.map((row) => row.time), [rows]);
  const current = useDerivedValue(() => {
    const now = playbackProgress.positionMs.value + LEAD_MS;
    let low = 0;
    let high = times.length - 1;
    let found = -1;
    while (low <= high) {
      const middle = (low + high) >> 1;
      if (times[middle] <= now) {
        found = middle;
        low = middle + 1;
      } else {
        high = middle - 1;
      }
    }
    return found;
  });

  useAnimatedReaction(
    () => ({
      line: current.value,
      top: tops.value[Math.max(0, current.value)],
      height: viewport.value,
      browsing: browsing.value,
    }),
    (now, before) => {
      if (!visible || now.browsing || now.top === undefined || now.height === 0) return;
      const target = Math.max(0, now.top - now.height * REST_AT);
      if (!placed.value || reduceMotion) {
        placed.value = true;
        glide.value = target;
        scrollTo(list, 0, target, false);
        return;
      }
      if (before?.browsing) glide.value = offset.value;
      if (before && now.line === before.line && now.top === before.top && !before.browsing) return;
      glide.value = withSpring(target, GLIDE);
    },
    [visible, reduceMotion]
  );
  useAnimatedReaction(() => glide.value, (y) => {
    if (placed.value && !browsing.value) scrollTo(list, 0, y, false);
  });

  const cancelResume = useCallback(() => {
    if (resume.current) clearTimeout(resume.current);
  }, []);
  const beginBrowsing = useCallback(() => {
    cancelResume();
    browsing.value = true;
  }, [browsing, cancelResume]);
  const endBrowsing = useCallback(() => {
    cancelResume();
    resume.current = setTimeout(() => { browsing.value = false; }, RESUME_AFTER_MS);
  }, [browsing, cancelResume]);

  const onScroll = useAnimatedScrollHandler((event) => {
    offset.value = event.contentOffset.y;
  });

  const seekTo = useCallback((row: LyricRow) => {
    Haptics.selectionAsync();
    cancelResume();
    playbackProgress.positionMs.value = row.time;
    browsing.value = false;
    void usePlayerStore.getState().seek(row.time);
  }, [browsing, cancelResume]);

  return (
    <Animated.ScrollView
      ref={list}
      onLayout={(event) => { viewport.value = event.nativeEvent.layout.height; }}
      onScroll={onScroll}
      onScrollBeginDrag={beginBrowsing}
      onScrollEndDrag={endBrowsing}
      onMomentumScrollBegin={cancelResume}
      onMomentumScrollEnd={() => { if (browsing.value) endBrowsing(); }}
      scrollEventThrottle={16}
      showsVerticalScrollIndicator={false}
      overScrollMode="never"
      fadingEdgeLength={{ start: 56, end: 150 }}
      contentContainerStyle={styles.syncedContent}
    >
      {rows.map((row, index) => (
        <Line
          key={index}
          row={row}
          index={index}
          current={current}
          browsing={browsing}
          onPress={seekTo}
          onMeasure={measure}
        />
      ))}
    </Animated.ScrollView>
  );
});
SyncedLyrics.displayName = 'SyncedLyrics';

interface LyricsViewProps {
  visible: boolean;
  /** 0 closed, 1 open */
  progress: SharedValue<number>;
  track: PlayerTrack;
  isPlaying: boolean;
  bottomInset: number;
  reduceMotion: boolean;
  onClose: () => void;
}

/** The lyrics page. The artwork itself is drawn by the player, which moves it into the gap in the header. */
export const LyricsView = memo(({ visible, progress, track, isPlaying, bottomInset, reduceMotion, onClose }: LyricsViewProps) => {
  const insets = useSafeAreaInsets();
  const lyrics = usePlayerStore((s) => s.lyrics);
  const loading = usePlayerStore((s) => s.isLyricsLoading);
  const playingId = usePlayerStore((s) => s.currentTrack?.id);

  useEffect(() => {
    const state = usePlayerStore.getState();
    if (visible && state.currentTrack && !state.isLyricsLoading && state.lyrics?.trackId !== state.currentTrack.id) {
      void state.fetchLyrics(state.currentTrack);
    }
  }, [visible, playingId]);

  const own = lyrics && playingId && (!lyrics.trackId || lyrics.trackId === playingId) ? lyrics : null;
  const synced = own?.synced ?? false;
  const rows = useMemo(() => buildLyricRows(own?.lyrics ?? [], synced), [own, synced]);

  const page = useAnimatedStyle(() => ({ opacity: progress.value }));
  const body = useAnimatedStyle(() => ({
    transform: [{ translateY: reduceMotion ? 0 : (1 - progress.value) * 48 }],
  }));

  return (
    <Animated.View
      pointerEvents={visible ? 'box-none' : 'none'}
      style={[StyleSheet.absoluteFill, { paddingTop: insets.top + LYRICS_ART.top, paddingBottom: bottomInset }, page]}
    >
      <View style={styles.header}>
        <Pressable
          onPress={onClose}
          style={styles.headerTitle}
          accessibilityRole="button"
          accessibilityLabel={`${track.title}, ${track.artist}. Close lyrics`}
        >
          <Text style={styles.title} numberOfLines={1}>{track.title}</Text>
          <Text style={styles.artist} numberOfLines={1}>{track.artist}</Text>
        </Pressable>
        <PressScale
          scaleTo={0.88}
          hitSlop={8}
          haptic={Haptics.ImpactFeedbackStyle.Light}
          onPress={() => { void (isPlaying ? PlaybackService.pause() : PlaybackService.play()); }}
          style={styles.playButton}
          accessibilityRole="button"
          accessibilityLabel={isPlaying ? 'Pause' : 'Play'}
        >
          <Ionicons name={isPlaying ? 'pause' : 'play'} size={20} color={palette.ink} style={!isPlaying && styles.playGlyph} />
        </PressScale>
      </View>

      <Animated.View style={[styles.body, body]}>
        {rows.length > 0 ? (
          synced ? (
            <SyncedLyrics key={playingId} rows={rows} visible={visible} reduceMotion={reduceMotion} />
          ) : (
            <Animated.ScrollView
              key={playingId}
              showsVerticalScrollIndicator={false}
              overScrollMode="never"
              fadingEdgeLength={{ start: 40, end: 90 }}
              contentContainerStyle={styles.plainContent}
            >
              {rows.map((row, index) => <Text key={index} style={styles.plainLine}>{row.text}</Text>)}
            </Animated.ScrollView>
          )
        ) : loading ? (
          <View style={styles.message}>
            <ActivityIndicator color="rgba(255,255,255,0.7)" accessibilityLabel="Loading lyrics" />
          </View>
        ) : (
          <View style={styles.message}>
            <Text style={styles.messageTitle}>No Lyrics</Text>
            <Text style={styles.messageText}>There are no lyrics for this song yet.</Text>
          </View>
        )}
      </Animated.View>
    </Animated.View>
  );
});
LyricsView.displayName = 'LyricsView';

const styles = StyleSheet.create({
  header: {
    height: LYRICS_ART.size,
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: LYRICS_ART.left + LYRICS_ART.size + 14,
    paddingRight: 24,
    gap: 12,
  },
  headerTitle: { flex: 1, minHeight: LYRICS_ART.size, justifyContent: 'center' },
  title: { fontFamily: 'Inter_600SemiBold', fontSize: 16, lineHeight: 21, letterSpacing: -0.2, color: palette.ink },
  artist: { fontFamily: 'Inter_400Regular', fontSize: 14, lineHeight: 19, color: 'rgba(255,255,255,0.62)' },
  playButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.14)',
  },
  playGlyph: { marginLeft: 2 },
  body: { flex: 1, marginTop: 10 },
  syncedContent: { paddingTop: 32, paddingBottom: 460 },
  row: { paddingHorizontal: 24, paddingVertical: 12 },
  lineOrigin: { transformOrigin: 'left center' },
  words: { flexDirection: 'row', flexWrap: 'wrap' },
  line: { fontFamily: 'Manrope_700Bold', fontSize: 30, lineHeight: 39, letterSpacing: -0.6, color: palette.ink },
  dots: { flexDirection: 'row', alignSelf: 'flex-start', gap: 9, height: 39, alignItems: 'center' },
  dot: { width: 12, height: 12, borderRadius: 6, backgroundColor: palette.ink },
  plainContent: { paddingHorizontal: 24, paddingTop: 28, paddingBottom: 120 },
  plainLine: {
    fontFamily: 'Manrope_700Bold',
    fontSize: 22,
    lineHeight: 34,
    letterSpacing: -0.3,
    color: 'rgba(255,255,255,0.9)',
  },
  message: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 6, paddingHorizontal: 40, paddingBottom: 60 },
  messageTitle: { fontFamily: 'Manrope_700Bold', fontSize: 22, lineHeight: 28, letterSpacing: -0.3, color: palette.ink },
  messageText: { fontFamily: 'Inter_400Regular', fontSize: 15, lineHeight: 21, color: 'rgba(255,255,255,0.6)', textAlign: 'center' },
});
