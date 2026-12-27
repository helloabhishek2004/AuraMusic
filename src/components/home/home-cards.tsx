import React, { memo, useEffect, useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { AuraArtwork } from '@/src/components/ui/aura-artwork';
import { GlassCard } from '@/src/components/ui/glass';
import { IconButton } from '@/src/components/ui/icon-button';
import { MediaRow } from '@/src/components/ui/media-row';
import { MediaTile } from '@/src/components/ui/media-tile';
import { PressScale } from '@/src/components/ui/press-scale';
import { palette } from '@/src/design/tokens';
import { useAnalyticsStore } from '@/src/features/analytics/store/analytics.store';
import { useLibraryHealthStore } from '@/src/features/library-health/store/library-health.store';
import { usePlayerStore } from '@/src/features/player/store/player.store';
import { PlayerTrack } from '@/src/features/player/types/player';
import { resolveArtwork } from '@/src/features/player/utils/artwork-resolver';
import { getArtworkUrl, getCanonicalTrackId } from '@/src/features/player/utils/track-identity';
import { isStaticDefaultArtwork } from '@/src/features/recommendations/utils/music-only-filter';
import { useAlbumEnrichment } from '@/src/hooks/use-album-enrichment';
import { useArtistEnrichment } from '@/src/hooks/use-artist-enrichment';
import * as Haptics from '@/src/utils/haptics';
import { MIX_WIDTH, PAD, SONG_WIDTH } from './home-styles';

const ARTIST_WIDTH = 116;

const formatBytes = (bytes: number) => {
  if (bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + ' ' + sizes[i];
};

/** A mix's own picture, else its first song's, and only then the drawn fallback. */
const mixArtwork = (mix: any, size: 'card' | 'album') => {
  const usable = (url: unknown): url is string => typeof url === 'string' && !!url && !isStaticDefaultArtwork(url);
  if (usable(mix?.image)) return getArtworkUrl(mix.image, size);
  for (const song of Array.isArray(mix?.tracks) ? mix.tracks : []) {
    const url = song.art || song.artwork || song.artworkUrl || song.image;
    if (usable(url)) return getArtworkUrl(url, size);
  }
  return resolveArtwork(mix, size);
};

const useIsPlaying = (track: any) => {
  const id = getCanonicalTrackId(track);
  return usePlayerStore((state) => !!state.isPlaying && !!state.currentTrack && getCanonicalTrackId(state.currentTrack) === id);
};

export const HeroCard = memo(({ item, tag, title, subtitle, onPress, onPlay }: {
  item: any;
  tag: string;
  title: string;
  subtitle?: string;
  onPress: () => void;
  onPlay: () => void;
}) => (
  <View style={styles.hero}>
    <PressScale
      onPress={onPress}
      haptic={Haptics.ImpactFeedbackStyle.Light}
      scaleTo={0.98}
      android_ripple={null}
      accessibilityRole="button"
      accessibilityLabel={[tag, title, subtitle].filter(Boolean).join(', ')}
      style={styles.heroCard}
    >
      <AuraArtwork
        source={mixArtwork(item, 'album')}
        displayWidth={360}
        entityName={title}
        entityType="playlist"
        style={StyleSheet.absoluteFill}
        contentFit="cover"
        transition={260}
        cachePolicy="memory-disk"
        borderRadius={24}
      />
      <LinearGradient
        colors={['transparent', 'rgba(0,0,0,0.20)', 'rgba(0,0,0,0.84)']}
        locations={[0.3, 0.55, 1]}
        style={StyleSheet.absoluteFill}
      />
      <View style={styles.heroText}>
        <Text style={styles.heroTag} numberOfLines={1}>{tag}</Text>
        <Text style={styles.heroTitle} numberOfLines={2} maxFontSizeMultiplier={1.3}>{title}</Text>
        {!!subtitle && <Text style={styles.heroSubtitle} numberOfLines={2} maxFontSizeMultiplier={1.3}>{subtitle}</Text>}
      </View>
    </PressScale>
    <View style={styles.heroPlay}>
      <IconButton
        round
        icon="play"
        size={23}
        color="#17131F"
        haptic={Haptics.ImpactFeedbackStyle.Medium}
        label={`Play ${title}`}
        onPress={onPlay}
        style={styles.heroPlayButton}
      />
    </View>
  </View>
));
HeroCard.displayName = 'HeroCard';

export const SongTile = memo(({ track, onPress, onLongPress, showProgress }: {
  track: any;
  onPress: () => void;
  onLongPress?: () => void;
  showProgress?: boolean;
}) => {
  const position = track.positionMs || track.position || 0;
  const duration = track.durationMs || track.duration || 0;
  return (
    <MediaTile
      kind="song"
      width={SONG_WIDTH}
      style={styles.gap}
      title={track.title}
      subtitle={track.artistName || track.artist}
      artwork={resolveArtwork(track, 'card')}
      playing={useIsPlaying(track)}
      progress={showProgress && duration > 0 ? position / duration : undefined}
      accessibilityLabel={`Play ${track.title} by ${track.artistName || track.artist || 'unknown artist'}`}
      onPress={onPress}
      onLongPress={onLongPress}
    />
  );
});
SongTile.displayName = 'SongTile';

export const MixTile = memo(({ mix, onPress }: { mix: any; onPress: () => void }) => (
  <MediaTile
    kind="playlist"
    width={MIX_WIDTH}
    style={styles.gap}
    title={mix.title}
    subtitle={mix.reason || undefined}
    artwork={useMemo(() => mixArtwork(mix, 'card'), [mix])}
    onPress={onPress}
  />
));
MixTile.displayName = 'MixTile';

export const CircleArtistCard = memo(({ artist, name, image, onPress }: any) => {
  const artistName = name || (typeof artist === 'string' ? artist : artist?.name) || 'Unknown Artist';
  const storeCachedArt = useAnalyticsStore(
    (st) => st.artistCache?.[artistName]?.image || st.artistProfileCache?.[artistName]?.image || null
  );

  // 1. Multi-tier synchronous resolution (reactive to healed store cache)
  const synchronousArt = useMemo(() => {
    if (storeCachedArt && !isStaticDefaultArtwork(storeCachedArt)) {
      return storeCachedArt;
    }
    if (image && typeof image === 'string' && !isStaticDefaultArtwork(image)) {
      return image;
    }
    if (typeof artist === 'object' && (artist?.image || artist?.art || artist?.thumbnail)) {
      const aArt = artist.image || artist.art || artist.thumbnail;
      if (typeof aArt === 'string' && !isStaticDefaultArtwork(aArt)) return aArt;
    }

    const analytics = useAnalyticsStore.getState();
    const histMatch = analytics.history?.find(h =>
      h.artist?.toLowerCase().includes(artistName.toLowerCase()) ||
      artistName.toLowerCase().includes(h.artist?.toLowerCase())
    );
    const histArt = histMatch?.art || histMatch?.artwork;
    if (histArt && !isStaticDefaultArtwork(histArt)) return histArt;

    return null;
  }, [artist, image, artistName, storeCachedArt]);

  // 2. Live asynchronous YouTube Music enrichment for uncached artists
  const { enrichedArtist } = useArtistEnrichment(!synchronousArt ? artistName : undefined);

  useEffect(() => {
    if (enrichedArtist?.art && enrichedArtist.id) {
      useAnalyticsStore.getState().cacheArtistDetails(artistName, {
        id: enrichedArtist.id,
        image: enrichedArtist.art,
      });
    }
  }, [enrichedArtist, artistName]);

  const finalArtUrl = synchronousArt || enrichedArtist?.art || null;

  return (
    <MediaTile
      kind="artist"
      width={ARTIST_WIDTH}
      style={styles.gap}
      title={artistName}
      artwork={finalArtUrl ? { uri: finalArtUrl } : resolveArtwork({ name: artistName, artist: artistName, type: 'artist' }, 'card')}
      accessibilityLabel={`Artist, ${artistName}`}
      onPress={onPress}
    />
  );
});
CircleArtistCard.displayName = 'CircleArtistCard';

export const FavoriteAlbumCard = React.memo(({ album, onPress }: any) => {
  const albumTitle = typeof album === 'string' ? album : (album?.title || album?.name || 'Unknown Album');
  const albumArtist = typeof album === 'object' ? (album?.artist || '') : '';
  const storeCachedAlbumArt = useAnalyticsStore(
    (st) => st.albumCache?.[albumTitle]?.image || null
  );

  // 1. Multi-tier synchronous resolution (reactive to healed store cache)
  const synchronousArt = useMemo(() => {
    if (storeCachedAlbumArt && !isStaticDefaultArtwork(storeCachedAlbumArt)) {
      return storeCachedAlbumArt;
    }
    if (typeof album === 'object' && (album?.image || album?.art || album?.thumbnail)) {
      const aArt = album.image || album.art || album.thumbnail;
      if (typeof aArt === 'string' && !isStaticDefaultArtwork(aArt)) return aArt;
    }

    const cleanTitle = albumTitle.toLowerCase().trim();
    const analytics = useAnalyticsStore.getState();

    // Find any song in history containing this album to grab its cover art
    const histMatch = analytics.history?.find(h =>
      (h.album && h.album.toLowerCase().trim() === cleanTitle) ||
      (h.trackSnapshot?.album && h.trackSnapshot.album.toLowerCase().trim() === cleanTitle) ||
      (h.title && h.title.toLowerCase().trim() === cleanTitle)
    );
    const histArt = histMatch?.art || histMatch?.artwork || histMatch?.trackSnapshot?.art;
    if (histArt && !isStaticDefaultArtwork(histArt)) return histArt;

    return null;
  }, [album, albumTitle, albumArtist, storeCachedAlbumArt]);

  // 2. Live asynchronous YouTube Music enrichment for uncached albums
  const { enrichedAlbum } = useAlbumEnrichment(!synchronousArt ? albumTitle : undefined, albumArtist);

  useEffect(() => {
    if (enrichedAlbum?.art && enrichedAlbum.id) {
      useAnalyticsStore.getState().cacheAlbumDetails(albumTitle, {
        id: enrichedAlbum.id,
        image: enrichedAlbum.art,
        artist: enrichedAlbum.artist || albumArtist,
      });
    }
  }, [enrichedAlbum, albumTitle, albumArtist]);

  const finalArtUrl = synchronousArt || enrichedAlbum?.art || null;
  const resolvedArtist = albumArtist || enrichedAlbum?.artist || (typeof album === 'object' && album?.artist) || '';

  return (
    <MediaTile
      kind="album"
      width={MIX_WIDTH}
      style={styles.gap}
      title={albumTitle}
      subtitle={resolvedArtist || undefined}
      artwork={finalArtUrl ? { uri: finalArtUrl } : resolveArtwork(typeof album === 'object' ? album : { title: albumTitle, artist: resolvedArtist, type: 'album' }, 'card')}
      onPress={onPress}
    />
  );
});
FavoriteAlbumCard.displayName = 'FavoriteAlbumCard';

type TopTrack = PlayerTrack & { playCount?: number };

export const TopTrackRow = memo(({ track, rank, onPress, onMore }: {
  track: TopTrack;
  rank: number;
  onPress: () => void;
  onMore: () => void;
}) => {
  const id = getCanonicalTrackId(track);
  const current = usePlayerStore((state) => !!state.currentTrack && getCanonicalTrackId(state.currentTrack) === id);
  const plays = track.playCount ?? 0;
  const toggle = () => {
    if (!current) return onPress();
    const player = usePlayerStore.getState();
    if (player.isPlaying) player.pause();
    else player.play();
  };
  return (
    <MediaRow
      title={track.title}
      subtitle={plays > 0 ? `${track.artist} · ${plays} ${plays === 1 ? 'play' : 'plays'}` : track.artist}
      artwork={resolveArtwork(track, 'card')}
      current={current}
      onPress={toggle}
      onLongPress={onMore}
      accessibilityLabel={`Number ${rank}, ${track.title} by ${track.artist}`}
    >
      <IconButton icon="ellipsis-horizontal" color={palette.inkMuted} label={`More for ${track.title}`} onPress={onMore} />
    </MediaRow>
  );
});
TopTrackRow.displayName = 'TopTrackRow';

export const LibraryCleanupCard = memo(() => {
  const wasted = useLibraryHealthStore((state) => (state.healthReport as any)?.storageWasteBytes ?? 0);
  const router = useRouter();
  if (wasted < 1024 * 1024 * 50) return null;
  return (
    <PressScale
      wrapperStyle={styles.cleanup}
      haptic={Haptics.ImpactFeedbackStyle.Light}
      scaleTo={0.98}
      onPress={() => router.push('/library-health')}
      accessibilityRole="button"
      accessibilityLabel={`Free up ${formatBytes(wasted)}. Some songs are saved more than once.`}
    >
      <GlassCard style={styles.cleanupCard}>
        <View style={styles.fill}>
          <Text style={styles.cleanupTitle}>Free Up {formatBytes(wasted)}</Text>
          <Text style={styles.cleanupText}>Some songs are saved more than once.</Text>
        </View>
        <Ionicons name="chevron-forward" size={18} color={palette.inkDim} />
      </GlassCard>
    </PressScale>
  );
});
LibraryCleanupCard.displayName = 'LibraryCleanupCard';

const styles = StyleSheet.create({
  fill: { flex: 1, minWidth: 0 },
  gap: { marginRight: 14 },
  hero: { marginHorizontal: PAD, marginBottom: 32 },
  heroCard: { aspectRatio: 1.08, borderRadius: 24, overflow: 'hidden', justifyContent: 'flex-end', backgroundColor: palette.backgroundRaised },
  heroText: { padding: 20, paddingRight: 88, gap: 3 },
  heroTag: { fontFamily: 'Inter_600SemiBold', fontSize: 14, color: 'rgba(255,255,255,0.78)' },
  heroTitle: { fontFamily: 'Manrope_700Bold', fontSize: 27, lineHeight: 33, letterSpacing: -0.7, color: palette.ink },
  heroSubtitle: { fontFamily: 'Inter_400Regular', fontSize: 15, lineHeight: 20, color: 'rgba(255,255,255,0.78)' },
  heroPlay: { position: 'absolute', right: 18, bottom: 18 },
  heroPlayButton: { width: 54, height: 54, borderRadius: 27, backgroundColor: palette.ink },
  cleanup: { marginHorizontal: PAD, marginBottom: 32 },
  cleanupCard: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 18 },
  cleanupTitle: { fontFamily: 'Inter_600SemiBold', fontSize: 17, letterSpacing: -0.2, color: palette.ink },
  cleanupText: { fontFamily: 'Inter_400Regular', fontSize: 14, color: palette.inkMuted, marginTop: 2 },
});
