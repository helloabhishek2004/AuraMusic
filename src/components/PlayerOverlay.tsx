import { PlaybackService } from "@/src/features/player/services/playback.service";
import React, {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  useWindowDimensions,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";

import {
  Gesture,
  GestureDetector,
} from "react-native-gesture-handler";
import Animated, {
  Easing as REasing,
  Extrapolate,
  FadeIn,
  interpolate,
  runOnJS,
  useAnimatedStyle,
  useDerivedValue,
  useSharedValue,
  withSpring,
  withTiming,
  useAnimatedReaction,
  SharedValue,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import { Ionicons } from "@expo/vector-icons";
import * as Haptics from '@/src/utils/haptics';
import { useRouter, useSegments } from "expo-router";
import { playbackProgress } from "@/src/features/player/services/playback-progress";

import { usePlayerUIStore } from "@/src/features/player/store/player-ui.store";
import { useBackHandler, BackPriority } from "@/src/navigation/back";
import { usePlayerStore } from "@/src/features/player/store/player.store";
import { useMusicActions } from "@/src/context/MusicContext";
import { useLikesStore } from "@/src/features/likes/store/likes.store";
import { DownloadButton } from "@/src/components/ui/download-button";
import { Marquee } from "./ui/marquee";
import MiniPlayer from "./MiniPlayer";
import { QueueSheet } from "@/src/features/player/components/QueueSheet";
import { LYRICS_ART, LyricsView } from "@/src/features/player/components/LyricsView";
import { useTrackSwipe } from "@/src/features/player/hooks/use-track-swipe";
import { rubberBand } from "@/src/components/ui/glass/sheet-motion";
import { NowPlayingArtworkStage, NowPlayingBackdropStage } from "@/src/features/player/components/NowPlayingArtworkStage";
import { SleepTimerSheet } from "@/src/features/player/components/SleepTimerSheet";
import { formatSleepTimerRemaining, useSleepTimerStore } from "@/src/features/player/store/sleep-timer.store";
import { PressScale } from "@/src/components/ui/press-scale";
import { palette } from "@/src/design/tokens";
import { LiquidSheet, SheetAction, SheetGroup } from "@/src/components/ui/glass";
import AddToPlaylistSheet from "@/src/features/playlist/components/AddToPlaylistSheet";
import { openAlbum, openArtist, openArtistByName } from "@/src/navigation/music-navigation";
import { isGeneratedArtwork, resolveArtwork } from "@/src/features/player/utils/artwork-resolver";
import { AuraArtwork } from "@/src/components/ui/aura-artwork";
import { useReducedMotionPreference } from "@/src/hooks/use-accessibility-preferences";

import { MotionTiming, MotionSpring } from "@/src/design/motion";
import { getBottomOffset, miniPlayerWidth } from "@/src/constants/navigation";


const SPR_MAIN = MotionSpring.PLAYER_EXPAND;
const SPR_LYRICS = { damping: 27, stiffness: 185, mass: 1 };
const SPR_BREATH = { damping: 18, stiffness: 140, mass: 1 };
const SPR_REBOUND = MotionSpring.SNAPPY;
const SPR_THUMB = MotionSpring.TAPPING;

/** Where everything sits. A tablet on its side has the artwork on the left and the controls on the right. */
function playerLayout(SW: number, SH: number, top: number) {
  const wide = SW >= 700;
  const beside = wide && SW > SH;
  const ART_BOX = Math.round(
    beside ? Math.min(SH * 0.64, SW * 0.4, 560) : wide ? Math.min(SW * 0.72, SH * 0.45, 560) : Math.min(SW * 0.85, 360)
  );
  const ART_LEFT = beside ? (SW / 2 - ART_BOX) / 2 + 12 : (SW - ART_BOX) / 2;
  return {
    SW,
    SH,
    ART_BOX,
    ART_LEFT,
    ART_TOP: beside ? Math.max(24, (SH - ART_BOX) / 2 - top) : 60,
    NAV_WIDTH: miniPlayerWidth(SW),
    SWIPE_STRIDE: ART_BOX + 28,
    GESTURE_ZONE: SH * 0.6,
    controls: beside
      ? { left: SW / 2, right: 0, top: SH * 0.2, paddingHorizontal: 44 }
      : { left: 0, right: 0, top: SH * 0.58 + 25, paddingHorizontal: wide ? ART_LEFT : 28 },
    bar: beside
      ? { left: SW / 2, right: 0, paddingHorizontal: 52 }
      : { left: 0, right: 0, paddingHorizontal: wide ? ART_LEFT : 40 },
  };
}

// ── Colour Helpers (Optimized Fallback Only) ──────────────────────────────────

const isLocalDeviceTrack = (track: any) => {
  if (!track) return false;
  // A pure local device track (from device storage scan, not cached/downloaded)
  // has a content:// URI which is Android's content provider format for local media
  const uri = track.url || '';
  if (uri.startsWith('content://')) return true;
  // Also check if source is explicitly 'local' (from local_library scan)
  return track.source === 'local';
};

const formatArtistDisplay = (artistStr?: string): string => {
  if (!artistStr || typeof artistStr !== 'string' || artistStr.trim() === '') return "—";
  return artistStr.trim();
};

// ── Playback Scrubber (Optimized) ──────────────────────────────────────────
const timeLabelStyle = StyleSheet.create({
  label: {
    fontSize: 11,
    fontWeight: "600",
    color: "rgba(255,255,255,0.55)",
    padding: 0,
    margin: 0,
    minHeight: 0,
    minWidth: 0,
    backgroundColor: 'transparent',
    includeFontPadding: false,
  }
}).label;

// ── Playback Scrubber (Optimized & Zero-Lag 1Hz Updates) ───────────────────
const TimeDisplay = memo(({ effectivePosMs }: { effectivePosMs: SharedValue<number> }) => {
  const [elapsed, setElapsed] = useState("0:00");
  const [remaining, setRemaining] = useState("-0:00");

  useAnimatedReaction(
    () => {
      const pos = effectivePosMs.value;
      const dur = playbackProgress.durationMs.value;
      const nowSec = Math.max(0, Math.floor(pos / 1000));
      const durSec = Math.max(0, Math.floor(dur / 1000));
      return { nowSec, durSec };
    },
    (cur, prev) => {
      'worklet';
      if (!prev || cur.nowSec !== prev.nowSec || cur.durSec !== prev.durSec) {
        const remainingSec = Math.max(0, cur.durSec - cur.nowSec);
        const elapsedM = Math.floor(cur.nowSec / 60);
        const elapsedS = cur.nowSec % 60;
        const eStr = `${elapsedM}:${elapsedS < 10 ? '0' : ''}${elapsedS}`;
        const remainM = Math.floor(remainingSec / 60);
        const remainS = remainingSec % 60;
        const rStr = `-${remainM}:${remainS < 10 ? '0' : ''}${remainS}`;
        runOnJS(setElapsed)(eStr);
        runOnJS(setRemaining)(rStr);
      }
    }
  );

  return (
    <View style={st.timeLabelRow}>
      <Text style={[timeLabelStyle, { textAlign: "left" }]}>{elapsed}</Text>
      <Text style={[timeLabelStyle, { textAlign: "right" }]}>{remaining}</Text>
    </View>
  );
});

const PlaybackScrubber = memo(({ openness }: { openness: SharedValue<number> }) => {
  const seek = usePlayerStore(s => s.seek);
  const currentTrackId = usePlayerStore(s => s.currentTrack?.id);

  const scrubX = useSharedValue(0);
  const scrubW = useSharedValue(1);
  const isScrub = useSharedValue(false);
  const thumbSc = useSharedValue(0);
  const effectivePosMs = useSharedValue(playbackProgress.positionMs.value);
  const pendingSeekMs = useSharedValue(-1);
  const seekOriginMs = useSharedValue(0);
  const seekLockUntilMs = useSharedValue(0);

  useEffect(() => {
    pendingSeekMs.value = -1;
    seekLockUntilMs.value = 0;
    isScrub.value = false;
  }, [currentTrackId, isScrub, pendingSeekMs, seekLockUntilMs]);

  const performSeek = useCallback((millis: number) => {
    seek(millis);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
  }, [seek]);

  useAnimatedReaction(
    () => ({
      pos: playbackProgress.positionMs.value,
      dur: playbackProgress.durationMs.value,
      w: scrubW.value,
      scrubbing: isScrub.value,
      sx: scrubX.value,
    }),
    (cur) => {
      "worklet";
      if (cur.dur <= 0 || cur.w <= 0) return;
      if (cur.scrubbing) {
        effectivePosMs.value = Math.max(0, Math.min(cur.dur, (cur.sx / cur.w) * cur.dur));
        return;
      }
      if (pendingSeekMs.value >= 0) {
        const now = Date.now();
        const closeToTarget = Math.abs(cur.pos - pendingSeekMs.value) <= 650;
        const movedFromOrigin = Math.abs(cur.pos - seekOriginMs.value) > 350;
        if (now <= seekLockUntilMs.value && !(closeToTarget && movedFromOrigin)) {
          return;
        }
        pendingSeekMs.value = -1;
        seekLockUntilMs.value = 0;
      }
      const pct = Math.min(1, Math.max(0, cur.pos / cur.dur));
      scrubX.value = pct * cur.w;
      effectivePosMs.value = cur.pos;
    }
  );

  const pan = useMemo(() => Gesture.Pan()
    .onStart(e => {
      "worklet";
      if (openness.value < 0.9) return;
      isScrub.value = true;
      thumbSc.value = withSpring(1, SPR_THUMB);
      const x = Math.max(0, Math.min(e.x, scrubW.value));
      scrubX.value = x;
      if (scrubW.value > 0 && playbackProgress.durationMs.value > 0) {
        effectivePosMs.value = (x / scrubW.value) * playbackProgress.durationMs.value;
      }
      runOnJS(Haptics.impactAsync)(Haptics.ImpactFeedbackStyle.Light);
    })
    .onUpdate(e => {
      "worklet";
      if (!isScrub.value) return;
      const x = Math.max(0, Math.min(e.x, scrubW.value));
      scrubX.value = x;
      if (scrubW.value > 0 && playbackProgress.durationMs.value > 0) {
        effectivePosMs.value = (x / scrubW.value) * playbackProgress.durationMs.value;
      }
    })
    .onEnd(() => {
      "worklet";
      if (!isScrub.value) return;
      const pct = scrubW.value > 0 ? scrubX.value / scrubW.value : 0;
      const targetMs = Math.max(0, pct * playbackProgress.durationMs.value);
      seekOriginMs.value = playbackProgress.positionMs.value;
      pendingSeekMs.value = targetMs;
      seekLockUntilMs.value = Date.now() + 900;
      effectivePosMs.value = targetMs;
      isScrub.value = false;
      thumbSc.value = withSpring(0, SPR_THUMB);
      runOnJS(performSeek)(targetMs);
    }), [performSeek, openness]);

  const tap = useMemo(() => Gesture.Tap()
    .onStart(e => {
      "worklet";
      if (openness.value < 0.9) return;
      const x = Math.max(0, Math.min(e.x, scrubW.value));
      const pct = scrubW.value > 0 ? x / scrubW.value : 0;
      const targetMs = Math.max(0, pct * playbackProgress.durationMs.value);
      seekOriginMs.value = playbackProgress.positionMs.value;
      pendingSeekMs.value = targetMs;
      seekLockUntilMs.value = Date.now() + 900;
      effectivePosMs.value = targetMs;
      scrubX.value = withTiming(x, { duration: 140 });
      runOnJS(performSeek)(targetMs);
      runOnJS(Haptics.impactAsync)(Haptics.ImpactFeedbackStyle.Medium);
    }), [performSeek, openness]);

  const fillStyle = useAnimatedStyle(() => {
    const s = scrubW.value > 0 ? scrubX.value / scrubW.value : 0;
    const tx = ((s - 1) * scrubW.value) / 2;
    return {
      transform: [
        { translateX: tx },
        { scaleX: s }
      ],
      width: scrubW.value,
      left: 0,
    };
  });

  const thumbStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: scrubX.value - 9 }, { scale: thumbSc.value }],
  }));

  return (
    <View style={st.scrubWrap}>
      <GestureDetector gesture={Gesture.Race(pan, tap)}>
        <Animated.View style={st.scrubTouch}>
          <View style={st.scrubTrack} onLayout={e => { scrubW.value = e.nativeEvent.layout.width; }}>
            <View style={st.scrubBg} />
            <Animated.View style={[st.scrubFill, fillStyle]} />
            <Animated.View style={[st.scrubThumb, thumbStyle]}><View style={st.scrubThumbDot} /></Animated.View>
          </View>
        </Animated.View>
      </GestureDetector>
      <TimeDisplay effectivePosMs={effectivePosMs} />
    </View>
  );
});

// ── Volume Control (Optimized) ───────────────────────────────────────────────
const VolumeControl = memo(({ openness }: { openness: SharedValue<number> }) => {
  const nativeVol = usePlayerStore(s => s.volume);
  const setVolume = usePlayerStore(s => s.setVolume);

  const volX = useSharedValue(nativeVol);
  const volW = useSharedValue(0);
  const isAdj = useSharedValue(false);
  const thumbSc = useSharedValue(0);

  useEffect(() => { if (!isAdj.value) volX.value = nativeVol; }, [nativeVol]);

  const pan = Gesture.Pan()
    .onStart(e => {
      "worklet";
      if (openness.value < 0.9) return;
      isAdj.value = true;
      thumbSc.value = withSpring(1, SPR_THUMB);
      const v = volW.value > 0 ? Math.max(0, Math.min(e.x / volW.value, 1)) : 0;
      volX.value = v;
      runOnJS(Haptics.impactAsync)(Haptics.ImpactFeedbackStyle.Light);
    })
    .onUpdate(e => {
      "worklet";
      if (!isAdj.value) return;
      const v = volW.value > 0 ? Math.max(0, Math.min(e.x / volW.value, 1)) : 0;
      volX.value = v;
    })
    .onEnd(() => {
      "worklet";
      if (!isAdj.value) return;
      runOnJS(setVolume)(volX.value);
      isAdj.value = false;
      thumbSc.value = withSpring(0, SPR_THUMB);
    });

  const fillStyle = useAnimatedStyle(() => {
    const s = volX.value;
    const tx = ((s - 1) * volW.value) / 2;
    return {
      transform: [
        { translateX: tx },
        { scaleX: s }
      ],
      width: volW.value,
      left: 0,
    };
  });
  const thumbStyle = useAnimatedStyle(() => ({ transform: [{ translateX: volX.value * volW.value - 8 }, { scale: thumbSc.value }] }));

  return (
    <View style={st.volWrap}>
      <Ionicons name="volume-mute-outline" size={28} color="rgba(255,255,255,0.45)" />
      <GestureDetector gesture={pan}>
        <Animated.View style={st.volTouch}>
          <View style={st.volTrack} onLayout={e => { volW.value = e.nativeEvent.layout.width; }}>
            <View style={st.volBg} />
            <Animated.View style={[st.volFill, fillStyle]} />
            <Animated.View style={[st.volThumb, thumbStyle]}><View style={st.volThumbDot} /></Animated.View>
          </View>
        </Animated.View>
      </GestureDetector>
      <Ionicons name="volume-high-outline" size={28} color="rgba(255,255,255,0.45)" />
    </View>
  );
});

const PlayPauseBtn = memo(({ isPlaying, onPress }: { isPlaying: boolean; onPress: () => void }) => {
  const sc = useSharedValue(1);
  const style = useAnimatedStyle(() => ({ transform: [{ scale: sc.value }] }));
  return (
    <Pressable
      onPressIn={() => { sc.value = withSpring(0.88, SPR_MAIN); }}
      onPressOut={() => { sc.value = withSpring(1, SPR_MAIN); }}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={isPlaying ? "Pause" : "Play"}
      style={st.playBtn}
    >
      <Animated.View style={style}><Ionicons name={isPlaying ? "pause" : "play"} size={54} color="#FFF" /></Animated.View>
    </Pressable>
  );
});

const SkipBtn = memo(({ icon, onPress, label }: { icon: string; onPress: () => void; label: string }) => {
  const sc = useSharedValue(1);
  const style = useAnimatedStyle(() => ({ transform: [{ scale: sc.value }] }));
  return (
    <Pressable
      onPressIn={() => { sc.value = withSpring(0.88, SPR_MAIN); }}
      onPressOut={() => { sc.value = withSpring(1, SPR_MAIN); }}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={st.skipBtn}
    >
      <Animated.View style={style}><Ionicons name={icon as any} size={36} color="#FFF" /></Animated.View>
    </Pressable>
  );
});

// ── Secondary Sheets ─────────────────────────────────────────────────────────
const MoreMenuSurface = memo(({ visible, onClose, currentTrack, onAddToPlaylist, onOpenSleepTimer }: any) => {
  const isShuffle = usePlayerStore(s => s.isShuffle);
  const repeatMode = usePlayerStore(s => s.repeatMode);
  const sleepActive = useSleepTimerStore(s => s.active);
  const sleepMode = useSleepTimerStore(s => s.mode);
  const sleepRemaining = useSleepTimerStore(s => s.remainingMs);
  const { toggleRepeat, toggleShuffle, play, pause, prev, next } = useMusicActions();
  const router = useRouter();
  const rawAlbum = currentTrack?.album || (currentTrack as any)?.albumName || "";
  const rawTitle = currentTrack?.title || "";
  const hasAlbum = Boolean(currentTrack?.albumId) || (
    Boolean(rawAlbum) && 
    rawAlbum.trim() !== "" &&
    rawAlbum.toLowerCase() !== rawTitle.toLowerCase() && 
    rawAlbum.toLowerCase() !== "single" && 
    rawAlbum.toLowerCase() !== "unknown album"
  );

  const artistName = currentTrack?.artist || currentTrack?.artistName || currentTrack?.author || "";
  const repeatLabel = repeatMode === "track" ? "Repeat One" : repeatMode === "queue" ? "Repeat All" : "Repeat Off";

  return (
    <LiquidSheet
      visible={visible}
      onClose={onClose}
      title={currentTrack?.title || "—"}
      subtitle={formatArtistDisplay(currentTrack?.artist)}
      leading={
        <AuraArtwork
          source={resolveArtwork(currentTrack, 'card')}
          entityName={currentTrack?.title}
          entityType="song"
          style={st.menuArt}
          contentFit="cover"
          cachePolicy="memory-disk"
        />
      }
    >
      <View style={{ flexDirection: "row", gap: 10 }}>
        <PressScale
          wrapperStyle={{ flex: 1 }}
          style={[st.menuPill, isShuffle && { backgroundColor: "rgba(255,255,255,0.2)" }]}
          haptic={Haptics.ImpactFeedbackStyle.Light}
          onPress={toggleShuffle}
          accessibilityRole="switch"
          accessibilityLabel="Shuffle"
          accessibilityState={{ checked: isShuffle }}
        >
          <Ionicons name="shuffle" size={20} color={isShuffle ? palette.primary : "#FFF"} />
          <Text style={[st.menuPillText, isShuffle && { color: palette.primary }]}>Shuffle</Text>
        </PressScale>
        <PressScale
          wrapperStyle={{ flex: 1 }}
          style={[st.menuPill, repeatMode !== "off" && { backgroundColor: "rgba(255,255,255,0.2)" }]}
          haptic={Haptics.ImpactFeedbackStyle.Light}
          onPress={toggleRepeat}
          accessibilityRole="button"
          accessibilityLabel={repeatLabel}
        >
          <Ionicons name={repeatMode === "off" ? "repeat-outline" : "repeat"} size={20} color={repeatMode !== "off" ? palette.primary : "#FFF"} />
          <Text style={[st.menuPillText, repeatMode !== "off" && { color: palette.primary }]}>{repeatLabel}</Text>
        </PressScale>
      </View>
      <SheetGroup>
        <SheetAction icon="add-circle-outline" label="Add to Playlist" onPress={() => { onClose(); onAddToPlaylist(); }} />
        <SheetAction
          icon={sleepActive ? "moon" : "moon-outline"}
          color={sleepActive ? palette.primary : undefined}
          label="Sleep Timer"
          detail={sleepActive ? (sleepMode === "end_of_track" ? "End of track" : formatSleepTimerRemaining(sleepRemaining)) : undefined}
          onPress={() => { onClose(); onOpenSleepTimer?.(); }}
        />
      </SheetGroup>
      {(hasAlbum || !!artistName) && (
        <SheetGroup>
          {hasAlbum && (
            <SheetAction
              icon="disc-outline"
              label="View Album"
              onPress={() => {
                onClose();
                const targetAlbum = currentTrack?.albumId || rawAlbum;
                if (targetAlbum) openAlbum(router, targetAlbum);
              }}
            />
          )}
          {!!artistName && (
            <SheetAction
              icon="person-outline"
              label="View Artist"
              onPress={() => {
                onClose();
                if (currentTrack?.artistId) openArtist(router, currentTrack.artistId);
                else openArtistByName(router, artistName);
              }}
            />
          )}
        </SheetGroup>
      )}
    </LiquidSheet>
  );
});

interface PlayerOverlayProps {
  expandProgress: SharedValue<number>;
}

const MINI_ART = 48;
const BOTTOM_BUTTON = 48;

const mix = (from: number, to: number, t: number) => {
  "worklet";
  return from + (to - from) * t;
};

const SwipeCover = ({ track }: { track: any }) => (
  <AuraArtwork
    source={resolveArtwork(track, 'player')}
    placeholderUri={resolveArtwork(track, 'card')}
    entityName={track.title}
    entityType="song"
    borderRadius={0}
    style={StyleSheet.absoluteFill}
    transition={0}
  />
);

function PlayerOverlay({ expandProgress }: PlayerOverlayProps) {
  const router = useRouter();
  const segments = useSegments();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const layout = useMemo(() => playerLayout(width, height, insets.top), [height, insets.top, width]);
  const { SW, SH, ART_BOX, ART_LEFT, ART_TOP, NAV_WIDTH, SWIPE_STRIDE, GESTURE_ZONE } = layout;
  const reduceMotion = useReducedMotionPreference();
  const reduceMotionShared = useSharedValue(false);

  useEffect(() => {
    reduceMotionShared.value = reduceMotion;
  }, [reduceMotion, reduceMotionShared]);

  const isExpanded = usePlayerUIStore(s => s.isExpanded);
  const expand = usePlayerUIStore(s => s.expand);
  const collapse = usePlayerUIStore(s => s.collapse);
  const activeSurface = usePlayerUIStore(s => s.activeSurface);

  const currentTrack = usePlayerStore(s => s.currentTrack);
  const confirmedTrack = usePlayerStore(s => s.confirmedTrack);
  const playbackError = usePlayerStore(s => s.error);
  const isPlaying = usePlayerStore(s => s.isPlaying);
  const isPaused = usePlayerStore(s => !s.isPlaying && !s.isBuffering && s.status === 'paused');

  const swipe = useTrackSwipe(confirmedTrack ?? currentTrack);
  const { x: swipeX, committed: swipeCommitted, shown: displayTrack, previous: prevTrack, next: nextTrack } = swipe;

  const sleepActive = useSleepTimerStore(s => s.active);
  const sleepMode = useSleepTimerStore(s => s.mode);
  const sleepRemaining = useSleepTimerStore(s => s.remainingMs);

  // Have both neighbours' artwork ready before a swipe starts
  useEffect(() => {
    const urls = new Set<string>();
    for (const track of [prevTrack, nextTrack]) {
      if (!track) continue;
      urls.add(resolveArtwork(track, 'card'));
      urls.add(resolveArtwork(track, 'player'));
    }
    const remote = [...urls].filter(url => url && !isGeneratedArtwork(url));
    if (remote.length > 0) Image.prefetch(remote, 'memory-disk').catch(() => {});
  }, [prevTrack, nextTrack]);

  const hasPrev = useSharedValue(false);
  const hasNext = useSharedValue(false);
  useEffect(() => {
    hasPrev.value = Boolean(prevTrack);
    hasNext.value = Boolean(nextTrack);
  }, [hasNext, hasPrev, nextTrack, prevTrack]);

  const isLiked = useLikesStore(s => !!(displayTrack?.id && s.likedTrackIds[displayTrack.id]));
  const toggleLike = useLikesStore(s => s.toggleLike);

  const openLyrics = usePlayerUIStore(s => s.openLyrics);
  const openQueue = usePlayerUIStore(s => s.openQueue);
  const openMenu = usePlayerUIStore(s => s.openMenu);
  const openSleepTimer = usePlayerUIStore(s => s.openSleepTimer);
  const closeSurface = usePlayerUIStore(s => s.closeSubSurface);

  const [showPlaylist, setShowPlaylist] = useState(false);

  const handlePlayPause = useCallback(() => {
    if (isPlaying) PlaybackService.pause();
    else PlaybackService.play();
  }, [isPlaying]);

  const skip = useCallback((direction: -1 | 1) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    const player = usePlayerStore.getState();
    void (direction === 1 ? player.next() : player.previous(true));
  }, []);

  const handleRetryTrack = useCallback(() => {
    const target = currentTrack || displayTrack;
    if (!target) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    const { queue, currentIndex } = usePlayerStore.getState();
    void PlaybackService.loadTrack(target, queue, Math.max(0, currentIndex));
  }, [currentTrack, displayTrack]);

  const artistText = formatArtistDisplay(displayTrack?.artist || (displayTrack as any)?.artistName || (displayTrack as any)?.author);
  const handleArtistPress = useCallback(() => {
    if (artistText === "—") return;
    collapse();
    if (displayTrack?.artistId) openArtist(router, displayTrack.artistId);
    else openArtistByName(router, artistText);
  }, [artistText, collapse, displayTrack, router]);

  const handleLikePress = useCallback(() => {
    if (displayTrack) toggleLike(displayTrack);
  }, [displayTrack, toggleLike]);

  const toggleSurface = (surface: 'lyrics' | 'queue' | 'menu', open: () => void) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    if (activeSurface === surface) closeSurface();
    else open();
  };

  // ── Lyrics ────────────────────────────────────────────────────────────────
  const lyricsOpen = activeSurface === 'lyrics' && isExpanded;
  const lyrics = useSharedValue(0);
  const [lyricsMounted, setLyricsMounted] = useState(false);
  if (lyricsOpen && !lyricsMounted) setLyricsMounted(true);

  useEffect(() => {
    lyrics.value = reduceMotion
      ? withTiming(lyricsOpen ? 1 : 0, { duration: MotionTiming.REDUCED })
      : withSpring(lyricsOpen ? 1 : 0, SPR_LYRICS);
    if (lyricsOpen) return;
    const timer = setTimeout(() => setLyricsMounted(false), 600);
    return () => clearTimeout(timer);
  }, [lyrics, lyricsOpen, reduceMotion]);

  // Sheets stay mounted while they slide away
  const [sheetsSeen, setSheetsSeen] = useState({ queue: false, menu: false, sleep: false });
  if ((activeSurface === 'queue' || activeSurface === 'menu' || activeSurface === 'sleep') && !sheetsSeen[activeSurface]) {
    setSheetsSeen({ ...sheetsSeen, [activeSurface]: true });
  }

  // ── Expanding and collapsing ──────────────────────────────────────────────
  const isTabScreen = segments[0] === '(tabs)';
  const bottomOffset = getBottomOffset(isTabScreen, insets);

  const startProgress = useSharedValue(0);
  const dismissY = useSharedValue(0);
  const canDrag = useSharedValue(true);
  useEffect(() => {
    canDrag.value = activeSurface === 'controls';
  }, [activeSurface, canDrag]);

  useEffect(() => {
    if (!isExpanded) dismissY.value = withTiming(0, { duration: MotionTiming.STANDARD });
    expandProgress.value = reduceMotion
      ? withTiming(isExpanded ? 1 : 0, { duration: MotionTiming.REDUCED })
      : withSpring(isExpanded ? 1 : 0, SPR_MAIN);
  }, [dismissY, expandProgress, isExpanded, reduceMotion]);

  /** Settles at once, then lets the store catch up, so nothing waits for the animation */
  const settle = useCallback((open: boolean) => {
    if (open) expand();
    else collapse();
  }, [collapse, expand]);
  const openFromTap = useCallback(() => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    expand();
  }, [expand]);

  const release = useCallback((open: boolean, velocity: number) => {
    "worklet";
    expandProgress.value = reduceMotionShared.value
      ? withTiming(open ? 1 : 0, { duration: 150 })
      : withSpring(open ? 1 : 0, { ...SPR_MAIN, velocity });
    dismissY.value = reduceMotionShared.value ? withTiming(0, { duration: 150 }) : withSpring(0, SPR_REBOUND);
    runOnJS(settle)(open);
  }, [dismissY, expandProgress, reduceMotionShared, settle]);

  const miniGesture = useMemo(() => {
    const pan = Gesture.Pan()
      .onStart(() => {
        startProgress.value = expandProgress.value;
      })
      .onUpdate((e) => {
        expandProgress.value = Math.max(0, Math.min(1, startProgress.value - e.translationY / (SH * 0.65)));
      })
      .onEnd((e) => {
        release(e.velocityY < -400 || (expandProgress.value > 0.45 && e.velocityY < 400), -e.velocityY / (SH * 0.65));
      });
    const tap = Gesture.Tap().onStart(() => {
      runOnJS(openFromTap)();
    });
    return Gesture.Exclusive(pan, tap);
  }, [SH, expandProgress, openFromTap, release, startProgress]);

  const dragDown = useCallback((dy: number) => {
    "worklet";
    const y = Math.max(0, dy);
    dismissY.value = y;
    expandProgress.value = Math.max(0, Math.min(1, startProgress.value - y / (SH * 0.85)));
  }, [SH, dismissY, expandProgress, startProgress]);
  const releaseDown = useCallback((dy: number, velocity: number) => {
    "worklet";
    release(!(dy > SH * 0.2 || velocity > 450), -velocity / (SH * 0.85));
  }, [SH, release]);

  const pagePan = useMemo(() => Gesture.Pan()
    .activeOffsetY([-10, 10])
    .onStart(() => {
      startProgress.value = expandProgress.value;
    })
    .onUpdate((e) => {
      if (canDrag.value) dragDown(e.translationY);
    })
    .onEnd((e) => {
      if (canDrag.value) releaseDown(e.translationY, e.velocityY);
    }), [canDrag, dragDown, expandProgress, releaseDown, startProgress]);

  // ── Swiping the artwork ───────────────────────────────────────────────────
  const commitRef = useRef(swipe.commit);
  useEffect(() => {
    commitRef.current = swipe.commit;
  }, [swipe.commit]);
  const commitSwipe = useCallback((direction: -1 | 1, duration: number) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    commitRef.current(direction, duration);
  }, []);

  const dragAxis = useSharedValue<'none' | 'x' | 'y'>('none');
  const dragFrom = useSharedValue(0);
  const artworkPan = useMemo(() => Gesture.Pan()
    .onStart(() => {
      dragAxis.value = 'none';
      startProgress.value = expandProgress.value;
    })
    .onUpdate((e) => {
      if (!canDrag.value) return;
      const { translationX: dx, translationY: dy } = e;
      if (dragAxis.value === 'none') {
        // A slide that is still finishing goes first
        if (swipeCommitted.value || (Math.abs(dx) < 8 && Math.abs(dy) < 8)) return;
        if (Math.abs(dx) > Math.abs(dy)) {
          dragAxis.value = 'x';
          dragFrom.value = dx - swipeX.value;
        } else if (dy > 0) {
          dragAxis.value = 'y';
        }
      }
      if (dragAxis.value === 'x') {
        const pulled = dx - dragFrom.value;
        const open = pulled < 0 ? hasNext.value : hasPrev.value;
        swipeX.value = open ? pulled : Math.sign(pulled) * rubberBand(Math.abs(pulled), ART_BOX * 0.4);
      } else if (dragAxis.value === 'y') {
        dragDown(dy);
      }
    })
    .onEnd((e) => {
      if (dragAxis.value === 'x') {
        const moved = swipeX.value;
        const direction = moved < 0 ? 1 : -1;
        // Speed in the direction of the swipe
        const speed = -direction * e.velocityX;
        const open = direction === 1 ? hasNext.value : hasPrev.value;
        if (open && moved !== 0 && (speed > 380 || (Math.abs(moved) > SW * 0.22 && speed > -200))) {
          const left = Math.max(0, SWIPE_STRIDE - Math.abs(moved));
          const duration = Math.min(340, Math.max(180, (3 * left * 1000) / Math.max(1, speed)));
          swipeCommitted.value = true;
          swipeX.value = withTiming(-direction * SWIPE_STRIDE, { duration, easing: REasing.out(REasing.cubic) });
          runOnJS(commitSwipe)(direction, duration);
        } else {
          swipeX.value = withSpring(0, SPR_REBOUND);
        }
      } else if (dragAxis.value === 'y') {
        releaseDown(e.translationY, e.velocityY);
      }
      dragAxis.value = 'none';
    }), [ART_BOX, SW, SWIPE_STRIDE, canDrag, commitSwipe, dragAxis, dragDown, dragFrom, expandProgress, hasNext, hasPrev, releaseDown, startProgress, swipeCommitted, swipeX]);

  useBackHandler({
    id: 'player-sub-surface',
    enabled: activeSurface !== 'controls' && isExpanded,
    priority: BackPriority.PLAYER_SUB_SURFACE,
    onBack: () => {
      closeSurface();
      return true;
    },
  });
  useBackHandler({
    id: 'player-expanded',
    enabled: isExpanded && activeSurface === 'controls',
    priority: BackPriority.EXPANDED_PLAYER,
    onBack: () => {
      collapse();
      return true;
    },
  });

  // ── Animated styles ───────────────────────────────────────────────────────
  // Artwork draws in a little while paused. Changing songs also pauses for a
  // moment, so wait before treating it as a real pause.
  const breath = useSharedValue(1);
  useEffect(() => {
    if (!isPaused) {
      breath.value = withSpring(1, SPR_BREATH);
      return;
    }
    const timer = setTimeout(() => { breath.value = withSpring(0.84, SPR_BREATH); }, 350);
    return () => clearTimeout(timer);
  }, [breath, isPaused]);

  /** The artwork's place on its way between mini player, player and lyrics header */
  const artFrame = useDerivedValue(() => {
    const p = expandProgress.value;
    const l = lyrics.value;
    const homeX = ART_LEFT + ART_BOX / 2;
    const homeY = insets.top + ART_TOP + ART_BOX / 2;
    const half = LYRICS_ART.size / 2;
    const size = mix(breath.value, LYRICS_ART.size / ART_BOX, l);
    const pageX = mix(homeX, LYRICS_ART.left + half, l);
    const pageY = mix(homeY, insets.top + LYRICS_ART.top + half, l);
    const miniX = (SW - NAV_WIDTH) / 2 + 12 + MINI_ART / 2;
    const miniY = SH - bottomOffset - 10 - MINI_ART / 2;
    return {
      x: mix(miniX, pageX, p) - homeX,
      y: mix(miniY, pageY, p) - homeY - (reduceMotionShared.value ? 0 : SH * 0.8 * (1 - p)) + dismissY.value * 0.3,
      scale: mix(MINI_ART / ART_BOX, size, p) * interpolate(dismissY.value, [0, SH * 0.4], [1, 0.92], Extrapolate.CLAMP),
      radius: mix(13 * (ART_BOX / MINI_ART), mix(14, 8 * (ART_BOX / LYRICS_ART.size), l), p),
      side: 1 - l,
    };
  }, [insets.top, bottomOffset, layout]);

  const artStyle = useAnimatedStyle(() => {
    const { x, y, scale, radius } = artFrame.value;
    const moved = Math.abs(swipeX.value);
    return {
      opacity: interpolate(moved, [0, SWIPE_STRIDE * 0.9], [1, 0.2], Extrapolate.CLAMP),
      borderRadius: radius,
      transform: [
        { translateX: x + swipeX.value },
        { translateY: y },
        { scale: scale * interpolate(moved, [0, SWIPE_STRIDE * 0.85], [1, 0.9], Extrapolate.CLAMP) },
      ],
    };
  });
  const nextArtStyle = useAnimatedStyle(() => {
    const { x, y, scale, radius, side } = artFrame.value;
    const moved = Math.max(0, -swipeX.value);
    return {
      opacity: side * interpolate(moved, [0, SWIPE_STRIDE * 0.42], [0, 1], Extrapolate.CLAMP),
      borderRadius: radius,
      transform: [
        { translateX: x + swipeX.value + SWIPE_STRIDE },
        { translateY: y },
        { scale: scale * interpolate(moved, [0, SWIPE_STRIDE * 0.85], [0.9, 1], Extrapolate.CLAMP) },
      ],
    };
  });
  const prevArtStyle = useAnimatedStyle(() => {
    const { x, y, scale, radius, side } = artFrame.value;
    const moved = Math.max(0, swipeX.value);
    return {
      opacity: side * interpolate(moved, [0, SWIPE_STRIDE * 0.42], [0, 1], Extrapolate.CLAMP),
      borderRadius: radius,
      transform: [
        { translateX: x + swipeX.value - SWIPE_STRIDE },
        { translateY: y },
        { scale: scale * interpolate(moved, [0, SWIPE_STRIDE * 0.85], [0.9, 1], Extrapolate.CLAMP) },
      ],
    };
  });

  const metaStyle = useAnimatedStyle(() => ({
    opacity: interpolate(Math.abs(swipeX.value), [0, SWIPE_STRIDE * 0.48], [1, 0], Extrapolate.CLAMP),
    transform: [{ translateX: swipeX.value * 0.16 }],
  }));
  const nextMetaStyle = useAnimatedStyle(() => {
    const moved = Math.max(0, -swipeX.value);
    return {
      opacity: interpolate(moved, [SWIPE_STRIDE * 0.3, SWIPE_STRIDE * 0.9], [0, 1], Extrapolate.CLAMP),
      transform: [{ translateX: interpolate(moved, [0, SWIPE_STRIDE], [44, 0], Extrapolate.CLAMP) }],
    };
  });
  const prevMetaStyle = useAnimatedStyle(() => {
    const moved = Math.max(0, swipeX.value);
    return {
      opacity: interpolate(moved, [SWIPE_STRIDE * 0.3, SWIPE_STRIDE * 0.9], [0, 1], Extrapolate.CLAMP),
      transform: [{ translateX: interpolate(moved, [0, SWIPE_STRIDE], [-44, 0], Extrapolate.CLAMP) }],
    };
  });

  const overlayStyle = useAnimatedStyle(() => {
    const p = expandProgress.value;
    const display = p <= 0.01 ? 'none' as const : 'flex' as const;
    if (reduceMotionShared.value) return { opacity: p, transform: [{ translateY: 0 }], display };
    return { opacity: 1, transform: [{ translateY: SH * 0.8 * (1 - p) }], display };
  });
  const backdropStyle = useAnimatedStyle(() => ({
    opacity: interpolate(expandProgress.value, [0, 0.38], [0, 1], Extrapolate.CLAMP),
  }));
  const shadeStyle = useAnimatedStyle(() => ({ opacity: 1 - lyrics.value * 0.7 }));
  const lyricsShadeStyle = useAnimatedStyle(() => ({ opacity: lyrics.value * 0.34 }));
  const controlsStyle = useAnimatedStyle(() => {
    const p = expandProgress.value;
    return {
      opacity: interpolate(p, [0.4, 0.85], [0, 1], Extrapolate.CLAMP) * interpolate(lyrics.value, [0, 0.5], [1, 0], Extrapolate.CLAMP),
      transform: [{ translateY: interpolate(p, [0.35, 1], [24, 0], Extrapolate.CLAMP) + lyrics.value * 36 }],
    };
  });
  const bottomBarStyle = useAnimatedStyle(() => ({
    opacity: interpolate(expandProgress.value, [0.4, 0.85], [0, 1], Extrapolate.CLAMP),
  }));

  const artBox = [st.artShadow, st.artBox, { top: insets.top + ART_TOP, left: ART_LEFT, width: ART_BOX, height: ART_BOX }];
  const barBottom = Math.max(insets.bottom + 8, 20);
  const moving = isExpanded && activeSurface === 'controls';

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="box-none">
      <MiniPlayer expandProgress={expandProgress} panGesture={miniGesture} bottomOffset={bottomOffset} />

      <Animated.View style={[StyleSheet.absoluteFill, overlayStyle]} pointerEvents={isExpanded ? "auto" : "none"}>
        <Animated.View style={[StyleSheet.absoluteFill, st.backdrop, backdropStyle]} pointerEvents="none">
          <NowPlayingBackdropStage track={swipe.arriving} reduceMotion={reduceMotion} />
          <Animated.View style={[StyleSheet.absoluteFill, st.lyricsShade, lyricsShadeStyle]} />
          <Animated.View style={[st.shade, shadeStyle]}>
            <LinearGradient
              colors={["transparent", "rgba(0, 0, 0, 0.15)", "rgba(0, 0, 0, 0.38)", "rgba(0, 0, 0, 0.62)", "rgba(0, 0, 0, 0.78)", "rgba(0, 0, 0, 0.86)"]}
              locations={[0, 0.2, 0.4, 0.6, 0.8, 1]}
              style={StyleSheet.absoluteFill}
            />
          </Animated.View>
        </Animated.View>

        <GestureDetector gesture={pagePan}>
          <View style={[st.gestureZone, { height: GESTURE_ZONE }]}>
            <View style={[st.grabber, { top: insets.top + 12 }]} />
          </View>
        </GestureDetector>

        {lyricsMounted && displayTrack && (
          <LyricsView
            visible={lyricsOpen}
            progress={lyrics}
            track={displayTrack}
            isPlaying={isPlaying}
            bottomInset={barBottom + BOTTOM_BUTTON + 8}
            reduceMotion={reduceMotion}
            onClose={closeSurface}
          />
        )}

        <GestureDetector gesture={artworkPan}>
          <Animated.View style={[artBox, artStyle]} pointerEvents={lyricsOpen ? "none" : "auto"}>
            <NowPlayingArtworkStage
              track={displayTrack}
              instant={swipe.sliding}
              reduceMotion={reduceMotion}
              onShown={swipe.handleShown}
            />
          </Animated.View>
        </GestureDetector>
        {prevTrack && (
          <Animated.View style={[artBox, prevArtStyle]} pointerEvents="none">
            <SwipeCover track={prevTrack} />
          </Animated.View>
        )}
        {nextTrack && (
          <Animated.View style={[artBox, nextArtStyle]} pointerEvents="none">
            <SwipeCover track={nextTrack} />
          </Animated.View>
        )}

        <Animated.View
          style={[st.controlsContent, layout.controls, { bottom: barBottom + 70 }, controlsStyle]}
          pointerEvents={lyricsOpen ? "none" : "box-none"}
        >
          <View style={st.infoRow}>
            <View style={st.meta}>
              <Animated.View style={metaStyle}>
                <Animated.View
                  key={displayTrack?.id ?? 'none'}
                  entering={swipe.sliding ? undefined : FadeIn.duration(reduceMotion ? MotionTiming.REDUCED : MotionTiming.MEDIUM)}
                >
                  <Marquee enabled={moving}>
                    <Text style={st.trackTitle} numberOfLines={1}>{displayTrack?.title || "—"}</Text>
                  </Marquee>
                  <Marquee enabled={moving}>
                    <Text style={st.artistName} numberOfLines={1} onPress={handleArtistPress} accessibilityRole="link">{artistText}</Text>
                  </Marquee>
                </Animated.View>
              </Animated.View>
              {([[prevTrack, prevMetaStyle], [nextTrack, nextMetaStyle]] as const).map(([track, style], side) => track && (
                <Animated.View key={side} style={[StyleSheet.absoluteFill, style]} pointerEvents="none" importantForAccessibility="no-hide-descendants">
                  <Text style={st.trackTitle} numberOfLines={1}>{track.title || "—"}</Text>
                  <Text style={st.artistName} numberOfLines={1}>{formatArtistDisplay(track.artist)}</Text>
                </Animated.View>
              ))}
            </View>
            <View style={st.infoActions}>
              <PressScale scaleTo={0.9} android_ripple={null}
                onPress={handleLikePress}
                hitSlop={{ top: 12, bottom: 12, left: 8, right: 8 }}
                accessibilityRole="button"
                accessibilityLabel={isLiked ? "Unlike" : "Like"}
              >
                <Ionicons name={isLiked ? "heart" : "heart-outline"} size={25} color={isLiked ? palette.primary : "#FFF"} />
              </PressScale>
              {displayTrack && !isLocalDeviceTrack(displayTrack) && <DownloadButton track={displayTrack} size={24} color="#FFF" />}
            </View>
          </View>
          <PlaybackScrubber openness={expandProgress} />
          <View style={[st.playbackRow, (sleepActive || Boolean(playbackError)) && { marginBottom: 14 }]}>
            <SkipBtn icon="play-back" label="Previous" onPress={() => skip(-1)} />
            <PlayPauseBtn isPlaying={isPlaying} onPress={handlePlayPause} />
            <SkipBtn icon="play-forward" label="Next" onPress={() => skip(1)} />
          </View>
          {(sleepActive || Boolean(playbackError)) && (
            <View style={st.statusChipRow}>
              {playbackError ? (
                <PressScale scaleTo={0.9} android_ripple={null} onPress={handleRetryTrack} style={st.errorChip} accessibilityRole="button" accessibilityLabel="Retry playback">
                  <Ionicons name="alert-circle" size={14} color="#FF6961" />
                  <Text style={st.errorChipText} numberOfLines={1}>Playback error</Text>
                  <Text style={st.errorChipRetry}>Retry</Text>
                </PressScale>
              ) : null}
              {sleepActive && (
                <PressScale scaleTo={0.9} android_ripple={null}
                  onPress={openSleepTimer}
                  style={st.sleepChip}
                  hitSlop={{ top: 8, bottom: 8, left: 10, right: 10 }}
                  accessibilityRole="button"
                  accessibilityLabel="Sleep timer active"
                >
                  <Ionicons name="moon" size={13} color={palette.primary} />
                  <Text style={st.sleepChipText}>
                    {sleepMode === "end_of_track" ? "End of track" : formatSleepTimerRemaining(sleepRemaining)}
                  </Text>
                </PressScale>
              )}
            </View>
          )}
          <VolumeControl openness={expandProgress} />
        </Animated.View>

        <Animated.View style={[st.bottomBar, layout.bar, { bottom: barBottom }, bottomBarStyle]}>
          {([
            ['lyrics', "Lyrics", "chatbubble-ellipses-outline", openLyrics],
            ['queue', "Queue", "list-outline", openQueue],
            ['menu', "More options", "ellipsis-horizontal", openMenu],
          ] as const).map(([surface, label, icon, open]) => {
            const on = surface === 'lyrics' && lyricsOpen;
            return (
              <PressScale scaleTo={0.9} android_ripple={null}
                key={surface}
                onPress={() => toggleSurface(surface, open)}
                style={[st.bottomBtn, on && st.bottomBtnActive]}
                accessibilityRole="button"
                accessibilityLabel={label}
                accessibilityState={{ selected: on }}
                hitSlop={8}
              >
                <Ionicons name={icon} size={23} color={on ? "#17131F" : "rgba(255,255,255,0.8)"} />
              </PressScale>
            );
          })}
        </Animated.View>
      </Animated.View>

      {sheetsSeen.queue && <QueueSheet isVisible={activeSurface === 'queue'} onClose={closeSurface} />}
      {sheetsSeen.menu && displayTrack && (
        <MoreMenuSurface
          visible={activeSurface === 'menu'}
          onClose={closeSurface}
          currentTrack={displayTrack}
          onAddToPlaylist={() => setTimeout(() => setShowPlaylist(true), 150)}
          onOpenSleepTimer={() => setTimeout(() => openSleepTimer(), 120)}
        />
      )}
      {sheetsSeen.sleep && <SleepTimerSheet visible={activeSurface === 'sleep'} onClose={closeSurface} />}
      {displayTrack && <AddToPlaylistSheet visible={showPlaylist} track={displayTrack} onClose={() => setShowPlaylist(false)} />}
    </View>
  );
}

const st = StyleSheet.create({
  artShadow: { shadowColor: "#000", shadowOffset: { width: 0, height: 16 }, shadowOpacity: 0.35, shadowRadius: 32, elevation: 20 },
  artBox: { position: "absolute", overflow: "hidden" },
  backdrop: { backgroundColor: "#0C0C14" },
  lyricsShade: { backgroundColor: "#000" },
  shade: { position: "absolute", bottom: 0, height: "60%", width: "100%" },
  gestureZone: { position: "absolute", top: 0, width: "100%" },
  grabber: { position: "absolute", alignSelf: "center", width: 36, height: 5, borderRadius: 3, backgroundColor: "rgba(255,255,255,0.32)" },
  meta: { flex: 1, minWidth: 0 },
  controlsContent: { position: "absolute", justifyContent: "space-between" },
  infoRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 16, marginTop: 6 },
  trackTitle: { fontFamily: "Manrope_700Bold", fontSize: 22, lineHeight: 29, color: "#FFF", letterSpacing: -0.4 },
  artistName: { fontFamily: "Inter_400Regular", fontSize: 17, lineHeight: 23, color: "rgba(255,255,255,0.64)" },
  infoActions: { flexDirection: "row", alignItems: "center", gap: 14 },
  scrubWrap: { gap: 4, marginBottom: 20 },
  scrubTouch: { paddingVertical: 10 },
  scrubTrack: { height: 5, borderRadius: 4.5, backgroundColor: "rgba(255,255,255,0.20)", position: "relative" },
  scrubBg: { ...StyleSheet.absoluteFillObject, borderRadius: 1.5 },
  scrubFill: { position: "absolute", left: 0, top: 0, bottom: 0, borderRadius: 1.5, backgroundColor: "#FFFFFF" },
  scrubThumb: { position: "absolute", top: -7.5, width: 18, height: 18 },
  scrubThumbDot: { width: 18, height: 18, borderRadius: 9, backgroundColor: "#FFF", shadowColor: "#000", shadowOpacity: 0.25, shadowRadius: 4, shadowOffset: { width: 0, height: 2 }, elevation: 4 },
  timeLabelRow: { flexDirection: "row", justifyContent: "space-between" },
  playbackRow: { flexDirection: "row", justifyContent: "space-evenly", alignItems: "center", marginBottom: 28, paddingHorizontal: 16 },
  playBtn: { width: 64, height: 64, alignItems: "center", justifyContent: "center" },
  skipBtn: { width: 52, height: 52, alignItems: "center", justifyContent: "center" },
  volWrap: { flexDirection: "row", alignItems: "center", gap: 10, marginBottom: 20 },
  volTouch: { flex: 1, paddingVertical: 10 },
  volTrack: { height: 4, borderRadius: 3, backgroundColor: "rgba(255,255,255,0.20)", position: "relative" },
  volBg: { ...StyleSheet.absoluteFillObject, borderRadius: 1.5 },
  volFill: { position: "absolute", left: 0, top: 0, bottom: 0, borderRadius: 1.5, backgroundColor: "rgba(255,255,255,0.75)" },
  volThumb: { position: "absolute", top: -6, width: 15, height: 15 },
  volThumbDot: { width: 15, height: 15, borderRadius: 7.5, backgroundColor: "#FFF", shadowColor: "#000", shadowOpacity: 0.22, shadowRadius: 4, shadowOffset: { width: 0, height: 2 }, elevation: 4 },
  bottomBar: { position: "absolute", flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  bottomBtn: { width: 48, height: 48, borderRadius: 24, alignItems: "center", justifyContent: "center" },
  bottomBtnActive: { backgroundColor: "rgba(255,255,255,0.92)" },
  menuArt: { width: 52, height: 52, borderRadius: 12 },
  menuPill: { minHeight: 52, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, paddingHorizontal: 12, borderRadius: 26, backgroundColor: "rgba(255,255,255,0.09)" },
  menuPillText: { fontFamily: "Inter_500Medium", fontSize: 15, color: "#FFF" },
  statusChipRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    marginBottom: 12,
  },
  sleepChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.14)",
    backgroundColor: "rgba(255,255,255,0.10)",
  },
  sleepChipText: {
    fontSize: 12,
    fontWeight: "700",
    color: "#FFF",
    fontVariant: ["tabular-nums"],
  },
  errorChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 0.75,
    borderColor: "rgba(255,69,58,0.42)",
    backgroundColor: "rgba(255,69,58,0.16)",
  },
  errorChipText: {
    fontSize: 11,
    fontWeight: "600",
    color: "#FFD2CF",
    maxWidth: 140,
  },
  errorChipRetry: {
    fontSize: 11,
    fontWeight: "800",
    color: "#FF6961",
  },
});

export default memo(PlayerOverlay);
