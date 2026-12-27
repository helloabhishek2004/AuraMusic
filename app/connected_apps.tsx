import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, ScrollView, StatusBar, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import Animated, { useAnimatedScrollHandler, useSharedValue } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Alert, GlassCard } from '@/src/components/ui/glass';
import { IconButton } from '@/src/components/ui/icon-button';
import { MediaRow } from '@/src/components/ui/media-row';
import { PAGE_BAR_HEIGHT, PageBar } from '@/src/components/ui/page-bar';
import { PageBackground } from '@/src/components/ui/page-background';
import { PressScale } from '@/src/components/ui/press-scale';
import { Skeleton } from '@/src/components/ui/skeleton';
import { useMusic } from '@/src/context/MusicContext';
import { palette } from '@/src/design/tokens';
import {
  AppleMusicIcon,
  ConnectedPlaylist,
  ConnectedPlaylistCard,
  ConnectedProviderId,
  ManageServiceModal,
  providerRegistry,
  ServiceHubModal,
  SpotifyIcon,
  trackResolverService,
  useConnectedLibrariesStore,
  YouTubeMusicIcon,
} from '@/src/features/connected-libraries';
import { describeConnection, type ConnectionAction } from '@/src/features/connected-libraries/utils/connection-state';
import { useNetworkStore } from '@/src/features/network/store/network.store';
import { usePlayerStore } from '@/src/features/player/store/player.store';
import { usePlaybackInsets } from '@/src/hooks/use-playback-insets';
import { useScreenLayout } from '@/src/hooks/use-screen-layout';
import * as Haptics from '@/src/utils/haptics';
import { formatDuration } from '@/src/utils/time';

const PAD = 20;

const ACTION_LABEL: Record<ConnectionAction, string> = {
  connect: 'Connect',
  'sign-in': 'Sign In',
  'retry-connect': 'Try Again',
  'retry-sync': 'Try Again',
  manage: 'Manage',
};

const ServiceHeader = ({ icon, name, status, tone = 'quiet', busy, action, onPress, onOptions }: {
  icon: React.ReactNode;
  name: string;
  status: string;
  tone?: 'quiet' | 'good' | 'problem';
  busy?: boolean;
  action?: string;
  onPress?: () => void;
  onOptions?: () => void;
}) => (
  <View style={styles.service}>
    <View style={styles.serviceIcon}>{icon}</View>
    <View style={styles.fill} accessible>
      <Text style={styles.serviceName}>{name}</Text>
      <View style={styles.statusRow}>
        {tone !== 'quiet' && <View style={[styles.dot, { backgroundColor: tone === 'good' ? palette.success : palette.coral }]} />}
        <Text style={[styles.detail, styles.fill]} numberOfLines={3} accessibilityLiveRegion="polite">{status}</Text>
      </View>
    </View>
    {busy && <ActivityIndicator size="small" color={palette.inkMuted} />}
    {action && onPress && (
      <PressScale
        onPress={onPress}
        haptic={Haptics.ImpactFeedbackStyle.Light}
        style={[styles.pill, action !== 'Manage' && styles.pillMain]}
        hitSlop={4}
        accessibilityRole="button"
        accessibilityLabel={`${action} ${name}`}
      >
        <Text style={[styles.pillText, action !== 'Manage' && styles.pillMainText]}>{action}</Text>
      </PressScale>
    )}
    {onOptions && <IconButton icon="ellipsis-horizontal" label={`${name} options`} onPress={onOptions} />}
  </View>
);

export default function ConnectedAppsScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { bottomPadding } = usePlaybackInsets();
  const { gutter } = useScreenLayout();
  const scrollY = useSharedValue(0);
  const onScroll = useAnimatedScrollHandler((event) => {
    scrollY.value = event.contentOffset.y;
  });
  const music = useMusic();

  const {
    services,
    getActiveServicesCount,
    syncService,
    reconnectService,
    refreshLikedCollection,
  } = useConnectedLibrariesStore();

  const [hubVisible, setHubVisible] = useState(false);
  const [manageProvider, setManageProvider] = useState<ConnectedProviderId | null>(null);
  const [isRefreshingLikes, setIsRefreshingLikes] = useState(false);

  const activeCount = getActiveServicesCount();
  const offline = useNetworkStore((state) => state.isOffline);

  const handleOpenHub = useCallback(() => {
    setHubVisible(true);
  }, []);

  const handleSignIn = useCallback(async (id: ConnectedProviderId, name: string) => {
    const result = await reconnectService(id);
    if (!result.success && !result.cancelled) {
      Alert.alert(`Couldn't Sign In to ${name}`, result.error || 'Please try again.', [{ text: 'OK' }]);
    }
  }, [reconnectService]);

  const handleOpenManage = useCallback((id: ConnectedProviderId) => {
    setManageProvider(id);
  }, []);

  const isNavigatingRef = useRef(false);

  // Automatically reconcile and enrich playlist track counts if any connected playlist has 0 tracks
  useEffect(() => {
    if (services.spotify?.status === 'connected' && services.spotify.playlists.length > 0) {
      const hasZeroTrackPlaylists = services.spotify.playlists.some(
        (p) => !p.trackCount || p.trackCount === 0
      );
      if (hasZeroTrackPlaylists) {
        syncService('spotify').catch(() => {});
      }
    }
  }, [services.spotify?.status, services.spotify?.playlists, syncService]);

  const handlePlaylistPress = useCallback(
    (playlist: ConnectedPlaylist) => {
      if (isNavigatingRef.current) return;
      isNavigatingRef.current = true;
      router.push({
        pathname: '/playlist/[id]',
        params: { id: playlist.externalId, provider: playlist.providerId },
      });
      setTimeout(() => {
        isNavigatingRef.current = false;
      }, 800);
    },
    [router]
  );

  const handlePlaylistPlay = useCallback(
    async (playlist: ConnectedPlaylist) => {
      const store = usePlayerStore.getState();
      const isThisActive =
        store.activeContext?.type === 'playlist' &&
        store.activeContext?.id === playlist.externalId;

      if (isThisActive) {
        store.isPlaying ? await music.pause() : await music.play();
        return;
      }

      // Check if we have cached resolved tracks first (0ms instantaneous play!)
      const cache = useConnectedLibrariesStore.getState().getCachedPlaylist(playlist.providerId, playlist.externalId);
      if (cache?.resolvedTracks && cache.resolvedTracks.length > 0) {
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

      try {
        let tracks = playlist.tracks;
        if (!tracks || tracks.length === 0) {
          const provider = providerRegistry.get(playlist.providerId);
          if (provider) {
            tracks = await provider.fetchPlaylistTracks(playlist.externalId);
          }
        }

        if (tracks && tracks.length > 0) {
          const resolved = await trackResolverService.resolvePlaylistTracks(tracks);
          if (resolved.length > 0) {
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

        Alert.alert(
          playlist.title,
          "None of these songs could be found to play.",
          [{ text: 'OK' }]
        );
      } catch (err: any) {
        Alert.alert(playlist.title, err?.message || 'This playlist could not be played.', [{ text: 'OK' }]);
      }
    },
    [music]
  );

  const handleRefreshYouTubeLikes = useCallback(async () => {
    setIsRefreshingLikes(true);
    try {
      await refreshLikedCollection('ytmusic');
    } finally {
      setIsRefreshingLikes(false);
    }
  }, [refreshLikedCollection]);

  const handlePlayLikedTrack = useCallback(
    async (likedCollection: ConnectedPlaylist, startIndex: number) => {
      const storeState = useConnectedLibrariesStore.getState();
      const cache = storeState.getCachedPlaylist('ytmusic', likedCollection.externalId);

      let queueTracks = cache?.resolvedTracks || [];
      if (queueTracks.length === 0 && likedCollection.tracks && likedCollection.tracks.length > 0) {
        queueTracks = await trackResolverService.resolvePlaylistTracks(likedCollection.tracks);
      }

      if (queueTracks.length === 0) {
        Alert.alert(likedCollection.title, 'There is nothing here to play yet.', [{ text: 'OK' }]);
        return;
      }

      const safeIndex = Math.max(0, Math.min(startIndex, queueTracks.length - 1));
      usePlayerStore.getState().setActiveContext({
        type: 'playlist',
        id: likedCollection.externalId,
        name: likedCollection.title,
      });
      await music.setQueue(queueTracks, safeIndex, {
        sourceId: likedCollection.externalId,
        sourceType: 'playlist',
        generatedAt: Date.now(),
      });
    },
    [music]
  );

  const youtube = services.ytmusic;
  const spotify = services.spotify;
  const youtubeView = describeConnection(youtube, { offline });
  const youtubeOpen = youtubeView.linked;
  const firstSync = youtubeView.busy && !youtube?.lastSyncedAt;
  const emptyNote = (nothing: string) =>
    firstSync ? 'Loading' : youtube?.error || !youtube?.lastSyncedAt ? 'Not loaded yet.' : nothing;
  const likes = youtube?.likedCollection;
  const likesNote = [
    likes && `${likes.trackCount} songs`,
    likes?.unavailableCount && `${likes.unavailableCount} not available`,
    likes?.otherVideoCount && `${likes.otherVideoCount} other videos not shown`,
  ].filter(Boolean).join(' · ');

  const header = (id: ConnectedProviderId, name: string, icon: React.ReactNode) => {
    const service = services[id];
    const view = describeConnection(service, { offline });
    const run = () => {
      switch (view.action) {
        case 'manage': return handleOpenManage(id);
        case 'sign-in': return void handleSignIn(id, name);
        case 'retry-sync': return void syncService(id);
        default: return handleOpenHub();
      }
    };
    return (
      <ServiceHeader
        icon={icon}
        name={name}
        busy={view.busy}
        status={view.text}
        tone={view.tone}
        action={view.action ? ACTION_LABEL[view.action] : undefined}
        onPress={run}
        onOptions={view.action === 'retry-sync' || view.action === 'sign-in' ? () => handleOpenManage(id) : undefined}
      />
    );
  };

  const shelf = (playlists: ConnectedPlaylist[]) => (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.shelf} contentContainerStyle={styles.shelfContent}>
      {playlists.map((playlist) => (
        <ConnectedPlaylistCard key={playlist.externalId} playlist={playlist} onPress={handlePlaylistPress} onPlay={handlePlaylistPlay} />
      ))}
    </ScrollView>
  );

  return (
    <View style={styles.root}>
      <StatusBar barStyle="light-content" translucent backgroundColor="transparent" />
      <PageBackground />

      <Animated.ScrollView
        onScroll={onScroll}
        scrollEventThrottle={16}
        contentContainerStyle={{ paddingHorizontal: gutter, paddingTop: insets.top + PAGE_BAR_HEIGHT + 6, paddingBottom: bottomPadding }}
        showsVerticalScrollIndicator={false}
      >
        <Text style={styles.title} accessibilityRole="header">Connected Apps</Text>
        <Text style={styles.intro}>
          {activeCount === 0 ? 'Bring in your playlists from other music apps.' : 'Your playlists from other music apps.'}
        </Text>

        <GlassCard style={styles.card}>
          {header('ytmusic', 'YouTube Music', <YouTubeMusicIcon size={26} />)}
          {youtubeOpen && (
            <>
              <View style={styles.sectionRow}>
                <View style={styles.fill}>
                  <Text style={styles.section} accessibilityRole="header">{likes?.title || 'Liked Music'}</Text>
                  <Text style={styles.detail}>{likesNote || emptyNote('No liked songs')}</Text>
                </View>
                <IconButton icon="refresh" label="Refresh your YouTube likes" busy={isRefreshingLikes} onPress={handleRefreshYouTubeLikes} />
                {likes && (
                  <PressScale
                    onPress={() => handlePlaylistPress(likes)}
                    haptic={Haptics.ImpactFeedbackStyle.Light}
                    style={styles.pill}
                    hitSlop={4}
                    accessibilityRole="button"
                    accessibilityLabel="See all liked music"
                  >
                    <Text style={styles.pillText}>See All</Text>
                  </PressScale>
                )}
              </View>
              {likes?.tracks?.length ? (
                likes.tracks.slice(0, 6).map((song, index) => (
                  <MediaRow
                    key={`${song.externalId}_${index}`}
                    title={song.title}
                    subtitle={song.categoryId && song.categoryId !== '10' ? `${song.artist} · Video` : song.artist}
                    artwork={song.artworkUrl || ''}
                    detail={song.durationMs ? formatDuration(song.durationMs / 1000) : undefined}
                    accessibilityLabel={`Play ${song.title} by ${song.artist}`}
                    onPress={() => handlePlayLikedTrack(likes, index)}
                  />
                ))
              ) : (
                firstSync
                  ? [0, 1, 2].map((row) => <Skeleton key={row} width="100%" height={50} radius={12} style={styles.placeholder} />)
                  : <Text style={[styles.detail, styles.note]}>{emptyNote('Songs you like on YouTube Music will show up here.')}</Text>
              )}

              <Text style={[styles.section, styles.sectionGap]} accessibilityRole="header">Your Playlists</Text>
              {youtube.playlists.length > 0
                ? shelf(youtube.playlists)
                : <Text style={[styles.detail, styles.note]}>{emptyNote('This account has no playlists.')}</Text>}
            </>
          )}
        </GlassCard>

        <GlassCard style={styles.card}>
          {header('spotify', 'Spotify', <SpotifyIcon size={26} />)}
          {!!spotify?.playlists.length && describeConnection(spotify).linked && (
            <>
              <Text style={[styles.section, styles.sectionGap]} accessibilityRole="header">Your Playlists</Text>
              {shelf(spotify.playlists)}
            </>
          )}
        </GlassCard>

        <GlassCard style={styles.card}>
          <ServiceHeader icon={<AppleMusicIcon size={26} />} name="Apple Music" status="Not available yet" />
        </GlassCard>

      </Animated.ScrollView>

      <PageBar title="Connected Apps" scrollY={scrollY} titleAt={36} />

      <ServiceHubModal visible={hubVisible} onClose={() => setHubVisible(false)} onOpenManage={handleOpenManage} />
      <ManageServiceModal providerId={manageProvider} visible={manageProvider !== null} onClose={() => setManageProvider(null)} />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: palette.background },
  fill: { flex: 1, minWidth: 0 },
  title: { fontFamily: 'Manrope_700Bold', fontSize: 34, letterSpacing: -0.8, color: palette.ink },
  intro: { fontFamily: 'Inter_400Regular', fontSize: 15, lineHeight: 21, color: palette.inkMuted, marginTop: 4, marginBottom: 4 },
  card: { padding: 16, marginTop: 16 },
  service: { flexDirection: 'row', alignItems: 'center', gap: 13 },
  serviceIcon: { width: 46, height: 46, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.09)' },
  serviceName: { fontFamily: 'Inter_600SemiBold', fontSize: 17, letterSpacing: -0.2, color: palette.ink },
  detail: { fontFamily: 'Inter_400Regular', fontSize: 13.5, lineHeight: 19, color: palette.inkMuted, marginTop: 1 },
  note: { marginVertical: 8 },
  pill: { minHeight: 38, justifyContent: 'center', paddingHorizontal: 16, borderRadius: 19, backgroundColor: 'rgba(255,255,255,0.12)' },
  pillMain: { backgroundColor: palette.ink },
  pillText: { fontFamily: 'Inter_600SemiBold', fontSize: 14, color: palette.ink },
  pillMainText: { color: '#17131F' },
  sectionRow: { flexDirection: 'row', alignItems: 'center', gap: 2, marginTop: 24, marginBottom: 6 },
  section: { fontFamily: 'Manrope_700Bold', fontSize: 19, letterSpacing: -0.4, color: palette.ink },
  sectionGap: { marginTop: 22, marginBottom: 12 },
  shelf: { marginHorizontal: -16 },
  shelfContent: { paddingLeft: 16, paddingRight: 2 },
  statusRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 7 },
  dot: { width: 7, height: 7, borderRadius: 4, marginTop: 7 },
  placeholder: { marginVertical: 6 },
});
