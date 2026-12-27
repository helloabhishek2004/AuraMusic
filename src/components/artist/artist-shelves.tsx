import React, { memo, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { AuraArtwork } from '@/src/components/ui/aura-artwork';
import { DownloadButton } from '@/src/components/ui/download-button';
import { PressScale } from '@/src/components/ui/press-scale';
import { palette } from '@/src/design/tokens';
import { resolveArtwork } from '@/src/features/player/utils/artwork-resolver';
import type { AlbumDetails, ArtistBasicInfo, MusicTrack } from '@/src/types/music';
import { Skeleton } from '@/src/components/ui/skeleton';
import { useNowPlayingTrack } from '@/src/context/MusicContext';
import { parseDuration } from '@/src/utils/time';

const EDGE = 20;
const ROWS = 4;

export function Shelf({ title, onSeeAll, children }: { title: string; onSeeAll?: () => void; children: React.ReactNode }) {
  return (
    <View style={styles.shelf}>
      <Pressable
        onPress={onSeeAll}
        disabled={!onSeeAll}
        accessibilityRole={onSeeAll ? 'button' : 'header'}
        accessibilityLabel={onSeeAll ? `${title}, see all` : title}
        style={({ pressed }) => [styles.shelfHeader, pressed && styles.pressed]}
      >
        <Text style={styles.shelfTitle}>{title}</Text>
        {onSeeAll && <Ionicons name="chevron-forward" size={19} color={palette.inkDim} />}
      </Pressable>
      {children}
    </View>
  );
}

export const SongRow = memo(({ song, current, onPress }: { song: MusicTrack; current: boolean; onPress: (song: MusicTrack) => void }) => {
  const art = resolveArtwork(song, 'card');
  return (
    <View style={styles.song}>
      <Pressable
        onPress={() => onPress(song)}
        style={({ pressed }) => [styles.songMain, pressed && styles.pressed]}
        accessibilityRole="button"
        accessibilityLabel={`${song.title}, ${song.artist}`}
        accessibilityState={{ selected: current }}
      >
        <AuraArtwork source={art} entityName={song.title} entityType="song" style={styles.songArt} borderRadius={7} />
        <View style={styles.songText}>
          <Text style={[styles.songTitle, current && styles.current]} numberOfLines={1}>{song.title}</Text>
          <Text style={styles.detail} numberOfLines={1}>{song.album || song.artist}</Text>
        </View>
      </Pressable>
      <DownloadButton
        size={20}
        color={palette.inkDim}
        track={{ id: song.id, title: song.title, artist: song.artist, art, url: '', duration: parseDuration(song.duration) }}
      />
    </View>
  );
});
SongRow.displayName = 'SongRow';

/** Songs in columns of four that swipe sideways. */
export const TopSongs = memo(({ songs, onPress, onSeeAll }: {
  songs: MusicTrack[];
  onPress: (song: MusicTrack) => void;
  onSeeAll?: () => void;
}) => {
  const { width } = useWindowDimensions();
  // Read here, so a new song redraws two rows and not the page
  const currentId = useNowPlayingTrack()?.id;
  const columns = useMemo(() => {
    const shown = songs.slice(0, ROWS * 4);
    return Array.from({ length: Math.ceil(shown.length / ROWS) }, (_, at) => shown.slice(at * ROWS, (at + 1) * ROWS));
  }, [songs]);
  // Leaves a glimpse of the next column
  const columnWidth = columns.length > 1 ? Math.min(width - EDGE * 2 - 12, 420) : width - EDGE * 2;

  return (
    <Shelf title="Top Songs" onSeeAll={onSeeAll}>
      <ScrollView
        horizontal
        nestedScrollEnabled
        showsHorizontalScrollIndicator={false}
        overScrollMode="never"
        decelerationRate="fast"
        snapToInterval={columnWidth + 16}
        disableIntervalMomentum
        contentContainerStyle={styles.columns}
      >
        {columns.map((column, at) => (
          <View key={at} style={{ width: columnWidth }}>
            {column.map((song) => <SongRow key={song.id} song={song} current={song.id === currentId} onPress={onPress} />)}
          </View>
        ))}
      </ScrollView>
    </Shelf>
  );
});
TopSongs.displayName = 'TopSongs';

export const LatestRelease = memo(({ release, onPress }: { release: AlbumDetails; onPress: (id: string) => void }) => (
  <Shelf title="Latest Release">
    <PressScale scaleTo={0.98} onPress={() => onPress(release.id)} style={styles.latest} accessibilityRole="button" accessibilityLabel={release.title}>
      <AuraArtwork
        source={resolveArtwork({ art: release.thumbnail, title: release.title }, 'card')}
        entityName={release.title}
        entityType="album"
        style={styles.latestArt}
        borderRadius={10}
      />
      <View style={styles.songText}>
        <Text style={styles.detail}>{release.year}</Text>
        <Text style={styles.latestTitle} numberOfLines={2}>{release.title}</Text>
        <Text style={styles.detail}>{release.type === 'single' ? 'Single or EP' : 'Album'}</Text>
      </View>
      <Ionicons name="chevron-forward" size={18} color={palette.inkDim} />
    </PressScale>
  </Shelf>
));
LatestRelease.displayName = 'LatestRelease';

export const Releases = memo(({ title, items, onPress, onSeeAll }: {
  title: string;
  items: AlbumDetails[];
  onPress: (id: string) => void;
  onSeeAll?: () => void;
}) => (
  <Shelf title={title} onSeeAll={onSeeAll}>
    <ScrollView horizontal nestedScrollEnabled showsHorizontalScrollIndicator={false} overScrollMode="never" contentContainerStyle={styles.cards}>
      {items.map((item) => (
        <PressScale key={item.id} scaleTo={0.97} onPress={() => onPress(item.id)} style={styles.card} accessibilityRole="button" accessibilityLabel={item.title}>
          <AuraArtwork
            source={resolveArtwork({ art: item.thumbnail, title: item.title }, 'album')}
            entityName={item.title}
            entityType="album"
            style={styles.cardArt}
            borderRadius={10}
          />
          <Text style={styles.cardTitle} numberOfLines={1}>{item.title}</Text>
          {!!item.year && <Text style={styles.detail}>{item.year}</Text>}
        </PressScale>
      ))}
    </ScrollView>
  </Shelf>
));
Releases.displayName = 'Releases';

export const SimilarArtists = memo(({ artists, onPress }: { artists: ArtistBasicInfo[]; onPress: (id: string) => void }) => (
  <Shelf title="Similar Artists">
    <ScrollView horizontal nestedScrollEnabled showsHorizontalScrollIndicator={false} overScrollMode="never" contentContainerStyle={styles.cards}>
      {artists.map((item) => (
        <PressScale key={item.id} scaleTo={0.96} onPress={() => onPress(item.id)} style={styles.person} accessibilityRole="button" accessibilityLabel={item.title}>
          <AuraArtwork
            source={resolveArtwork({ art: item.thumbnail, artist: item.title, type: 'artist' }, 'card')}
            entityName={item.title}
            entityType="artist"
            style={styles.personArt}
            borderRadius={56}
          />
          <Text style={[styles.cardTitle, styles.centred]} numberOfLines={1}>{item.title}</Text>
        </PressScale>
      ))}
    </ScrollView>
  </Shelf>
));
SimilarArtists.displayName = 'SimilarArtists';

export const About = memo(({ text }: { text: string }) => {
  const [open, setOpen] = useState(false);
  const long = text.length > 180;
  return (
    <Shelf title="About">
      <Pressable
        onPress={() => setOpen((was) => !was)}
        disabled={!long}
        style={({ pressed }) => [styles.about, pressed && styles.pressed]}
        accessibilityRole={long ? 'button' : 'text'}
        accessibilityState={long ? { expanded: open } : undefined}
      >
        <Text style={styles.aboutText} numberOfLines={open ? undefined : 4}>{text}</Text>
        {long && <Text style={styles.more}>{open ? 'Less' : 'More'}</Text>}
      </Pressable>
    </Shelf>
  );
});
About.displayName = 'About';

/** Stands in for the first shelf while the artist loads. */
export const ShelfSkeleton = () => (
  <View style={styles.shelf} accessibilityLabel="Loading artist" accessible>
    <Skeleton width={130} height={22} style={styles.blockTitle} />
    {Array.from({ length: ROWS }, (_, at) => (
      <View key={at} style={[styles.song, { paddingHorizontal: EDGE, opacity: 1 - at * 0.2 }]}>
        <Skeleton width={46} height={46} radius={7} />
        <View style={styles.blockLines}>
          <Skeleton width="62%" height={13} />
          <Skeleton width="38%" height={11} />
        </View>
      </View>
    ))}
  </View>
);

const styles = StyleSheet.create({
  shelf: { marginTop: 28 },
  shelfHeader: { flexDirection: 'row', alignItems: 'center', gap: 3, minHeight: 36, paddingHorizontal: EDGE, marginBottom: 6 },
  shelfTitle: { fontFamily: 'Manrope_700Bold', fontSize: 22, lineHeight: 28, letterSpacing: -0.4, color: palette.ink },
  pressed: { opacity: 0.55 },
  columns: { paddingHorizontal: EDGE, gap: 16 },
  song: { height: 60, flexDirection: 'row', alignItems: 'center', gap: 12 },
  songMain: { flex: 1, height: 60, flexDirection: 'row', alignItems: 'center', gap: 13 },
  songArt: { width: 46, height: 46, borderRadius: 7 },
  songText: { flex: 1, gap: 1 },
  songTitle: { fontFamily: 'Inter_500Medium', fontSize: 16, lineHeight: 21, letterSpacing: -0.2, color: palette.ink },
  current: { color: palette.primary },
  detail: { fontFamily: 'Inter_400Regular', fontSize: 13, lineHeight: 18, color: palette.inkMuted },
  latest: { flexDirection: 'row', alignItems: 'center', gap: 16, marginHorizontal: EDGE, minHeight: 100 },
  latestArt: { width: 100, height: 100 },
  latestTitle: { fontFamily: 'Inter_600SemiBold', fontSize: 17, lineHeight: 23, letterSpacing: -0.2, color: palette.ink },
  cards: { paddingHorizontal: EDGE, gap: 14 },
  card: { width: 158 },
  cardArt: { width: 158, height: 158, marginBottom: 8 },
  cardTitle: { fontFamily: 'Inter_500Medium', fontSize: 15, lineHeight: 20, letterSpacing: -0.1, color: palette.ink },
  person: { width: 112 },
  personArt: { width: 112, height: 112, borderRadius: 56, marginBottom: 8 },
  centred: { textAlign: 'center' },
  about: { marginHorizontal: EDGE, gap: 6 },
  aboutText: { fontFamily: 'Inter_400Regular', fontSize: 15, lineHeight: 22, color: palette.inkMuted },
  more: { fontFamily: 'Inter_600SemiBold', fontSize: 15, lineHeight: 21, color: palette.ink },
  blockTitle: { marginLeft: EDGE, marginBottom: 14 },
  blockLines: { flex: 1, gap: 8 },
});
