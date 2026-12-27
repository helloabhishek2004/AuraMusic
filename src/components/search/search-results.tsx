import React, { memo, useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { AuraArtwork } from '@/src/components/ui/aura-artwork';
import { GlassCard } from '@/src/components/ui/glass';
import { MediaRow } from '@/src/components/ui/media-row';
import { MediaTile } from '@/src/components/ui/media-tile';
import { PressScale } from '@/src/components/ui/press-scale';
import { SongButtons, SongRow as PlainSongRow } from '@/src/components/ui/song-row';
import { palette } from '@/src/design/tokens';
import { resolveArtwork } from '@/src/features/player/utils/artwork-resolver';
import { useScreenLayout } from '@/src/hooks/use-screen-layout';
import * as Haptics from '@/src/utils/haptics';
import { getTrackDurationSeconds } from '@/src/utils/time';

export const SEARCH_PAD = 20;
const GAP = 14;

export const SectionTitle = ({ title, right }: { title: string; right?: React.ReactNode }) => (
  <View style={styles.section}>
    <Text style={styles.sectionTitle} accessibilityRole="header">{title}</Text>
    {right}
  </View>
);

const toTrack = (item: any, artist: string) => ({
  ...item,
  id: item?.id || item?.videoId,
  title: item?.title || '',
  artist,
  album: item?.albumName || item?.album || '',
  duration: getTrackDurationSeconds(item ?? {}),
  art: item?.thumbnail || item?.art || item?.artworkUrl || '',
  thumbnail: item?.thumbnail || item?.art || item?.artworkUrl || '',
  url: item?.url || '',
});

export const SongRow = memo(function SongRow({ song, onPlay }: { song: any; onPlay: (song: any) => void }) {
  const track = useMemo(() => toTrack(song, song.artistName || song.artist || song.subtitle || 'Unknown Artist'), [song]);
  return <PlainSongRow track={track} index={0} onPlay={onPlay} />;
});

export const ArtistRow = memo(function ArtistRow({ artist, onPress }: { artist: any; onPress: () => void }) {
  return (
    <MediaRow
      kind="artist"
      size={58}
      title={artist.name}
      subtitle={artist.followers}
      artwork={resolveArtwork(artist, 'artist')}
      onPress={onPress}
    >
      <Ionicons name="chevron-forward" size={16} color={palette.inkDim} />
    </MediaRow>
  );
});

export const CollectionTile = ({ item, kind, subtitle, onPress }: {
  item: any;
  kind: 'album' | 'playlist';
  subtitle?: string;
  onPress: () => void;
}) => {
  const { width, wide, gutter } = useScreenLayout();
  const columns = wide ? 4 : 2;
  return <MediaTile
    kind={kind}
    width={Math.floor((width - gutter * 2 - GAP * (columns - 1)) / columns)}
    title={item.title}
    subtitle={subtitle}
    artwork={resolveArtwork(item, 'card')}
    accessibilityLabel={[kind === 'album' ? 'Album' : 'Playlist', item.title, subtitle].filter(Boolean).join(', ')}
    onPress={onPress}
  />;
};

const KIND_NAME = { song: 'Song', artist: 'Artist', album: 'Album', playlist: 'Playlist' } as const;

export const TopResultCard = memo(function TopResultCard({ item, onPlay, onOpenArtist, onOpenCollection }: {
  item: any;
  onPlay: (song: any) => void;
  onOpenArtist: (artist: any) => void;
  onOpenCollection: (collection: any) => void;
}) {
  const type = String(item?.type ?? '').toLowerCase();
  const kind = (type in KIND_NAME ? type : 'song') as keyof typeof KIND_NAME;
  const artist = item?.artistName || item?.artist || '';
  const track = useMemo(() => toTrack(item, artist || 'Unknown Artist'), [artist, item]);
  const corner = kind === 'artist' ? 44 : 14;
  const version = item?.versionType && item.versionType !== 'canonical' ? item.versionType : null;
  const about = [KIND_NAME[kind], kind !== 'artist' && artist, version].filter(Boolean).join(' · ');

  const open = () => {
    if (kind === 'artist') onOpenArtist(item);
    else if (kind === 'song') onPlay(track);
    else onOpenCollection(item);
  };

  return (
    <GlassCard style={styles.top}>
      <PressScale
        wrapperStyle={styles.fill}
        style={styles.topMain}
        haptic={Haptics.ImpactFeedbackStyle.Light}
        scaleTo={0.98}
        onPress={open}
        accessibilityRole="button"
        accessibilityLabel={`Top result, ${item?.title}, ${about}`}
      >
        <AuraArtwork
          source={resolveArtwork(item, kind === 'artist' ? 'artist' : 'album')}
          entityName={item?.title}
          entityType={kind}
          style={{ width: 88, height: 88, borderRadius: corner }}
          contentFit="cover"
          transition={200}
          cachePolicy="memory-disk"
          borderRadius={corner}
        />
        <View style={styles.fill}>
          <Text style={styles.topTitle} numberOfLines={2}>{item?.title}</Text>
          <Text style={styles.tileSubtitle} numberOfLines={1}>{about}</Text>
        </View>
      </PressScale>
      {kind === 'song' ? <SongButtons track={track} /> : <Ionicons name="chevron-forward" size={18} color={palette.inkDim} />}
    </GlassCard>
  );
});

const styles = StyleSheet.create({
  fill: { flex: 1, minWidth: 0 },
  section: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 26, marginBottom: 8 },
  sectionTitle: { fontFamily: 'Manrope_700Bold', fontSize: 21, letterSpacing: -0.4, color: palette.ink },
  tileSubtitle: { fontFamily: 'Inter_400Regular', fontSize: 13.5, color: palette.inkMuted, marginTop: 2 },
  top: { flexDirection: 'row', alignItems: 'center', padding: 12, marginTop: 16 },
  topMain: { flexDirection: 'row', alignItems: 'center', gap: 15 },
  topTitle: { fontFamily: 'Manrope_700Bold', fontSize: 19, lineHeight: 24, letterSpacing: -0.4, color: palette.ink },
});
