import { resolveArtwork } from '@/src/features/player/utils/artwork-resolver';
import { useDownloadStore } from '@/src/features/download/store/download.store';
import { DownloadQueueItem } from "@/src/features/download/types/download";
import { Ionicons } from "@expo/vector-icons";
import React, { useEffect, useMemo, useState } from "react";
import { StyleSheet, Text, View, SectionList, StatusBar } from "react-native";
import Animated, { useAnimatedScrollHandler, useAnimatedStyle, useSharedValue, withSpring } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { EmptyState } from "@/src/components/ui/empty-state";
import { GlassCard, SheetButton } from "@/src/components/ui/glass";
import { IconButton } from "@/src/components/ui/icon-button";
import { MediaRow } from "@/src/components/ui/media-row";
import { PAGE_BAR_HEIGHT, PageBar } from "@/src/components/ui/page-bar";
import { PageBackground } from "@/src/components/ui/page-background";
import { PressScale } from "@/src/components/ui/press-scale";
import { MotionSpring } from "@/src/design/motion";
import { palette } from "@/src/design/tokens";
import { usePlaybackInsets } from "@/src/hooks/use-playback-insets";
import { useScreenLayout } from "@/src/hooks/use-screen-layout";
import * as Haptics from '@/src/utils/haptics';

const PAD = 20;
const AnimatedSectionList = Animated.createAnimatedComponent(SectionList) as unknown as typeof SectionList;

function formatSpeed(bytesPerSec?: number): string {
  if (!bytesPerSec || bytesPerSec <= 0) return "";
  if (bytesPerSec >= 1024 * 1024) {
    return `${(bytesPerSec / (1024 * 1024)).toFixed(1)} MB/s`;
  }
  return `${(bytesPerSec / 1024).toFixed(0)} KB/s`;
}

function formatEta(seconds?: number): string {
  if (!seconds || seconds <= 0) return "";
  if (seconds >= 60) {
    const mins = Math.floor(seconds / 60);
    const secs = Math.round(seconds % 60);
    return `${mins}m ${secs}s left`;
  }
  return `${Math.round(seconds)}s left`;
}


const SectionHeader = React.memo(({ title, count, isCollapsed, onToggle }: {
  title: string;
  count: number;
  isCollapsed: boolean;
  onToggle: () => void;
}) => {
  const turn = useSharedValue(isCollapsed ? 0 : 1);
  useEffect(() => {
    turn.value = withSpring(isCollapsed ? 0 : 1, MotionSpring.SHEET);
  }, [isCollapsed, turn]);
  const arrow = useAnimatedStyle(() => ({ transform: [{ rotate: `${turn.value * 90}deg` }] }));

  return (
    <PressScale
      haptic={Haptics.ImpactFeedbackStyle.Light}
      scaleTo={0.985}
      style={styles.sectionHeader}
      onPress={onToggle}
      accessibilityRole="button"
      accessibilityLabel={`${title}, ${count}`}
      accessibilityState={{ expanded: !isCollapsed }}
    >
      <Text style={styles.sectionTitle}>{title}</Text>
      <Text style={styles.count}>{count}</Text>
      <View style={styles.fill} />
      <Animated.View style={arrow}>
        <Ionicons name="chevron-forward" size={18} color={palette.inkMuted} />
      </Animated.View>
    </PressScale>
  );
});
SectionHeader.displayName = "SectionHeader";

const describe = (item: DownloadQueueItem, position: number) => {
  switch (item.status) {
    case "queued": return position === 1 ? "Next" : `Number ${position} in line`;
    case "completed": return item.artist;
    case "failed": return item.error || "The download didn't finish";
    case "preparing": return "Preparing";
    case "verifying": return "Finishing";
    case "paused": return "Paused";
  }
  if (item.waitingReason === "wifi") return "Waiting for Wi-Fi";
  if (item.waitingReason === "network") return "Waiting for the internet";
  return [`${item.progress}%`, formatSpeed(item.speedBytesPerSecond), formatEta(item.estimatedTimeRemaining)]
    .filter(Boolean)
    .join(" · ");
};

const QueueRow = React.memo(({ item, position }: { item: DownloadQueueItem; position: number }) => {
  const cancelDownload = useDownloadStore((s) => s.cancelDownload);
  const pauseDownload = useDownloadStore((s) => s.pauseDownload);
  const resumeDownload = useDownloadStore((s) => s.resumeDownload);
  const retryDownload = useDownloadStore((s) => s.retryDownload);
  const paused = item.status === "paused";
  const waiting = item.status === "queued";
  const done = item.status === "completed";
  const failed = item.status === "failed";
  const running = !waiting && !done && !failed;
  const detail = describe(item, position);

  return (
    <MediaRow
      title={item.title}
      artwork={resolveArtwork({ art: item.artwork, title: item.title }, 'card')}
      accessibilityLabel={`${item.title} by ${item.artist}, ${done ? "downloaded" : detail}`}
      subtitle={
        <View style={styles.detail}>
          {running && (
            <View style={styles.bar}>
              <View style={[styles.barFill, { width: `${item.progress}%` }]} />
            </View>
          )}
          <Text style={[styles.detailText, failed && styles.failed]} numberOfLines={1}>{detail}</Text>
        </View>
      }
    >
      {running && (
        <IconButton
          icon={paused ? "play" : "pause"}
          label={`${paused ? "Resume" : "Pause"} ${item.title}`}
          onPress={() => (paused ? resumeDownload(item.trackId) : pauseDownload(item.trackId))}
        />
      )}
      {failed && <IconButton icon="refresh" label={`Try ${item.title} again`} onPress={() => retryDownload(item.trackId)} />}
      {done ? (
        <Ionicons name="checkmark-circle" size={21} color={palette.primary} style={styles.done} />
      ) : (
        <IconButton
          icon="close"
          color={palette.inkMuted}
          haptic={Haptics.ImpactFeedbackStyle.Medium}
          label={failed ? `Remove ${item.title} from the queue` : `Cancel ${item.title}`}
          onPress={() => cancelDownload(item.trackId)}
        />
      )}
    </MediaRow>
  );
});
QueueRow.displayName = "QueueRow";

export default function DownloadQueueScreen() {
  const insets = useSafeAreaInsets();
  const { bottomPadding } = usePlaybackInsets();
  const { gutter } = useScreenLayout();
  const scrollY = useSharedValue(0);
  const onScroll = useAnimatedScrollHandler((event) => {
    scrollY.value = event.contentOffset.y;
  });

  const queue = useDownloadStore((s) => s.queue);
  const isQueuePaused = useDownloadStore((s) => s.isQueuePaused);
  const pauseQueue = useDownloadStore((s) => s.pauseQueue);
  const resumeQueue = useDownloadStore((s) => s.resumeQueue);
  const clearCompleted = useDownloadStore((s) => s.clearCompleted);
  const clearFailed = useDownloadStore((s) => s.clearFailed);

  const [downloadingCollapsed, setDownloadingCollapsed] = useState(false);
  const [queuedCollapsed, setQueuedCollapsed] = useState(false);
  const [completedCollapsed, setCompletedCollapsed] = useState(false);
  const [failedCollapsed, setFailedCollapsed] = useState(false);

  const sections = useMemo(() => {
    const downloading: DownloadQueueItem[] = [];
    const queued: DownloadQueueItem[] = [];
    const completed: DownloadQueueItem[] = [];
    const failed: DownloadQueueItem[] = [];
    for (const item of queue) {
      switch (item.status) {
        case "queued": queued.push(item); break;
        case "completed": completed.push(item); break;
        case "failed": failed.push(item); break;
        default: downloading.push(item);
      }
    }
    return [
      { key: "downloading", title: "Downloading", items: downloading, collapsed: downloadingCollapsed, setCollapsed: setDownloadingCollapsed },
      { key: "queued", title: "Queued", items: queued, collapsed: queuedCollapsed, setCollapsed: setQueuedCollapsed },
      { key: "completed", title: "Completed", items: completed, collapsed: completedCollapsed, setCollapsed: setCompletedCollapsed },
      { key: "failed", title: "Failed", items: failed, collapsed: failedCollapsed, setCollapsed: setFailedCollapsed },
    ].filter(({ items }) => items.length > 0).map((section) => ({
      ...section,
      data: section.collapsed ? [] : section.items,
    }));
  }, [queue, downloadingCollapsed, queuedCollapsed, completedCollapsed, failedCollapsed]);

  const has = (key: string) => sections.some((section) => section.key === key);
  const active = has("downloading") || has("queued");
  const status = isQueuePaused ? "Paused" : has("downloading") ? "Downloading" : has("queued") ? "Waiting to start" : "All done";

  return (
    <View style={styles.root}>
      <StatusBar barStyle="light-content" translucent backgroundColor="transparent" />
      <PageBackground />

      <AnimatedSectionList
        sections={sections}
        keyExtractor={(item) => item.id || item.trackId}
        stickySectionHeadersEnabled={false}
        showsVerticalScrollIndicator={false}
        onScroll={onScroll}
        scrollEventThrottle={16}
        contentContainerStyle={{ paddingHorizontal: gutter, paddingTop: insets.top + PAGE_BAR_HEIGHT + 6, paddingBottom: bottomPadding }}
        renderSectionHeader={({ section }) => (
          <SectionHeader
            title={section.title}
            count={section.items.length}
            isCollapsed={section.collapsed}
            onToggle={() => section.setCollapsed((collapsed) => !collapsed)}
          />
        )}
        renderItem={({ item, index }) => <QueueRow item={item} position={index + 1} />}
        ListEmptyComponent={queue.length === 0 ? (
          <EmptyState icon="arrow-down-circle-outline" title="Nothing Downloading" text="Songs you download line up here." />
        ) : null}
        ListHeaderComponent={
          <View>
            <Text style={styles.title} accessibilityRole="header">Download Queue</Text>
            {queue.length > 0 && (
              <GlassCard style={styles.controls}>
                <Text style={styles.status} accessibilityLiveRegion="polite">{status}</Text>
                <View style={styles.buttons}>
                  {(active || isQueuePaused) && (
                    <SheetButton
                      style={styles.fill}
                      kind={isQueuePaused ? "primary" : "secondary"}
                      label={isQueuePaused ? "Resume" : "Pause"}
                      onPress={isQueuePaused ? resumeQueue : pauseQueue}
                    />
                  )}
                  {has("completed") && <SheetButton style={styles.fill} label="Clear Done" onPress={clearCompleted} />}
                  {has("failed") && <SheetButton style={styles.fill} kind="destructive" label="Clear Failed" onPress={clearFailed} />}
                </View>
              </GlassCard>
            )}
          </View>
        }
      />
      <PageBar title="Download Queue" scrollY={scrollY} titleAt={36} />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: palette.background },
  fill: { flex: 1, minWidth: 0 },
  title: { fontFamily: "Manrope_700Bold", fontSize: 34, letterSpacing: -0.8, color: palette.ink },
  controls: { padding: 16, gap: 14, marginTop: 16 },
  status: { fontFamily: "Inter_600SemiBold", fontSize: 17, color: palette.ink },
  buttons: { flexDirection: "row", gap: 10 },
  sectionHeader: { minHeight: 48, flexDirection: "row", alignItems: "center", gap: 8, marginTop: 14 },
  sectionTitle: { fontFamily: "Manrope_700Bold", fontSize: 20, letterSpacing: -0.4, color: palette.ink },
  count: { fontFamily: "Inter_400Regular", fontSize: 16, color: palette.inkDim },
  detail: { marginTop: 5, gap: 6 },
  detailText: { fontFamily: "Inter_400Regular", fontSize: 13, color: palette.inkMuted, fontVariant: ["tabular-nums"] },
  failed: { color: palette.coral },
  bar: { height: 4, borderRadius: 2, overflow: "hidden", backgroundColor: "rgba(255,255,255,0.12)" },
  barFill: { height: "100%", borderRadius: 2, backgroundColor: palette.primary },
  done: { marginHorizontal: 12 },
});
