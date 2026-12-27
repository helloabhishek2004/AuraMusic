import React, { memo, useCallback, useEffect, useMemo, useState } from 'react';
import { StatusBar, StyleSheet, View } from 'react-native';
import { FlashList } from '@shopify/flash-list';
import Animated, { useAnimatedScrollHandler, useSharedValue } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AuraArtwork } from '@/src/components/ui/aura-artwork';
import { CollectionHeader, CollectionSkeleton, useCoverSize } from '@/src/components/ui/collection-header';
import { EmptyState } from '@/src/components/ui/empty-state';
import { PAGE_BAR_HEIGHT, PageBar } from '@/src/components/ui/page-bar';
import { PageBackground } from '@/src/components/ui/page-background';
import { SongRow } from '@/src/components/ui/song-row';
import { useMusicControls } from '@/src/context/MusicContext';
import { ScrollPhysics } from '@/src/design/scroll-physics';
import { palette } from '@/src/design/tokens';
import {
  ConnectedPlaylist,
  ExternalTrack,
  hydrateConnectedPlaylist,
  isPlaylistCacheStale,
  PROVIDER_METAS,
  useConnectedLibrariesStore,
} from '@/src/features/connected-libraries';
import { usePlayerStore } from '@/src/features/player/store/player.store';
import { PlayerTrack } from '@/src/features/player/types/player';
import { usePlaybackInsets } from '@/src/hooks/use-playback-insets';
import { useScreenLayout } from '@/src/hooks/use-screen-layout';

const PAD = 20;
const AnimatedFlashList = Animated.createAnimatedComponent(FlashList) as any;

export const ConnectedPlaylistView = memo(function ConnectedPlaylistView({ playlist }: { playlist: ConnectedPlaylist }) {
  const insets = useSafeAreaInsets();
  const { bottomPadding } = usePlaybackInsets();
  const { gutter } = useScreenLayout();
  const coverSize = useCoverSize();
  const { setQueue, toggleShuffle, isShuffle, isPlaying, pause, play } = useMusicControls();

  const isCurrentPlaylistActive = usePlayerStore(
    (s) => s.activeContext?.type === 'playlist' && s.activeContext?.id === playlist.externalId
  );
  const meta = PROVIDER_METAS[playlist.providerId] || PROVIDER_METAS.ytmusic;

  // Cached state from store (instant synchronous load)
  const getCachedPlaylist = useConnectedLibrariesStore((s) => s.getCachedPlaylist);
  const cachedData = useMemo(
    () => getCachedPlaylist(playlist.providerId, playlist.externalId),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [playlist.providerId, playlist.externalId]
  );

  const [rawExternalTracks, setRawExternalTracks] = useState<ExternalTrack[]>(
    () => cachedData?.externalTracks || playlist.tracks || []
  );
  const [resolvedTracks, setResolvedTracks] = useState<PlayerTrack[]>(
    () => cachedData?.resolvedTracks || []
  );
  const [isLoading, setIsLoading] = useState(
    () => !cachedData && !playlist.tracks?.length
  );
  const [isSyncing, setIsSyncing] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const scrollY = useSharedValue(0);
  const onScroll = useAnimatedScrollHandler((event) => {
    scrollY.value = event.contentOffset.y;
  });

  // Perform hydration following SWR strategy
  const executeHydration = useCallback(
    async (forceRefresh = false) => {
      const currentCache = getCachedPlaylist(playlist.providerId, playlist.externalId);
      const isStale = isPlaylistCacheStale(currentCache, playlist.kind === 'likes');

      // If we already have fresh cached data and forceRefresh is false, no network needed
      if (!forceRefresh && currentCache && !isStale) {
        setRawExternalTracks(currentCache.externalTracks);
        setResolvedTracks(currentCache.resolvedTracks);
        setIsLoading(false);
        return;
      }

      // If we have cached data (even stale), display it immediately without blocking
      if (currentCache) {
        setRawExternalTracks(currentCache.externalTracks);
        setResolvedTracks(currentCache.resolvedTracks);
        setIsLoading(false);
        setIsSyncing(true);
      } else {
        setIsLoading(true);
      }

      setError(null);

      try {
        const result = await hydrateConnectedPlaylist(playlist, { forceRefresh });
        if (result.cachedPlaylist) {
          setRawExternalTracks(result.cachedPlaylist.externalTracks);
          setResolvedTracks(result.cachedPlaylist.resolvedTracks);
        }
        if (!result.success && !currentCache) {
          setError(result.error || 'Check your connection and try again.');
        }
      } catch (err: any) {
        if (!currentCache) {
          setError(err?.message || 'Check your connection and try again.');
        }
      } finally {
        setIsLoading(false);
        setIsSyncing(false);
        setIsRefreshing(false);
      }
    },
    [playlist, getCachedPlaylist]
  );

  // Mount effect: load tracks using SWR
  useEffect(() => {
    executeHydration(false);
  }, [executeHydration]);

  // Pull-to-refresh handler
  const handleRefresh = useCallback(() => {
    setIsRefreshing(true);
    executeHydration(true);
  }, [executeHydration]);

  const handlePlayAll = useCallback(
    async (shuffle = false) => {
      if (resolvedTracks.length === 0) return;

      const store = usePlayerStore.getState();
      store.setActiveContext({
        type: 'playlist',
        id: playlist.externalId,
        name: playlist.title,
      });

      if (isCurrentPlaylistActive) {
        if (shuffle) {
          await toggleShuffle();
        } else {
          isPlaying ? await pause() : await play();
        }
        return;
      }

      const context = { sourceId: playlist.externalId, sourceType: 'playlist' as const, generatedAt: Date.now() };
      if (shuffle) await store.playShuffled(resolvedTracks, context);
      else await setQueue(resolvedTracks, 0, context);
    },
    [
      resolvedTracks,
      isCurrentPlaylistActive,
      isPlaying,
      toggleShuffle,
      pause,
      play,
      setQueue,
      playlist.externalId,
      playlist.title,
    ]
  );

  const handlePlayTrack = useCallback(
    async (track: PlayerTrack, index: number) => {
      const store = usePlayerStore.getState();
      if (store.currentTrack?.id === track.id) {
        isPlaying ? await pause() : await play();
        return;
      }

      if (isCurrentPlaylistActive && store.queue.length === resolvedTracks.length) {
        await store.jumpToQueueIndex(index);
      } else {
        await setQueue(resolvedTracks, index, {
          sourceId: playlist.externalId,
          sourceType: 'playlist',
          generatedAt: Date.now(),
        });
        store.setActiveContext({
          type: 'playlist',
          id: playlist.externalId,
          name: playlist.title,
        });
      }
    },
    [
      resolvedTracks,
      isCurrentPlaylistActive,
      isPlaying,
      pause,
      play,
      setQueue,
      playlist.externalId,
      playlist.title,
    ]
  );

  const renderSong = useCallback(
    ({ item, index }: { item: PlayerTrack; index: number }) => <SongRow track={item} index={index} onPlay={handlePlayTrack} />,
    [handlePlayTrack]
  );

  const total = rawExternalTracks.length || playlist.trackCount;
  const missing = resolvedTracks.length > 0 ? total - resolvedTracks.length : 0;
  const waiting = isLoading && resolvedTracks.length === 0;

  return (
    <View style={styles.root}>
      <StatusBar barStyle="light-content" translucent backgroundColor="transparent" />
      <PageBackground />
      <AnimatedFlashList
        data={resolvedTracks}
        renderItem={renderSong}
        keyExtractor={(item: PlayerTrack, index: number) => `${item.id}-${index}`}
        onScroll={onScroll}
        refreshing={isRefreshing}
        onRefresh={waiting ? undefined : handleRefresh}
        progressViewOffset={insets.top + PAGE_BAR_HEIGHT}
        {...ScrollPhysics.STANDARD}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingHorizontal: gutter, paddingTop: insets.top + PAGE_BAR_HEIGHT + 10, paddingBottom: bottomPadding }}
        ListHeaderComponent={waiting ? <CollectionSkeleton /> : (
          <CollectionHeader
            cover={
              <AuraArtwork
                source={playlist.coverUrl || ''}
                entityName={playlist.title}
                entityType="playlist"
                style={{ width: coverSize, height: coverSize }}
                contentFit="cover"
                transition={240}
                cachePolicy="memory-disk"
                borderRadius={18}
              />
            }
            title={playlist.title}
            byline={meta.name}
            detail={[
              `${total} ${total === 1 ? 'song' : 'songs'}`,
              missing > 0 && `${missing} could not be matched`,
              playlist.unavailableCount && `${playlist.unavailableCount} not available`,
              isSyncing && 'Updating',
            ].filter(Boolean).join(' · ')}
            tracks={resolvedTracks}
            playing={isCurrentPlaylistActive && isPlaying}
            shuffling={isCurrentPlaylistActive && isShuffle}
            onPlay={() => void handlePlayAll(false)}
            onShuffle={() => void handlePlayAll(true)}
            scrollY={scrollY}
          />
        )}
        ListEmptyComponent={waiting ? null : error ? (
          <EmptyState
            icon="cloud-offline-outline"
            title="Couldn't Load Songs"
            text={error}
            action={{ label: 'Try Again', busy: isLoading, onPress: () => void executeHydration(true) }}
          />
        ) : (
          <EmptyState
            icon="musical-notes-outline"
            title={rawExternalTracks.length ? 'Nothing to Play' : 'No Songs Yet'}
            text={rawExternalTracks.length
              ? 'None of these songs could be found to play.'
              : `Songs you add to this playlist in ${meta.name} show up here.`}
          />
        )}
      />
      <PageBar title={playlist.title} scrollY={scrollY} titleAt={coverSize + 20} />
    </View>
  );
});

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: palette.background },
});
