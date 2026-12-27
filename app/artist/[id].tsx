import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  FadeIn,
  FadeInDown,
  FadeOut,
  interpolate,
  runOnJS,
  useAnimatedReaction,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';
import { ArtistHero } from '@/src/components/artist/ArtistHero';
import { SeeAllBottomSheet } from '@/src/components/artist/SeeAllBottomSheet';
import {
  About,
  LatestRelease,
  Releases,
  ShelfSkeleton,
  SimilarArtists,
  TopSongs,
} from '@/src/components/artist/artist-shelves';
import { PressScale } from '@/src/components/ui/press-scale';
import { useMusicActions } from '@/src/context/MusicContext';
import { palette } from '@/src/design/tokens';
import { useArtist } from '@/src/features/artist/hooks/use-artist';
import { useTasteProfileStore } from '@/src/features/taste-profile/store/taste-profile.store';
import { useReducedMotionPreference } from '@/src/hooks/use-accessibility-preferences';
import { usePlaybackInsets } from '@/src/hooks/use-playback-insets';
import { useMusicNavigation } from '@/src/navigation/music-navigation';
import { musicService } from '@/src/services/api/music';
import type { MusicTrack } from '@/src/types/music';
import * as Haptics from '@/src/utils/haptics';
import { parseDuration } from '@/src/utils/time';

const BAR = 52;
/** Shelves that can be on screen when the page opens. The rest are built once it has settled. */
const FIRST_SHELVES = 3;

type SeeAll = { title: string; type: 'tracks' | 'albums'; data: any[] };

function ArtistPage() {
  const params = useLocalSearchParams<{ id: string }>();
  const id = (Array.isArray(params.id) ? params.id[0] : params.id) ?? '';
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const { bottomPadding } = usePlaybackInsets();
  const reduceMotion = useReducedMotionPreference();
  const navigation = useMusicNavigation('artist');
  const { setQueue } = useMusicActions();
  const { artist, status, retry } = useArtist(id);

  // A page opened by name can show it before anything has loaded
  const name = artist?.name || (/^(UC|FE)[\w-]{8,}$/.test(id) ? '' : id);

  // ── Following ─────────────────────────────────────────────────────────────
  const favourites = useTasteProfileStore((state) => state.favoriteArtists);
  const isThisArtist = useCallback(
    (item: { id: string; name: string }) =>
      item.id === id || (!!name && item.name.trim().toLowerCase() === name.trim().toLowerCase()),
    [id, name]
  );
  const following = favourites.some(isThisArtist);
  const toggleFollow = async () => {
    if (!name) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    const { favoriteArtists, updateProfile } = useTasteProfileStore.getState();
    await updateProfile({
      favoriteArtists: favoriteArtists.some(isThisArtist)
        ? favoriteArtists.filter((item) => !isThisArtist(item))
        : [...favoriteArtists, { id, name, artworkUrl: artist?.thumbnail || undefined, source: 'dynamic' }],
    });
  };

  // ── Playing ───────────────────────────────────────────────────────────────
  const playSongs = useCallback((songs: MusicTrack[], index: number, sourceType: 'radio' | 'manual') => {
    if (!artist || songs.length === 0) return;
    void setQueue(
      songs.map((song) => ({ ...song, url: '', duration: parseDuration(song.duration) })),
      Math.max(0, index),
      { sourceId: artist.id, sourceType, seedArtists: [artist.name], generatedAt: Date.now() }
    );
  }, [artist, setQueue]);
  const play = useCallback(() => playSongs(artist?.songs ?? [], 0, 'radio'), [artist, playSongs]);
  const shuffle = () => {
    const songs = [...(artist?.songs ?? [])];
    for (let at = songs.length - 1; at > 0; at--) {
      const other = Math.floor(Math.random() * (at + 1));
      [songs[at], songs[other]] = [songs[other], songs[at]];
    }
    playSongs(songs, 0, 'radio');
  };
  const playSong = useCallback((song: MusicTrack) => {
    const songs = artist?.songs ?? [];
    playSongs(songs, songs.findIndex((item) => item.id === song.id), 'manual');
  }, [artist, playSongs]);

  // ── See all ───────────────────────────────────────────────────────────────
  const [seeAll, setSeeAll] = useState<SeeAll | null>(null);
  const [seeAllOpen, setSeeAllOpen] = useState(false);
  const [fetching, setFetching] = useState(false);
  const fetched = useRef<Record<string, any[]>>({});
  const openSeeAll = async (sheet: SeeAll) => {
    const known = fetched.current[sheet.title];
    setSeeAll(known ? { ...sheet, data: known } : sheet);
    setSeeAllOpen(true);
    // Short lists are topped up from search
    if (known || !artist || sheet.data.length >= (sheet.type === 'tracks' ? 20 : 10)) return;
    setFetching(true);
    try {
      const lead = artist.name.toLowerCase();
      const extra: any[] = sheet.type === 'tracks'
        ? await musicService.searchSongs(artist.name)
        : (await musicService.searchAlbums(artist.name)).map((album: any) => ({ ...album, thumbnail: album.thumbnail || album.art }));
      const ids = new Set(sheet.data.map((item) => item.id));
      const data = [
        ...sheet.data,
        ...extra.filter((item) => !ids.has(item.id) && String(item.artist || '').toLowerCase().includes(lead)),
      ].slice(0, 40);
      fetched.current[sheet.title] = data;
      setSeeAll({ ...sheet, data });
    } catch (error) {
      console.warn('[Artist] Could not extend the list:', error);
    } finally {
      setFetching(false);
    }
  };

  // ── Shelves ───────────────────────────────────────────────────────────────
  const latest = useMemo(() => {
    const releases = [...(artist?.albums ?? []), ...(artist?.singles ?? [])].filter((item) => /^\d{4}$/.test(item.year ?? ''));
    return releases.length > 1 ? releases.reduce((best, item) => (Number(item.year) > Number(best.year) ? item : best)) : null;
  }, [artist]);

  const openAlbum = useCallback((albumId: string) => navigation.goAlbum(albumId), [navigation]);
  const openArtist = useCallback((artistId: string) => navigation.goArtist(artistId), [navigation]);

  // ── Motion ────────────────────────────────────────────────────────────────
  const heroHeight = Math.round(Math.min(width * 1.12, height * 0.54));
  const scrollY = useSharedValue(0);
  const onScroll = useAnimatedScrollHandler((event) => {
    scrollY.value = event.contentOffset.y;
  });
  const barAt = heroHeight - insets.top - BAR - 56;
  const barStyle = useAnimatedStyle(() => ({ opacity: interpolate(scrollY.value, [barAt, barAt + 44], [0, 1], 'clamp') }));
  const barTitleStyle = useAnimatedStyle(() => ({
    opacity: interpolate(scrollY.value, [barAt + 24, barAt + 60], [0, 1], 'clamp'),
    transform: [{ translateY: reduceMotion ? 0 : interpolate(scrollY.value, [barAt + 24, barAt + 60], [8, 0], 'clamp') }],
  }));

  // The top follows the finger with some weight, then springs back
  const pull = useSharedValue(0);
  const pageGesture = useMemo(() => {
    const pan = Gesture.Pan()
      .enabled(!reduceMotion)
      .activeOffsetY(10)
      .failOffsetX([-14, 14])
      .onChange((event) => {
        if (scrollY.value > 0.5) {
          if (pull.value !== 0) pull.value = 0;
          return;
        }
        const weight = 0.5 * (1 - Math.min(pull.value, 180) / 220);
        pull.value = Math.max(0, pull.value + event.changeY * weight);
      })
      .onFinalize(() => {
        if (pull.value > 0) pull.value = withSpring(0, { damping: 30, stiffness: 260, overshootClamping: true });
      });
    return Gesture.Simultaneous(pan, Gesture.Native());
  }, [pull, reduceMotion, scrollY]);
  const pulled = useAnimatedStyle(() => ({ transform: [{ translateY: pull.value }] }));

  // Play stays in reach in the bar once the big button has scrolled away
  const [barShown, setBarShown] = useState(false);
  useAnimatedReaction(() => scrollY.value > barAt + 30, (shown, before) => {
    if (shown !== before && before !== null) runOnJS(setBarShown)(shown);
  }, [barAt]);
  const barPlayStyle = useAnimatedStyle(() => ({
    opacity: interpolate(scrollY.value, [barAt + 24, barAt + 60], [0, 1], 'clamp'),
    transform: [{ scale: reduceMotion ? 1 : interpolate(scrollY.value, [barAt + 24, barAt + 60], [0.6, 1], 'clamp') }],
  }));

  const [settled, setSettled] = useState(false);
  const loaded = !!artist;
  useEffect(() => {
    if (!loaded) return undefined;
    const timer = setTimeout(() => setSettled(true), 420);
    return () => clearTimeout(timer);
  }, [loaded]);

  const goBack = () => (router.canGoBack() ? router.back() : router.replace('/(tabs)'));
  const hasSongs = !!artist?.songs.length;

  const shelves: React.ReactNode[] = artist ? [
    <View key="actions" style={styles.actions}>
      <PressScale wrapperStyle={styles.fill} style={[styles.action, !hasSongs && styles.disabled]} disabled={!hasSongs} haptic={Haptics.ImpactFeedbackStyle.Light} onPress={shuffle} accessibilityRole="button" accessibilityLabel="Shuffle">
        <Ionicons name="shuffle" size={19} color={palette.ink} />
        <Text style={styles.actionText}>Shuffle</Text>
      </PressScale>
      <PressScale wrapperStyle={styles.fill} style={styles.action} onPress={toggleFollow} accessibilityRole="switch" accessibilityLabel={`Follow ${name}`} accessibilityState={{ checked: following }}>
        <Ionicons name={following ? 'checkmark' : 'add'} size={20} color={palette.ink} />
        <Text style={styles.actionText}>{following ? 'Following' : 'Follow'}</Text>
      </PressScale>
    </View>,
    hasSongs && (
      <TopSongs
        key="songs"
        songs={artist.songs}
        onPress={playSong}
        onSeeAll={() => void openSeeAll({ title: 'Top Songs', type: 'tracks', data: artist.songs })}
      />
    ),
    latest && <LatestRelease key="latest" release={latest} onPress={openAlbum} />,
    artist.albums.length > 0 && (
      <Releases
        key="albums"
        title="Albums"
        items={artist.albums}
        onPress={openAlbum}
        onSeeAll={() => void openSeeAll({ title: 'Albums', type: 'albums', data: artist.albums })}
      />
    ),
    artist.singles.length > 0 && <Releases key="singles" title="Singles & EPs" items={artist.singles} onPress={openAlbum} />,
    !!artist.description && <About key="about" text={artist.description} />,
    artist.related.length > 0 && <SimilarArtists key="similar" artists={artist.related} onPress={openArtist} />,
  ].filter(Boolean) : [];

  return (
    <View style={styles.page}>
      <StatusBar style="light" />
      <GestureDetector gesture={pageGesture}>
      <Animated.ScrollView
        onScroll={onScroll}
        scrollEventThrottle={16}
        showsVerticalScrollIndicator={false}
        overScrollMode="never"
        contentContainerStyle={{ paddingBottom: bottomPadding }}
      >
        <Animated.View style={pulled}>
        <ArtistHero
          name={name}
          thumbnail={artist?.thumbnail ?? ''}
          listeners={artist?.subscribers}
          height={heroHeight}
          scrollY={scrollY}
          pull={pull}
          reduceMotion={reduceMotion}
          onPlay={hasSongs ? play : undefined}
        />
        {status === 'loading' && !artist && (
          <Animated.View entering={FadeIn.duration(200)} exiting={FadeOut.duration(200)}>
            <ShelfSkeleton />
          </Animated.View>
        )}
        {(settled ? shelves : shelves.slice(0, FIRST_SHELVES)).map((shelf, index) => (
          <Animated.View
            key={(shelf as React.ReactElement).key}
            entering={reduceMotion
              ? FadeIn.duration(200)
              : FadeInDown.springify().damping(28).stiffness(190).delay((index % FIRST_SHELVES) * 60).withInitialValues({ opacity: 0, transform: [{ translateY: 26 }] })}
          >
            {shelf}
          </Animated.View>
        ))}
        {(status === 'offline' || status === 'unreachable' || status === 'missing') && (
          <Animated.View entering={FadeIn.duration(260)} style={styles.message}>
            <Text style={styles.messageTitle}>
              {status === 'offline' ? 'You’re Offline' : status === 'unreachable' ? 'Couldn’t Reach YouTube Music' : 'Nothing Here Yet'}
            </Text>
            <Text style={styles.messageText}>
              {status === 'offline'
                ? 'Nothing by this artist is saved on this device. Connect to the internet to see their music.'
                : status === 'unreachable'
                  ? 'Your connection may be slow, or something on this network is blocking it. This page loads by itself once it can.'
                  : 'YouTube Music has no page for this artist.'}
            </Text>
            <PressScale style={styles.retry} haptic={Haptics.ImpactFeedbackStyle.Light} onPress={() => void retry()} accessibilityRole="button">
              <Text style={styles.actionText}>Try Again</Text>
            </PressScale>
          </Animated.View>
        )}
        </Animated.View>
      </Animated.ScrollView>
      </GestureDetector>

      <View pointerEvents="box-none" style={[styles.bar, { height: insets.top + BAR, paddingTop: insets.top }]}>
        <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.barFill, barStyle]} />
        <PressScale scaleTo={0.9} hitSlop={8} onPress={goBack} style={styles.back} accessibilityRole="button" accessibilityLabel="Go back">
          <Ionicons name="chevron-back" size={22} color={palette.ink} style={styles.backGlyph} />
        </PressScale>
        <Animated.Text style={[styles.barTitle, barTitleStyle]} numberOfLines={1} importantForAccessibility="no">{name}</Animated.Text>
        <Animated.View style={[styles.barEnd, barPlayStyle]} pointerEvents={barShown && hasSongs ? 'auto' : 'none'}>
          {hasSongs && (
            <PressScale
              scaleTo={0.88}
              hitSlop={8}
              haptic={Haptics.ImpactFeedbackStyle.Medium}
              onPress={play}
              style={styles.barPlay}
              accessibilityRole="button"
              accessibilityLabel={`Play ${name}`}
              accessibilityElementsHidden={!barShown}
              importantForAccessibility={barShown ? 'yes' : 'no-hide-descendants'}
            >
              <Ionicons name="play" size={17} color={palette.ink} style={styles.barPlayGlyph} />
            </PressScale>
          )}
        </Animated.View>
      </View>

      <SeeAllBottomSheet
        visible={seeAllOpen}
        title={seeAll?.title ?? ''}
        data={seeAll?.data ?? []}
        type={seeAll?.type ?? 'tracks'}
        isFetching={fetching}
        onClose={() => setSeeAllOpen(false)}
        onTrackPress={(song) => {
          setSeeAllOpen(false);
          const songs = seeAll?.data ?? [];
          playSongs(songs, songs.findIndex((item) => item.id === song.id), 'manual');
        }}
        onAlbumPress={(albumId) => {
          setSeeAllOpen(false);
          openAlbum(albumId);
        }}
      />
    </View>
  );
}

export default memo(ArtistPage);

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: palette.background },
  fill: { flex: 1 },
  actions: { width: '100%', maxWidth: 460, flexDirection: 'row', gap: 12, paddingHorizontal: 20, paddingTop: 4 },
  action: {
    height: 46,
    borderRadius: 23,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    backgroundColor: 'rgba(255,255,255,0.10)',
  },
  disabled: { opacity: 0.4 },
  actionText: { fontFamily: 'Inter_600SemiBold', fontSize: 15, lineHeight: 20, color: palette.ink },
  bar: { position: 'absolute', top: 0, left: 0, right: 0, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, gap: 8 },
  barFill: { backgroundColor: 'rgba(16,16,22,0.97)', borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: palette.border },
  barTitle: { flex: 1, textAlign: 'center', fontFamily: 'Inter_600SemiBold', fontSize: 17, lineHeight: 22, letterSpacing: -0.2, color: palette.ink },
  back: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(20,18,28,0.55)' },
  barEnd: { width: 38, height: 38 },
  barPlay: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center', backgroundColor: palette.primaryMid },
  barPlayGlyph: { marginLeft: 2 },
  backGlyph: { marginLeft: -2 },
  message: { alignItems: 'center', gap: 6, paddingHorizontal: 40, paddingTop: 44 },
  messageTitle: { fontFamily: 'Manrope_700Bold', fontSize: 20, lineHeight: 26, color: palette.ink },
  messageText: { fontFamily: 'Inter_400Regular', fontSize: 15, lineHeight: 21, color: palette.inkMuted, textAlign: 'center' },
  retry: { marginTop: 14, height: 44, borderRadius: 22, paddingHorizontal: 26, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.12)' },
});
