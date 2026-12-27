import { resolveArtwork } from "@/src/features/player/utils/artwork-resolver";
import { useMusic } from "@/src/context/MusicContext";
import { usePlayerStore } from "@/src/features/player/store/player.store";
import { DownloadManager } from "@/src/features/download/services/download.manager";
import { useDownloadStore } from "@/src/features/download/store/download.store";
import type { PlayerTrack } from "@/src/features/player/types/player";
import { useShallow } from "zustand/react/shallow";
import { usePlaylistStore } from "@/src/features/playlist/store/playlist.store";
import { Ionicons } from "@expo/vector-icons";
import { FlashList } from "@shopify/flash-list";
import * as FileSystem from "expo-file-system/legacy";
import { useRouter } from "expo-router";
import { useScrollToTopOnTabPress } from "@/src/hooks/use-scroll-to-top";
import { usePlaybackInsets } from "@/src/hooks/use-playback-insets";
import { useScreenLayout } from "@/src/hooks/use-screen-layout";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { StatusBar, StyleSheet, Text, View } from "react-native";
import Animated, { useAnimatedScrollHandler, useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useLikesStore } from "@/src/features/likes/store/likes.store";
import { openAlbum } from "@/src/navigation/music-navigation";
import { MotionEasing } from "@/src/design/motion";
import { palette } from "@/src/design/tokens";
import { Alert, GlassCard, SheetButton } from "@/src/components/ui/glass";
import { EmptyState } from "@/src/components/ui/empty-state";
import { IconButton } from "@/src/components/ui/icon-button";
import { MediaRow } from "@/src/components/ui/media-row";
import { PAGE_BAR_HEIGHT, PageBar } from "@/src/components/ui/page-bar";
import { PageBackground } from "@/src/components/ui/page-background";
import { PressScale } from "@/src/components/ui/press-scale";
import { SearchField } from "@/src/components/ui/search-field";
import { SegmentedTabs } from "@/src/components/ui/segmented-tabs";
import * as Haptics from "@/src/utils/haptics";

const AnimatedFlashList = Animated.createAnimatedComponent(FlashList<any>);
const PAD = 20;
const TABS = ["Songs", "Albums", "Playlists", "Downloading"] as const;
type Tab = (typeof TABS)[number];
const countOf = (count: number, one: string) => `${count.toLocaleString()} ${count === 1 ? one : `${one}s`}`;

const EMPTY: Record<Tab, { title: string; text: string }> = {
  Songs: { title: "No Downloads", text: "Songs you download play without the internet." },
  Albums: { title: "No Albums", text: "Albums appear here when you download their songs." },
  Playlists: { title: "No Playlists", text: "Playlists appear here when you download their songs." },
  Downloading: { title: "Nothing Downloading", text: "Songs on their way to this phone appear here." },
};

/** Real numbers only: nothing is shown until the phone has answered. */
function useStorage(songs: number) {
  const [space, setSpace] = useState<{ free: number; total: number } | null>(null);
  useEffect(() => {
    let cancelled = false;
    Promise.all([FileSystem.getFreeDiskStorageAsync(), FileSystem.getTotalDiskCapacityAsync()])
      .then(([free, total]) => {
        if (cancelled || !Number.isFinite(free) || !Number.isFinite(total) || total <= 0) return;
        setSpace({ free, total });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [songs]);
  return space;
}

const StorageLine = ({ songs }: { songs: number }) => {
  const space = useStorage(songs);
  const share = useSharedValue(0);
  const used = space ? 1 - space.free / space.total : 0;
  useEffect(() => {
    share.value = withTiming(used, { duration: 600, easing: MotionEasing.DECELERATE });
  }, [share, used]);
  const fill = useAnimatedStyle(() => ({ width: `${share.value * 100}%` }));
  const free = space ? `${(space.free / 1e9).toFixed(1)} GB free on this phone` : "";
  return (
    <View style={s.storage} accessible accessibilityLabel={[countOf(songs, "song"), free].filter(Boolean).join(", ")}>
      <Text style={s.storageText}>{[countOf(songs, "song"), free].filter(Boolean).join(" · ")}</Text>
      <View style={s.bar}>
        <Animated.View style={[s.barFill, used > 0.9 && s.barFull, fill]} />
      </View>
    </View>
  );
};

const TrackRow = React.memo(({ track, current, onPlay, onRemove }: {
  track: any;
  current: boolean;
  onPlay: (track: any) => void;
  onRemove: (id: string) => void;
}) => {
  const isLiked = useLikesStore((state) => !!state.likedTrackIds[track.id]);
  const toggleLike = useLikesStore((state) => state.toggleLike);
  return (
    <MediaRow
      style={s.row}
      title={track.title}
      subtitle={track.artist}
      artwork={resolveArtwork(track, "card")}
      current={current}
      onPress={() => onPlay(track)}
      accessibilityLabel={`Play ${track.title} by ${track.artist}`}
    >
      <IconButton
        icon={isLiked ? "heart" : "heart-outline"}
        color={isLiked ? palette.primary : palette.inkMuted}
        label={isLiked ? `Unlike ${track.title}` : `Like ${track.title}`}
        selected={isLiked}
        onPress={() => toggleLike(track)}
      />
      <IconButton
        icon="trash-outline"
        color={palette.inkMuted}
        haptic={Haptics.ImpactFeedbackStyle.Medium}
        label={`Remove ${track.title}`}
        onPress={() => onRemove(track.id)}
      />
    </MediaRow>
  );
});
TrackRow.displayName = "TrackRow";

const DownloadingRow = React.memo(({ track, onCancel }: { track: PlayerTrack; onCancel: (id: string) => void }) => {
  const status = useDownloadStore((state) => state.activeTasks[track.id]?.status);
  const waitingReason = useDownloadStore((state) => state.activeTasks[track.id]?.waitingReason);
  const progress = useDownloadStore((state) => Math.round((state.activeTasks[track.id]?.progress ?? 0) * 100));
  if (!status) return null;

  const label =
    waitingReason === "wifi" ? "Waiting for Wi-Fi"
      : waitingReason === "network" ? "Waiting for the internet"
        : status === "paused" ? "Paused"
          : status === "queued" ? "Waiting"
            : status === "preparing" ? "Preparing"
              : `${progress}%`;

  return (
    <MediaRow
      style={s.row}
      title={track.title}
      artwork={resolveArtwork(track, "card")}
      accessibilityLabel={`${track.title} by ${track.artist}, ${label}`}
      subtitle={
        <View style={s.progress}>
          <View style={[s.bar, s.fill]}>
            <View style={[s.barFill, { width: `${progress}%` }]} />
          </View>
          <Text style={s.progressText}>{label}</Text>
        </View>
      }
    >
      <IconButton
        icon="close"
        color={palette.inkMuted}
        haptic={Haptics.ImpactFeedbackStyle.Medium}
        label={`Cancel download of ${track.title}`}
        onPress={() => onCancel(track.id)}
      />
    </MediaRow>
  );
});
DownloadingRow.displayName = "DownloadingRow";

const QueueSummary = React.memo(() => {
  const router = useRouter();
  const isQueuePaused = useDownloadStore((state) => state.isQueuePaused);
  const pauseQueue = useDownloadStore((state) => state.pauseQueue);
  const resumeQueue = useDownloadStore((state) => state.resumeQueue);
  const { active, queued, completed, failed } = useDownloadStore(useShallow((state) => {
    const counts = { active: 0, queued: 0, completed: 0, failed: 0 };
    for (const { status } of state.queue) {
      if (status === "downloading" || status === "preparing" || status === "verifying") counts.active++;
      else if (status === "queued") counts.queued++;
      else if (status === "completed") counts.completed++;
      else if (status === "failed") counts.failed++;
    }
    return counts;
  }));
  if (active + queued + completed + failed === 0) return null;

  const summary = [
    active && `${active} downloading`,
    queued && `${queued} waiting`,
    completed && `${completed} done`,
    failed && `${failed} failed`,
  ].filter(Boolean).join(", ");

  return (
    <GlassCard style={s.summary}>
      <PressScale
        haptic={Haptics.ImpactFeedbackStyle.Light}
        scaleTo={0.985}
        style={s.summaryRow}
        onPress={() => router.push("/download-queue")}
        accessibilityRole="button"
        accessibilityLabel={`Download queue, ${summary}`}
      >
        <View style={s.fill}>
          <Text style={s.summaryTitle}>Download Queue</Text>
          <Text style={s.summaryText}>{summary}</Text>
        </View>
        <Ionicons name="chevron-forward" size={16} color={palette.inkDim} />
      </PressScale>
      {(isQueuePaused || active + queued > 0) && (
        <SheetButton label={isQueuePaused ? "Resume" : "Pause"} onPress={isQueuePaused ? resumeQueue : pauseQueue} />
      )}
    </GlassCard>
  );
});
QueueSummary.displayName = "QueueSummary";

export default function DownloadsScreen() {
  const flashListRef = useRef<any>(null);
  useScrollToTopOnTabPress(flashListRef);
  const insets = useSafeAreaInsets();
  const { bottomPadding } = usePlaybackInsets();
  const { gutter } = useScreenLayout();
  const router = useRouter();
  const { setQueue } = useMusic();
  const setActiveContext = usePlayerStore(s => s.setActiveContext);
  const activeContext = usePlayerStore(s => s.activeContext);
  const currentTrackId = usePlayerStore(s => s.currentTrack?.id);
  const [activeTab, setActiveTab] = useState<Tab>("Songs");
  const scrollY = useSharedValue(0);
  const onScroll = useAnimatedScrollHandler((event) => {
    scrollY.value = event.contentOffset.y;
  });

  const downloadedTracks = useDownloadStore((s) => s.downloadedTracks);

  const downloading = useDownloadStore(useShallow((state) => {
    if (activeTab !== "Downloading") return [];
    return (state.queue || [])
      .filter((item) =>
        item.status === "downloading" ||
        item.status === "preparing" ||
        item.status === "verifying" ||
        item.status === "queued" ||
        item.status === "paused"
      )
      .map((item) =>
        state.activeTasks[item.trackId]?.track || {
          id: item.trackId,
          title: item.title,
          artist: item.artist,
          art: item.artwork || "",
          url: item.downloadUrl || "",
          duration: 0,
        }
      );
  }));
  const playlists = usePlaylistStore((s) => s.playlists);

  useEffect(() => {
    import("@/src/features/download/services/download-queue-manager").then(({ DownloadQueueManager }) => {
      DownloadQueueManager.syncFromNative();
    }).catch(() => {});
  }, []);

  const tracks = useMemo(
    () =>
      Object.values(downloadedTracks).sort(
        (a, b) => b.downloadedAt - a.downloadedAt,
      ),
    [downloadedTracks],
  );

  const albums = useMemo(() => {
    const map: Record<string, any> = {};
    tracks.forEach((t) => {
      const albumTitle = (t.album && t.album.trim().length > 0 && t.album !== "Unknown Album" && t.album !== "Unknown")
        ? t.album
        : (t.artist ? `Single — ${t.artist}` : "Single");
      const key = albumTitle;
      if (!map[key]) {
        map[key] = {
          id: t.albumId || `local-album-${encodeURIComponent(albumTitle)}`,
          title: key,
          artist: t.artist,
          art: t.art,
          tracks: [],
        };
      }
      map[key].tracks.push(t);
    });
    return Object.values(map);
  }, [tracks]);

  const downloadedPlaylists = useMemo(() => {
    return Object.values(playlists)
      .filter((pl) => pl.trackIds.some((tid) => !!downloadedTracks[tid]))
      .map((pl) => {
        const firstTrackId = pl.trackIds.find((tid) => !!downloadedTracks[tid]);
        const art = firstTrackId ? (downloadedTracks[firstTrackId] as any).art : "";
        return {
          id: pl.id,
          title: pl.name,
          artist: "Local Playlist",
          art: art,
          tracks: pl.trackIds,
        };
      });
  }, [playlists, downloadedTracks]);

  const handlePlay = useCallback(
    (track: any) => {
      const idx = tracks.findIndex(t => t.id === track.id);
      setActiveContext({ type: 'downloads', id: 'downloads' });
      const hydratedTracks = tracks.map(t => ({
        ...t,
        duration: t.duration || 0,
        dominantColors: t.dominantColors || [palette.primary, palette.primaryMid],
      }));
      setQueue(hydratedTracks as any, idx !== -1 ? idx : 0, {
        sourceId: "downloads",
        sourceType: "manual",
        generatedAt: Date.now()
      });
    },
    [setQueue, tracks, setActiveContext],
  );

  const handleRemove = useCallback((trackId: string) => {
    DownloadManager.removeDownload(trackId).catch((error) => {
      console.warn("[Downloads] Could not remove download:", trackId, error);
      Alert.alert("Couldn't Delete This Download", "Try again in a moment.");
    });
  }, []);

  const handleCancel = useCallback((trackId: string) => {
    DownloadManager.cancelDownload(trackId);
  }, []);

  const renderItem = useCallback(
    ({ item }: { item: any }) => {
      if (activeTab === "Songs")
        return (
          <TrackRow
            track={item}
            current={currentTrackId === item.id && activeContext?.type === "downloads"}
            onPlay={handlePlay}
            onRemove={handleRemove}
          />
        );
      if (activeTab === "Downloading") return <DownloadingRow track={item} onCancel={handleCancel} />;
      const isAlbum = activeTab === "Albums";
      return (
        <MediaRow
          style={s.row}
          size={58}
          kind={isAlbum ? "album" : "playlist"}
          title={item.title}
          subtitle={countOf(item.tracks.length, "song")}
          artwork={resolveArtwork({ art: item.art, title: item.title }, "card")}
          onPress={() => (isAlbum ? openAlbum(router, item.id) : router.push(`/playlist/${item.id}`))}
        />
      );
    },
    [activeTab, handlePlay, handleRemove, handleCancel, router, currentTrackId, activeContext],
  );

  const [searchQuery, setSearchQuery] = useState("");
  const listData = useMemo<any[]>(() => {
    const all: any[] =
      activeTab === "Songs" ? tracks
        : activeTab === "Albums" ? albums
          : activeTab === "Playlists" ? downloadedPlaylists
            : downloading;
    const q = searchQuery.trim().toLowerCase();
    if (!q) return all;
    return all.filter((item) =>
      [item.title, activeTab === "Playlists" ? "" : item.artist, item.album, item.language]
        .some((text) => typeof text === "string" && text.toLowerCase().includes(q))
    );
  }, [activeTab, tracks, albums, downloadedPlaylists, downloading, searchQuery]);

  const query = searchQuery.trim();

  return (
    <View style={s.root}>
      <StatusBar barStyle="light-content" translucent backgroundColor="transparent" />
      <PageBackground />
      <AnimatedFlashList
        ref={flashListRef}
        data={listData}
        renderItem={renderItem}
        keyExtractor={(item: any, i: number) => `${activeTab}-${item.id ?? i}`}
        getItemType={() => activeTab}
        onScroll={onScroll}
        scrollEventThrottle={16}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        ListHeaderComponent={
          <View style={[s.header, { paddingTop: insets.top + PAGE_BAR_HEIGHT + 6 }]}>
            <Text style={s.title} accessibilityRole="header">Downloads</Text>
            <StorageLine songs={tracks.length} />
            <SearchField
              value={searchQuery}
              onChangeText={setSearchQuery}
              placeholder={`Search ${activeTab.toLowerCase()}`}
            />
            <SegmentedTabs tabs={TABS} selected={activeTab} onSelect={setActiveTab} style={s.tabs} inset={PAD} />
            {activeTab === "Downloading" && <QueueSummary />}
          </View>
        }
        ListEmptyComponent={
          query ? (
            <EmptyState icon="search" title="No Results" text={`Nothing here matches “${query}”.`} />
          ) : (
            <EmptyState icon="arrow-down-circle-outline" {...EMPTY[activeTab]} />
          )
        }
        contentContainerStyle={{ paddingHorizontal: gutter - PAD, paddingBottom: bottomPadding }}
        showsVerticalScrollIndicator={false}
      />
      <PageBar title="Downloads" scrollY={scrollY} titleAt={36} />
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: palette.background },
  fill: { flex: 1, minWidth: 0 },
  header: { paddingHorizontal: PAD, paddingBottom: 6 },
  title: { fontFamily: "Manrope_700Bold", fontSize: 34, letterSpacing: -0.8, color: palette.ink },
  storage: { marginTop: 6, marginBottom: 18, gap: 10 },
  storageText: { fontFamily: "Inter_400Regular", fontSize: 14, color: palette.inkMuted },
  bar: { height: 4, borderRadius: 2, overflow: "hidden", backgroundColor: "rgba(255,255,255,0.12)" },
  barFill: { height: "100%", borderRadius: 2, backgroundColor: "rgba(255,255,255,0.72)" },
  barFull: { backgroundColor: palette.coral },
  tabs: { marginHorizontal: -PAD, marginTop: 14, marginBottom: 8 },
  row: { paddingLeft: PAD, paddingRight: 8 },
  progress: { flexDirection: "row", alignItems: "center", gap: 10, marginTop: 6 },
  progressText: { fontFamily: "Inter_400Regular", fontSize: 13, color: palette.inkMuted, fontVariant: ["tabular-nums"] },
  summary: { padding: 16, gap: 14, marginTop: 6, marginBottom: 8 },
  summaryRow: { flexDirection: "row", alignItems: "center" },
  summaryTitle: { fontFamily: "Inter_600SemiBold", fontSize: 16, color: palette.ink },
  summaryText: { fontFamily: "Inter_400Regular", fontSize: 14, color: palette.inkMuted, marginTop: 3 },
});
