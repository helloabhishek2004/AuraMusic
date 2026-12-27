import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { useLocalSearchParams } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { FlashList } from "@shopify/flash-list";
import Animated, { useAnimatedScrollHandler, useSharedValue } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AuraArtwork } from "@/src/components/ui/aura-artwork";
import { CollectionHeader, CollectionSkeleton, useCoverSize } from "@/src/components/ui/collection-header";
import { EmptyState } from "@/src/components/ui/empty-state";
import { PAGE_BAR_HEIGHT, PageBar } from "@/src/components/ui/page-bar";
import { PageBackground } from "@/src/components/ui/page-background";
import { SongRow } from "@/src/components/ui/song-row";
import { useMusicActions, useNowPlayingTrack, usePlaybackState } from "@/src/context/MusicContext";
import { ScrollPhysics } from "@/src/design/scroll-physics";
import { palette } from "@/src/design/tokens";
import { useNetworkStore } from "@/src/features/network/store/network.store";
import { usePlayerStore } from "@/src/features/player/store/player.store";
import { PlayerTrack } from "@/src/features/player/types/player";
import { resolveArtwork } from "@/src/features/player/utils/artwork-resolver";
import { refreshLiveCollection } from "@/src/features/recommendations/services/live-collection.service";
import { usePlaybackInsets } from "@/src/hooks/use-playback-insets";
import { useScreenLayout } from "@/src/hooks/use-screen-layout";
import { useMusicNavigation } from "@/src/navigation/music-navigation";
import { musicService } from "@/src/services/api/music";
import { AlbumDetails } from "@/src/types/music";
import { parseDuration } from "@/src/utils/time";

const CACHE_PREFIX = "album_cache_";
const PAD = 20;

const AnimatedFlashList = Animated.createAnimatedComponent(FlashList) as any;

function AlbumScreen() {
  const params = useLocalSearchParams();
  const insets = useSafeAreaInsets();
  const { bottomPadding } = usePlaybackInsets();
  const { gutter } = useScreenLayout();
  const navigation = useMusicNavigation("album");
  const { isPlaying, isShuffle } = usePlaybackState();
  const currentTrack = useNowPlayingTrack();
  const { setQueue, toggleShuffle } = useMusicActions();
  const coverSize = useCoverSize();

  const albumId = Array.isArray(params.id) ? params.id[0] : params.id;
  const [album, setAlbum] = useState<AlbumDetails | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const loadSequence = useRef(0);

  const scrollY = useSharedValue(0);
  const onScroll = useAnimatedScrollHandler((event) => {
    scrollY.value = event.contentOffset.y;
  });

  const resolveLocalAlbum = useCallback((id: string): AlbumDetails | null => {
    try {
      const decodedName = decodeURIComponent(id.replace("local-album-", "")).toLowerCase().trim();
      
      const { useDownloadStore } = require("@/src/features/download/store/download.store");
      const downloaded = Object.values(useDownloadStore.getState().downloadedTracks || {}) as any[];

      const { usePlaylistStore } = require("@/src/features/playlist/store/playlist.store");
      const playlists = Object.values(usePlaylistStore.getState().playlists || {});
      const playlistTracks: any[] = [];
      playlists.forEach((pl: any) => {
        if (Array.isArray(pl.tracks)) playlistTracks.push(...pl.tracks);
      });

      const { useAnalyticsStore } = require("@/src/features/analytics/store/analytics.store");
      const history = (useAnalyticsStore.getState().history || []).map((h: any) => h.trackSnapshot || h);

      const allTracks = [...downloaded, ...playlistTracks, ...history];
      const seenIds = new Set<string>();
      const albumTracks: any[] = [];

      for (const t of allTracks) {
        if (!t || !t.id) continue;
        const tAlbum = (t.album || "").toLowerCase().trim();
        const tAlbumId = (t.albumId || "").toLowerCase().trim();

        const matchById = tAlbumId && (tAlbumId === id.toLowerCase() || id.toLowerCase() === tAlbumId);
        const matchByName = tAlbum && (
          tAlbum === decodedName ||
          (decodedName.length > 2 && tAlbum.includes(decodedName)) ||
          (tAlbum.length > 2 && decodedName.includes(tAlbum))
        );

        if (matchById || matchByName) {
          if (!seenIds.has(t.id)) {
            seenIds.add(t.id);
            albumTracks.push(t);
          }
        }
      }

      if (albumTracks.length === 0) return null;

      const first = albumTracks[0];
      return {
        id: id,
        title: first.album || decodeURIComponent(id.replace("local-album-", "")),
        artist: first.artist || "Unknown Artist",
        year: first.year || new Date(first.downloadedAt || Date.now()).getFullYear().toString(),
        thumbnail: first.art || "",
        trackCount: albumTracks.length,
        tracks: albumTracks.map(t => ({
          id: t.id,
          title: t.title,
          artist: t.artist || first.artist,
          art: t.art || first.art,
          album: t.album || first.album,
          duration: String(t.duration || "0:00"),
          source: t.source || "local"
        }))
      };
    } catch (e) {
      console.warn("[Album Page] Local album resolution error:", e);
      return null;
    }
  }, []);

  const fetchAlbumData = useCallback(async (id: string, force = false) => {
    if (!id) return;
    const sequence = ++loadSequence.current;
    const isCurrent = () => sequence === loadSequence.current;
    setError(null);
    if (force) setRefreshing(true);
    const local = resolveLocalAlbum(id);
    try {
      const result = id.startsWith("local-album-") ? local : await refreshLiveCollection({
        key: CACHE_PREFIX + id,
        seed: local,
        online: !useNetworkStore.getState().isOffline,
        force,
        isCurrent,
        publish: (data) => { if (isCurrent()) { setAlbum(data); setIsLoading(false); } },
        load: async () => {
          const isBrowseId = /^(MPREb_|FEmusic_|VL)/.test(id);
          const browseId = isBrowseId ? id : (await musicService.lookupAlbumByName(id))?.id;
          return browseId ? musicService.getAlbumDetails(browseId) : null;
        },
      });
      if (isCurrent()) {
        setAlbum(result);
        if (!result) setError("There is nothing to play here right now. Check your connection and try again.");
      }
    } finally {
      if (isCurrent()) { setIsLoading(false); setRefreshing(false); }
    }
  }, [resolveLocalAlbum]);

  useEffect(() => {
    setAlbum(null);
    setIsLoading(true);
    setRefreshing(false);
    void fetchAlbumData(albumId as string);
    return () => { loadSequence.current++; };
  }, [albumId, fetchAlbumData]);

  const songs = useMemo<PlayerTrack[]>(
    () => (album?.tracks ?? []).map((t) => ({
      id: t.id,
      title: t.title,
      artist: t.artist || album!.artist,
      art: t.art || album!.thumbnail || "",
      url: "",
      duration: parseDuration(t.duration),
      source: t.source || "album",
      album: album!.title,
      albumId: album!.id,
      artistId: (t as any).artistId || (album as any).artistId,
    })),
    [album],
  );
  const isThisAlbum = !!currentTrack && songs.some((song) => song.id === currentTrack.id);

  const playFrom = useCallback((_: unknown, index: number) => {
    if (songs.length) void setQueue(songs, index);
  }, [setQueue, songs]);

  const playAlbum = useCallback(() => {
    if (!isThisAlbum) return playFrom(null, 0);
    const player = usePlayerStore.getState();
    if (player.isPlaying) player.pause();
    else player.play();
  }, [isThisAlbum, playFrom]);

  const shuffleAlbum = useCallback(async () => {
    if (isThisAlbum) return void toggleShuffle();
    await usePlayerStore.getState().playShuffled(songs);
  }, [isThisAlbum, songs, toggleShuffle]);

  const artistId = (album as any)?.artistId || album?.artist;
  const openArtist = useCallback(() => navigation.goArtist(artistId), [artistId, navigation]);

  const renderSong = useCallback(({ item, index }: { item: PlayerTrack; index: number }) => (
    <SongRow
      track={item}
      index={index}
      onPlay={playFrom}
      leading={<Text style={styles.number} maxFontSizeMultiplier={1.2}>{index + 1}</Text>}
    />
  ), [playFrom]);

  return (
    <View style={styles.root}>
      <StatusBar style="light" />
      <PageBackground />
      <AnimatedFlashList
        data={songs}
        renderItem={renderSong}
        keyExtractor={(item: PlayerTrack, index: number) => `${item.id}-${index}`}
        onScroll={onScroll}
        refreshing={refreshing}
        onRefresh={album ? () => fetchAlbumData(albumId as string, true) : undefined}
        progressViewOffset={insets.top + PAGE_BAR_HEIGHT}
        {...ScrollPhysics.STANDARD}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingHorizontal: gutter, paddingTop: insets.top + PAGE_BAR_HEIGHT + 10, paddingBottom: bottomPadding }}
        ListHeaderComponent={album ? (
          <CollectionHeader
            cover={
              <AuraArtwork
                source={resolveArtwork({ art: album.thumbnail, title: album.title }, "album")}
                entityName={album.title}
                entityType="album"
                style={{ width: coverSize, height: coverSize }}
                contentFit="cover"
                transition={240}
                cachePolicy="memory-disk"
                borderRadius={18}
              />
            }
            title={album.title}
            byline={album.artist}
            onByline={artistId ? openArtist : undefined}
            detail={[album.year, songs.length > 0 && `${songs.length} ${songs.length === 1 ? "song" : "songs"}`].filter(Boolean).join(" · ")}
            tracks={songs}
            playing={isThisAlbum && isPlaying}
            shuffling={isThisAlbum && isShuffle}
            onPlay={playAlbum}
            onShuffle={shuffleAlbum}
            scrollY={scrollY}
          />
        ) : isLoading ? <CollectionSkeleton /> : null}
        ListEmptyComponent={isLoading ? null : (
          <EmptyState
            icon="disc-outline"
            title="Album Not Available"
            text={error ?? undefined}
            action={{ label: "Try Again", busy: refreshing, onPress: () => void fetchAlbumData(albumId as string, true) }}
          />
        )}
      />
      <PageBar title={album?.title ?? ""} scrollY={scrollY} titleAt={coverSize + 20} />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: palette.background },
  number: { width: 28, textAlign: "center", fontFamily: "Inter_400Regular", fontSize: 16, color: palette.inkMuted, fontVariant: ["tabular-nums"] },
});

export default memo(AlbumScreen);
