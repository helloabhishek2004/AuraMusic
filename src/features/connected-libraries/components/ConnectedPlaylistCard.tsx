import React, { memo } from 'react';
import { StyleSheet, View } from 'react-native';
import { IconButton } from '@/src/components/ui/icon-button';
import { MediaTile } from '@/src/components/ui/media-tile';
import { usePlayerStore } from '@/src/features/player/store/player.store';
import * as Haptics from '@/src/utils/haptics';
import { ConnectedPlaylist } from '../types/provider';
import { useConnectedLibrariesStore } from '../store/connected-libraries.store';

interface ConnectedPlaylistCardProps {
  playlist: ConnectedPlaylist;
  onPress: (playlist: ConnectedPlaylist) => void;
  onPlay: (playlist: ConnectedPlaylist) => void;
}

const SIZE = 148;

export const ConnectedPlaylistCard = memo(function ConnectedPlaylistCard({ playlist, onPress, onPlay }: ConnectedPlaylistCardProps) {
  const playing = usePlayerStore(
    (s) => s.isPlaying && s.activeContext?.type === 'playlist' && s.activeContext?.id === playlist.externalId
  );

  // Read cached playlist to ensure accurate live track count even before parent sync
  const cachedPlaylist = useConnectedLibrariesStore(
    (s) => s.playlistCache?.[`${playlist.providerId}:${playlist.externalId}`]
  );

  const displayTrackCount =
    (cachedPlaylist?.trackCount && cachedPlaylist.trackCount > 0)
      ? cachedPlaylist.trackCount
      : (cachedPlaylist?.externalTracks?.length && cachedPlaylist.externalTracks.length > 0)
      ? cachedPlaylist.externalTracks.length
      : (playlist.trackCount || 0);

  const count = `${displayTrackCount} ${displayTrackCount === 1 ? 'song' : 'songs'}`;

  return (
    <View style={styles.card}>
      <MediaTile
        kind="playlist"
        width={SIZE}
        title={playlist.title}
        subtitle={count}
        artwork={playlist.coverUrl || ''}
        accessibilityLabel={`Playlist, ${playlist.title}, ${count}`}
        onPress={() => onPress(playlist)}
      />
      <View style={styles.playSpot}>
        <IconButton
        round
        icon={playing ? 'pause' : 'play'}
        size={17}
        haptic={Haptics.ImpactFeedbackStyle.Medium}
        label={`${playing ? 'Pause' : 'Play'} ${playlist.title}`}
        onPress={() => onPlay(playlist)}
        style={styles.play}
      />
      </View>
    </View>
  );
});

const styles = StyleSheet.create({
  card: { width: SIZE, marginRight: 14 },
  playSpot: { position: 'absolute', right: 8, top: SIZE - 48 },
  play: { backgroundColor: 'rgba(16,16,22,0.72)' },
});
