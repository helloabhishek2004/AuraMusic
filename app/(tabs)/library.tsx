/** Library: Liked Songs, everything saved on the device, playlists and connected services. */

import { describeConnection } from '@/src/features/connected-libraries/utils/connection-state';
import { useNetworkStore } from '@/src/features/network/store/network.store';
import { useLikesStore } from "@/src/features/likes/store/likes.store";
import {
  ConnectedPlaylistCard,
  YouTubeMusicIcon,
  providerRegistry,
  trackResolverService,
  useConnectedLibrariesStore,
  type ConnectedPlaylist,
} from "@/src/features/connected-libraries";
import { resolveArtwork } from "@/src/features/player/utils/artwork-resolver";
import { AuraArtwork } from "@/src/components/ui/aura-artwork";
import { GlassCard } from "@/src/components/ui/glass";
import { PageBackground } from "@/src/components/ui/page-background";
import { IconButton } from "@/src/components/ui/icon-button";
import { MediaRow } from "@/src/components/ui/media-row";
import { PressScale } from "@/src/components/ui/press-scale";
import { palette } from "@/src/design/tokens";
import { useMusic } from "@/src/context/MusicContext";
import { useMusicNavigation } from "@/src/navigation/music-navigation";
import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "@/src/utils/haptics";
import { LinearGradient } from "expo-linear-gradient";
import { useRouter, useFocusEffect } from "expo-router";
import { useScrollToTopOnTabPress } from "@/src/hooks/use-scroll-to-top";
import { FlashList } from "@shopify/flash-list";
import React, { memo, useCallback, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { usePlaybackInsets } from "@/src/hooks/use-playback-insets";
import { useScreenLayout } from "@/src/hooks/use-screen-layout";
import { usePlayerStore } from "@/src/features/player/store/player.store";
import { useDownloadStore } from "@/src/features/download/store/download.store";
import type { DownloadedTrack } from "@/src/features/download/types/download";
import { usePlaylistStore } from "@/src/features/playlist/store/playlist.store";
import PlaylistArtwork from "@/src/features/playlist/components/PlaylistArtwork";
import DynamicCollectionArtwork from "@/src/features/playlist/components/DynamicCollectionArtwork";
import type { Playlist } from "@/src/features/playlist/types/playlist";

const PAD = 20;

/** Sizes that follow the screen. A phone shows two playlists to a row, a tablet three or more. */
function useLibraryLayout() {
  const { width, height, wide } = useScreenLayout();
  const pad = wide ? Math.max(32, Math.round((width - 960) / 2)) : PAD;
  const gap = wide ? 20 : 14;
  const columns = wide ? Math.max(3, Math.floor((width - pad * 2) / 220)) : 2;
  return {
    pad,
    gap,
    art: Math.floor((width - pad * 2 - gap * (columns - 1)) / columns),
    hero: height < 700 ? 180 : wide ? 280 : 216,
  };
}

const { Light } = Haptics.ImpactFeedbackStyle;
const countOf = (count: number, one: string) => `${count.toLocaleString()} ${count === 1 ? one : `${one}s`}`;

const SectionHeader = memo(({ title, action, actionLabel = "See All" }: {
  title: string;
  action?: () => void;
  actionLabel?: string;
}) => (
  <View style={s.sectionHeader}>
    <Text style={s.sectionTitle} accessibilityRole="header">{title}</Text>
    {action && (
      <PressScale
        haptic={Light}
        onPress={action}
        hitSlop={12}
        accessibilityRole="button"
        accessibilityLabel={`${actionLabel}, ${title}`}
      >
        <Text style={s.sectionAction}>{actionLabel}</Text>
      </PressScale>
    )}
  </View>
));

const LikedSongsCard = memo(({ onPress }: { onPress: () => void }) => {
  const likedCount = useLikesStore((state) => Object.keys(state.likedTrackIds).length);
  const { hero } = useLibraryLayout();
  return (
    <PressScale
      haptic={Light}
      scaleTo={0.98}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`Liked Songs, ${countOf(likedCount, "song")}`}
    >
      <GlassCard flat radius={26} style={{ height: hero }}>
        <DynamicCollectionArtwork
          isLikedCollection
          borderRadius={26}
          style={StyleSheet.absoluteFill}
          cachePolicy="memory-disk"
        />
        <LinearGradient
          colors={["transparent", "rgba(7,7,12,0.86)"]}
          locations={[0.25, 1]}
          style={StyleSheet.absoluteFill}
        />
        <View style={s.heroBottom}>
          <View style={s.flex}>
            <Text style={s.heroTitle}>Liked Songs</Text>
            <Text style={s.heroMeta}>{countOf(likedCount, "song")}</Text>
          </View>
          <Ionicons name="heart" size={26} color={palette.primary} />
        </View>
      </GlassCard>
    </PressScale>
  );
});

const LinkRow = ({ icon, title, detail, busy = false, onPress }: {
  icon: React.ComponentProps<typeof Ionicons>["name"];
  title: string;
  detail?: string;
  busy?: boolean;
  onPress: () => void;
}) => (
  <PressScale
    haptic={Light}
    scaleTo={0.985}
    onPress={onPress}
    style={s.linkRow}
    accessibilityRole="button"
    accessibilityLabel={detail ? `${title}, ${detail}` : title}
  >
    <Ionicons name={icon} size={23} color={palette.ink} style={s.linkIcon} />
    <Text style={[s.linkTitle, s.flex]}>{title}</Text>
    {busy && <ActivityIndicator size="small" color={palette.inkMuted} />}
    {!!detail && <Text style={s.linkDetail} numberOfLines={1}>{detail}</Text>}
    <Ionicons name="chevron-forward" size={16} color={palette.inkDim} />
  </PressScale>
);

const LibraryLinks = memo(() => {
  const router = useRouter();
  const downloadCount = useDownloadStore((state) => Object.keys(state.downloadedTracks).length);
  const downloading = useDownloadStore((state) =>
    state.downloadQueue.filter((id) => {
      const status = state.activeTasks[id]?.status;
      return status === "downloading" || status === "queued";
    }).length
  );
  const connected = useConnectedLibrariesStore((state) => state.getActiveServicesCount());
  const syncing = useConnectedLibrariesStore((state) => state.isAnySyncing());

  return (
    <GlassCard style={s.links}>
      <LinkRow
        icon="arrow-down-circle-outline"
        title="Downloads"
        detail={downloading > 0 ? `${downloading} downloading` : downloadCount > 0 ? downloadCount.toLocaleString() : undefined}
        busy={downloading > 0}
        onPress={() => router.push("/downloads")}
      />
      <View style={s.divider} />
      <LinkRow icon="folder-outline" title="On This Device" onPress={() => router.push("/local_library")} />
      <View style={s.divider} />
      <LinkRow
        icon="link-outline"
        title="Connected Apps"
        detail={syncing ? "Syncing" : connected > 0 ? `${connected} connected` : undefined}
        busy={syncing}
        onPress={() => router.push("/connected_apps" as any)}
      />
    </GlassCard>
  );
});

const useRecentDownloads = (): DownloadedTrack[] => {
  const downloadedTracks = useDownloadStore((state) => state.downloadedTracks);
  return useMemo<DownloadedTrack[]>(
    () =>
      Object.values(downloadedTracks)
        .sort((a, b) => (b.downloadedAt || 0) - (a.downloadedAt || 0))
        .slice(0, 10),
    [downloadedTracks]
  );
};

const DownloadedTrackRow = memo(({ track, index, queue }: {
  track: DownloadedTrack;
  index: number;
  queue: DownloadedTrack[];
}) => {
  const { setQueue } = useMusic();
  const isActive = usePlayerStore((state) => state.currentTrack?.id === track.id);
  const isLiked = useLikesStore((state) => !!state.likedTrackIds[track.id]);
  const toggleLike = useLikesStore((state) => state.toggleLike);

  const handleDelete = useCallback(async () => {
    try {
      const { DownloadManager } = await import("@/src/features/download/services/download.manager");
      await DownloadManager.removeDownload(track.id);
    } catch (e) {
      console.warn("[Library] Failed to delete downloaded track:", e);
    }
  }, [track.id]);

  const handlePlay = useCallback(async () => {
    try {
      await setQueue(queue as any, index, {
        sourceId: "recent_downloads",
        sourceType: "manual",
        generatedAt: Date.now(),
      });
    } catch (e) {
      console.error("[Player]", e);
    }
  }, [queue, index, setQueue]);

  return (
    <MediaRow
      title={track.title}
      subtitle={track.artist}
      artwork={resolveArtwork(track, "card")}
      current={isActive}
      onPress={handlePlay}
      accessibilityLabel={`Play ${track.title} by ${track.artist}`}
    >
      <IconButton
        icon={isLiked ? "heart" : "heart-outline"}
        color={isLiked ? palette.primary : palette.inkMuted}
        label={isLiked ? `Unlike ${track.title}` : `Like ${track.title}`}
        selected={isLiked}
        onPress={() => toggleLike(track as any)}
      />
      <IconButton
        icon="trash-outline"
        color={palette.inkMuted}
        haptic={Haptics.ImpactFeedbackStyle.Medium}
        label={`Delete ${track.title} from downloads`}
        onPress={handleDelete}
      />
    </MediaRow>
  );
});

const PlaylistCell = memo(({ item, size, onOpen }: { item: Playlist; size: number; onOpen: (id: string) => void }) => (
  <PressScale
    wrapperStyle={{ width: size }}
    haptic={Light}
    onPress={() => onOpen(item.id)}
    accessibilityRole="button"
    accessibilityLabel={`${item.name}, ${countOf(item.trackIds.length, "song")}`}
  >
    <View style={[s.gridArt, { width: size, height: size }]}>
      <PlaylistArtwork playlist={item} size={size} borderRadius={16} />
    </View>
    <Text style={s.gridName} numberOfLines={1}>{item.name}</Text>
    <Text style={s.gridCount}>{countOf(item.trackIds.length, "song")}</Text>
  </PressScale>
));

const MyPlaylistsSection = memo(({ onOpen }: { onOpen: (id: string) => void }) => {
  const router = useRouter();
  const playlists = usePlaylistStore((state) => state.playlists);
  const sortBy = usePlaylistStore((state) => state.sortBy);
  const playlistOrder = usePlaylistStore((state) => state.playlistOrder);
  const { art, gap } = useLibraryLayout();

  const sortedPlaylists = useMemo(
    () => usePlaylistStore.getState().getSortedPlaylists(),
    [playlists, sortBy, playlistOrder]
  );

  return (
    <>
      <SectionHeader title="Playlists" />
      <View style={[s.grid, { columnGap: gap }]}>
        {sortedPlaylists.map((playlist) => (
          <PlaylistCell key={playlist.id} item={playlist} size={art} onOpen={onOpen} />
        ))}
        <PressScale
          wrapperStyle={{ width: art }}
          haptic={Light}
          onPress={() => router.push("/create_playlist")}
          accessibilityRole="button"
          accessibilityLabel="Create a new playlist"
        >
          <GlassCard radius={16} style={[s.newPlaylist, { width: art, height: art }]}>
            <Ionicons name="add" size={38} color={palette.inkMuted} />
          </GlassCard>
          <Text style={s.gridName}>New Playlist</Text>
        </PressScale>
      </View>
    </>
  );
});

const YouTubeLibrarySection = memo(({ onManage }: { onManage: () => void }) => {
  const router = useRouter();
  const music = useMusic();
  const ytService = useConnectedLibrariesStore((st) => st.services.ytmusic);
  const refreshLikedCollection = useConnectedLibrariesStore((st) => st.refreshLikedCollection);
  const [refreshingLikes, setRefreshingLikes] = useState(false);
  const [playingLikes, setPlayingLikes] = useState(false);
  const navLockRef = useRef(false);

  const likedCollection = ytService?.likedCollection;
  const playlists = ytService?.playlists ?? [];
  const status = ytService?.status ?? 'not_connected';
  const offline = useNetworkStore((st) => st.isOffline);
  const connection = describeConnection(ytService, { offline });
  const isConnectedOrCached =
    status === 'connected' ||
    status === 'syncing' ||
    status === 'auth_expired' ||
    !!likedCollection ||
    playlists.length > 0;

  const openConnectedPlaylist = useCallback(
    (playlist: ConnectedPlaylist) => {
      if (navLockRef.current) return;
      navLockRef.current = true;
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
      router.push({
        pathname: '/playlist/[id]',
        params: { id: playlist.externalId, provider: playlist.providerId },
      });
      setTimeout(() => {
        navLockRef.current = false;
      }, 700);
    },
    [router]
  );

  const playConnectedPlaylist = useCallback(
    async (playlist: ConnectedPlaylist) => {
      const store = usePlayerStore.getState();
      const isThisActive =
        store.activeContext?.type === 'playlist' &&
        store.activeContext?.id === playlist.externalId;

      if (isThisActive) {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
        store.isPlaying ? await music.pause() : await music.play();
        return;
      }

      const isLikedPlaylist = likedCollection?.externalId === playlist.externalId;
      if (isLikedPlaylist) setPlayingLikes(true);

      try {
        const cache = useConnectedLibrariesStore
          .getState()
          .getCachedPlaylist(playlist.providerId, playlist.externalId);
        if (cache?.resolvedTracks && cache.resolvedTracks.length > 0) {
          Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
          store.setActiveContext({
            type: 'playlist',
            id: playlist.externalId,
            name: playlist.title,
          });
          await music.setQueue(cache.resolvedTracks, 0, {
            sourceId: playlist.externalId,
            sourceType: 'playlist',
            generatedAt: Date.now(),
          });
          return;
        }

        let tracks = playlist.tracks;
        if (!tracks?.length && !isLikedPlaylist) {
          const provider = providerRegistry.get(playlist.providerId);
          if (provider) {
            tracks = await provider.fetchPlaylistTracks(playlist.externalId);
          }
        }

        if (tracks && tracks.length > 0) {
          const resolved = await trackResolverService.resolvePlaylistTracks(tracks);
          if (resolved.length > 0) {
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
            store.setActiveContext({
              type: 'playlist',
              id: playlist.externalId,
              name: playlist.title,
            });
            await music.setQueue(resolved, 0, {
              sourceId: playlist.externalId,
              sourceType: 'playlist',
              generatedAt: Date.now(),
            });
            return;
          }
        }

        openConnectedPlaylist(playlist);
      } catch {
        openConnectedPlaylist(playlist);
      } finally {
        if (isLikedPlaylist) setPlayingLikes(false);
      }
    },
    [likedCollection?.externalId, music, openConnectedPlaylist]
  );

  const handleRefreshLikes = useCallback(async () => {
    if (refreshingLikes) return;
    setRefreshingLikes(true);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    try {
      await refreshLikedCollection('ytmusic');
    } finally {
      setRefreshingLikes(false);
    }
  }, [refreshingLikes, refreshLikedCollection]);

  if (!isConnectedOrCached) return null;

  const likedCount = likedCollection
    ? Math.max(likedCollection.trackCount || 0, likedCollection.tracks?.length || 0)
    : 0;
  const likedPreviewArt =
    likedCollection?.coverUrl || likedCollection?.tracks?.[0]?.artworkUrl || '';

  return (
    <View>
      <SectionHeader
        title="YouTube Music"
        action={onManage}
        actionLabel={connection.linked || status === "auth_expired" ? "Manage" : "Connect"}
      />

      {connection.tone === "problem" && (
        <PressScale
          haptic={Light}
          scaleTo={0.98}
          onPress={onManage}
          style={s.expired}
          accessibilityRole="button"
          accessibilityLabel={`YouTube Music. ${connection.text}`}
        >
          <Ionicons name="alert-circle" size={20} color={palette.coral} />
          <Text style={[s.linkTitle, s.flex]}>{connection.text}</Text>
          <Ionicons name="chevron-forward" size={16} color={palette.inkDim} />
        </PressScale>
      )}

      {likedCollection && (
        <GlassCard style={s.ytLikes}>
          <PressScale
            wrapperStyle={s.flex}
            style={s.trackMain}
            scaleTo={0.98}
            onPress={() => openConnectedPlaylist(likedCollection)}
            accessibilityRole="button"
            accessibilityLabel={`YouTube Music liked songs, ${countOf(likedCount, "song")}`}
          >
            <View>
              <AuraArtwork
                source={likedPreviewArt || undefined}
                entityName={likedCollection.title || "YouTube Liked Songs"}
                entityType="playlist"
                fallbackIcon="heart"
                borderRadius={12}
                style={s.ytArt}
              />
              <View style={s.ytBadge}>
                <YouTubeMusicIcon size={12} />
              </View>
            </View>
            <View style={s.flex}>
              <Text style={s.trackName} numberOfLines={1}>{likedCollection.title || "Liked Music"}</Text>
              <Text style={s.trackArtist} numberOfLines={1}>
                {status === "syncing" ? connection.text : countOf(likedCount, "song")}
                {ytService?.accountName ? ` · ${ytService.accountName}` : ""}
              </Text>
            </View>
          </PressScale>
          <IconButton round icon="refresh" size={18} haptic={false} busy={refreshingLikes} label="Refresh YouTube liked songs" onPress={handleRefreshLikes} />
          <IconButton round icon="play" size={17} haptic={false} busy={playingLikes} label="Play YouTube liked songs" onPress={() => playConnectedPlaylist(likedCollection)} />
        </GlassCard>
      )}

      {playlists.length > 0 && (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={s.shelf}
          contentContainerStyle={s.shelfContent}
        >
          {playlists.map((playlist) => (
            <ConnectedPlaylistCard
              key={playlist.externalId}
              playlist={playlist}
              onPress={openConnectedPlaylist}
              onPlay={playConnectedPlaylist}
            />
          ))}
        </ScrollView>
      )}
    </View>
  );
});

type Row =
  | { id: string; type: "header" | "liked" | "links" | "playlists" | "youtube" | "downloads" }
  | { id: string; type: "track"; track: DownloadedTrack; index: number };

export default function LibraryScreen() {
  const scrollRef = useRef<any>(null);
  useScrollToTopOnTabPress(scrollRef);
  const insets = useSafeAreaInsets();
  const { bottomPadding } = usePlaybackInsets();
  const { pad } = useLibraryLayout();
  const router = useRouter();
  const { goPlaylist } = useMusicNavigation("library");
  const recentDownloads = useRecentDownloads();
  const hasYouTubeLibrary = useConnectedLibrariesStore((st) => {
    const yt = st.services.ytmusic;
    return (
      yt?.status === "connected" ||
      yt?.status === "syncing" ||
      yt?.status === "auth_expired" ||
      !!yt?.likedCollection ||
      (yt?.playlists?.length ?? 0) > 0
    );
  });

  useFocusEffect(
    useCallback(() => {
      import("@/src/features/download/services/download-queue-manager")
        .then(({ DownloadQueueManager }) => {
          DownloadQueueManager.syncFromNative();
        })
        .catch(() => {});
    }, [])
  );

  const rows = useMemo<Row[]>(() => {
    const list: Row[] = [
      { id: "header", type: "header" },
      { id: "liked", type: "liked" },
      { id: "links", type: "links" },
      { id: "playlists", type: "playlists" },
    ];
    if (hasYouTubeLibrary) list.push({ id: "youtube", type: "youtube" });
    if (recentDownloads.length > 0) {
      list.push({ id: "downloads", type: "downloads" });
      recentDownloads.forEach((track, index) =>
        list.push({ id: `download-${track.id}`, type: "track", track, index })
      );
    }
    return list;
  }, [recentDownloads, hasYouTubeLibrary]);

  const renderRow = useCallback(({ item }: { item: Row }) => {
    switch (item.type) {
      case "header":
        return (
          <View style={[s.header, { paddingTop: insets.top + 18 }]}>
            <Text style={s.headerTitle} accessibilityRole="header">Library</Text>
            <IconButton round icon="add" size={24} label="New playlist" onPress={() => router.push("/create_playlist")} />
          </View>
        );
      case "liked":
        return <LikedSongsCard onPress={() => goPlaylist("liked-songs")} />;
      case "links":
        return <LibraryLinks />;
      case "playlists":
        return <MyPlaylistsSection onOpen={goPlaylist} />;
      case "youtube":
        return <YouTubeLibrarySection onManage={() => router.push("/connected_apps" as any)} />;
      case "downloads":
        return <SectionHeader title="Recently Downloaded" action={() => router.push("/downloads")} />;
      case "track":
        return <DownloadedTrackRow track={item.track} index={item.index} queue={recentDownloads} />;
    }
  }, [insets.top, router, goPlaylist, recentDownloads]);

  return (
    <View style={s.root}>
      <StatusBar barStyle="light-content" translucent backgroundColor="transparent" />
      <PageBackground />
      <FlashList
        ref={scrollRef}
        data={rows}
        renderItem={renderRow}
        keyExtractor={(item) => item.id}
        getItemType={(item) => item.type}
        contentContainerStyle={{ paddingHorizontal: pad, paddingBottom: bottomPadding }}
        showsVerticalScrollIndicator={false}
        overScrollMode="never"
      />
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: palette.background },
  flex: { flex: 1, minWidth: 0 },
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingBottom: 16 },
  headerTitle: { fontFamily: "Manrope_700Bold", fontSize: 34, letterSpacing: -0.8, color: palette.ink },

  heroBottom: { position: "absolute", left: 20, right: 20, bottom: 18, flexDirection: "row", alignItems: "flex-end" },
  heroTitle: { fontFamily: "Manrope_700Bold", fontSize: 24, letterSpacing: -0.4, color: palette.ink },
  heroMeta: { fontFamily: "Inter_500Medium", fontSize: 14, color: palette.inkMuted, marginTop: 3 },

  links: { marginTop: 16 },
  linkRow: { minHeight: 54, flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingVertical: 12 },
  linkIcon: { width: 26 },
  linkTitle: { fontFamily: "Inter_500Medium", fontSize: 16, color: palette.ink },
  linkDetail: { fontFamily: "Inter_400Regular", fontSize: 15, color: palette.inkMuted },
  divider: { height: StyleSheet.hairlineWidth, marginLeft: 54, backgroundColor: "rgba(255,255,255,0.14)" },

  sectionHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 32, marginBottom: 12 },
  sectionTitle: { fontFamily: "Manrope_700Bold", fontSize: 21, letterSpacing: -0.4, color: palette.ink },
  sectionAction: { fontFamily: "Inter_500Medium", fontSize: 15, color: palette.inkMuted },

  trackMain: { flexDirection: "row", alignItems: "center", gap: 13, minHeight: 66 },
  trackName: { fontFamily: "Inter_500Medium", fontSize: 16, letterSpacing: -0.2, color: palette.ink },
  trackArtist: { fontFamily: "Inter_400Regular", fontSize: 13.5, color: palette.inkMuted, marginTop: 3 },

  grid: { flexDirection: "row", flexWrap: "wrap", rowGap: 20 },
  gridArt: { borderRadius: 16, overflow: "hidden", marginBottom: 9 },
  newPlaylist: { marginBottom: 9, alignItems: "center", justifyContent: "center" },
  gridName: { fontFamily: "Inter_500Medium", fontSize: 15, letterSpacing: -0.2, color: palette.ink },
  gridCount: { fontFamily: "Inter_400Regular", fontSize: 13, color: palette.inkMuted, marginTop: 2 },

  expired: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    minHeight: 50,
    paddingHorizontal: 16,
    borderRadius: 18,
    marginBottom: 12,
    backgroundColor: "rgba(255,122,138,0.14)",
  },
  ytLikes: { flexDirection: "row", alignItems: "center", gap: 10, paddingLeft: 12, paddingRight: 14, paddingVertical: 5 },
  ytArt: { width: 54, height: 54 },
  ytBadge: {
    position: "absolute",
    right: -4,
    bottom: -4,
    width: 22,
    height: 22,
    borderRadius: 11,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: palette.backgroundRaised,
  },
  shelf: { marginHorizontal: -PAD, marginTop: 16 },
  shelfContent: { paddingHorizontal: PAD },
});
