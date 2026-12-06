import React, { memo, useCallback, useEffect, useRef } from 'react';
import { StyleSheet, TouchableOpacity, View, ViewStyle } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from '@/src/utils/haptics';
import Svg, { Circle } from 'react-native-svg';
import Animated, {
  cancelAnimation,
  useSharedValue,
  useAnimatedProps,
  useAnimatedStyle,
  withRepeat,
  withTiming,
  withSpring,
  Easing as ReanimatedEasing,
} from 'react-native-reanimated';
import { useDownloadStore } from '@/src/features/download/store/download.store';
import { DownloadManager } from '@/src/features/download/services/download.manager';
import { isDeviceLocalTrack } from '@/src/features/player/utils/track-identity';
import { palette } from '@/src/design/tokens';
import { PlayerTrack } from '@/src/features/player/types/player';

const AnimatedCircle = Animated.createAnimatedComponent(Circle);

interface DownloadButtonProps {
  track: PlayerTrack;
  size?: number;
  color?: string;
  style?: ViewStyle;
}

export const DownloadButton = memo(({ track, size = 24, color = palette.ink, style }: DownloadButtonProps) => {
  const trackId = track.id;
  const downloaded = useDownloadStore(useCallback(s => !!s.downloadedTracks[trackId], [trackId]));
  const taskStatus = useDownloadStore(useCallback(s => s.activeTasks[trackId]?.status, [trackId]));
  const rawProgress = useDownloadStore(useCallback(s => s.activeTasks[trackId]?.progress ?? 0, [trackId]));
  const addDownload = useDownloadStore(s => s.addDownload);
  const resumeDownload = useDownloadStore(s => s.resumeDownload);

  const downloading = taskStatus === 'downloading' || taskStatus === 'queued' || taskStatus === 'preparing';
  const verifying = taskStatus === 'verifying';

  // Normalize progress to [0, 1]
  const progressRatio = rawProgress > 1 ? Math.min(1, rawProgress / 100) : Math.max(0, Math.min(1, rawProgress));
  const isIndeterminate = downloading && (taskStatus === 'queued' || taskStatus === 'preparing' || progressRatio <= 0.01);

  const progressSV = useSharedValue(isIndeterminate ? 0.22 : progressRatio);
  const ringRotateDeg = useSharedValue(-90);
  const completionScale = useSharedValue(1);
  const pressScale = useSharedValue(1);

  const prevTrackIdRef = useRef(trackId);
  const prevDownloadedRef = useRef(downloaded);
  const wasDownloadingRef = useRef(downloading);

  // Reset immediately on track switch so previous track's progress never tweens into the next track
  useEffect(() => {
    if (prevTrackIdRef.current !== trackId) {
      prevTrackIdRef.current = trackId;
      cancelAnimation(progressSV);
      cancelAnimation(ringRotateDeg);
      cancelAnimation(completionScale);
      progressSV.value = downloaded ? 1 : (isIndeterminate ? 0.22 : progressRatio);
      ringRotateDeg.value = -90;
      completionScale.value = 1;
      prevDownloadedRef.current = downloaded;
      wasDownloadingRef.current = downloading;
    }
  }, [trackId, downloaded, downloading, isIndeterminate, progressRatio, progressSV, ringRotateDeg, completionScale]);

  // Smoothly drive indeterminate sweep and monotonic progress arc
  useEffect(() => {
    if (downloading) {
      if (isIndeterminate) {
        progressSV.value = withTiming(0.24, {
          duration: 240,
          easing: ReanimatedEasing.out(ReanimatedEasing.cubic),
        });
        ringRotateDeg.value = -90;
        ringRotateDeg.value = withRepeat(
          withTiming(270, { duration: 1050, easing: ReanimatedEasing.linear }),
          -1,
          false
        );
      } else {
        cancelAnimation(ringRotateDeg);
        ringRotateDeg.value = withTiming(-90, {
          duration: 180,
          easing: ReanimatedEasing.out(ReanimatedEasing.quad),
        });
        const nextTarget = Math.max(progressSV.value, progressRatio);
        progressSV.value = withTiming(nextTarget, {
          duration: 220,
          easing: ReanimatedEasing.out(ReanimatedEasing.cubic),
        });
      }
    } else if (downloaded) {
      cancelAnimation(ringRotateDeg);
      ringRotateDeg.value = -90;
      progressSV.value = withTiming(1, {
        duration: 160,
        easing: ReanimatedEasing.out(ReanimatedEasing.cubic),
      });
    } else {
      cancelAnimation(ringRotateDeg);
      ringRotateDeg.value = -90;
      progressSV.value = 0;
    }
  }, [downloading, downloaded, isIndeterminate, progressRatio, progressSV, ringRotateDeg]);

  // Handle completion animation: triggered ONLY when transitioning into completed state for the same track
  useEffect(() => {
    if (!prevDownloadedRef.current && downloaded && wasDownloadingRef.current) {
      completionScale.value = 0.78;
      completionScale.value = withSpring(1, { damping: 14, stiffness: 260, mass: 0.7 });
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    }
    prevDownloadedRef.current = downloaded;
    wasDownloadingRef.current = downloading;
  }, [downloaded, downloading, completionScale]);

  const handlePress = useCallback(() => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);

    pressScale.value = withSpring(0.88, { damping: 14, stiffness: 320 }, (finished) => {
      if (finished) {
        pressScale.value = withSpring(1, { damping: 14, stiffness: 240 });
      }
    });

    if (downloaded) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
      DownloadManager.removeDownload(track.id);
    } else if (taskStatus === 'paused') {
      resumeDownload(track.id);
    } else if (downloading) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
      DownloadManager.cancelDownload(track.id);
    } else {
      addDownload(track);
    }
  }, [downloaded, downloading, taskStatus, track, addDownload, resumeDownload, pressScale]);

  const handleLongPress = useCallback(() => {
    if (downloaded) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
      DownloadManager.removeDownload(track.id);
    }
  }, [downloaded, track.id]);

  // SVG circular geometry
  const strokeWidth = Math.max(2, Math.round(size * 0.09));
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const cx = size / 2;
  const cy = size / 2;

  const animatedCircleProps = useAnimatedProps(() => {
    const strokeDashoffset = circumference * (1 - progressSV.value);
    return {
      strokeDashoffset,
    };
  });

  const spinnerRotateStyle = useAnimatedStyle(() => ({
    transform: [{ rotate: `${ringRotateDeg.value}deg` }],
  }));

  const completionAnimatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: completionScale.value }],
  }));

  const containerAnimatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: pressScale.value }],
  }));

  const renderContent = () => {
    if (downloaded) {
      return (
        <Animated.View style={[styles.slot, { width: size, height: size }, completionAnimatedStyle]}>
          <Ionicons name="checkmark-circle" size={size} color={palette.primary} />
        </Animated.View>
      );
    }

    if (downloading || verifying) {
      return (
        <View style={[styles.slot, { width: size, height: size }]}>
          <Animated.View style={[StyleSheet.absoluteFill, spinnerRotateStyle]}>
            <Svg width={size} height={size}>
              {/* Background Track Ring */}
              <Circle
                cx={cx}
                cy={cy}
                r={radius}
                fill="transparent"
                stroke="rgba(255,255,255,0.18)"
                strokeWidth={strokeWidth}
              />
              {/* Dynamic Real Progress Ring */}
              <AnimatedCircle
                cx={cx}
                cy={cy}
                r={radius}
                fill="transparent"
                stroke={palette.primary}
                strokeWidth={strokeWidth}
                strokeDasharray={circumference}
                animatedProps={animatedCircleProps}
                strokeLinecap="round"
              />
            </Svg>
          </Animated.View>
          {/* Subtle Center Icon */}
          <Ionicons name="arrow-down" size={Math.round(size * 0.45)} color={palette.primary} />
        </View>
      );
    }

    return (
      <View style={[styles.slot, { width: size, height: size }]}>
        <Ionicons name="cloud-download-outline" size={size} color={color} />
      </View>
    );
  };

  if (isDeviceLocalTrack(track)) return null;

  return (
    <TouchableOpacity
      onPress={handlePress}
      onLongPress={handleLongPress}
      hitSlop={{ top: 14, bottom: 14, left: 14, right: 14 }}
      activeOpacity={0.7}
      style={style}
      accessibilityRole="button"
      disabled={verifying}
      accessibilityLabel={
        downloaded
          ? `Downloaded: ${track.title}`
          : verifying
          ? `Finishing download for ${track.title}`
          : taskStatus === 'paused'
          ? `Resume download for ${track.title}`
          : downloading
          ? `Downloading ${track.title}: ${Math.round(progressRatio * 100)}%`
          : `Download ${track.title}`
      }
    >
      <Animated.View style={[styles.slot, { width: size, height: size }, containerAnimatedStyle]}>
        {renderContent()}
      </Animated.View>
    </TouchableOpacity>
  );
});

const styles = StyleSheet.create({
  slot: {
    justifyContent: 'center',
    alignItems: 'center',
  },
});
