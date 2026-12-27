import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, ScrollView, StatusBar, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import Animated, { useAnimatedScrollHandler, useSharedValue } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Alert, GlassCard, SheetButton } from '@/src/components/ui/glass';
import { IconButton } from '@/src/components/ui/icon-button';
import { MediaRow } from '@/src/components/ui/media-row';
import { PAGE_BAR_HEIGHT, PageBar } from '@/src/components/ui/page-bar';
import { PageBackground } from '@/src/components/ui/page-background';
import { PressScale } from '@/src/components/ui/press-scale';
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
import { usePlayerStore } from '@/src/features/player/store/player.store';
import { usePlaybackInsets } from '@/src/hooks/use-playback-insets';
import { useScreenLayout } from '@/src/hooks/use-screen-layout';
import * as Haptics from '@/src/utils/haptics';
import { formatDuration } from '@/src/utils/time';

const PAD = 20;

const statusText = (status?: string, account?: string) => {
  if (status === 'connected') return account ? `Connected as ${account}` : 'Connected';
  if (status === 'syncing') return 'Updating';
  if (status === 'auth_expired') return 'Sign in again to keep it up to date';
  return 'Not connected';
};

const ServiceHeader = ({ icon, name, status, busy, action, onPress }: {
  icon: React.ReactNode;
  name: string;
  status: string;
  busy?: boolean;
  action?: string;
  onPress?: () => void;
}) => (
  <View style={styles.service}>
    <View style={styles.serviceIcon}>{icon}</View>
    <View style={styles.fill} accessible>
      <Text style={styles.serviceName}>{name}</Text>
      <Text style={styles.detail} numberOfLines={2} accessibilityLiveRegion="polite">{status}</Text>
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
    isAnySyncing,
    getExpiredService,
    syncService,
    refreshLikedCollection,
  } = useConnectedLibrariesStore();

  const [hubVisible, setHubVisible] = useState(false);
  const [manageProvider, setManageProvider] = useState<ConnectedProviderId | null>(null);
  const [isRefreshingLikes, setIsRefreshingLikes] = useState(false);

  const activeCount = getActiveServicesCount();
  const syncing = isAnySyncing();
  const expiredService = getExpiredService();

  const handleOpenHub = useCallback(() => {
    setHubVisible(true);
  }, []);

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
  const youtubeOpen = youtube?.status === 'connected' || youtube?.status === 'syncing';
  const likes = youtube?.likedCollection;
  const likesNote = [
    likes && `${likes.trackCount} songs`,
    likes?.unavailableCount && `${likes.unavailableCount} not available`,
    likes?.otherVideoCount && `${likes.otherVideoCount} other videos not shown`,
  ].filter(Boolean).join(' · ');

  const header = (id: ConnectedProviderId, name: string, icon: React.ReactNode) => {
    const service = services[id];
    const known = service?.status === 'connected' || service?.status === 'syncing';
    return (
      <ServiceHeader
        icon={icon}
        name={name}
        busy={service?.status === 'syncing'}
        status={statusText(service?.status, service?.accountName)}
        action={known ? 'Manage' : service?.status === 'auth_expired' ? 'Sign In' : 'Connect'}
        onPress={() => (known || service?.status === 'auth_expired' ? handleOpenManage(id) : handleOpenHub())}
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
                  <Text style={styles.detail}>{likesNote || 'Refresh to load your likes'}</Text>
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
              {youtube.error && likes && (
                <Text style={[styles.detail, styles.note]}>Showing your saved list. {youtube.error}</Text>
              )}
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
                <Text style={[styles.detail, styles.note]}>No liked songs have come through yet.</Text>
              )}

              <Text style={[styles.section, styles.sectionGap]} accessibilityRole="header">Your Playlists</Text>
              {youtube.playlists.length > 0
                ? shelf(youtube.playlists)
                : <Text style={[styles.detail, styles.note]}>This account has no playlists.</Text>}
            </>
          )}
        </GlassCard>

        <GlassCard style={styles.card}>
          {header('spotify', 'Spotify', <SpotifyIcon size={26} />)}
          {spotify?.status === 'connected' && spotify.playlists.length > 0 && (
            <>
              <Text style={[styles.section, styles.sectionGap]} accessibilityRole="header">Your Playlists</Text>
              {shelf(spotify.playlists)}
            </>
          )}
        </GlassCard>

        <GlassCard style={styles.card}>
          <ServiceHeader icon={<AppleMusicIcon size={26} />} name="Apple Music" status="Not available yet" />
        </GlassCard>

        {syncing && <Text style={[styles.detail, styles.syncing]} accessibilityLiveRegion="polite">Updating your playlists</Text>}
        {expiredService && (
          <View style={styles.expired}>
            <SheetButton
              kind="primary"
              label={`Sign In to ${expiredService.displayName} Again`}
              onPress={() => handleOpenManage(expiredService.providerId)}
            />
          </View>
        )}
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
  syncing: { textAlign: 'center', marginTop: 18 },
  expired: { marginTop: 18 },
});
