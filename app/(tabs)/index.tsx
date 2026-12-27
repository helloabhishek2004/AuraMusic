import React, { useRef, useState, useMemo, useCallback, useEffect } from 'react';
import { RefreshControl, StatusBar, StyleSheet, Text, View } from 'react-native';
import { FlashList } from '@shopify/flash-list';
import * as Haptics from '@/src/utils/haptics';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFocusEffect } from 'expo-router';
import AnimatedReanimated, { FadeIn } from 'react-native-reanimated';
import { palette as P } from '@/src/design/tokens';
import { useMusicActions } from '@/src/context/MusicContext';
import { usePlayerStore } from '@/src/features/player/store/player.store';
import { useAnalyticsStore } from '@/src/features/analytics/store/analytics.store';
import { useRecommendationsStore } from '@/src/features/recommendations/store/recommendations.store';
import { composeHomeFeed, HomeSection, listeningSignal } from '@/src/features/recommendations/services/home-feed';
import { useLikesStore } from '@/src/features/likes/store/likes.store';
import { useConnectedLibrariesStore } from '@/src/features/connected-libraries/store/connected-libraries.store';
import { useTasteProfileStore } from '@/src/features/taste-profile/store/taste-profile.store';
import { useMusicNavigation } from '@/src/navigation/music-navigation';
import { usePlaybackInsets } from '@/src/hooks/use-playback-insets';
import { useScrollToTopOnTabPress } from '@/src/hooks/use-scroll-to-top';
import { IconButton } from '@/src/components/ui/icon-button';
import { PageBackground } from '@/src/components/ui/page-background';
import { HomeSkeleton } from '@/src/components/home/HomeSkeleton';
import { getArtworkUrl } from '@/src/features/player/utils/track-identity';
import { filterCollectionTracks } from "@/src/features/recommendations/services/live-collection.service";
import { isMusicOnlyCandidate } from '@/src/features/recommendations/utils/music-only-filter';
import { resumeTrackFromHistory } from '@/src/features/player/utils/playback-resume';
import { getArtistIdForName } from '@/src/data/music-catalog';
import { ScrollPhysics } from '@/src/design/scroll-physics';
import { PlayerTrack } from '@/src/features/player/types/player';
import { requestIdleTask } from '@/src/utils/idle-task';
import { TrackActionSheet } from '@/src/components/home/TrackActionSheet';
import {
  CircleArtistCard,
  FavoriteAlbumCard,
  HeroCard,
  LibraryCleanupCard,
  MixTile,
  SongTile,
} from '@/src/components/home/home-cards';
import { Shelf, TopTracksSection } from '@/src/components/home/home-sections';
import { PAD } from '@/src/components/home/home-styles';

const EMPTY_ARRAY: any[] = [];

const HERO_TAGS: Record<string, string> = {
  'time-night': 'For Tonight',
  'time-morning': 'For This Morning',
  'mix-on-repeat': 'On Repeat',
  'mix-repeat-rewind': 'Play It Again',
  'mix-discover-weekly': 'Discover',
  'mix-supermix': 'Made for You',
  'mix-deep-cuts': 'Deep Cuts',
};
const heroTag = (mix: any) => HERO_TAGS[mix.id] ?? 'Made for You';

// ── MAIN HOME SCREEN ───────────────────────────────────────────────────────
export default function HomeScreen() {
  const scrollRef = useRef<any>(null);
  useScrollToTopOnTabPress(scrollRef);
  const insets = useSafeAreaInsets();
  const { bottomPadding } = usePlaybackInsets();
  const { router, goAlbum, goPlaylist, goArtist } = useMusicNavigation('home');
  const [longPressTrack, setLongPressTrack] = useState<any>(null);
  const tasteProfileName = useTasteProfileStore(s => s.name);
  const profileFavoriteArtists = useTasteProfileStore(s => s.favoriteArtists);
  const onboardingCompleted = useTasteProfileStore(s => s.onboardingCompleted);

  const [hour, setHour] = useState(() => new Date().getHours());
  const greeting = useMemo(() => {
    const name = tasteProfileName?.trim();
    const suffix = name && name !== 'Music Lover' ? `, ${name}` : '';
    if (hour >= 5 && hour < 12) return `Good Morning${suffix}`;
    if (hour >= 12 && hour < 17) return `Good Afternoon${suffix}`;
    return `Good Evening${suffix}`;
  }, [hour, tasteProfileName]);

  const { setQueue } = useMusicActions();
  const setActiveContext = usePlayerStore(s => s.setActiveContext);
  
  // Hydration state
  const isAnalyticsHydrated = useAnalyticsStore(s => s.isHydrated);
  const isRecommendationsHydrated = useRecommendationsStore(s => s.isHydrated);

  // Real data
  const playCount = useAnalyticsStore(s => s.totalHistoryCount || s.history?.length || 0);
  const likedCount = useLikesStore(s => Object.keys(s.likedTrackIds || {}).length)
    + useConnectedLibrariesStore(s => s.services?.ytmusic?.likedCollection?.tracks?.length || 0);
  const analyticsVersion = useAnalyticsStore(s => s.analyticsVersion || 0);
  const continueListening = useAnalyticsStore(s => s.computed?.continueListening ?? EMPTY_ARRAY);
  const topTracks = useAnalyticsStore(s => s.computed?.topTracks ?? EMPTY_ARRAY);
  const topAlbums = useAnalyticsStore(s => s.computed?.topAlbums ?? EMPTY_ARRAY);
  const topArtists = useAnalyticsStore(s => s.computed?.topArtists ?? EMPTY_ARRAY);
  const recentlyPlayed = useAnalyticsStore(s => s.computed?.recentlyPlayed ?? EMPTY_ARRAY);
  const favoriteArtists = useAnalyticsStore(s => s.userTasteProfile?.favoriteArtists ?? EMPTY_ARRAY);
  const favoriteAlbums = useAnalyticsStore(s => s.userTasteProfile?.favoriteAlbums ?? EMPTY_ARRAY);
  
  const featuredHeroMix = useRecommendationsStore(s => s.featuredHeroMix);
  const madeForYou = useRecommendationsStore(s => s.madeForYou ?? EMPTY_ARRAY);
  const dailyMixes = useRecommendationsStore(s => s.dailyMixes ?? EMPTY_ARRAY);
  const becauseYouLike = useRecommendationsStore(s => s.becauseYouLike ?? EMPTY_ARRAY);
  const trendingSeeds = useRecommendationsStore(s => s.trendingSeeds ?? EMPTY_ARRAY);
  const hiddenGems = useRecommendationsStore(s => s.hiddenGems ?? EMPTY_ARRAY);
  const rediscover = useRecommendationsStore(s => s.rediscover ?? EMPTY_ARRAY);
  const forgottenFavorites = useRecommendationsStore(s => s.forgottenFavorites ?? EMPTY_ARRAY);
  const songMixes = useRecommendationsStore(s => s.songMixes ?? EMPTY_ARRAY);
  const moodAndVibeMixes = useRecommendationsStore(s => s.moodAndVibeMixes ?? EMPTY_ARRAY);
  const newReleases = useRecommendationsStore(s => s.newReleases ?? EMPTY_ARRAY);
  const hitsAndFormats = useRecommendationsStore(s => s.hitsAndFormats ?? EMPTY_ARRAY);
  const similarArtistGroups = useRecommendationsStore(s => s.similarArtistGroups ?? EMPTY_ARRAY);
  const lastRecommendationBuild = useRecommendationsStore(s => s.lastRecommendationBuild || 0);
  const refreshDiscover = useRecommendationsStore(s => s.refreshDiscover);
  const generateRecommendations = useRecommendationsStore(s => s.generateRecommendations);
  const evolveDailyFeedIfNeeded = useRecommendationsStore(s => s.evolveDailyFeedIfNeeded);

  const [refreshing, setRefreshing] = useState(false);
  const [isRotatingDiscover, setIsRotatingDiscover] = useState(false);

  const handleRefreshDiscoverOnly = useCallback(async () => {
    setIsRotatingDiscover(true);
    try {
      if (refreshDiscover) {
        await refreshDiscover(true);
      }
    } catch (e) {
      console.warn('[HomeScreen] Rotate discover error:', e);
    } finally {
      setIsRotatingDiscover(false);
    }
  }, [refreshDiscover]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    try {
      if (refreshDiscover) {
        await refreshDiscover(true);
      }
      if (evolveDailyFeedIfNeeded) {
        await evolveDailyFeedIfNeeded(true);
      } else {
        await generateRecommendations({ forceRotation: true });
      }
    } catch (err) {
      console.warn('[HomeScreen] Refresh error:', err);
    } finally {
      setRefreshing(false);
    }
  }, [refreshDiscover, evolveDailyFeedIfNeeded, generateRecommendations]);

  // Evolve feed whenever screen gains focus or user listening analytics change
  useFocusEffect(
    useCallback(() => {
      setHour(new Date().getHours());
      const id = requestIdleTask(() => {
        const recs = useRecommendationsStore.getState();
        recs.evolveDailyFeedIfNeeded?.(false).catch(() => undefined);
        recs.refreshTrendingIfNeeded?.().catch(() => undefined);
      });
      return () => {
        // idle task cleanup handled gracefully
        void id;
      };
    }, [])
  );

  useEffect(() => {
    if (!analyticsVersion) return;
    const timer = setTimeout(() => {
      const recs = useRecommendationsStore.getState();
      if (recs.analyticsVersion !== analyticsVersion) {
        recs.evolveDailyFeedIfNeeded?.(false).catch(() => undefined);
      }
    }, 900);
    return () => clearTimeout(timer);
  }, [analyticsVersion]);

  const handlePlayTrack = useCallback((track: any) => {
    setActiveContext({ type: 'home' as any, id: 'home_generic' });
    setQueue([track]);
  }, [setActiveContext, setQueue]);

  const handleQuickPlaySeed = useCallback(async (seed: any) => {
    let tracks = filterCollectionTracks<PlayerTrack>(seed.tracks);
    if (!tracks.length) {
      const { hydrateRecommendationSeed } = require("@/src/features/recommendations/services/recommendation-hydrator");
      tracks = filterCollectionTracks(await hydrateRecommendationSeed(seed));
    }
    if (!tracks.length) {
      goPlaylist(seed.id);
      return;
    }
    setActiveContext({ type: "playlist", id: seed.id });
    setQueue(tracks);
  }, [goPlaylist, setActiveContext, setQueue]);

  const handleResumeContinueListening = useCallback((track: any) => {
    resumeTrackFromHistory(
      {
        id: track.id,
        title: track.title,
        artist: track.artist,
        art: track.art || track.artwork,
        positionMs: track.positionMs || track.position || 0,
        durationMs: track.durationMs || track.duration || 0,
        trackSnapshot: track.trackSnapshot,
      },
      () => {},
      'home'
    );
  }, []);

  const sectionsData = useMemo(() => {
    if (!isAnalyticsHydrated || !isRecommendationsHydrated) return [];

    const music = (items: any[]) => (items || []).filter(isMusicOnlyCandidate);
    const mixShelf = (id: string, title: string, subtitle: string, items: any[]): HomeSection => ({
      id, type: 'mix_shelf', holds: 'mixes', min: 2, title, subtitle, data: music(items),
    });
    const tracks = music(topTracks);
    const heroMix = [featuredHeroMix, dailyMixes[0], madeForYou[0]].find((mix) => (mix?.tracks?.length ?? 0) >= 4);
    const heroTrack = tracks[0] || continueListening[0];
    const hero = heroMix || heroTrack || trendingSeeds[0];
    const similar = (index: number): HomeSection[] => {
      const group = similarArtistGroups[index];
      return group?.items?.length
        ? [{ ...mixShelf(group.id, group.title, group.subtitle, group.items), shelf: `similar_${index + 1}`, oneArtist: true }]
        : [];
    };
    const albums = (favoriteAlbums.length ? favoriteAlbums : topAlbums).filter(Boolean);
    const artists = [favoriteArtists, topArtists, profileFavoriteArtists].find((list) => list?.length) || [];

    return composeHomeFeed([
      { id: 'welcome', type: 'welcome' },
      ...(hero ? [{ id: 'hero', type: 'hero', heroType: hero === heroTrack ? 'track' : 'mix', data: hero }] : []),
      { id: 'continue_listening', type: 'continue_listening', holds: 'songs', data: music(continueListening).slice(0, 6) },
      { id: 'daily_mixes', type: 'daily_mixes', holds: 'mixes', data: music([...dailyMixes, ...madeForYou]) },
      { id: 'discover_music', type: 'discover_music', holds: 'mixes', data: music(trendingSeeds) },
      mixShelf('new_releases', 'New Releases', 'From artists like the ones you play', newReleases),
      { id: 'favorite_artists', type: 'favorite_artists', data: artists },
      mixShelf('song_mixes', 'Song Mixes', '', songMixes),
      { id: 'top_tracks', type: 'top_tracks', holds: 'songs', min: 3, data: tracks },
      ...similar(0),
      mixShelf('mood_mixes', 'Moods', '', moodAndVibeMixes),
      { id: 'recently_played', type: 'recently_played', holds: 'songs', min: 3, data: music(recentlyPlayed) },
      ...(albums.length ? [{ id: 'favorite_albums', type: 'favorite_albums', data: albums }] : []),
      { id: 'because_you_like', type: 'because_you_like', holds: 'mixes', data: music(becauseYouLike) },
      mixShelf('hits_and_formats', 'Hits and Classics', '', hitsAndFormats),
      { id: 'forgotten_favorites', type: 'forgotten_favorites', holds: 'songs', min: 2, data: music([...forgottenFavorites, ...rediscover]).slice(0, 14) },
      ...similar(1),
      { id: 'hidden_gems', type: 'hidden_gems', holds: 'songs', min: 2, data: music(hiddenGems).slice(0, 12) },
      { id: 'cleanup', type: 'cleanup' },
    ].filter((section) => section.type !== 'favorite_artists' || artists.length > 0) as HomeSection[],
    listeningSignal(playCount, likedCount));
  }, [
    isAnalyticsHydrated,
    isRecommendationsHydrated,
    playCount,
    likedCount,
    featuredHeroMix,
    madeForYou,
    dailyMixes,
    songMixes,
    moodAndVibeMixes,
    newReleases,
    hitsAndFormats,
    similarArtistGroups,
    forgottenFavorites,
    topTracks,
    continueListening,
    becauseYouLike,
    hiddenGems,
    rediscover,
    favoriteArtists,
    favoriteAlbums,
    recentlyPlayed,
    trendingSeeds,
    topArtists,
    topAlbums,
    profileFavoriteArtists,
  ]);

  const isHomeSkeletonActive = useMemo(() => {
    if (!isAnalyticsHydrated || !isRecommendationsHydrated) return true;
    const hasRichContent = sectionsData.some(
      (sec: any) =>
        sec.type !== 'welcome' &&
        sec.type !== 'cleanup'
    );
    return !hasRichContent && !lastRecommendationBuild;
  }, [isAnalyticsHydrated, isRecommendationsHydrated, sectionsData, lastRecommendationBuild]);

  const playSeed = useCallback((seed: any) => {
    if (seed.type === 'playlist') return goPlaylist(seed.id);
    handlePlayTrack({
      id: seed.id,
      title: seed.title,
      artist: seed.artistName || seed.artist || 'Unknown Artist',
      art: seed.image || seed.art || '',
      url: '',
      duration: seed.duration || 0,
    });
  }, [goPlaylist, handlePlayTrack]);

  const renderSectionItem = useCallback(({ item }: any) => {
    const mixes = (title: string, subtitle?: string, action?: React.ReactNode) => (
      <Shelf
        title={title}
        subtitle={subtitle}
        action={action}
        data={item.data as any[]}
        keyOf={(mix) => `${item.id}-${mix.id}`}
        render={(mix) => <MixTile mix={mix} onPress={() => goPlaylist(mix.id)} />}
      />
    );
    const songs = (title: string, onPlay: (track: any) => void, showProgress = false) => (
      <Shelf
        title={title}
        data={item.data as any[]}
        keyOf={(track, index) => `${track.id}-${index}`}
        render={(track) => (
          <SongTile
            track={track.image && !track.art ? { ...track, art: track.image } : track}
            showProgress={showProgress}
            onPress={() => onPlay(track)}
            onLongPress={track.type === 'playlist' ? undefined : () => setLongPressTrack(track)}
          />
        )}
      />
    );
    switch (item.type) {
      case 'welcome':
        return <Text style={styles.greeting} accessibilityRole="header">{greeting}</Text>;
      case 'hero': {
        const isMix = item.heroType === 'mix';
        return (
          <HeroCard
            item={item.data}
            tag={isMix ? heroTag(item.data) : 'Your Top Song'}
            title={item.data.title || item.data.name}
            subtitle={isMix ? item.data.reason : item.data.artist}
            onPress={() => isMix ? goPlaylist(item.data.id) : handlePlayTrack(item.data)}
            onPlay={() => isMix ? handleQuickPlaySeed(item.data) : handlePlayTrack(item.data)}
          />
        );
      }
      case 'continue_listening':
        return songs('Continue Listening', handleResumeContinueListening, true);
      case 'recently_played':
        return songs('Recently Played', handleResumeContinueListening);
      case 'forgotten_favorites':
        return songs('Forgotten Favourites', playSeed);
      case 'hidden_gems':
        return songs('Hidden Gems', playSeed);
      case 'daily_mixes':
        return mixes('Made for You');
      case 'because_you_like':
        return mixes('Because You Like');
      case 'mix_shelf':
        return mixes(item.title, item.subtitle);
      case 'discover_music':
        return mixes('Discover', undefined, (
          <IconButton
            icon="refresh"
            color={P.inkMuted}
            label="Show other music in Discover"
            busy={isRotatingDiscover}
            haptic={Haptics.ImpactFeedbackStyle.Medium}
            onPress={handleRefreshDiscoverOnly}
          />
        ));
      case 'top_tracks':
        return <TopTracksSection data={item.data} onPlay={handlePlayTrack} onMore={setLongPressTrack} />;
      case 'favorite_artists':
        return (
          <Shelf
            title="Your Artists"
            data={item.data as any[]}
            keyOf={(artist, index) => artist?.id || `artist-${artist?.name || artist}-${index}`}
            render={(artist) => {
              const name = typeof artist === 'string' ? artist : artist?.name || 'Unknown Artist';
              const image = typeof artist === 'object' ? artist.image || artist.art || artist.artworkUrl || getArtworkUrl(artist, 'card') : '';
              return <CircleArtistCard artist={artist} name={name} image={image} onPress={() => goArtist(artist?.id || getArtistIdForName(name))} />;
            }}
          />
        );
      case 'favorite_albums':
        return (
          <Shelf
            title="Albums for You"
            data={item.data as any[]}
            keyOf={(album, index) => album?.id || `album-${album?.title || album}-${index}`}
            render={(album) => {
              const title = typeof album === 'string' ? album : album.title || album.name || 'Unknown Album';
              return <FavoriteAlbumCard album={album} onPress={() => goAlbum(album?.id || title)} />;
            }}
          />
        );
      case 'cleanup':
        return <LibraryCleanupCard />;
      default:
        return null;
    }
  }, [greeting, handlePlayTrack, playSeed, handleQuickPlaySeed, handleResumeContinueListening, goPlaylist, goArtist, goAlbum, handleRefreshDiscoverOnly, isRotatingDiscover]);

  useEffect(() => {
    if (!onboardingCompleted) {
      router.replace('/onboarding');
    }
  }, [onboardingCompleted, router]);

  if (!onboardingCompleted) {
    return null;
  }

  return (
    <View style={styles.root}>
      <StatusBar
        barStyle="light-content"
        translucent
        backgroundColor="transparent"
      />
      <PageBackground />
      {!isHomeSkeletonActive ? (
        <AnimatedReanimated.View entering={FadeIn.duration(260)} style={{ flex: 1 }}>
          <FlashList
            ref={scrollRef}
            data={sectionsData}
            drawDistance={800}
            extraData={lastRecommendationBuild}
            getItemType={(item: any) => item.type}
            keyExtractor={(item: any) => item.id}
            renderItem={renderSectionItem}
            contentContainerStyle={{ paddingTop: insets.top + 18, paddingBottom: bottomPadding }}
            refreshControl={
              <RefreshControl
                refreshing={refreshing}
                onRefresh={onRefresh}
                tintColor={P.ink}
                colors={[P.ink]}
                progressBackgroundColor="#26242E"
                progressViewOffset={insets.top}
              />
            }
            {...ScrollPhysics.STANDARD}
          />
        </AnimatedReanimated.View>
      ) : (
        <HomeSkeleton />
      )}
      <TrackActionSheet
        visible={longPressTrack !== null}
        track={longPressTrack}
        onClose={() => setLongPressTrack(null)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: P.background },
  greeting: { fontFamily: 'Manrope_700Bold', fontSize: 30, lineHeight: 37, letterSpacing: -0.8, color: P.ink, paddingHorizontal: PAD, marginBottom: 20 },
});
