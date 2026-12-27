import { useMusic } from "@/src/context/MusicContext";
import { PlayerTrack } from "@/src/features/player/types/player";
import { usePlayerStore } from "@/src/features/player/store/player.store";
import { useRecentSearchStore } from "@/src/features/search/store/recent-search.store";
import { RecentSearchItem } from "@/src/features/search/types/recent-search";
import { useSearch } from "@/src/hooks/use-search";
import { getTrackDurationSeconds } from "@/src/utils/time";
import { useMusicNavigation } from "@/src/navigation/music-navigation";
import { useBackHandler, BackPriority } from "@/src/navigation/back";
import { MusicTrack } from "@/src/types/music";
import * as Haptics from '@/src/utils/haptics';
import { useLocalSearchParams, useNavigation } from "expo-router";
import { FlashList } from "@shopify/flash-list";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ScrollPhysics } from "@/src/design/scroll-physics";
import {
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  View,
  Keyboard,
  InteractionManager,
  DeviceEventEmitter,
} from "react-native";
import { useScrollToTopOnTabPress } from "@/src/hooks/use-scroll-to-top";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { usePlaybackInsets } from "@/src/hooks/use-playback-insets";
import { useScreenLayout } from "@/src/hooks/use-screen-layout";
import { EmptyState } from '@/src/components/ui/empty-state';
import { IconButton } from '@/src/components/ui/icon-button';
import { MediaRow } from '@/src/components/ui/media-row';
import { PageBackground } from '@/src/components/ui/page-background';
import { PressScale } from '@/src/components/ui/press-scale';
import { SearchField } from '@/src/components/ui/search-field';
import { SegmentedTabs } from '@/src/components/ui/segmented-tabs';
import { Skeleton } from '@/src/components/ui/skeleton';
import {
  ArtistRow,
  CollectionTile,
  SEARCH_PAD,
  SectionTitle,
  SongRow,
  TopResultCard,
} from '@/src/components/search/search-results';
import { resolveArtwork } from '@/src/features/player/utils/artwork-resolver';
import { palette } from '@/src/design/tokens';

// ─── MAIN SCREEN ──────────────────────────────────────────────────────────────

const SEARCH_CATEGORIES = ["All", "Songs", "Artists", "Albums", "Playlists"];
const RECENT_KIND: Record<string, string> = { song: "Song", artist: "Artist", album: "Album" };

export default function SearchScreen() {
  const scrollRef = useRef<any>(null);
  useScrollToTopOnTabPress(scrollRef);
  const insets = useSafeAreaInsets();
  const { bottomPadding } = usePlaybackInsets();
  const { gutter } = useScreenLayout();
  const { goNowPlaying, goArtist, goArtistByName, goAlbum } =
    useMusicNavigation("search");
  const { setQueue, playNext, addToQueue } = useMusic();
  const setActiveContext = usePlayerStore((s) => s.setActiveContext);

  const { query: initialQuery } = useLocalSearchParams<{ query?: string }>();
  const { query, setQuery, results, isLoading, isEnriching, error, refresh } = useSearch(
    initialQuery || "",
  );

  const [localQuery, setLocalQuery] = useState(query);

  const handleQueryChange = useCallback((text: string) => {
    setLocalQuery(text);
    setQuery(text);
  }, [setQuery]);

  useEffect(() => {
    setLocalQuery(query);
  }, [query]);

  const {
    recentSearches,
    loadRecentSearches,
    addRecentSearch,
    removeRecentSearch,
    clearRecentSearches,
  } = useRecentSearchStore();

  useEffect(() => {
    loadRecentSearches();
  }, [loadRecentSearches]);

  const [activeCategory, setActiveCategory] = useState("All");
  const inputRef = useRef<TextInput>(null);
  const navigation = useNavigation();

  // Focus search text input and show keyboard when tapping search tab while already on search
  useEffect(() => {
    const handleFocus = () => {
      setTimeout(() => {
        inputRef.current?.focus();
      }, 50);
    };

    const unsubDevice = DeviceEventEmitter.addListener('AURA_FOCUS_SEARCH_INPUT', handleFocus);

    if (!navigation) {
      return () => {
        unsubDevice.remove();
      };
    }

    const handleTabPress = () => {
      if (navigation.isFocused()) {
        handleFocus();
      }
    };

    const unsubCurrent = navigation.addListener("tabPress" as any, handleTabPress);
    const parent = navigation.getParent();
    const unsubParent = parent ? parent.addListener("tabPress" as any, handleTabPress) : undefined;

    return () => {
      unsubDevice.remove();
      unsubCurrent();
      unsubParent?.();
    };
  }, [navigation]);

  // ── Search focus state — slide search bar for keyboard ──────────────────
  const [isFocused, setIsFocused] = useState(false);

  useBackHandler({
    id: 'search-keyboard-dismiss',
    enabled: isFocused,
    priority: BackPriority.KEYBOARD_DISMISS,
    onBack: useCallback(() => {
      Keyboard.dismiss();
      inputRef.current?.blur();
      return true;
    }, [])
  });

  const createPlayerTrack = useCallback(
    (track: any): PlayerTrack => {
      const displayArtist = track.artist || track.artistName || track.author || "Unknown Artist";
      const displayAlbum = track.album || track.albumName || "";
      const displayAlbumId = track.albumId || track.albumBrowseId || "";
      const displayArtistId = track.artistId || track.channelId || "";
      const displayArt = track.art || track.thumbnail || track.artworkUrl || "";
      const durationSec = getTrackDurationSeconds(track);

      return {
        id: track.id || track.videoId,
        title: track.title ?? "",
        artist: displayArtist,
        art: displayArt,
        url: track.url || "",
        duration: durationSec,
        dominantColors: [palette.primary, palette.primaryMid],
        album: displayAlbum,
        albumId: displayAlbumId,
        artistId: displayArtistId,
      };
    },
    [],
  );

  const handlePlay = useCallback(
    async (track: MusicTrack, contextList?: MusicTrack[]) => {
      Keyboard.dismiss();
      if (!track?.id) return;
      const initialPlayerTrack = createPlayerTrack(track);

      // 1. If explicit contextList is provided (e.g. restoring saved search history queue)
      if (contextList && contextList.length > 0) {
        const playerTracks = contextList.map((t) => createPlayerTrack(t));
        const startIndex = playerTracks.findIndex((t) => t.id === track.id);
        setActiveContext({ type: "search", id: query });
        await setQueue(playerTracks, startIndex !== -1 ? startIndex : 0, {
          sourceId: query,
          sourceType: "search",
          generatedAt: Date.now()
        });
        return contextList;
      }

      // 2. Direct Search Play: Start the selected song immediately!
      // Do NOT dump the raw search results list into the queue.
      setActiveContext({ type: "search", id: query });
      await setQueue([initialPlayerTrack], 0, {
        sourceId: query,
        sourceType: "search",
        seedTrackId: track.id,
        generatedAt: Date.now()
      });

      // 3. Asynchronously generate the Vibe Continuation Queue in the background
      InteractionManager.runAfterInteractions(() => {
        const { AutoplayRadio } = require('@/src/features/player/services/autoplay-radio');
        AutoplayRadio.generateContinuationQueue(initialPlayerTrack)
          .then((continuationTracks: PlayerTrack[]) => {
            const currentStore = usePlayerStore.getState();
            if (currentStore.currentTrack?.id !== initialPlayerTrack.id) {
              console.log(`[SearchPlay] Discarding stale vibe queue for "${track.title}" because current track is now "${currentStore.currentTrack?.title}"`);
              return;
            }
            if (continuationTracks && continuationTracks.length > 0) {
              console.log(`[SearchPlay] Appended ${continuationTracks.length} vibe tracks for seed "${track.title}"`);
              currentStore.appendQueue(continuationTracks);
            }
          })
          .catch((err: any) => {
            console.warn('[SearchPlay] Vibe queue generation error:', err);
          });
      });

      return [track];
    },
    [setQueue, createPlayerTrack, setActiveContext, query],
  );

  const handlePlaySong = useCallback(
    async (song: any) => {
      Keyboard.dismiss();
      const displayArtist = song.artist || song.artistName || song.author || "Unknown Artist";
      const displayAlbum = song.album || song.albumName || "";
      const displayAlbumId = song.albumId || "";
      const displayArtistId = song.artistId || "";
      const displayArt = song.art || song.thumbnail || song.artworkUrl || "";

      // Play and get the queue context used
      const playedQueue = await handlePlay({
        id: song.id || song.videoId,
        title: song.title,
        artist: displayArtist,
        artistName: song.artistName || song.artist,
        artistId: displayArtistId,
        album: displayAlbum,
        albumName: song.albumName || song.album,
        albumId: displayAlbumId,
        art: displayArt,
        thumbnail: displayArt,
        duration: getTrackDurationSeconds(song),
      } as any);

      if (playedQueue) {
        // Add to recent with original context for restoration
        addRecentSearch({
          id: song.id || song.videoId,
          type: "song",
          title: song.title,
          subtitle: displayArtist,
          thumbnail: displayArt,
          data: song,
          queueTracks: playedQueue,
        });
      }
    },
    [addRecentSearch, handlePlay],
  );

  const handlePressArtist = useCallback(
    (artist: any) => {
      Keyboard.dismiss();
      addRecentSearch({
        id: artist.id,
        type: "artist",
        title: artist.name || artist.title,
        subtitle: "Artist",
        thumbnail: artist.art || artist.thumbnail || "",
        data: artist,
      });
      goArtist(artist.id);
    },
    [addRecentSearch, goArtist],
  );

  const handlePressAlbum = useCallback(
    (album: any) => {
      Keyboard.dismiss();
      addRecentSearch({
        id: album.id,
        type: "album",
        title: album.title,
        subtitle: album.artist || "Album",
        thumbnail: album.art || album.thumbnail || "",
        data: album,
      });
      goAlbum(album.id);
    },
    [addRecentSearch, goAlbum],
  );

  const handleRecentPress = useCallback(
    async (item: RecentSearchItem) => {
      Keyboard.dismiss();
      if (item.type === "song")
        handlePlay(
          {
            id: item.id,
            title: item.title,
            artist: item.subtitle || "",
            art: item.thumbnail,
          },
          item.queueTracks,
        );
      else if (item.type === "artist") goArtist(item.id);
      else if (item.type === "album") goAlbum(item.id);
    },
    [handlePlay, goArtist, goAlbum],
  );

  // Derived results
  const hasResults =
    !results?.isEmpty &&
    ((results?.songs?.length ?? 0) > 0 ||
      (results?.artists?.length ?? 0) > 0 ||
      (results?.albums?.length ?? 0) > 0 ||
      (results?.playlists?.length ?? 0) > 0 ||
      !!results?.topResult);

  const topResult = results?.topResult;
  const remainingSongs = results?.songs || [];
  const filteredArtists = results?.artists || [];
  const filteredAlbums = results?.albums || [];
  const filteredPlaylists = results?.playlists || [];

  const categoryFilteredSongs = useMemo(() => {
    if (activeCategory !== "All" && activeCategory !== "Songs") return [];
    if (topResult && topResult.type === "SONG")
      return remainingSongs.filter((s) => s.id !== topResult.id);
    return remainingSongs;
  }, [activeCategory, remainingSongs, topResult]);

  const categoryFilteredArtists = useMemo(() => {
    if (activeCategory !== "All" && activeCategory !== "Artists") return [];
    if (topResult && topResult.type === "ARTIST")
      return filteredArtists.filter((a) => a.id !== topResult.id);
    return filteredArtists;
  }, [activeCategory, filteredArtists, topResult]);

  const categoryFilteredAlbums = useMemo(() => {
    if (activeCategory !== "All" && activeCategory !== "Albums") return [];
    if (topResult && topResult.type === "ALBUM")
      return filteredAlbums.filter((a) => a.id !== topResult.id);
    return filteredAlbums;
  }, [activeCategory, filteredAlbums, topResult]);

  const categoryFilteredPlaylists = useMemo(() => {
    if (activeCategory !== "All" && activeCategory !== "Playlists") return [];
    if (topResult && topResult.type === "PLAYLIST")
      return filteredPlaylists.filter((p) => p.id !== topResult.id);
    return filteredPlaylists;
  }, [activeCategory, filteredPlaylists, topResult]);

  const showTopResult =
    !!topResult && (activeCategory === "All" ||
      (activeCategory === "Songs" && topResult.type === "SONG") ||
      (activeCategory === "Artists" && topResult.type === "ARTIST") ||
      (activeCategory === "Albums" && topResult.type === "ALBUM") ||
      (activeCategory === "Playlists" && topResult.type === "PLAYLIST"));

  const showSongs = activeCategory === "All" || activeCategory === "Songs";
  const showArtists = activeCategory === "All" || activeCategory === "Artists";
  const showAlbums = activeCategory === "All" || activeCategory === "Albums";
  const showPlaylists = activeCategory === "All" || activeCategory === "Playlists";

  const chunkedAlbums = useMemo(() => {
    const chunks = [];
    for (let i = 0; i < categoryFilteredAlbums.length; i += 2) {
      chunks.push(categoryFilteredAlbums.slice(i, i + 2));
    }
    return chunks;
  }, [categoryFilteredAlbums]);

  const chunkedPlaylists = useMemo(() => {
    const chunks = [];
    for (let i = 0; i < categoryFilteredPlaylists.length; i += 2) {
      chunks.push(categoryFilteredPlaylists.slice(i, i + 2));
    }
    return chunks;
  }, [categoryFilteredPlaylists]);

  const listData = useMemo(() => {
    const list = [];
    
    if (query.length === 0) {
      if (recentSearches.length > 0) {
        list.push({ id: 'recent_searches', type: 'recent_searches', data: recentSearches });
      } else {
        list.push({ id: 'empty_recent', type: 'empty_recent' });
      }
    } else {
      if (isLoading) {
        list.push({ id: 'loading_skeleton', type: 'loading_skeleton' });
      } else if (error) {
        list.push({ id: 'error_state', type: 'error_state', error });
      } else if (!hasResults) {
        list.push({ id: 'no_results', type: 'no_results', query, isOffline: results?.isOffline, isUnreachable: results?.isUnreachable });
      } else {
        list.push({ id: 'results_label', type: 'results_label', query, isOffline: results?.isOffline, isUnreachable: results?.isUnreachable, isEnriching });
        
        if (showTopResult && topResult) {
          list.push({ id: 'top_result', type: 'top_result', data: topResult });
        }
        
        // Section order determined dynamically by Search Intent Engine
        const sectionOrder = results?.sectionOrder || ['topResult', 'songs', 'artists', 'albums', 'playlists'];

        sectionOrder.forEach(sec => {
          if (sec === 'songs' && showSongs && categoryFilteredSongs.length > 0) {
            const isSongTop = topResult && topResult.type === 'SONG';
            list.push({
              id: 'songs_header',
              type: 'section_header',
              title: showTopResult && isSongTop ? "Related Songs" : "Songs"
            });
            categoryFilteredSongs.forEach((song, idx) => {
              list.push({ id: `song-${song.id}-${idx}`, type: 'song_row', song, idx });
            });
          } else if (sec === 'artists' && showArtists && categoryFilteredArtists.length > 0) {
            list.push({ id: 'artists_header', type: 'section_header', title: 'Artists' });
            categoryFilteredArtists.forEach((artist, idx) => {
              list.push({ id: `artist-${artist.id}-${idx}`, type: 'artist_row', artist, idx });
            });
          } else if (sec === 'albums' && showAlbums && categoryFilteredAlbums.length > 0) {
            list.push({ id: 'albums_header', type: 'section_header', title: 'Albums' });
            chunkedAlbums.forEach((chunk, idx) => {
              list.push({ id: `album-row-${idx}`, type: 'album_row', albums: chunk, idx });
            });
          } else if (sec === 'playlists' && showPlaylists && categoryFilteredPlaylists.length > 0) {
            list.push({ id: 'playlists_header', type: 'section_header', title: 'Playlists' });
            chunkedPlaylists.forEach((chunk, idx) => {
              list.push({ id: `playlist-row-${idx}`, type: 'playlist_row', playlists: chunk, idx });
            });
          }
        });
      }
    }
    
    return list;
  }, [
    query,
    recentSearches,
    isLoading,
    error,
    hasResults,
    showTopResult,
    topResult,
    showSongs,
    categoryFilteredSongs,
    showArtists,
    categoryFilteredArtists,
    showAlbums,
    chunkedAlbums,
    showPlaylists,
    categoryFilteredPlaylists,
    chunkedPlaylists,
    results?.sectionOrder,
    results?.isOffline,
    results?.isUnreachable,
    isEnriching
  ]);

  const renderSearchItem = useCallback(({ item }: any) => {
    switch (item.type) {
      case 'recent_searches':
        return (
          <View>
            <SectionTitle
              title="Recently Searched"
              right={
                <PressScale
                  haptic={Haptics.ImpactFeedbackStyle.Medium}
                  onPress={clearRecentSearches}
                  hitSlop={12}
                  accessibilityRole="button"
                  accessibilityLabel="Clear all recent searches"
                >
                  <Text style={s.clear}>Clear</Text>
                </PressScale>
              }
            />
            {item.data.map((recent: RecentSearchItem) => (
              <MediaRow
                key={recent.id}
                title={recent.title}
                subtitle={RECENT_KIND[recent.type] === recent.subtitle || !recent.subtitle ? RECENT_KIND[recent.type] : `${RECENT_KIND[recent.type]} · ${recent.subtitle}`}
                kind={recent.type === 'artist' || recent.type === 'album' ? recent.type : 'song'}
                artwork={resolveArtwork({ art: recent.thumbnail, thumbnail: recent.thumbnail }, 'card')}
                onPress={() => handleRecentPress(recent)}
              >
                <IconButton
                  icon="close"
                  size={18}
                  color={palette.inkDim}
                  label={`Remove ${recent.title} from recent searches`}
                  onPress={() => removeRecentSearch(recent.id)}
                />
              </MediaRow>
            ))}
          </View>
        );
      case 'empty_recent':
        return <EmptyState icon="search" title="Find Your Music" text="Search for songs, artists, albums and playlists." />;
      case 'loading_skeleton':
        return (
          <View style={s.loading} accessibilityLabel="Searching" accessible>
            <Skeleton width="100%" height={112} radius={22} />
            {[0.62, 0.48, 0.7, 0.55, 0.66].map((share) => (
              <View key={share} style={s.loadingRow}>
                <Skeleton width={50} height={50} radius={10} />
                <View style={s.loadingText}>
                  <Skeleton width={`${share * 100}%`} height={14} />
                  <Skeleton width={`${share * 60}%`} height={12} />
                </View>
              </View>
            ))}
          </View>
        );
      case 'error_state':
        return (
          <EmptyState
            icon="cloud-offline-outline"
            title="Couldn't Search"
            text={item.error}
            action={{ label: 'Try Again', onPress: refresh }}
          />
        );
      case 'no_results':
        return (
          <EmptyState
            icon={item.isOffline || item.isUnreachable ? 'cloud-offline-outline' : 'search'}
            title={item.isOffline ? "You're Offline" : item.isUnreachable ? "Couldn't Reach YouTube Music" : 'No Results'}
            text={item.isOffline
              ? `Nothing saved on this phone matches “${item.query}”. The search will run again when you're connected.`
              : item.isUnreachable
                ? 'Your connection may be slow, or something on this network is blocking it. Try again, or switch between Wi-Fi and mobile data.'
                : `Nothing matches “${item.query}”. Check the spelling or try another search.`}
            action={item.isOffline || item.isUnreachable ? { label: 'Try Again', onPress: refresh } : undefined}
          />
        );
      case 'results_label':
        return item.isOffline || item.isUnreachable || item.isEnriching ? (
          <Text style={s.offline} accessibilityLiveRegion="polite">
            {item.isOffline
              ? "You're offline. Showing music saved on this phone."
              : item.isUnreachable
                ? "Couldn't reach YouTube Music. Showing music saved on this phone."
                : 'Showing music saved on this phone while more loads.'}
          </Text>
        ) : null;
      case 'top_result':
        return (
          <TopResultCard
            item={item.data}
            onPlay={handlePlaySong}
            onOpenArtist={handlePressArtist}
            onOpenCollection={handlePressAlbum}
          />
        );
      case 'section_header':
        return <SectionTitle title={item.title} />;
      case 'song_row':
        return <SongRow song={item.song} onPlay={handlePlaySong} />;
      case 'artist_row':
        return (
          <ArtistRow
            artist={{
              id: item.artist.id || item.artist.browseId,
              name: item.artist.title || item.artist.artistName || item.artist.name || "Unknown Artist",
              art: item.artist.thumbnail || item.artist.art || "",
              thumbnail: item.artist.thumbnail || item.artist.art || "",
              followers: item.artist.subscribers || item.artist.subtitle || "Artist",
            }}
            onPress={() => handlePressArtist(item.artist)}
          />
        );
      case 'album_row':
      case 'playlist_row': {
        const isAlbum = item.type === 'album_row';
        return (
          <View style={s.tiles}>
            {(isAlbum ? item.albums : item.playlists).map((collection: any) => (
              <CollectionTile
                key={collection.id || collection.browseId}
                kind={isAlbum ? 'album' : 'playlist'}
                item={{ ...collection, art: collection.thumbnail || collection.art || "" }}
                subtitle={collection.artistName || collection.artist || (isAlbum ? "" : collection.subtitle)}
                onPress={() => handlePressAlbum(collection)}
              />
            ))}
          </View>
        );
      }
      default:
        return null;
    }
  }, [
    clearRecentSearches,
    removeRecentSearch,
    handleRecentPress,
    handlePlaySong,
    handlePressArtist,
    handlePressAlbum,
    query,
    setQuery
  ]);

  return (
    <View style={s.root}>
      <StatusBar barStyle="light-content" translucent backgroundColor="transparent" />
      <PageBackground />

      <View style={[s.top, { paddingHorizontal: gutter, paddingTop: insets.top + 18 }]}>
        <Text style={s.title} accessibilityRole="header">Search</Text>
        <SearchField
          ref={inputRef}
          placeholder="Songs, artists and albums"
          value={localQuery}
          onChangeText={handleQueryChange}
          onFocus={() => setIsFocused(true)}
          onBlur={() => setIsFocused(false)}
        />
        {query.trim().length > 0 && (
          <SegmentedTabs
            tabs={SEARCH_CATEGORIES}
            selected={activeCategory}
            onSelect={setActiveCategory}
            inset={SEARCH_PAD}
            style={s.tabs}
          />
        )}
      </View>

      <FlashList
        ref={scrollRef}
        data={listData}
        renderItem={renderSearchItem}
        keyExtractor={(item) => item.id}
        getItemType={(item) => item.type}
        contentContainerStyle={{ paddingHorizontal: gutter, paddingBottom: bottomPadding }}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        onScrollBeginDrag={Keyboard.dismiss}
        {...ScrollPhysics.STANDARD}
      />
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: palette.background },
  top: { paddingHorizontal: SEARCH_PAD, paddingBottom: 8 },
  title: { fontFamily: "Manrope_700Bold", fontSize: 34, letterSpacing: -0.8, color: palette.ink, marginBottom: 14 },
  tabs: { marginHorizontal: -SEARCH_PAD, marginTop: 14 },
  clear: { fontFamily: "Inter_500Medium", fontSize: 15, color: palette.inkMuted },
  offline: { fontFamily: "Inter_400Regular", fontSize: 14, color: palette.inkMuted, marginTop: 14 },
  loading: { paddingTop: 16 },
  loadingRow: { flexDirection: "row", alignItems: "center", gap: 13, height: 66, marginTop: 6 },
  loadingText: { flex: 1, gap: 8 },
  tiles: { flexDirection: "row", gap: 14, marginBottom: 20, marginTop: 4 },
});
