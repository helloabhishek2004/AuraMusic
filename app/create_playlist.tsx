import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Keyboard,
  KeyboardAvoidingView,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { Ionicons } from '@expo/vector-icons';
import Animated, { FadeIn, FadeOut, LinearTransition, ZoomIn, ZoomOut } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AuraArtwork } from '@/src/components/ui/aura-artwork';
import { Alert } from '@/src/components/ui/glass';
import { PAGE_BAR_HEIGHT, PageBar } from '@/src/components/ui/page-bar';
import { PressScale } from '@/src/components/ui/press-scale';
import { palette } from '@/src/design/tokens';
import { useAnalyticsStore } from '@/src/features/analytics/store/analytics.store';
import { useDownloadStore } from '@/src/features/download/store/download.store';
import { useLikesStore } from '@/src/features/likes/store/likes.store';
import type { PlayerTrack } from '@/src/features/player/types/player';
import { resolveArtwork } from '@/src/features/player/utils/artwork-resolver';
import { usePlaylistStore } from '@/src/features/playlist/store/playlist.store';
import { songKey } from '@/src/features/recommendations/utils/song-identity';
import { usePlaybackInsets } from '@/src/hooks/use-playback-insets';
import { useScreenLayout } from '@/src/hooks/use-screen-layout';
import { useReducedMotionPreference } from '@/src/hooks/use-accessibility-preferences';
import { musicService } from '@/src/services/api/music';
import * as Haptics from '@/src/utils/haptics';
import { parseDuration } from '@/src/utils/time';

const MOODS = ['Chill', 'Workout', 'Focus', 'Sleep', 'Party'];
const SUGGESTED = 8;

const newPlaylistId = () => `pl_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;

/** Songs to start from: what was played lately, then likes, then downloads. */
function collectSuggestions(): PlayerTrack[] {
  const likes = useLikesStore.getState();
  const sources: any[] = [
    ...(useAnalyticsStore.getState().history || []).map((entry: any) => entry.trackSnapshot || entry),
    ...Object.values(likes.trackMetadata || {}),
    ...Object.values(useDownloadStore.getState().downloadedTracks || {}),
  ];
  const seen = new Set<string>();
  const songs: PlayerTrack[] = [];
  for (const track of sources) {
    if (!track?.id || !track.title) continue;
    const key = songKey(track) || track.id;
    if (seen.has(key) || seen.has(track.id)) continue;
    seen.add(key).add(track.id);
    songs.push(track);
  }
  return songs;
}

const SongRow = memo(({ track, added, onToggle }: { track: PlayerTrack; added: boolean; onToggle: (track: PlayerTrack) => void }) => (
  <Pressable
    onPress={() => onToggle(track)}
    style={({ pressed }) => [styles.song, pressed && styles.pressed]}
    accessibilityRole="checkbox"
    accessibilityLabel={`${track.title}, ${track.artist}`}
    accessibilityState={{ checked: added }}
  >
    <AuraArtwork source={resolveArtwork(track, 'card')} entityName={track.title} entityType="song" style={styles.songArt} borderRadius={7} />
    <View style={styles.songText}>
      <Text style={styles.songTitle} numberOfLines={1}>{track.title}</Text>
      <Text style={styles.songArtist} numberOfLines={1}>{track.artist}</Text>
    </View>
    <View style={[styles.mark, added && styles.markOn]}>
      <Ionicons name={added ? 'checkmark' : 'add'} size={18} color={palette.ink} />
    </View>
  </Pressable>
));
SongRow.displayName = 'SongRow';

const Cover = memo(({ tracks }: { tracks: PlayerTrack[] }) => {
  const shown = tracks.length >= 4 ? tracks.slice(0, 4) : tracks.slice(0, 1);
  return (
    <View style={styles.cover} accessible accessibilityLabel={tracks.length ? 'Playlist cover, made from its songs' : 'Playlist cover, empty'}>
      {shown.length === 0 ? (
        <Ionicons name="musical-notes" size={58} color="rgba(255,255,255,0.22)" />
      ) : (
        shown.map((track) => (
          <Animated.View
            key={track.id}
            entering={FadeIn.duration(240)}
            exiting={FadeOut.duration(160)}
            style={shown.length === 1 ? styles.coverWhole : styles.coverQuarter}
          >
            <AuraArtwork source={resolveArtwork(track, 'album')} entityName={track.title} entityType="song" style={StyleSheet.absoluteFill} borderRadius={0} />
          </Animated.View>
        ))
      )}
    </View>
  );
});
Cover.displayName = 'Cover';

export default function CreatePlaylistScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { bottomPadding } = usePlaybackInsets();
  const { gutter } = useScreenLayout();
  const reduceMotion = useReducedMotionPreference();

  const [name, setName] = useState('');
  const [mood, setMood] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [picked, setPicked] = useState<PlayerTrack[]>([]);
  const [showAll, setShowAll] = useState(false);
  const [library] = useState(collectSuggestions);

  // Waits for the page to finish sliding in, so the keyboard doesn't fight it
  const nameInput = useRef<TextInput>(null);
  useEffect(() => {
    const timer = setTimeout(() => nameInput.current?.focus(), 420);
    return () => clearTimeout(timer);
  }, []);

  // ── Search ────────────────────────────────────────────────────────────────
  const wanted = query.trim();
  const [found, setFound] = useState<{ query: string; tracks: PlayerTrack[]; failed: boolean }>({ query: '', tracks: [], failed: false });
  useEffect(() => {
    if (wanted.length < 2) return;
    let current = true;
    const timer = setTimeout(async () => {
      try {
        const results = await musicService.searchSongs(wanted);
        const tracks = results.slice(0, 12).map((song): PlayerTrack => ({
          id: song.id,
          title: song.title,
          artist: song.artist || 'Unknown',
          art: song.art || '',
          url: '',
          albumId: song.albumId,
          album: song.album,
          source: song.source || 'ytmusic',
          duration: parseDuration(song.duration),
          isLocal: false,
        }));
        if (current) setFound({ query: wanted, tracks, failed: false });
      } catch (error) {
        console.warn('[Create Playlist] Search failed:', error);
        if (current) setFound({ query: wanted, tracks: [], failed: true });
      }
    }, 300);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [wanted]);
  const searching = wanted.length >= 2 && found.query !== wanted;

  const mine = useMemo(() => {
    if (!wanted) return showAll ? library : library.slice(0, SUGGESTED);
    const text = wanted.toLowerCase();
    return library.filter((track) => `${track.title} ${track.artist}`.toLowerCase().includes(text)).slice(0, 20);
  }, [library, showAll, wanted]);
  const online = useMemo(() => {
    if (wanted.length < 2) return [];
    const known = new Set(mine.map((track) => track.id));
    return found.tracks.filter((track) => !known.has(track.id));
  }, [found.tracks, mine, wanted.length]);

  // ── Picking and saving ────────────────────────────────────────────────────
  const pickedIds = useMemo(() => new Set(picked.map((track) => track.id)), [picked]);
  const toggle = useCallback((track: PlayerTrack) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setPicked((current) =>
      current.some((item) => item.id === track.id)
        ? current.filter((item) => item.id !== track.id)
        : [...current, track]
    );
  }, []);

  const create = () => {
    const title = name.trim();
    if (!title) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      Alert.alert('Name Your Playlist', 'Give it a name before you save it.', [
        { text: 'OK', onPress: () => nameInput.current?.focus() },
      ]);
      return;
    }
    const id = newPlaylistId();
    const store = usePlaylistStore.getState();
    store.createPlaylist(id, title, undefined, mood ? `#${mood}` : undefined);
    if (picked.length > 0) store.addMultipleTracks(id, picked);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    Keyboard.dismiss();
    router.replace(`/playlist/${id}`);
  };

  const row = (track: PlayerTrack) => <SongRow key={track.id} track={track} added={pickedIds.has(track.id)} onToggle={toggle} />;
  const ready = name.trim().length > 0;

  return (
    <View style={styles.page}>
      <StatusBar style="light" />
      <KeyboardAvoidingView behavior="padding" style={styles.fill}>
        <ScrollView
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          overScrollMode="never"
          contentContainerStyle={{ paddingTop: insets.top + PAGE_BAR_HEIGHT + 12, paddingBottom: bottomPadding, paddingHorizontal: gutter }}
        >
          <Cover tracks={picked} />
          <TextInput
            ref={nameInput}
            value={name}
            onChangeText={setName}
            placeholder="Playlist Name"
            placeholderTextColor={palette.inkDim}
            selectionColor={palette.primary}
            style={styles.name}
            maxLength={80}
            returnKeyType="done"
            accessibilityLabel="Playlist name"
          />
          <Text style={styles.count}>
            {picked.length === 0 ? 'No songs yet' : `${picked.length} ${picked.length === 1 ? 'song' : 'songs'}`}
          </Text>

          <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" style={styles.moods} contentContainerStyle={styles.moodRow}>
            {MOODS.map((item) => {
              const on = mood === item;
              return (
                <PressScale
                  key={item}
                  onPress={() => {
                    Haptics.selectionAsync();
                    setMood(on ? null : item);
                  }}
                  style={[styles.mood, on && styles.moodOn]}
                  accessibilityRole="radio"
                  accessibilityLabel={`${item} mood`}
                  accessibilityState={{ checked: on }}
                >
                  <Text style={[styles.moodText, on && styles.moodTextOn]} maxFontSizeMultiplier={1.3}>{item}</Text>
                </PressScale>
              );
            })}
          </ScrollView>

          <View style={styles.search}>
            <Ionicons name="search" size={18} color={palette.inkDim} />
            <TextInput
              value={query}
              onChangeText={setQuery}
              placeholder="Songs, artists"
              placeholderTextColor={palette.inkDim}
              selectionColor={palette.primary}
              style={styles.searchInput}
              returnKeyType="search"
              accessibilityLabel="Search for songs to add"
            />
            {searching && <ActivityIndicator size="small" color={palette.inkMuted} />}
            {!searching && query.length > 0 && (
              <Pressable onPress={() => setQuery('')} hitSlop={12} accessibilityRole="button" accessibilityLabel="Clear search">
                <Ionicons name="close-circle" size={18} color={palette.inkDim} />
              </Pressable>
            )}
          </View>

          <Animated.View layout={reduceMotion ? undefined : LinearTransition.duration(220)}>
            {mine.length > 0 && (
              <>
                <View style={styles.heading}>
                  <Text style={styles.headingText} accessibilityRole="header">{wanted ? 'In Your Library' : 'Suggested'}</Text>
                  {!wanted && library.length > SUGGESTED && (
                    <Pressable
                      hitSlop={12}
                      onPress={() => {
                        Haptics.selectionAsync();
                        setShowAll((value) => !value);
                      }}
                      accessibilityRole="button"
                    >
                      <Text style={styles.headingAction}>{showAll ? 'Show Less' : 'Show All'}</Text>
                    </Pressable>
                  )}
                </View>
                {mine.map(row)}
              </>
            )}
            {online.length > 0 && (
              <>
                <View style={styles.heading}>
                  <Text style={styles.headingText} accessibilityRole="header">Online</Text>
                </View>
                {online.map(row)}
              </>
            )}
            {mine.length === 0 && online.length === 0 && !searching && (
              <Text style={styles.empty}>
                {!wanted
                  ? 'Search for a song to add it.'
                  : found.failed
                  ? 'Couldn’t search online. Check your connection.'
                  : `No results for “${wanted}”`}
              </Text>
            )}
          </Animated.View>
        </ScrollView>
      </KeyboardAvoidingView>
      <PageBar
        title="New Playlist"
        right={
          <Animated.View entering={reduceMotion ? undefined : ZoomIn.duration(180)} exiting={reduceMotion ? undefined : ZoomOut.duration(120)}>
            <PressScale
              hitSlop={8}
              onPress={create}
              style={[styles.done, ready && styles.doneReady]}
              accessibilityRole="button"
              accessibilityLabel="Create playlist"
            >
              <Text style={[styles.doneText, !ready && styles.doneTextOff]} maxFontSizeMultiplier={1.2}>Create</Text>
            </PressScale>
          </Animated.View>
        }
      />
      <View pointerEvents="none" style={[styles.statusFill, { height: insets.top }]} />
    </View>
  );
}

const COVER = 208;

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: palette.background },
  fill: { flex: 1 },
  statusFill: { position: 'absolute', top: 0, left: 0, right: 0, backgroundColor: palette.background, opacity: 0.6 },
  cover: {
    width: COVER,
    height: COVER,
    borderRadius: 14,
    overflow: 'hidden',
    alignSelf: 'center',
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    alignContent: 'center',
    justifyContent: 'center',
    backgroundColor: '#1C1B23',
  },
  coverWhole: { width: COVER, height: COVER },
  coverQuarter: { width: COVER / 2, height: COVER / 2 },
  name: {
    marginTop: 20,
    paddingVertical: 4,
    textAlign: 'center',
    fontFamily: 'Manrope_700Bold',
    fontSize: 26,
    letterSpacing: -0.5,
    color: palette.ink,
  },
  count: { textAlign: 'center', fontFamily: 'Inter_400Regular', fontSize: 14, lineHeight: 19, color: palette.inkDim },
  moods: { marginTop: 20, marginHorizontal: -20 },
  moodRow: { gap: 8, paddingHorizontal: 20 },
  mood: { minHeight: 38, borderRadius: 19, paddingHorizontal: 17, justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.09)' },
  moodOn: { backgroundColor: palette.ink },
  moodText: { fontFamily: 'Inter_500Medium', fontSize: 14, lineHeight: 19, color: palette.ink },
  moodTextOn: { color: '#17131F' },
  search: {
    marginTop: 20,
    minHeight: 46,
    borderRadius: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    paddingHorizontal: 13,
    backgroundColor: 'rgba(255,255,255,0.09)',
  },
  searchInput: { flex: 1, paddingVertical: 10, fontFamily: 'Inter_400Regular', fontSize: 16, color: palette.ink },
  heading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 24, marginBottom: 6 },
  headingText: { fontFamily: 'Manrope_700Bold', fontSize: 20, lineHeight: 26, letterSpacing: -0.3, color: palette.ink },
  headingAction: { fontFamily: 'Inter_500Medium', fontSize: 15, lineHeight: 20, color: palette.primary },
  song: { minHeight: 62, flexDirection: 'row', alignItems: 'center', gap: 12 },
  pressed: { opacity: 0.6 },
  songArt: { width: 48, height: 48 },
  songText: { flex: 1, gap: 1 },
  songTitle: { fontFamily: 'Inter_500Medium', fontSize: 16, lineHeight: 21, color: palette.ink },
  songArtist: { fontFamily: 'Inter_400Regular', fontSize: 14, lineHeight: 19, color: palette.inkDim },
  mark: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.10)' },
  markOn: { backgroundColor: palette.primaryMid },
  empty: { paddingVertical: 40, textAlign: 'center', fontFamily: 'Inter_400Regular', fontSize: 15, lineHeight: 21, color: palette.inkMuted },
  done: { minHeight: 38, borderRadius: 19, paddingHorizontal: 17, justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.10)' },
  doneReady: { backgroundColor: palette.primaryMid },
  doneText: { fontFamily: 'Inter_600SemiBold', fontSize: 15, lineHeight: 20, color: palette.ink },
  doneTextOff: { color: palette.inkDim },
});
