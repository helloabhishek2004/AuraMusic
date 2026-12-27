import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { StatusBar, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Animated, { FadeInDown, FadeOutDown, useAnimatedScrollHandler, useSharedValue } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { EmptyState } from '@/src/components/ui/empty-state';
import { Alert, GlassCard, LiquidSheet, SheetButton, SheetText } from '@/src/components/ui/glass';
import { IconButton } from '@/src/components/ui/icon-button';
import { MediaRow } from '@/src/components/ui/media-row';
import { PAGE_BAR_HEIGHT, PageBar } from '@/src/components/ui/page-bar';
import { PageBackground } from '@/src/components/ui/page-background';
import { palette } from '@/src/design/tokens';
import { useLibraryHealthStore } from '@/src/features/library-health/store/library-health.store';
import { DuplicateGroup, PendingDeletion } from '@/src/features/library-health/types/library-health';
import { resolveArtwork } from '@/src/features/player/utils/artwork-resolver';
import { usePlaybackInsets } from '@/src/hooks/use-playback-insets';
import { useScreenLayout } from '@/src/hooks/use-screen-layout';
import { LibraryHealthService } from '@/src/services/library-health.service';

const PAD = 20;

function formatBytes(bytes: number) {
  if (bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + ' ' + sizes[i];
}

const certainty = (score: number) => {
  if (score >= 98) return 'Same song';
  if (score >= 95) return 'Very likely the same';
  if (score >= 90) return 'Likely the same';
  return 'Might be the same';
};

const Copy = ({ track, keep }: { track: DuplicateGroup['tracks'][number]; keep?: boolean }) => (
  <View style={styles.copy} accessible>
    <Ionicons name={keep ? 'checkmark-circle' : 'remove-circle-outline'} size={20} color={keep ? palette.primary : palette.inkDim} />
    <View style={styles.fill}>
      <Text style={styles.copyTitle}>{keep ? 'Best copy' : 'Extra copy'} · {formatBytes(track.fileSize || 0)}</Text>
      <Text style={styles.copyPath} numberOfLines={1} ellipsizeMode="middle">{track.localUri || track.url || track.album || ''}</Text>
    </View>
  </View>
);

export default function LibraryHealthScreen() {
  const insets = useSafeAreaInsets();
  const { bottomPadding, bottomOffset } = usePlaybackInsets();
  const { gutter } = useScreenLayout();
  const scrollY = useSharedValue(0);
  const onScroll = useAnimatedScrollHandler((event) => {
    scrollY.value = event.contentOffset.y;
  });
  const {
    healthReport,
    duplicateGroups,
    ignoredDuplicateGroups,
    isScanning,
    scanProgress,
    scanStage,
    pendingDeletions,
    undoExpiresAt,
    ignoreGroup,
    clearScanCache,
  } = useLibraryHealthStore();

  // Modal confirm states
  const [selectedGroupToMerge, setSelectedGroupToMerge] = useState<DuplicateGroup | null>(null);
  const [showMergeAllConfirm, setShowMergeAllConfirm] = useState(false);

  // Undo Toast Countdown State
  const [timeLeft, setTimeLeft] = useState(0);

  // Update Undo Toast countdown
  useEffect(() => {
    if (!undoExpiresAt) {
      setTimeLeft(0);
      return;
    }
    setTimeLeft(Math.max(0, undoExpiresAt - Date.now()));

    const interval = setInterval(() => {
      const remaining = Math.max(0, undoExpiresAt - Date.now());
      setTimeLeft(remaining);
      if (remaining <= 0) {
        clearInterval(interval);
      }
    }, 1000);

    return () => clearInterval(interval);
  }, [undoExpiresAt]);

  // Filter duplicate groups
  const visibleGroups = useMemo(() => {
    return duplicateGroups.filter(
      (g) => !ignoredDuplicateGroups.includes(g.id) && g.tracks.some((t) => t.exists)
    );
  }, [duplicateGroups, ignoredDuplicateGroups]);

  // Filter groups with >=95% confidence for safe merging
  const safeGroups = useMemo(() => {
    return visibleGroups.filter((g) => g.confidence >= 95);
  }, [visibleGroups]);

  // Total safe size recovery
  const safeRecoveryBytes = useMemo(() => {
    let bytes = 0;
    for (const group of safeGroups) {
      const recId = group.recommendedTrackId;
      const dups = group.tracks.filter((t) => t.id !== recId);
      for (const d of dups) {
        bytes += d.fileSize || 0;
      }
    }
    return bytes;
  }, [safeGroups]);

  const handleManualScan = useCallback(() => {
    LibraryHealthService.scanLibrary('manual');
  }, []);

  const handleClearCache = useCallback(() => {
    Alert.alert(
      'Check Everything Again?',
      'This clears the last result and looks through your whole library. Your music is not touched.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Check Again',
          onPress: () => {
            clearScanCache();
            LibraryHealthService.scanLibrary('manual');
          },
        },
      ]
    );
  }, [clearScanCache]);

  const handleIgnoreGroup = useCallback((groupId: string) => {
    ignoreGroup(groupId);
  }, [ignoreGroup]);

  // Trigger group-specific deduplication confirmation sheet
  const handleKeepRecommended = useCallback((group: DuplicateGroup) => {
    setSelectedGroupToMerge(group);
  }, []);

  // Commit deletion for single group
  const executeSingleGroupDeduplicate = useCallback(() => {
    if (!selectedGroupToMerge) return;
    const group = selectedGroupToMerge;
    setSelectedGroupToMerge(null);

    const recId = group.recommendedTrackId;
    const dups = group.tracks.filter((t) => t.id !== recId);

    const pending: PendingDeletion[] = dups.map((dup) => {
      const isDownload = !!(!dup.isLocal || dup.localUri?.includes('documentDirectory') || dup.localUri?.includes('aura/audio'));
      return {
        groupId: group.id,
        trackId: dup.id,
        filePath: dup.localUri || dup.url || '',
        isDownload,
      };
    });

    LibraryHealthService.registerDeletions(pending);
  }, [selectedGroupToMerge]);

  const executeMergeAllSafe = useCallback(() => {
    setShowMergeAllConfirm(false);

    const allPending: PendingDeletion[] = [];
    for (const group of safeGroups) {
      const recId = group.recommendedTrackId;
      const dups = group.tracks.filter((t) => t.id !== recId);
      
      dups.forEach((dup) => {
        const isDownload = !!(!dup.isLocal || dup.localUri?.includes('documentDirectory') || dup.localUri?.includes('aura/audio'));
        allPending.push({
          groupId: group.id,
          trackId: dup.id,
          filePath: dup.localUri || dup.url || '',
          isDownload,
        });
      });
    }

    if (allPending.length > 0) {
      LibraryHealthService.registerDeletions(allPending);
    }
  }, [safeGroups]);

  const handleUndo = useCallback(() => {
    LibraryHealthService.rollbackDeletions();
  }, []);

  return (
    <View style={styles.root}>
      <StatusBar barStyle="light-content" translucent backgroundColor="transparent" />
      <PageBackground />

      <Animated.ScrollView
        onScroll={onScroll}
        scrollEventThrottle={16}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingHorizontal: gutter, paddingTop: insets.top + PAGE_BAR_HEIGHT + 6, paddingBottom: bottomPadding }}
      >
        <Text style={styles.title} accessibilityRole="header">Library Health</Text>

        <GlassCard style={styles.summary}>
          <View style={styles.numbers}>
            <Stat value={healthReport ? String(healthReport.healthScore) : '–'} label="Score" />
            <Stat value={String(healthReport?.totalTracks || 0)} label="Songs" />
            <Stat value={formatBytes(healthReport?.storageWasteBytes || 0)} label="Can be freed" />
          </View>
          {isScanning ? (
            <View accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: 100, now: Math.round(scanProgress) }}>
              <View style={styles.scanRow}>
                <Text style={styles.scanText} numberOfLines={1}>{scanStage || 'Checking'}</Text>
                <Text style={styles.scanText}>{Math.round(scanProgress)}%</Text>
              </View>
              <View style={styles.bar}>
                <View style={[styles.barFill, { width: `${scanProgress}%` }]} />
              </View>
            </View>
          ) : safeGroups.length > 0 ? (
            <SheetButton
              kind="primary"
              label={`Free Up ${formatBytes(safeRecoveryBytes)}`}
              onPress={() => setShowMergeAllConfirm(true)}
            />
          ) : (
            <SheetButton label="Check Now" onPress={handleManualScan} />
          )}
        </GlassCard>

        {visibleGroups.length > 0 ? (
          <>
            <Text style={styles.section} accessibilityRole="header">Extra Copies</Text>
            {visibleGroups.map((group) => {
              const best = group.tracks.find((t) => t.id === group.recommendedTrackId) || group.tracks[0];
              return (
                <GlassCard key={group.id} style={styles.group}>
                  <MediaRow
                    title={best.title}
                    subtitle={`${best.artist} · ${certainty(group.confidence)}`}
                    artwork={resolveArtwork({ art: best.art, title: best.title }, 'card')}
                  />
                  <Copy track={best} keep />
                  {group.tracks.filter((t) => t.id !== group.recommendedTrackId).map((track) => <Copy key={track.id} track={track} />)}
                  <View style={styles.sheetButtons}>
                    <SheetButton style={styles.sheetButton} label="Keep All" onPress={() => handleIgnoreGroup(group.id)} />
                    <SheetButton style={styles.sheetButton} kind="destructive" label="Remove Extra" onPress={() => handleKeepRecommended(group)} />
                  </View>
                </GlassCard>
              );
            })}
          </>
        ) : !isScanning && (
          <EmptyState icon="checkmark-circle-outline" title="No Extra Copies" text="Every song in your library is there just once." />
        )}
      </Animated.ScrollView>

      <PageBar
        title="Library Health"
        scrollY={scrollY}
        titleAt={36}
        right={<IconButton round icon="refresh" label="Check everything again" disabled={isScanning} onPress={handleClearCache} />}
      />

      {pendingDeletions.length > 0 && timeLeft > 0 && (
        <Animated.View
          entering={FadeInDown.duration(260)}
          exiting={FadeOutDown.duration(180)}
          style={[styles.undo, { bottom: bottomOffset + 80 }]}
          accessibilityLiveRegion="polite"
        >
          <View style={styles.fill}>
            <Text style={styles.copyTitle}>{pendingDeletions.length} {pendingDeletions.length === 1 ? 'copy' : 'copies'} removed</Text>
            <Text style={styles.copyPath}>{Math.ceil(timeLeft / 1000)} seconds to undo</Text>
          </View>
          <SheetButton label="Undo" onPress={handleUndo} style={styles.undoButton} />
        </Animated.View>
      )}

      <LiquidSheet visible={!!selectedGroupToMerge} onClose={() => setSelectedGroupToMerge(null)} title="Remove Extra Copies?">
        <SheetText>
          The best copy stays and the others are deleted from your phone. You have a few seconds to undo.
        </SheetText>
        <View style={styles.sheetButtons}>
          <SheetButton style={styles.sheetButton} label="Cancel" onPress={() => setSelectedGroupToMerge(null)} />
          <SheetButton style={styles.sheetButton} kind="destructive" label="Remove" onPress={executeSingleGroupDeduplicate} />
        </View>
      </LiquidSheet>

      <LiquidSheet visible={showMergeAllConfirm} onClose={() => setShowMergeAllConfirm(false)} title="Remove Extra Copies?">
        <SheetText>
          The best copy of each song stays. Removing the others frees {formatBytes(safeRecoveryBytes)}, and you have a few
          seconds to undo.
        </SheetText>
        <View style={styles.sheetButtons}>
          <SheetButton style={styles.sheetButton} label="Cancel" onPress={() => setShowMergeAllConfirm(false)} />
          <SheetButton style={styles.sheetButton} kind="destructive" label="Remove" onPress={executeMergeAllSafe} />
        </View>
      </LiquidSheet>
    </View>
  );
}

const Stat = ({ value, label }: { value: string; label: string }) => (
  <View style={styles.stat} accessible accessibilityLabel={`${label}, ${value}`}>
    <Text style={styles.statValue} numberOfLines={1} adjustsFontSizeToFit>{value}</Text>
    <Text style={styles.copyPath}>{label}</Text>
  </View>
);

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: palette.background },
  fill: { flex: 1, minWidth: 0 },
  title: { fontFamily: 'Manrope_700Bold', fontSize: 34, letterSpacing: -0.8, color: palette.ink },
  summary: { padding: 18, gap: 18, marginTop: 16 },
  numbers: { flexDirection: 'row', gap: 12 },
  stat: { flex: 1 },
  statValue: { fontFamily: 'Manrope_700Bold', fontSize: 25, letterSpacing: -0.6, color: palette.ink },
  scanRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 12, marginBottom: 9 },
  scanText: { fontFamily: 'Inter_400Regular', fontSize: 14, color: palette.inkMuted, fontVariant: ['tabular-nums'] },
  bar: { height: 4, borderRadius: 2, overflow: 'hidden', backgroundColor: 'rgba(255,255,255,0.12)' },
  barFill: { height: '100%', borderRadius: 2, backgroundColor: palette.primary },
  section: { fontFamily: 'Manrope_700Bold', fontSize: 21, letterSpacing: -0.4, color: palette.ink, marginTop: 30, marginBottom: 12 },
  group: { padding: 14, paddingTop: 6, marginBottom: 14, gap: 10 },
  copy: { flexDirection: 'row', alignItems: 'center', gap: 11 },
  copyTitle: { fontFamily: 'Inter_500Medium', fontSize: 15, color: palette.ink },
  copyPath: { fontFamily: 'Inter_400Regular', fontSize: 13, color: palette.inkMuted, marginTop: 2 },
  undo: {
    position: 'absolute',
    left: 16,
    right: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 12,
    paddingLeft: 18,
    borderRadius: 26,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.16)',
    backgroundColor: '#26242E',
  },
  undoButton: { minWidth: 92 },
  sheetButtons: { flexDirection: 'row', gap: 10, marginTop: 4 },
  sheetButton: { flex: 1 },
});
