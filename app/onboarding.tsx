import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  BackHandler,
  Keyboard,
  KeyboardAvoidingView,
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { Ionicons } from '@expo/vector-icons';
import Animated, {
  FadeIn,
  FadeOut,
  LinearTransition,
  ZoomIn,
  ZoomOut,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ArtistChoice, ArtistPlaceholder, ChoiceTile } from '@/src/components/onboarding/choices';
import { ArtistOrbit, LevelBars, RisingText, riseIn } from '@/src/components/onboarding/motion';
import { OnboardingBackdrop } from '@/src/components/onboarding/OnboardingBackdrop';
import { AuraArtwork } from '@/src/components/ui/aura-artwork';
import { AuraLogoSvg } from '@/src/components/ui/AuraLogoSvg';
import { Alert } from '@/src/components/ui/glass';
import { PressScale } from '@/src/components/ui/press-scale';
import { WelcomeStrokeSvg } from '@/src/components/ui/WelcomeStrokeSvg';
import { MUSIC_GENRES, MUSIC_LANGUAGES } from '@/src/data/music-taxonomy';
import { palette } from '@/src/design/tokens';
import { useRecommendationsStore } from '@/src/features/recommendations/store/recommendations.store';
import { useRelatedArtists } from '@/src/features/taste-profile/hooks/use-related-artists';
import { useSuggestedArtists } from '@/src/features/taste-profile/hooks/use-suggested-artists';
import { discoverArtists } from '@/src/features/taste-profile/services/dynamic-artist-discovery.service';
import { useTasteProfileStore } from '@/src/features/taste-profile/store/taste-profile.store';
import type { OnboardingArtist } from '@/src/features/taste-profile/types/taste-profile';
import { deviceLanguage } from '@/src/features/taste-profile/utils/device-language';
import { sameArtist, weaveRelated } from '@/src/features/taste-profile/utils/related-artists';
import { useReducedMotionPreference } from '@/src/hooks/use-accessibility-preferences';
import { useScreenLayout } from '@/src/hooks/use-screen-layout';
import { musicService } from '@/src/services/api/music';
import { LocalBackupMetadata, LocalBackupService } from '@/src/services/local-backup.service';
import { askForStartupPermissions } from '@/src/services/startup-permissions';
import * as Haptics from '@/src/utils/haptics';

const WEBSITE = 'https://listenwith-auramusic.vercel.app/';
const MAX_ARTISTS = 15;
const EDGE = 24;
const NO_ARTISTS: OnboardingArtist[] = [];

const STEPS = ['HELLO', 'ABOUT', 'RESTORE', 'NAME', 'LANGUAGES', 'GENRES', 'ARTISTS', 'WELCOME', 'OPENING'] as const;
type Step = (typeof STEPS)[number];
/** The steps counted by the progress bar. */
const SETUP: Step[] = ['NAME', 'LANGUAGES', 'GENRES', 'ARTISTS'];

const FEATURES = [
  { icon: 'musical-notes', title: 'Free, with no ads', text: 'Every song, from start to finish.' },
  { icon: 'arrow-down-circle', title: 'Yours offline', text: 'Download songs, or play the ones already on your phone.' },
  { icon: 'heart', title: 'Shaped by your taste', text: 'Home grows with what you listen to.' },
  { icon: 'lock-closed', title: 'Private', text: 'Your library and history stay on this device.' },
] as const;

const count = (total: number | undefined, thing: string) => `${total || 0} ${thing}${total === 1 ? '' : 's'}`;

function Heading({ title, text, reduceMotion }: { title: string; text?: string; reduceMotion: boolean }) {
  return (
    <View style={styles.heading}>
      <RisingText text={title} style={styles.title} reduceMotion={reduceMotion} />
      {!!text && (
        <Animated.View entering={riseIn(4, reduceMotion, { from: 14 })}>
          <Text style={styles.subtitle} maxFontSizeMultiplier={1.4}>{text}</Text>
        </Animated.View>
      )}
    </View>
  );
}

function Progress({ at, reduceMotion }: { at: number; reduceMotion: boolean }) {
  const filled = useSharedValue(at);
  useEffect(() => {
    filled.value = reduceMotion ? at : withSpring(at, { damping: 30, stiffness: 220 });
  }, [at, filled, reduceMotion]);
  const bar = useAnimatedStyle(() => ({ width: `${(filled.value / SETUP.length) * 100}%` }));
  return (
    <View
      style={styles.track}
      accessibilityRole="progressbar"
      accessibilityLabel={`Step ${at} of ${SETUP.length}`}
      accessibilityValue={{ min: 0, max: SETUP.length, now: at }}
    >
      <Animated.View style={[styles.trackFill, bar]} />
    </View>
  );
}

export default function OnboardingScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { width, height } = useScreenLayout();
  const reduceMotion = useReducedMotionPreference();

  const [step, setStep] = useState<Step>('HELLO');
  const [name, setName] = useState('');
  const [languages, setLanguages] = useState<string[]>(() => [deviceLanguage()]);
  const [genres, setGenres] = useState<string[]>([]);
  const [artists, setArtists] = useState<OnboardingArtist[]>([]);
  const [restoring, setRestoring] = useState(false);

  useEffect(() => {
    SplashScreen.hideAsync().catch(() => undefined);
  }, []);

  // ── Moving between steps ──────────────────────────────────────────────────
  // Which way the pages slide: read as each one enters and leaves
  const direction = useSharedValue(1);
  const goTo = useCallback((next: Step) => {
    direction.value = STEPS.indexOf(next) >= STEPS.indexOf(step) ? 1 : -1;
    Keyboard.dismiss();
    setStep(next);
  }, [direction, step]);
  const index = STEPS.indexOf(step);
  const canGoBack = index > 0 && step !== 'OPENING';
  const back = useCallback(() => {
    if (canGoBack) goTo(STEPS[index - 1]);
  }, [canGoBack, goTo, index]);

  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (step === 'HELLO') return false;
      back();
      return true;
    });
    return () => subscription.remove();
  }, [back, step]);

  const enter = () => {
    'worklet';
    return {
      initialValues: { opacity: 0, transform: [{ translateX: reduceMotion ? 0 : 64 * direction.value }] },
      animations: {
        opacity: withTiming(1, { duration: 280 }),
        transform: [{ translateX: withSpring(0, { damping: 32, stiffness: 240 }) }],
      },
    };
  };
  const leave = () => {
    'worklet';
    return {
      initialValues: { opacity: 1, transform: [{ translateX: 0 }] },
      animations: {
        opacity: withTiming(0, { duration: 170 }),
        transform: [{ translateX: withTiming(reduceMotion ? 0 : -44 * direction.value, { duration: 220 }) }],
      },
    };
  };
  // Only the tiles that start on screen take turns; the rest are ready before they are scrolled to
  const tileIn = (order: number) => riseIn(Math.min(order, 14), reduceMotion, { from: 34, scale: 0.9, delay: 220, gap: 34 });

  // ── Artists ───────────────────────────────────────────────────────────────
  const tasteLanguages = useMemo(() => (languages.length ? languages : ['english']), [languages]);
  const tasteGenres = useMemo(() => (genres.length ? genres : ['pop']), [genres]);
  const suggested = useSuggestedArtists(tasteLanguages, tasteGenres, step === 'ARTISTS');

  const [query, setQuery] = useState('');
  const wanted = query.trim();
  const [found, setFound] = useState<{ query: string; artists: OnboardingArtist[] }>({ query: '', artists: [] });
  useEffect(() => {
    if (!wanted) return;
    let current = true;
    const timer = setTimeout(async () => {
      const results = await musicService.searchArtists(wanted).catch(() => []);
      if (!current) return;
      setFound({
        query: wanted,
        artists: results.map((item) => ({
          id: item.id,
          name: item.title || item.artist || 'Unknown Artist',
          artworkUrl: item.art || undefined,
          source: 'search',
        })),
      });
    }, 320);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [wanted]);
  const searching = !!wanted && found.query !== wanted;
  const { related, findRelated } = useRelatedArtists();
  const listed = wanted ? (searching ? NO_ARTISTS : found.artists) : suggested.artists;
  const shownArtists = useMemo(
    () => weaveRelated(listed, wanted ? NO_ARTISTS : artists, related),
    [listed, wanted, artists, related]
  );
  const waiting = wanted ? searching : suggested.loading && suggested.artists.length === 0;

  // ── Choosing ──────────────────────────────────────────────────────────────
  const flip = (list: string[], id: string) => (list.includes(id) ? list.filter((item) => item !== id) : [...list, id]);
  const toggleLanguage = useCallback((id: string) => {
    Haptics.selectionAsync();
    setLanguages((list) => flip(list, id));
  }, []);
  const toggleGenre = useCallback((id: string) => {
    Haptics.selectionAsync();
    setGenres((list) => flip(list, id));
  }, []);
  const chosen = useRef(artists);
  const onPage = useRef(shownArtists);
  useEffect(() => {
    chosen.current = artists;
    onPage.current = shownArtists;
  }, [artists, shownArtists]);
  const toggleArtist = useCallback((artist: OnboardingArtist) => {
    const list = chosen.current;
    if (list.some((item) => sameArtist(item, artist))) {
      Haptics.selectionAsync();
      setArtists(list.filter((item) => !sameArtist(item, artist)));
    } else if (list.length >= MAX_ARTISTS) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
      Alert.alert('That’s Plenty', `${MAX_ARTISTS} artists is enough to get started. You can follow more later.`);
    } else {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      setArtists([...list, artist]);
      void findRelated(artist, onPage.current);
    }
  }, [findRelated]);

  // ── Opening Home ──────────────────────────────────────────────────────────
  const openHome = async (work: Promise<unknown>, atLeast: number) => {
    goTo('OPENING');
    await Promise.all([
      work,
      new Promise((resolve) => setTimeout(resolve, atLeast)),
      // Asked once this page has settled, so the dialog does not land on a moving one
      new Promise<void>((resolve) => setTimeout(() => void askForStartupPermissions().then(resolve), 450)),
    ]);
    router.replace('/(tabs)');
  };

  // ── Backups ───────────────────────────────────────────────────────────────
  const openRestoredLibrary = () => {
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    void openHome(Promise.resolve(), 1200);
  };
  const restoreFailed = (error: any) =>
    Alert.alert('Couldn’t Restore', error?.message || 'The backup could not be read.');

  const chooseBackupFile = async () => {
    setRestoring(true);
    try {
      const result = await LocalBackupService.pickAndRestoreBackup();
      if (result.success) openRestoredLibrary();
    } catch (error) {
      restoreFailed(error);
    } finally {
      setRestoring(false);
    }
  };

  const restore = async () => {
    setRestoring(true);
    try {
      const result = await LocalBackupService.restoreBackup();
      if (result.permissionRequired) {
        setBackup({ exists: true, permissionRequired: true });
        return;
      }
      openRestoredLibrary();
    } catch (error) {
      restoreFailed(error);
    } finally {
      setRestoring(false);
    }
  };

  // Looked for quietly, and again after coming back from Android's permission page
  const [backup, setBackup] = useState<LocalBackupMetadata | null>(null);
  const looking = step === 'ABOUT' || step === 'RESTORE';
  useEffect(() => {
    if (!looking) return undefined;
    let current = true;
    const look = () => {
      LocalBackupService.checkForBackup()
        .then((result) => {
          if (current) setBackup(result.exists && result.checksumValid === false && !result.permissionRequired ? { exists: false } : result);
        })
        .catch((error) => console.warn('[Onboarding] Could not look for a backup:', error));
    };
    look();
    const subscription = AppState.addEventListener('change', (next) => {
      if (next === 'active') look();
    });
    return () => {
      current = false;
      subscription.remove();
    };
  }, [looking]);

  // ── Finishing ─────────────────────────────────────────────────────────────
  const finish = () => {
    const saved = useTasteProfileStore.getState().commitProfile({
      name: name.trim() || 'Music Lover',
      songLanguages: tasteLanguages,
      genres: tasteGenres,
      favoriteArtists: artists,
    }).then(() => {
      // Home was first built before anything was chosen
      void useRecommendationsStore.getState().generateRecommendations({ forceRotation: false });
    }).catch((error) => console.error('[Onboarding] Could not save the profile:', error));
    void openHome(saved, 700);
  };

  // ── The button under every step ───────────────────────────────────────────
  const action = ((): { label: string; run: () => void } | null => {
    switch (step) {
      case 'HELLO': return { label: 'Get started', run: () => goTo('ABOUT') };
      case 'ABOUT': return { label: 'Continue', run: () => goTo('RESTORE') };
      case 'RESTORE':
        if (!backup?.exists) return { label: 'Choose Backup File', run: () => void chooseBackupFile() };
        return backup.permissionRequired
          ? { label: 'Allow Access', run: () => void LocalBackupService.requestManageStoragePermission() }
          : { label: 'Restore', run: () => void restore() };
      case 'NAME': return { label: name.trim() ? 'Continue' : 'Skip', run: () => goTo('LANGUAGES') };
      case 'LANGUAGES': return { label: languages.length ? 'Continue' : 'Skip', run: () => goTo('GENRES') };
      case 'GENRES': return {
        label: genres.length ? 'Continue' : 'Skip',
        run: () => {
          void discoverArtists(tasteLanguages, tasteGenres);
          goTo('ARTISTS');
        },
      };
      case 'ARTISTS': return { label: artists.length ? 'Continue' : 'Skip', run: () => goTo('WELCOME') };
      case 'WELCOME': return { label: 'Start Listening', run: finish };
      default: return null;
    }
  })();

  // A tablet keeps the steps in a column, with more choices to a row
  const content = Math.min(width - EDGE * 2, 640);
  const edge = (width - content) / 2;
  const tiles = content >= 520 ? 3 : 2;
  const tileWidth = Math.floor((content - 10 * (tiles - 1)) / tiles);
  const artistWidth = Math.floor(content / (content >= 520 ? 5 : 3));
  const listPadding = { paddingBottom: 24 };

  const body = () => {
    switch (step) {
      case 'HELLO':
        return (
          <View style={styles.centre}>
            <Animated.View entering={reduceMotion ? FadeIn : ZoomIn.springify().damping(26).stiffness(150).withInitialValues({ opacity: 0, transform: [{ scale: 0.86 }] })}>
              <AuraLogoSvg size={108} />
            </Animated.View>
            <View style={styles.wordmarkBox}>
              <RisingText text="AuraMusic" by="letter" delay={340} gap={38} style={styles.wordmark} reduceMotion={reduceMotion} />
            </View>
            <Animated.Text entering={riseIn(0, reduceMotion, { from: 14, delay: 820 })} style={styles.tagline}>All your music. Nothing in the way.</Animated.Text>
          </View>
        );
      case 'ABOUT':
        return (
          <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={[styles.about, listPadding]}>
            <Heading title={'Music without\nthe noise'} reduceMotion={reduceMotion} />
            {FEATURES.map((feature, order) => (
              <Animated.View key={feature.title} entering={riseIn(order, reduceMotion, { from: 30, delay: 260, gap: 110 })} style={styles.feature}>
                <Animated.View entering={riseIn(order, reduceMotion, { from: 0, scale: 0.3, delay: 380, gap: 110 })}>
                  <Ionicons name={feature.icon} size={28} color={palette.ink} style={styles.featureIcon} />
                </Animated.View>
                <View style={styles.fill}>
                  <Text style={styles.featureTitle}>{feature.title}</Text>
                  <Text style={styles.featureText}>{feature.text}</Text>
                </View>
              </Animated.View>
            ))}
            <Pressable
              onPress={() => void Linking.openURL(WEBSITE).catch(() => Alert.alert('Couldn’t Open the Website', `Visit ${WEBSITE}`))}
              hitSlop={10}
              style={styles.website}
              accessibilityRole="link"
            >
              <Text style={styles.websiteText}>Visit the website</Text>
              <Ionicons name="arrow-forward" size={15} color={palette.inkMuted} style={styles.websiteArrow} />
            </Pressable>
          </ScrollView>
        );
      case 'RESTORE': {
        const date = backup?.exportedAt
          ? new Date(backup.exportedAt).toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' })
          : '';
        const title = backup?.exists ? 'We found\nyour library' : 'Been here\nbefore?';
        return (
          <View style={styles.fill} accessibilityLiveRegion="polite">
            <Heading
              key={title}
              title={title}
              text={!backup?.exists
                ? 'If you have an AuraMusic backup, your songs, playlists and history can come back with you.'
                : backup.permissionRequired
                  ? 'There is a backup from an earlier install. Android needs your permission to read it.'
                  : 'Bring everything back, or start again from nothing.'}
              reduceMotion={reduceMotion}
            />
            {backup?.exists && !backup.permissionRequired && (
              <Animated.View entering={riseIn(3, reduceMotion, { from: 30, delay: 260 })} style={styles.backup}>
                <Ionicons name="albums" size={28} color={palette.ink} />
                <View style={styles.fill}>
                  <Text style={styles.featureTitle}>{date ? `Saved ${date}` : 'Your backup'}</Text>
                  <Text style={styles.featureText}>{`${count(backup.songCount, 'song')} and ${count(backup.playlistCount, 'playlist')}`}</Text>
                </View>
              </Animated.View>
            )}
            {backup?.exists && (
              <Pressable onPress={() => void chooseBackupFile()} disabled={restoring} hitSlop={10} style={styles.website} accessibilityRole="button">
                <Text style={styles.websiteText}>Choose a different file</Text>
              </Pressable>
            )}
          </View>
        );
      }
      case 'NAME':
        return (
          <View style={styles.fill}>
            <Heading title="What should we call you?" text="Used for your greeting on Home. It never leaves this device." reduceMotion={reduceMotion} />
            <TextInput
              value={name}
              onChangeText={setName}
              onSubmitEditing={() => goTo('LANGUAGES')}
              autoFocus
              autoCapitalize="words"
              autoCorrect={false}
              placeholder="Your name"
              placeholderTextColor={palette.inkDim}
              selectionColor={palette.primary}
              returnKeyType="next"
              maxLength={32}
              style={styles.nameInput}
              accessibilityLabel="Your name"
            />
          </View>
        );
      case 'LANGUAGES':
        return (
          <View style={styles.fill}>
            <Heading title="What do you listen in?" text="Pick every language you enjoy songs in." reduceMotion={reduceMotion} />
            <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={[styles.grid, listPadding]}>
              {MUSIC_LANGUAGES.map((item, order) => (
                <Animated.View key={item.id} entering={tileIn(order)}>
                  <ChoiceTile id={item.id} title={item.nativeName} subtitle={item.name} width={tileWidth} selected={languages.includes(item.id)} onToggle={toggleLanguage} />
                </Animated.View>
              ))}
            </ScrollView>
          </View>
        );
      case 'GENRES':
        return (
          <View style={styles.fill}>
            <Heading title="What moves you?" text="Choose a few. You can change them whenever you like." reduceMotion={reduceMotion} />
            <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={[styles.grid, listPadding]}>
              {MUSIC_GENRES.map((item, order) => (
                <Animated.View key={item.id} entering={tileIn(order)}>
                  <ChoiceTile id={item.id} title={item.name} icon={item.icon} width={tileWidth} selected={genres.includes(item.id)} onToggle={toggleGenre} />
                </Animated.View>
              ))}
            </ScrollView>
          </View>
        );
      case 'ARTISTS':
        return (
          <View style={styles.fill}>
            <Heading title="Who do you love?" text="Choose one, and artists like them appear beside it." reduceMotion={reduceMotion} />
            <View style={styles.search}>
              <Ionicons name="search" size={18} color={palette.inkMuted} />
              <TextInput
                value={query}
                onChangeText={setQuery}
                placeholder="Search any artist"
                placeholderTextColor={palette.inkDim}
                selectionColor={palette.primary}
                autoCorrect={false}
                returnKeyType="search"
                style={styles.searchInput}
                accessibilityLabel="Search for an artist"
              />
              {query.length > 0 && (
                <Pressable onPress={() => setQuery('')} hitSlop={12} accessibilityRole="button" accessibilityLabel="Clear search">
                  <Ionicons name="close-circle" size={18} color={palette.inkMuted} />
                </Pressable>
              )}
            </View>
            <ScrollView
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode="on-drag"
              contentContainerStyle={[styles.artistGrid, listPadding]}
            >
              {waiting
                ? Array.from({ length: 9 }, (_, at) => <ArtistPlaceholder key={at} width={artistWidth} />)
                : shownArtists.map((artist, order) => (
                    <Animated.View
                      // The name stays the same when a photo and its id arrive
                      key={artist.name}
                      // Someone added next to a chosen artist should not wait for the whole page's turn
                      entering={riseIn(related.size ? 0 : Math.min(order, 14), reduceMotion, { from: 16, scale: 0.6, delay: 40, gap: 36 })}
                      layout={reduceMotion ? undefined : LinearTransition.springify().damping(26).stiffness(210)}
                    >
                      <ArtistChoice artist={artist} width={artistWidth} selected={artists.some((item) => sameArtist(item, artist))} onToggle={toggleArtist} />
                    </Animated.View>
                  ))}
              {!waiting && shownArtists.length === 0 && (
                <Text style={styles.nothing}>
                  {wanted ? `No artists found for “${wanted}”. Check the spelling or your connection.` : 'Search for the artists you love.'}
                </Text>
              )}
            </ScrollView>
          </View>
        );
      case 'WELCOME':
        return (
          <View style={styles.centre}>
            <ArtistOrbit artists={artists} width={content} height={Math.min(height * 0.66, 620)} reduceMotion={reduceMotion} />
            <WelcomeStrokeSvg still={reduceMotion} />
            <Animated.Text entering={FadeIn.duration(600).delay(reduceMotion ? 0 : 1900)} style={styles.welcomeText}>
              {name.trim() ? `${name.trim()}, your music is ready.` : 'Your music is ready.'}
            </Animated.Text>
          </View>
        );
      default:
        return (
          <View style={styles.centre} accessibilityLiveRegion="polite">
            <LevelBars still={reduceMotion} />
            <Text style={styles.opening}>Setting up your library</Text>
          </View>
        );
    }
  };

  return (
    <View style={styles.page}>
      <StatusBar style="light" />
      <OnboardingBackdrop vivid={step === 'HELLO' || step === 'WELCOME' || step === 'OPENING'} reduceMotion={reduceMotion} />
      <KeyboardAvoidingView behavior="padding" style={[styles.fill, { paddingTop: insets.top }]}>
        <View style={styles.header}>
          {canGoBack && (
            <Animated.View entering={FadeIn.duration(220)} exiting={FadeOut.duration(140)}>
              <PressScale scaleTo={0.9} hitSlop={8} onPress={back} style={styles.back} accessibilityRole="button" accessibilityLabel="Go back">
                <Ionicons name="chevron-back" size={22} color={palette.ink} style={styles.backGlyph} />
              </PressScale>
            </Animated.View>
          )}
          {SETUP.includes(step) && (
            <Animated.View entering={FadeIn.duration(220)} exiting={FadeOut.duration(140)} style={styles.progress}>
              <Progress at={SETUP.indexOf(step) + 1} reduceMotion={reduceMotion} />
            </Animated.View>
          )}
        </View>

        <View style={styles.fill}>
          <Animated.View key={step} entering={enter} exiting={leave} style={[StyleSheet.absoluteFill, { paddingHorizontal: edge }]}>
            {body()}
          </Animated.View>
        </View>

        {action && (
          <Animated.View exiting={FadeOut.duration(160)} style={[styles.footer, { paddingHorizontal: edge, paddingBottom: insets.bottom + 16 }]}>
            {step === 'ARTISTS' && artists.length > 0 && (
              <Animated.View entering={FadeIn.duration(200)} exiting={FadeOut.duration(140)}>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.picked}>
                  {artists.map((artist) => (
                    <Animated.View
                      key={artist.id || artist.name}
                      entering={reduceMotion ? FadeIn : ZoomIn.duration(220)}
                      exiting={reduceMotion ? FadeOut : ZoomOut.duration(150)}
                      layout={reduceMotion ? undefined : LinearTransition.duration(220)}
                    >
                      <Pressable onPress={() => toggleArtist(artist)} accessibilityRole="button" accessibilityLabel={`Remove ${artist.name}`}>
                        <AuraArtwork source={artist.artworkUrl} entityName={artist.name} entityType="artist" borderRadius={22} style={styles.pickedArt} />
                      </Pressable>
                    </Animated.View>
                  ))}
                </ScrollView>
              </Animated.View>
            )}
            {step === 'HELLO' ? (
              <Animated.View entering={riseIn(0, reduceMotion, { from: 20, scale: 0.7, delay: 1050 })} style={styles.arrowBox}>
                <PressScale
                  scaleTo={0.9}
                  haptic={Haptics.ImpactFeedbackStyle.Medium}
                  onPress={action.run}
                  style={styles.arrow}
                  accessibilityRole="button"
                  accessibilityLabel={action.label}
                >
                  <Ionicons name="arrow-forward" size={28} color="#17131F" />
                </PressScale>
              </Animated.View>
            ) : (
              <PressScale
                scaleTo={0.97}
                haptic={Haptics.ImpactFeedbackStyle.Medium}
                disabled={restoring}
                onPress={action.run}
                style={[styles.primary, restoring && styles.busy]}
                accessibilityRole="button"
                accessibilityState={{ disabled: restoring, busy: restoring }}
              >
                {restoring && <ActivityIndicator size="small" color={palette.ink} />}
                <Text style={styles.primaryText} maxFontSizeMultiplier={1.3}>{restoring ? 'Restoring' : action.label}</Text>
              </PressScale>
            )}
            {step === 'RESTORE' && (
              <Pressable
                onPress={() => {
                  Haptics.selectionAsync();
                  goTo('NAME');
                }}
                disabled={restoring}
                style={({ pressed }) => [styles.secondary, pressed && styles.pressed]}
                accessibilityRole="button"
              >
                <Text style={styles.secondaryText}>Start Fresh</Text>
              </Pressable>
            )}
          </Animated.View>
        )}
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: palette.background },
  fill: { flex: 1 },
  header: { height: 56, flexDirection: 'row', alignItems: 'center', paddingHorizontal: EDGE - 8 },
  back: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.13)' },
  backGlyph: { marginLeft: -2 },
  progress: { flex: 1, alignItems: 'center', paddingRight: 40 },
  track: { width: 132, height: 4, borderRadius: 2, overflow: 'hidden', backgroundColor: 'rgba(255,255,255,0.20)' },
  trackFill: { height: 4, borderRadius: 2, backgroundColor: palette.ink },
  centre: { flex: 1, alignItems: 'center', justifyContent: 'center' },

  wordmarkBox: { marginTop: 18 },
  wordmark: { fontFamily: 'Manrope_700Bold', fontSize: 42, lineHeight: 52, letterSpacing: -1.4, color: palette.ink },
  tagline: { marginTop: 4, fontFamily: 'Inter_400Regular', fontSize: 17, lineHeight: 24, color: 'rgba(255,255,255,0.78)', textAlign: 'center' },

  heading: { paddingTop: 12, paddingBottom: 20, gap: 8 },
  title: { fontFamily: 'Manrope_700Bold', fontSize: 32, lineHeight: 39, letterSpacing: -0.9, color: palette.ink },
  subtitle: { fontFamily: 'Inter_400Regular', fontSize: 16, lineHeight: 23, color: palette.inkMuted },

  about: { flexGrow: 1 },
  feature: { flexDirection: 'row', alignItems: 'center', gap: 18, paddingVertical: 13 },
  featureIcon: { width: 32, textAlign: 'center' },
  featureTitle: { fontFamily: 'Inter_600SemiBold', fontSize: 17, lineHeight: 23, color: palette.ink },
  featureText: { fontFamily: 'Inter_400Regular', fontSize: 15, lineHeight: 21, color: palette.inkMuted },
  backup: { flexDirection: 'row', alignItems: 'center', gap: 16, padding: 18, borderRadius: 24, backgroundColor: 'rgba(255,255,255,0.11)' },
  website: { flexDirection: 'row', alignItems: 'center', gap: 5, alignSelf: 'flex-start', marginTop: 18, paddingVertical: 8 },
  websiteText: { fontFamily: 'Inter_500Medium', fontSize: 15, lineHeight: 20, color: palette.inkMuted },
  websiteArrow: { transform: [{ rotate: '-45deg' }] },

  nameInput: {
    marginTop: 12,
    paddingVertical: 12,
    fontFamily: 'Manrope_700Bold',
    fontSize: 30,
    letterSpacing: -0.6,
    color: palette.ink,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255,255,255,0.28)',
  },

  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  search: {
    minHeight: 48,
    borderRadius: 24,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    paddingHorizontal: 16,
    marginBottom: 18,
    backgroundColor: 'rgba(255,255,255,0.12)',
  },
  searchInput: { flex: 1, paddingVertical: 10, fontFamily: 'Inter_400Regular', fontSize: 16, color: palette.ink },
  artistGrid: { flexDirection: 'row', flexWrap: 'wrap' },
  nothing: { width: '100%', paddingVertical: 36, textAlign: 'center', fontFamily: 'Inter_400Regular', fontSize: 15, lineHeight: 22, color: palette.inkMuted },

  welcomeText: { marginTop: 26, textAlign: 'center', fontFamily: 'Inter_500Medium', fontSize: 18, lineHeight: 25, color: 'rgba(255,255,255,0.82)' },
  opening: { marginTop: 22, fontFamily: 'Inter_500Medium', fontSize: 17, lineHeight: 23, color: palette.ink },

  footer: { paddingTop: 12, gap: 6 },
  picked: { gap: 8, paddingBottom: 8 },
  pickedArt: { width: 44, height: 44 },
  arrowBox: { alignItems: 'center', paddingBottom: 20 },
  arrow: { width: 72, height: 72, borderRadius: 36, alignItems: 'center', justifyContent: 'center', backgroundColor: palette.ink },
  primary: { minHeight: 54, borderRadius: 27, flexDirection: 'row', gap: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: palette.primaryMid },
  busy: { opacity: 0.55 },
  primaryText: { fontFamily: 'Inter_600SemiBold', fontSize: 17, lineHeight: 22, color: palette.ink },
  secondary: { minHeight: 46, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 9 },
  secondaryText: { fontFamily: 'Inter_500Medium', fontSize: 16, lineHeight: 21, color: 'rgba(255,255,255,0.80)' },
  pressed: { opacity: 0.6 },
});
