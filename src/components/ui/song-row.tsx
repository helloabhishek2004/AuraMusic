import React, { memo } from 'react';
import { StyleSheet } from 'react-native';
import { DownloadButton } from '@/src/components/ui/download-button';
import { IconButton } from '@/src/components/ui/icon-button';
import { MediaRow } from '@/src/components/ui/media-row';
import { palette } from '@/src/design/tokens';
import { useLikesStore } from '@/src/features/likes/store/likes.store';
import { usePlayerStore } from '@/src/features/player/store/player.store';
import { resolveArtwork } from '@/src/features/player/utils/artwork-resolver';
import { formatDuration, parseDuration } from '@/src/utils/time';

export const LikeButton = memo(function LikeButton({ track }: { track: any }) {
  const liked = useLikesStore((state) => !!(track.id && state.likedTrackIds[track.id]));
  const toggleLike = useLikesStore((state) => state.toggleLike);
  return (
    <IconButton
      icon={liked ? 'heart' : 'heart-outline'}
      color={liked ? palette.primary : palette.inkMuted}
      label={liked ? `Unlike ${track.title}` : `Like ${track.title}`}
      selected={liked}
      onPress={() => toggleLike(track)}
    />
  );
});

/** The usual pair after a song: like it, keep it. */
export const SongButtons = ({ track }: { track: any }) => (
  <>
    <LikeButton track={track} />
    <DownloadButton track={track} size={20} color={palette.inkMuted} style={styles.download} />
  </>
);

interface SongRowProps {
  track: any;
  index: number;
  onPlay: (track: any, index: number) => void;
  onLongPress?: () => void;
  accessibilityHint?: string;
  /** In place of the artwork, e.g. a track number */
  leading?: React.ReactNode;
  /** In place of the like and download buttons */
  children?: React.ReactNode;
}

export const SongRow = memo(function SongRow({ track, index, onPlay, onLongPress, accessibilityHint, leading, children }: SongRowProps) {
  const current = usePlayerStore((state) => state.currentTrack?.id === track.id);
  const seconds = parseDuration(track.duration);
  const artist = track.artist || 'Unknown Artist';
  return (
    <MediaRow
      title={track.title}
      subtitle={artist}
      artwork={resolveArtwork(track, 'card')}
      leading={leading}
      detail={seconds ? formatDuration(seconds) : undefined}
      current={current}
      onPress={() => onPlay(track, index)}
      onLongPress={onLongPress}
      accessibilityLabel={`Play ${track.title} by ${artist}`}
      accessibilityHint={accessibilityHint}
    >
      {children ?? <SongButtons track={track} />}
    </MediaRow>
  );
});

const styles = StyleSheet.create({
  download: { width: 40, height: 48, alignItems: 'center', justifyContent: 'center' },
});
