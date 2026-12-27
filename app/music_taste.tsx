import React, { useState, useEffect, useRef } from 'react';
import { ActivityIndicator, BackHandler, Keyboard, ScrollView, StatusBar, StyleSheet, Text, TextInput, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, { useAnimatedScrollHandler, useSharedValue } from 'react-native-reanimated';
import * as Haptics from '@/src/utils/haptics';
import { EmptyState } from '@/src/components/ui/empty-state';
import { Alert, GlassCard, SheetButton } from '@/src/components/ui/glass';
import { IconButton } from '@/src/components/ui/icon-button';
import { MediaRow } from '@/src/components/ui/media-row';
import { PAGE_BAR_HEIGHT, PageBar } from '@/src/components/ui/page-bar';
import { PageBackground } from '@/src/components/ui/page-background';
import { PressScale } from '@/src/components/ui/press-scale';
import { SearchField } from '@/src/components/ui/search-field';
import { MUSIC_LANGUAGES, MUSIC_GENRES } from '@/src/data/music-taxonomy';
import { palette } from '@/src/design/tokens';
import { useSuggestedArtists } from '@/src/features/taste-profile/hooks/use-suggested-artists';
import { useTasteProfileStore } from '@/src/features/taste-profile/store/taste-profile.store';
import { OnboardingArtist } from '@/src/features/taste-profile/types/taste-profile';
import { usePlaybackInsets } from '@/src/hooks/use-playback-insets';
import { useScreenLayout } from '@/src/hooks/use-screen-layout';
import { musicService } from '@/src/services/api/music';

const PAD = 20;

const Chip = ({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) => (
  <PressScale
    onPress={onPress}
    style={[s.chip, selected && s.chipOn]}
    accessibilityRole="checkbox"
    accessibilityLabel={label}
    accessibilityState={{ checked: selected }}
  >
    <Text style={[s.chipText, selected && s.chipTextOn]}>{label}</Text>
  </PressScale>
);

export default function MusicTasteScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { bottomPadding } = usePlaybackInsets();
  const { gutter } = useScreenLayout();
  const profile = useTasteProfileStore();
  const scrollY = useSharedValue(0);
  const onScroll = useAnimatedScrollHandler((event) => {
    scrollY.value = event.contentOffset.y;
  });

  const [name, setName] = useState(profile.name);
  const [selectedLanguages, setSelectedLanguages] = useState<string[]>(profile.songLanguages);
  const [selectedGenres, setSelectedGenres] = useState<string[]>(profile.genres);
  const [favoriteArtists, setFavoriteArtists] = useState<OnboardingArtist[]>(profile.favoriteArtists);

  // Dedicated Search Mode state
  const [isSearchActive, setIsSearchActive] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<OnboardingArtist[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  const searchTimeoutRef = useRef<any>(null);

  // Handle hardware back button when Search Mode is open
  useEffect(() => {
    if (!isSearchActive) return;
    const backHandler = BackHandler.addEventListener('hardwareBackPress', () => {
      exitSearchMode();
      return true;
    });
    return () => backHandler.remove();
  }, [isSearchActive]);

  const enterSearchMode = () => {
    setIsSearchActive(true);
  };

  const exitSearchMode = () => {
    Keyboard.dismiss();
    setIsSearchActive(false);
    setSearchQuery('');
    setSearchResults([]);
  };

  // Debounced online artist search
  const handleSearchChange = (text: string) => {
    setSearchQuery(text);
    if (searchTimeoutRef.current) clearTimeout(searchTimeoutRef.current);

    if (!text.trim()) {
      setSearchResults([]);
      setIsSearching(false);
      return;
    }

    setIsSearching(true);
    searchTimeoutRef.current = setTimeout(async () => {
      try {
        const results = await musicService.searchArtists(text);
        if (results && results.length > 0) {
          const mapped: OnboardingArtist[] = results.map(r => ({
            id: r.id,
            name: r.title || r.artist || 'Unknown Artist',
            artworkUrl: r.art || undefined,
            source: 'search',
          }));
          setSearchResults(mapped);
        } else {
          setSearchResults([]);
        }
      } catch (err) {
        console.warn('[MusicTaste] Search error:', err);
      } finally {
        setIsSearching(false);
      }
    }, 300);
  };

  const toggleLanguage = (id: string) => {
    Haptics.selectionAsync();
    setSelectedLanguages(prev =>
      prev.includes(id) ? prev.filter(l => l !== id) : [...prev, id]
    );
  };

  const toggleGenre = (id: string) => {
    Haptics.selectionAsync();
    setSelectedGenres(prev =>
      prev.includes(id) ? prev.filter(g => g !== id) : [...prev, id]
    );
  };

  const removeArtist = (id: string, artistName: string) => {
    setFavoriteArtists(prev =>
      prev.filter(a => a.id !== id && a.name.toLowerCase() !== artistName.toLowerCase())
    );
  };

  const addArtist = (artist: OnboardingArtist) => {
    setFavoriteArtists(prev => {
      if (prev.some(a => a.id === artist.id || a.name.toLowerCase() === artist.name.toLowerCase())) {
        return prev;
      }
      return [...prev, artist];
    });
  };

  const { artists: suggestedArtists, loading: suggestionsLoading } = useSuggestedArtists(
    selectedLanguages,
    selectedGenres,
    isSearchActive
  );

  const handleSave = async () => {
    setIsSaving(true);
    try {
      await profile.updateProfile({
        name: name.trim() || 'Music Lover',
        songLanguages: selectedLanguages.length > 0 ? selectedLanguages : ['english'],
        genres: selectedGenres,
        favoriteArtists,
      });
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      Alert.alert('Saved', 'Home will follow your new choices.', [
        { text: 'OK', onPress: () => router.back() },
      ]);
    } catch (e) {
      console.warn('[MusicTaste] Save error:', e);
      Alert.alert("Couldn't Save", 'Your changes are still here. Please try again.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleReset = () => {
    Alert.alert(
      'Start Over?',
      'This clears your name, languages, genres and artists, then asks for them again. Your playlists, downloads and history stay.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Start Over',
          style: 'destructive',
          onPress: async () => {
            try {
              await profile.resetProfile();
              Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
              router.replace('/onboarding');
            } catch (err) {
              console.warn('[MusicTaste] Reset error:', err);
            }
          },
        },
      ]
    );
  };

  const isFavorite = (artist: OnboardingArtist) =>
    favoriteArtists.some(a => a.id === artist.id || a.name.toLowerCase() === artist.name.toLowerCase());

  if (isSearchActive) {
    const typed = searchQuery.trim().length > 0;
    const shown = typed ? searchResults : suggestedArtists;
    const busy = typed ? isSearching : suggestionsLoading;
    return (
      <View style={s.root}>
        <StatusBar barStyle="light-content" translucent backgroundColor="transparent" />
        <PageBackground />
        <View style={[s.searchBar, { paddingTop: insets.top + 10 }]}>
          <SearchField
            autoFocus
            containerStyle={s.fill}
            autoCapitalize="words"
            placeholder="Search for an artist"
            value={searchQuery}
            onChangeText={handleSearchChange}
          />
          <PressScale onPress={exitSearchMode} haptic={Haptics.ImpactFeedbackStyle.Light} style={s.done} accessibilityRole="button" accessibilityLabel="Done">
            <Text style={s.doneText}>Done</Text>
          </PressScale>
        </View>
        <ScrollView
          contentContainerStyle={{ paddingHorizontal: PAD, paddingBottom: insets.bottom + 40 }}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          showsVerticalScrollIndicator={false}
        >
          <View style={s.resultsTitle}>
            <Text style={s.section} accessibilityRole="header">{typed ? 'Artists' : 'Suggested'}</Text>
            {busy && <ActivityIndicator size="small" color={palette.inkMuted} />}
          </View>
          {shown.map(artist => {
            const added = isFavorite(artist);
            return (
              <MediaRow
                key={artist.id || artist.name}
                kind="artist"
                size={54}
                title={artist.name}
                artwork={artist.artworkUrl ? { uri: artist.artworkUrl } : undefined}
              >
                <IconButton
                  icon={added ? 'checkmark-circle' : 'add-circle-outline'}
                  size={26}
                  color={added ? palette.primary : palette.ink}
                  selected={added}
                  label={added ? `Remove ${artist.name}` : `Add ${artist.name}`}
                  onPress={() => (added ? removeArtist(artist.id, artist.name) : addArtist(artist))}
                />
              </MediaRow>
            );
          })}
          {typed && !busy && shown.length === 0 && (
            <EmptyState icon="search" title="No Artists Found" text="Check the spelling or try another name." />
          )}
        </ScrollView>
      </View>
    );
  }

  return (
    <View style={s.root}>
      <StatusBar barStyle="light-content" translucent backgroundColor="transparent" />
      <PageBackground />
      <Animated.ScrollView
        onScroll={onScroll}
        scrollEventThrottle={16}
        contentContainerStyle={{ paddingHorizontal: gutter, paddingTop: insets.top + PAGE_BAR_HEIGHT + 6, paddingBottom: bottomPadding }}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets
      >
        <Text style={s.title} accessibilityRole="header">Music Taste</Text>
        <Text style={s.intro}>Home and autoplay start from what you choose here.</Text>

        <Text style={[s.section, s.gap]} accessibilityRole="header">Your Name</Text>
        <GlassCard radius={18} style={s.nameBox}>
          <TextInput
            style={s.nameInput}
            value={name}
            onChangeText={setName}
            placeholder="Your name"
            placeholderTextColor={palette.inkMuted}
            accessibilityLabel="Your name"
            selectionColor={palette.primary}
            maxLength={30}
          />
        </GlassCard>

        <Text style={[s.section, s.gap]} accessibilityRole="header">Artists</Text>
        {favoriteArtists.map(artist => (
          <MediaRow
            key={artist.id || artist.name}
            kind="artist"
            size={48}
            title={artist.name}
            artwork={artist.artworkUrl ? { uri: artist.artworkUrl } : undefined}
          >
            <IconButton
              icon="close"
              color={palette.inkMuted}
              haptic={Haptics.ImpactFeedbackStyle.Medium}
              label={`Remove ${artist.name}`}
              onPress={() => removeArtist(artist.id, artist.name)}
            />
          </MediaRow>
        ))}
        <View style={s.add}>
          <SheetButton label="Add Artists" onPress={enterSearchMode} />
        </View>

        <Text style={[s.section, s.gap]} accessibilityRole="header">Languages</Text>
        <View style={s.chips}>
          {MUSIC_LANGUAGES.map(lang => (
            <Chip key={lang.id} label={lang.name} selected={selectedLanguages.includes(lang.id)} onPress={() => toggleLanguage(lang.id)} />
          ))}
        </View>

        <Text style={[s.section, s.gap]} accessibilityRole="header">Genres</Text>
        <View style={s.chips}>
          {MUSIC_GENRES.map(genre => (
            <Chip key={genre.id} label={genre.name} selected={selectedGenres.includes(genre.id)} onPress={() => toggleGenre(genre.id)} />
          ))}
        </View>

        <View style={s.reset}>
          <SheetButton kind="destructive" label="Start Over" onPress={handleReset} />
        </View>
      </Animated.ScrollView>
      <PageBar
        title="Music Taste"
        scrollY={scrollY}
        titleAt={36}
        right={
          <PressScale
            onPress={handleSave}
            disabled={isSaving}
            haptic={Haptics.ImpactFeedbackStyle.Medium}
            style={s.save}
            accessibilityRole="button"
            accessibilityLabel="Save"
            accessibilityState={{ busy: isSaving }}
          >
            {isSaving ? <ActivityIndicator size="small" color="#17131F" /> : <Text style={s.saveText}>Save</Text>}
          </PressScale>
        }
      />
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: palette.background },
  fill: { flex: 1 },
  title: { fontFamily: 'Manrope_700Bold', fontSize: 34, letterSpacing: -0.8, color: palette.ink },
  intro: { fontFamily: 'Inter_400Regular', fontSize: 15, lineHeight: 21, color: palette.inkMuted, marginTop: 4 },
  section: { fontFamily: 'Manrope_700Bold', fontSize: 20, letterSpacing: -0.4, color: palette.ink },
  gap: { marginTop: 30, marginBottom: 10 },
  nameBox: { paddingHorizontal: 16 },
  nameInput: { minHeight: 52, fontFamily: 'Inter_400Regular', fontSize: 17, color: palette.ink },
  add: { marginTop: 8 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 9 },
  chip: { minHeight: 42, justifyContent: 'center', paddingHorizontal: 17, borderRadius: 21, backgroundColor: 'rgba(255,255,255,0.09)' },
  chipOn: { backgroundColor: palette.ink },
  chipText: { fontFamily: 'Inter_500Medium', fontSize: 15, color: palette.ink },
  chipTextOn: { color: '#17131F' },
  reset: { marginTop: 40 },
  save: { minWidth: 68, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center', backgroundColor: palette.ink },
  saveText: { fontFamily: 'Inter_600SemiBold', fontSize: 15, color: '#17131F' },
  searchBar: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: PAD, paddingBottom: 6 },
  done: { minHeight: 46, justifyContent: 'center', paddingHorizontal: 8 },
  doneText: { fontFamily: 'Inter_600SemiBold', fontSize: 16, color: palette.ink },
  resultsTitle: { minHeight: 32, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 18, marginBottom: 6 },
});
