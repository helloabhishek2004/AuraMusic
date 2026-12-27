import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, InteractionManager, ScrollView, StatusBar, StyleSheet, TextInput, View } from "react-native";
import { useLocalSearchParams } from "expo-router";
import { FlashList } from "@shopify/flash-list";
import DraggableFlatList, { RenderItemParams, ScaleDecorator } from "react-native-draggable-flatlist";
import Animated, { useAnimatedScrollHandler, useSharedValue } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useShallow } from "zustand/react/shallow";
import { CollectionHeader, CollectionSkeleton, useCoverSize } from "@/src/components/ui/collection-header";
import { EmptyState } from "@/src/components/ui/empty-state";
import { LiquidSheet, SheetButton } from "@/src/components/ui/glass";
import { IconButton } from "@/src/components/ui/icon-button";
import { MediaRow } from "@/src/components/ui/media-row";
import { PAGE_BAR_HEIGHT, PageBar } from "@/src/components/ui/page-bar";
import { PageBackground } from "@/src/components/ui/page-background";
import { SearchField } from "@/src/components/ui/search-field";
import { LikeButton, SongRow } from "@/src/components/ui/song-row";
import { useMusicControls } from "@/src/context/MusicContext";
import { ScrollPhysics } from "@/src/design/scroll-physics";
import { palette } from "@/src/design/tokens";
import { ConnectedPlaylistView, useConnectedLibrariesStore } from "@/src/features/connected-libraries";
import { useDownloadStore } from "@/src/features/download/store/download.store";
import { useLikesStore } from "@/src/features/likes/store/likes.store";
import { getLikedTracks } from "@/src/features/likes/utils/get-liked-tracks";
import { useNetworkStore } from "@/src/features/network/store/network.store";
import { PlaybackService } from "@/src/features/player/services/playback.service";
import { usePlayerStore } from "@/src/features/player/store/player.store";
import { PlayerTrack } from "@/src/features/player/types/player";
import { resolveArtwork } from "@/src/features/player/utils/artwork-resolver";
import PlaylistArtwork from "@/src/features/playlist/components/PlaylistArtwork";
import { usePlaylistStore } from "@/src/features/playlist/store/playlist.store";
import { filterCollectionTracks, refreshLiveCollection } from "@/src/features/recommendations/services/live-collection.service";
import { hydrateRecommendationSeed } from "@/src/features/recommendations/services/recommendation-hydrator";
import { useRecommendationsStore } from "@/src/features/recommendations/store/recommendations.store";
import { usePlaybackInsets } from "@/src/hooks/use-playback-insets";
import { useScreenLayout } from "@/src/hooks/use-screen-layout";
import { musicService as collectionMusicService } from "@/src/services/api/music";
import * as Haptics from "@/src/utils/haptics";
import { parseDuration } from "@/src/utils/time";

const PAD = 20;

const AnimatedDraggableFlatList = Animated.createAnimatedComponent(DraggableFlatList) as unknown as typeof DraggableFlatList;
const AnimatedFlashList = Animated.createAnimatedComponent(FlashList) as any;

const listLength = (tracks: PlayerTrack[]) => {
  const minutes = Math.round(tracks.reduce((sum, track) => sum + parseDuration(track.duration), 0) / 60);
  if (minutes < 1) return null;
  return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} hr ${minutes % 60} min`;
};

export default function PlaylistScreen() {
  const { id, provider } = useLocalSearchParams<{ id?: string; provider?: string }>();
  const playlistId =
    typeof id === "string" ? id : Array.isArray(id) ? id[0] : "";
  const providerId =
    typeof provider === "string" ? provider : Array.isArray(provider) ? (provider[0] as string) : undefined;

  const connectedPlaylist = useConnectedLibrariesStore((s) => {
    if (!playlistId) return null;
    if (providerId && (s.services as Record<string, any>)[providerId]) {
      const targetService = (s.services as Record<string, any>)[providerId];
      if (targetService.likedCollection?.externalId === playlistId) {
        return targetService.likedCollection;
      }
      const match = targetService.playlists.find((p: any) => p.externalId === playlistId);
      if (match) return match;
    }
    for (const service of Object.values(s.services)) {
      if (service.likedCollection?.externalId === playlistId) {
        return service.likedCollection;
      }
      const found = service.playlists.find((p) => p.externalId === playlistId);
      if (found) return found;
    }
    return null;
  });

  if (connectedPlaylist) {
    return (
      <ConnectedPlaylistView playlist={connectedPlaylist} />
    );
  }

  return <LocalPlaylistView playlistId={playlistId} />;
}

const AddSongsModal = React.memo(({ isVisible, onClose, playlistId }: { isVisible: boolean; onClose: () => void; playlistId: string }) => {
  const insets = useSafeAreaInsets();
  const [query, setQuery] = useState("");
  const [isSearching, setIsSearching] = useState(false);
  const [onlineResults, setOnlineResults] = useState<PlayerTrack[]>([]);
  const abortControllerRef = useRef<AbortController | null>(null);
  const inputRef = useRef<TextInput>(null);

  const playlist = usePlaylistStore((s) => s.playlists[playlistId]);
  const addTrack = usePlaylistStore((s) => s.addTrack);
  const removeTrack = usePlaylistStore((s) => s.removeTrack);

  useEffect(() => {
    if (!isVisible) return;
    const timer = setTimeout(() => inputRef.current?.focus(), 350);
    return () => clearTimeout(timer);
  }, [isVisible]);

  useEffect(() => {
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setOnlineResults([]);
      setIsSearching(false);
      if (abortControllerRef.current) abortControllerRef.current.abort();
      return;
    }

    if (abortControllerRef.current) abortControllerRef.current.abort();
    const ac = new AbortController();
    abortControllerRef.current = ac;

    const timer = setTimeout(async () => {
      setIsSearching(true);
      try {
        const { musicService } = await import("@/src/services/api/music");
        const results = await musicService.searchSongs(query);
        if (!ac.signal.aborted) {
          setOnlineResults(results.slice(0, 10).map(r => ({
            id: r.id,
            title: r.title,
            artist: r.artist || 'Unknown Artist',
            album: r.album || '',
            albumId: r.albumId,
            art: r.art || '',
            artworkUrl: r.art || '',
            url: '',
            duration: parseDuration(r.duration),
            isLocal: false,
            source: r.source || 'ytmusic'
          } as PlayerTrack)));
        }
      } catch (err: any) {
        if (err.name !== 'AbortError' && err.name !== 'CanceledError') {
          console.warn('[AddSongsModal] Search failed:', err);
        }
      } finally {
        if (!ac.signal.aborted) setIsSearching(false);
      }
    }, 300);

    return () => {
      clearTimeout(timer);
    };
  }, [query]);

  return (
    <LiquidSheet visible={isVisible} onClose={onClose} title="Add Songs" closeButton tall>
      <SearchField ref={inputRef} placeholder="Search for a song" value={query} onChangeText={setQuery} containerStyle={styles.sheetSearch} />
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: PAD, paddingBottom: insets.bottom + 20 }}>
        {isSearching && onlineResults.length === 0 && <ActivityIndicator style={styles.sheetBusy} color={palette.inkMuted} />}
        {onlineResults.map((track, index) => {
          const added = !!playlist?.trackIds.includes(track.id);
          return (
            <MediaRow key={`${track.id}-${index}`} title={track.title} subtitle={track.artist} artwork={resolveArtwork(track, "card")}>
              <IconButton
                icon={added ? "checkmark-circle" : "add-circle-outline"}
                size={26}
                color={added ? palette.primary : palette.ink}
                selected={added}
                label={added ? `Remove ${track.title}` : `Add ${track.title}`}
                onPress={() => (added ? removeTrack(playlistId, track.id) : addTrack(playlistId, track))}
              />
            </MediaRow>
          );
        })}
        {query.trim().length >= 2 && !isSearching && onlineResults.length === 0 && (
          <EmptyState icon="search" title="No Songs Found" text="Check the spelling or try another search." />
        )}
      </ScrollView>
    </LiquidSheet>
  );
});
AddSongsModal.displayName = "AddSongsModal";

const LocalPlaylistView = React.memo(({ playlistId }: { playlistId: string }) => {
  const insets = useSafeAreaInsets();
  const { bottomPadding } = usePlaybackInsets();
  const { gutter } = useScreenLayout();
  const coverSize = useCoverSize();
  const { setQueue, toggleShuffle, isShuffle, isPlaying, pause, play } = useMusicControls();

  const activeContextId = usePlayerStore((s) => s.activeContext?.id);
  const activeContextType = usePlayerStore((s) => s.activeContext?.type);

  const isLikedPlaylist = playlistId === "liked-songs";
  const storePlaylist = usePlaylistStore((s) => s.playlists[playlistId]);

  const isSeedPlaylist = useMemo(() => !isLikedPlaylist && !storePlaylist, [isLikedPlaylist, storePlaylist]);

  const {
    featuredHeroMix,
    dailyMixes,
    madeForYou,
    becauseYouLike,
    rediscover,
    recentlyLoved,
    trendingSeeds,
    songMixes,
    moodAndVibeMixes,
    newReleases,
    hitsAndFormats,
    similarArtistGroups,
  } = useRecommendationsStore(
    useShallow((s: any) => ({
      featuredHeroMix: s.featuredHeroMix,
      dailyMixes: s.dailyMixes || [],
      madeForYou: s.madeForYou || [],
      becauseYouLike: s.becauseYouLike || [],
      rediscover: s.rediscover || [],
      recentlyLoved: s.recentlyLoved || [],
      trendingSeeds: s.trendingSeeds || [],
      songMixes: s.songMixes || [],
      moodAndVibeMixes: s.moodAndVibeMixes || [],
      newReleases: s.newReleases || [],
      hitsAndFormats: s.hitsAndFormats || [],
      similarArtistGroups: s.similarArtistGroups || [],
    }))
  );

  const seed = useMemo(() => {
    if (!isSeedPlaylist) return null;
    const similarSeeds = (similarArtistGroups || []).flatMap((g: any) => g?.items || []);
    const allSeeds = [
      ...(featuredHeroMix ? [featuredHeroMix] : []),
      ...dailyMixes,
      ...madeForYou,
      ...becauseYouLike,
      ...rediscover,
      ...recentlyLoved,
      ...trendingSeeds,
      ...songMixes,
      ...moodAndVibeMixes,
      ...newReleases,
      ...hitsAndFormats,
      ...similarSeeds,
    ];
    return allSeeds.find(s => s.id === playlistId) || null;
  }, [
    isSeedPlaylist,
    playlistId,
    featuredHeroMix,
    dailyMixes,
    madeForYou,
    becauseYouLike,
    rediscover,
    recentlyLoved,
    trendingSeeds,
    songMixes,
    moodAndVibeMixes,
    newReleases,
    hitsAndFormats,
    similarArtistGroups,
  ]);

  const [seedTracks, setSeedTracks] = useState<PlayerTrack[]>([]);
  const [onlinePlaylist, setOnlinePlaylist] = useState<Awaited<ReturnType<typeof collectionMusicService.getPlaylistDetails>>>(null);
  const [isOnlineLoading, setIsOnlineLoading] = useState(isSeedPlaylist);
  const [refreshingCollection, setRefreshingCollection] = useState(false);
  const requestNumber = useRef(0);
  const latestSeed = useRef(seed);
  useEffect(() => { latestSeed.current = seed; }, [seed]);

  const refreshCollection = useCallback(async (force = false) => {
    if (!isSeedPlaylist || !playlistId) return;
    const sequence = ++requestNumber.current;
    const isCurrent = () => sequence === requestNumber.current;
    const selectedSeed = latestSeed.current;
    const seedFallback = selectedSeed ? { tracks: selectedSeed.tracks || [] } : null;
    if (selectedSeed?.built && selectedSeed.tracks?.length) {
      setSeedTracks(filterCollectionTracks(selectedSeed.tracks));
      setIsOnlineLoading(false);
      return;
    }
    if (force) setRefreshingCollection(true);

    try {
      await refreshLiveCollection({
        key: 'live_playlist_' + playlistId,
        seed: seedFallback,
        online: !useNetworkStore.getState().isOffline,
        force,
        isCurrent,
        publish: (data) => {
          if (!isCurrent()) return;
          if (selectedSeed) setSeedTracks(data.tracks || []);
          else setOnlinePlaylist(data);
          setIsOnlineLoading(false);
        },
        load: async () => {
          if (!selectedSeed) return collectionMusicService.getPlaylistDetails(playlistId);
          if (/^(PL|VL|RD)/.test(selectedSeed.id)) return collectionMusicService.getPlaylistDetails(selectedSeed.id);
          const tracks = await hydrateRecommendationSeed({ ...selectedSeed, tracks: undefined });
          return { tracks };
        },
      });
    } finally {
      if (isCurrent()) {
        setIsOnlineLoading(false);
        setRefreshingCollection(false);
      }
    }
  }, [isSeedPlaylist, playlistId]);

  useEffect(() => {
    setSeedTracks([]);
    setOnlinePlaylist(null);
    setRefreshingCollection(false);
    setIsOnlineLoading(isSeedPlaylist);
    void refreshCollection();
    return () => { requestNumber.current++; };
  }, [isSeedPlaylist, refreshCollection, seed?.id]);

  const playlist = useMemo(() => {
    if (isLikedPlaylist) return { id: "liked-songs", name: "Liked Songs", trackIds: [] as string[] };
    if (isSeedPlaylist && seed) {
      const firstArt = seedTracks[0]?.art || (seedTracks[0] as any)?.artwork || (seed.tracks && (seed.tracks[0]?.art || (seed.tracks[0] as any)?.artwork));
      const coverArt = seed.image || firstArt;
      return { 
        id: playlistId, 
        name: seed.title || "Mix", 
        description: (seed as any).reason,
        trackIds: seed.trackIds || seedTracks.map(t => t.id), 
        coverArt, 
        isSeed: true, 
        seedArtists: seed.seedArtists || [],
      };
    }
    if (onlinePlaylist) {
      return {
        id: playlistId,
        name: onlinePlaylist.title || "Playlist",
        byline: onlinePlaylist.artist || onlinePlaylist.year,
        trackIds: (onlinePlaylist.tracks || []).map((t: any) => t.id),
        coverArt: onlinePlaylist.thumbnail || onlinePlaylist.art || (onlinePlaylist.tracks?.[0]?.art),
        isOnline: true,
      };
    }
    return storePlaylist;
  }, [isLikedPlaylist, isSeedPlaylist, storePlaylist, seed, seedTracks, onlinePlaylist, playlistId]);

  const downloadedTracks = useDownloadStore((s) => s.downloadedTracks);
  const likedTracks = useLikesStore((s) => s.likedTrackIds);
  const { removeTrack, reorderTracks } = usePlaylistStore(useShallow(s => ({
    removeTrack: s.removeTrack,
    reorderTracks: s.reorderTracks,
  })));

  const [isAddSongsVisible, setIsAddSongsVisible] = useState(false);
  const [resolvedTracks, setResolvedTracks] = useState<PlayerTrack[]>([]);
  const [isResolving, setIsResolving] = useState(true);

  useEffect(() => {
    if (!playlist) {
      if (!isOnlineLoading) {
        setResolvedTracks([]);
        setIsResolving(false);
      }
      return;
    }
    const task = InteractionManager.runAfterInteractions(() => {
      if (isLikedPlaylist) { setResolvedTracks(getLikedTracks()); setIsResolving(false); return; }
      if (isSeedPlaylist && seed) { setResolvedTracks(seedTracks); setIsResolving(false); return; }
      if (onlinePlaylist && onlinePlaylist.tracks && onlinePlaylist.tracks.length > 0) {
        setResolvedTracks(onlinePlaylist.tracks);
        setIsResolving(false);
        return;
      }
      const resolved = (playlist.trackIds || []).map((id: string) => downloadedTracks[id] || (playlist as any).trackSnapshots?.[id] || null).filter((t: any) => !!t) as any[];
      setResolvedTracks(resolved); setIsResolving(false);
    });
    return () => task.cancel();
  }, [playlist?.id, playlist?.trackIds, seedTracks, onlinePlaylist, isOnlineLoading, seed, isSeedPlaylist, downloadedTracks, isLikedPlaylist, likedTracks]);

  useEffect(() => {
    const isPlaylistActive = activeContextType === "playlist" && activeContextId === playlistId;
    if (isPlaylistActive && resolvedTracks.length > 0) {
      const store = usePlayerStore.getState();
      const storeQueue = store.queue;
      if (storeQueue.length === resolvedTracks.length && storeQueue.every((track: PlayerTrack, index: number) => track.id === resolvedTracks[index]?.id)) {
        let changed = false;
        const newQueue = [...storeQueue];
        resolvedTracks.forEach((rt, i) => { if (rt.url !== storeQueue[i].url) { newQueue[i] = rt; changed = true; if (!store.isTransitioning) PlaybackService.updateMediaItem(i, rt); } });
        if (changed) usePlayerStore.setState({ queue: newQueue });
      }
    }
  }, [activeContextId, activeContextType, playlistId, resolvedTracks]);

  const scrollY = useSharedValue(0);
  const onScroll = useAnimatedScrollHandler((event) => {
    scrollY.value = event.contentOffset.y;
  });

  const handlePlayAll = useCallback(async (shuffle = false) => {
    if (isResolving || resolvedTracks.length === 0) return;
    const store = usePlayerStore.getState();
    store.setActiveContext({ type: "playlist", id: playlistId, name: playlist?.name || "Playlist" });
    if (activeContextId === playlistId) { if (shuffle) await toggleShuffle(); else isPlaying ? await pause() : await play(); return; }
    const context = { sourceId: playlistId, sourceType: "playlist" as const, generatedAt: Date.now() };
    if (shuffle) await store.playShuffled(resolvedTracks, context);
    else await setQueue(resolvedTracks, 0, context);
  }, [isResolving, resolvedTracks, isPlaying, toggleShuffle, pause, play, setQueue, playlistId, playlist?.name, activeContextId]);

  const handlePlayTrack = useCallback(async (track: PlayerTrack) => {
    if (isResolving) return;
    const store = usePlayerStore.getState();
    if (store.currentTrack?.id === track.id) { isPlaying ? await pause() : await play(); return; }
    const queueIndex = store.queue.findIndex((item: PlayerTrack) => item.id === track.id);
    if (activeContextId === playlistId && queueIndex >= 0) {
      await store.jumpToQueueIndex(queueIndex);
      return;
    }

    const playlistIndex = resolvedTracks.findIndex((item) => item.id === track.id);
    if (playlistIndex < 0) return;
    await setQueue(resolvedTracks, playlistIndex, { sourceId: playlistId, sourceType: "playlist", generatedAt: Date.now() });
    store.setActiveContext({ type: "playlist", id: playlistId, name: playlist?.name || "Playlist" });
  }, [isResolving, isPlaying, pause, play, setQueue, resolvedTracks, playlistId, playlist?.name, activeContextId]);

  const handleDeleteTrack = useCallback((track: PlayerTrack) => {
    const trackId = track.id;

    if (isLikedPlaylist) {
      useLikesStore.getState().toggleLike(track);
      setResolvedTracks((prev) => prev.filter((t) => t.id !== trackId));
      return;
    }

    if (isSeedPlaylist) {
      // Remove from local playlist view
      setSeedTracks((prev) => prev.filter((t) => t.id !== trackId));
      setResolvedTracks((prev) => prev.filter((t) => t.id !== trackId));

      // Persist track removal in recommendation store
      const recState = useRecommendationsStore.getState();
      const removeTrackFromSeeds = (list: any[]) =>
        (list || []).map((seedItem) => {
          if (seedItem.id === playlistId) {
            const updatedTracks = (seedItem.tracks || []).filter((t: any) => t.id !== trackId);
            const updatedTrackIds = (seedItem.trackIds || []).filter((id: string) => id !== trackId);
            return {
              ...seedItem,
              tracks: updatedTracks,
              trackIds: updatedTrackIds,
            };
          }
          return seedItem;
        });

      useRecommendationsStore.setState({
        dailyMixes: removeTrackFromSeeds(recState.dailyMixes),
        madeForYou: removeTrackFromSeeds(recState.madeForYou),
        becauseYouLike: removeTrackFromSeeds(recState.becauseYouLike),
        rediscover: removeTrackFromSeeds(recState.rediscover),
        recentlyLoved: removeTrackFromSeeds(recState.recentlyLoved),
        trendingSeeds: removeTrackFromSeeds(recState.trendingSeeds),
        songMixes: removeTrackFromSeeds(recState.songMixes),
        moodAndVibeMixes: removeTrackFromSeeds(recState.moodAndVibeMixes),
        newReleases: removeTrackFromSeeds(recState.newReleases),
        hitsAndFormats: removeTrackFromSeeds(recState.hitsAndFormats),
        similarArtistGroups: recState.similarArtistGroups.map((group) => ({ ...group, items: removeTrackFromSeeds(group.items) })),
        featuredHeroMix: recState.featuredHeroMix ? removeTrackFromSeeds([recState.featuredHeroMix])[0] : null,
      });

      // Synchronize player queue if this playlist is currently active
      const playerStore = usePlayerStore.getState();
      if (playerStore.activeContext?.type === 'playlist' && playerStore.activeContext?.id === playlistId) {
        const queueIdx = playerStore.queue.findIndex((t: PlayerTrack) => t.id === trackId);
        if (queueIdx !== -1) {
          playerStore.removeFromQueue(queueIdx);
        }
      }
      return;
    }

    // Regular user-created playlist
    removeTrack(playlistId, trackId);
    setResolvedTracks((prev) => prev.filter((t: PlayerTrack) => t.id !== trackId));
    const playerStore = usePlayerStore.getState();
    if (playerStore.activeContext?.type === 'playlist' && playerStore.activeContext?.id === playlistId) {
      const queueIdx = playerStore.queue.findIndex((t: PlayerTrack) => t.id === trackId);
      if (queueIdx !== -1) {
        playerStore.removeFromQueue(queueIdx);
      }
    }
  }, [isLikedPlaylist, isSeedPlaylist, playlistId, removeTrack]);

  const isActiveHere = activeContextType === "playlist" && activeContextId === playlistId;
  const isOwn = !!storePlaylist && !isLikedPlaylist;
  const isOnline = !!(playlist as any)?.isOnline;
  const loading = (isOnlineLoading || isResolving) && resolvedTracks.length === 0;

  const renderButtons = useCallback((track: PlayerTrack) => {
    if (isLikedPlaylist) {
      return (
        <IconButton
          icon="heart"
          color={palette.primary}
          haptic={Haptics.ImpactFeedbackStyle.Medium}
          label={`Unlike ${track.title}`}
          onPress={() => handleDeleteTrack(track)}
        />
      );
    }
    if (isOnline) return undefined;
    return (
      <>
        <LikeButton track={track} />
        <IconButton
          icon="remove-circle-outline"
          color={palette.inkMuted}
          haptic={Haptics.ImpactFeedbackStyle.Medium}
          label={`Remove ${track.title} from this playlist`}
          onPress={() => handleDeleteTrack(track)}
        />
      </>
    );
  }, [handleDeleteTrack, isLikedPlaylist, isOnline]);

  const renderSong = useCallback(({ item, index }: { item: PlayerTrack; index: number }) => (
    <SongRow track={item} index={index} onPlay={handlePlayTrack}>{renderButtons(item)}</SongRow>
  ), [handlePlayTrack, renderButtons]);

  const renderDraggable = useCallback(({ item, drag, isActive, getIndex }: RenderItemParams<PlayerTrack>) => (
    <ScaleDecorator activeScale={1.03}>
      <View style={isActive && styles.dragging}>
        <SongRow
          track={item}
          index={getIndex?.() ?? 0}
          onPlay={handlePlayTrack}
          accessibilityHint="Hold and drag to move it"
          onLongPress={() => {
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
            drag();
          }}
        >
          {renderButtons(item)}
        </SongRow>
      </View>
    </ScaleDecorator>
  ), [handlePlayTrack, renderButtons]);

  const seedArtists: string[] = (playlist as any)?.seedArtists ?? [];
  const shared = {
    data: resolvedTracks,
    keyExtractor: (track: PlayerTrack, index: number) => `${track.id}-${index}`,
    onScroll,
    ...ScrollPhysics.STANDARD,
    showsVerticalScrollIndicator: false,
    contentContainerStyle: { paddingHorizontal: gutter, paddingTop: insets.top + PAGE_BAR_HEIGHT + 10, paddingBottom: bottomPadding },
    ListHeaderComponent: loading ? <CollectionSkeleton /> : playlist ? (
      <CollectionHeader
        cover={
          <PlaylistArtwork
            playlist={playlist as any}
            tracks={resolvedTracks}
            isLikedCollection={isLikedPlaylist}
            size={coverSize}
            borderRadius={18}
            cachePolicy="memory-disk"
          />
        }
        title={playlist.name}
        byline={(playlist as any).byline || (seedArtists.length ? `Based on ${seedArtists.slice(0, 3).join(", ")}` : undefined)}
        detail={[`${resolvedTracks.length} ${resolvedTracks.length === 1 ? "song" : "songs"}`, listLength(resolvedTracks)].filter(Boolean).join(" · ")}
        about={(playlist as any).description || undefined}
        tracks={resolvedTracks}
        playing={isPlaying && isActiveHere}
        shuffling={isShuffle && isActiveHere}
        onPlay={() => void handlePlayAll(false)}
        onShuffle={() => void handlePlayAll(true)}
        scrollY={scrollY}
      >
        {isOwn && (
          <View style={styles.add}>
            <SheetButton label="Add Songs" onPress={() => setIsAddSongsVisible(true)} />
          </View>
        )}
      </CollectionHeader>
    ) : null,
    ListEmptyComponent: loading ? null : isLikedPlaylist ? (
      <EmptyState icon="heart-outline" title="No Liked Songs Yet" text="Tap the heart on a song to keep it here." />
    ) : isOwn ? null : (
      <EmptyState
        icon="cloud-offline-outline"
        title="Playlist Not Available"
        text="Check your connection and try again."
        action={{ label: "Try Again", busy: refreshingCollection, onPress: () => void refreshCollection(true) }}
      />
    ),
  };

  return (
    <View style={styles.root}>
      <StatusBar barStyle="light-content" translucent backgroundColor="transparent" />
      <PageBackground />
      {isOwn ? (
        <AnimatedDraggableFlatList
          {...shared}
          onScroll={onScroll as any}
          renderItem={renderDraggable}
          onDragEnd={({ from, to }) => {
            if (from === to) return;
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
            reorderTracks(playlistId, from, to);
            if (activeContextId === playlistId) usePlayerStore.getState().reorderQueue(from, to);
          }}
        />
      ) : (
        <AnimatedFlashList
          {...shared}
          renderItem={renderSong}
          refreshing={refreshingCollection}
          onRefresh={isSeedPlaylist && !loading && !seed?.built ? () => refreshCollection(true) : undefined}
          progressViewOffset={insets.top + PAGE_BAR_HEIGHT}
        />
      )}
      <PageBar title={playlist?.name ?? ""} scrollY={scrollY} titleAt={coverSize + 20} />
      {isOwn && <AddSongsModal isVisible={isAddSongsVisible} onClose={() => setIsAddSongsVisible(false)} playlistId={playlistId} />}
    </View>
  );
});
LocalPlaylistView.displayName = "LocalPlaylistView";

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: palette.background },
  add: { alignSelf: "stretch", marginTop: 12 },
  dragging: { borderRadius: 16, backgroundColor: "#26242E" },
  sheetSearch: { marginHorizontal: PAD, marginBottom: 10 },
  sheetBusy: { marginTop: 40 },
});
