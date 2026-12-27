import React, { memo, useMemo } from 'react';
import { StyleSheet, Text } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { PressScale } from '@/src/components/ui/press-scale';
import { palette } from '@/src/design/tokens';
import { useDownloadStore } from '@/src/features/download/store/download.store';
import { PlayerTrack } from '@/src/features/player/types/player';
import { isDeviceLocalTrack } from '@/src/features/player/utils/track-identity';
import * as Haptics from '@/src/utils/haptics';

/** Saves every song of an album or playlist, and shows how far along that is. */
export const CollectionDownloadButton = memo(function CollectionDownloadButton({ tracks }: { tracks: PlayerTrack[] }) {
  const downloaded = useDownloadStore((s) => s.downloadedTracks);
  const tasks = useDownloadStore((s) => s.activeTasks);
  const wanted = useMemo(() => tracks.filter((track) => !isDeviceLocalTrack(track)), [tracks]);

  const { done, active, percent } = useMemo(() => {
    let saved = 0;
    let running = 0;
    let progress = 0;
    for (const { id } of wanted) {
      const task = tasks[id];
      if (downloaded[id]) saved++;
      else if (task && task.status !== 'failed' && task.status !== 'paused') {
        running++;
        progress += Math.min(100, task.progress || 0);
      }
    }
    return {
      done: wanted.length > 0 && saved === wanted.length,
      active: running > 0,
      percent: wanted.length ? Math.floor((saved * 100 + progress) / wanted.length) : 0,
    };
  }, [downloaded, tasks, wanted]);

  if (wanted.length === 0) return null;

  const start = () => {
    const store = useDownloadStore.getState();
    const missing = wanted.filter((track) => !store.downloadedTracks[track.id]);
    missing.forEach((track) => {
      if (store.activeTasks[track.id]?.status === 'paused') store.resumeDownload(track.id);
    });
    const fresh = missing.filter((track) => {
      const status = store.activeTasks[track.id]?.status;
      return !status || status === 'failed';
    });
    if (fresh.length) store.enqueueDownloads(fresh, 'NORMAL');
  };

  return (
    <PressScale
      scaleTo={0.9}
      haptic={Haptics.ImpactFeedbackStyle.Medium}
      disabled={done || active}
      onPress={start}
      style={styles.button}
      accessibilityRole="button"
      accessibilityLabel={done ? 'All songs downloaded' : active ? `Downloading, ${percent} percent` : 'Download all songs'}
      accessibilityState={{ busy: active, disabled: done || active }}
    >
      {active ? (
        <Text style={styles.percent} maxFontSizeMultiplier={1.1}>{percent}%</Text>
      ) : (
        <Ionicons name={done ? 'checkmark' : 'arrow-down'} size={21} color={done ? palette.primary : palette.ink} />
      )}
    </PressScale>
  );
});

const styles = StyleSheet.create({
  button: { width: 50, height: 50, borderRadius: 25, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.10)' },
  percent: { fontFamily: 'Inter_600SemiBold', fontSize: 13, color: palette.ink, fontVariant: ['tabular-nums'] },
});
