import React, { memo } from 'react';
import { StyleSheet } from 'react-native';
import * as Haptics from '@/src/utils/haptics';
import { useRouter } from 'expo-router';
import { palette as P } from '@/src/design/tokens';
import { usePlayerStore } from '@/src/features/player/store/player.store';
import { useDownloadStore } from '@/src/features/download/store/download.store';
import { DownloadManager } from '@/src/features/download/services/download.manager';
import { useLikesStore } from '@/src/features/likes/store/likes.store';
import { LiquidSheet, SheetAction, SheetGroup, useLastValue } from '@/src/components/ui/glass';
import { AuraArtwork } from '@/src/components/ui/aura-artwork';
import { isDeviceLocalTrack } from '@/src/features/player/utils/track-identity';
import { resolveArtwork } from '@/src/features/player/utils/artwork-resolver';

export const TrackActionSheet = memo(({ visible, track: current, onClose }: { visible: boolean; track: any; onClose: () => void }) => {
  const track = useLastValue(current);
  const router = useRouter();

  const playNext = usePlayerStore(s => s.playNext);
  const addToQueue = usePlayerStore(s => s.addToQueue);
  const toggleLike = useLikesStore(s => s.toggleLike);
  const isLiked = useLikesStore(s => !!(track?.id && s.likedTrackIds[track.id]));

  const downloadedTracks = useDownloadStore(s => s.downloadedTracks);
  const activeTasks = useDownloadStore(s => s.activeTasks);
  const addDownload = useDownloadStore(s => s.addDownload);
  const resumeDownload = useDownloadStore(s => s.resumeDownload);

  if (!track) return null;

  const isDownloaded = !!downloadedTracks[track.id];
  const task = activeTasks[track.id];
  const isDownloading = !!task && ['queued', 'preparing', 'downloading', 'verifying'].includes(task.status);
  const isDownloadPaused = task?.status === 'paused';

  const handlePlayNext = () => {
    playNext(track);
    onClose();
  };

  const handleAddToQueue = () => {
    addToQueue(track);
    onClose();
  };

  const handleLike = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    toggleLike({ ...track, art: track.art });
    onClose();
  };

  const handleDownload = () => {
    if (isDownloaded) {
      DownloadManager.removeDownload(track.id);
    } else if (isDownloadPaused) {
      resumeDownload(track.id);
    } else if (!isDownloading) {
      addDownload(track);
    }
    onClose();
  };

  const handleGoToAlbum = () => {
    onClose();
    if (track.albumId) {
      router.push(`/album/${track.albumId}`);
    }
  };

  const handleGoToArtist = () => {
    onClose();
    if (track.artistId) {
      router.push(`/artist/${track.artistId}`);
    }
  };

  return (
    <LiquidSheet
      visible={visible}
      onClose={onClose}
      title={track.title}
      subtitle={track.artist}
      leading={
        <AuraArtwork
          source={resolveArtwork(track, 'card')}
          entityName={track.title}
          entityType="song"
          style={styles.art}
          contentFit="cover"
          borderRadius={12}
        />
      }
    >
      <SheetGroup>
        <SheetAction icon="play-forward-outline" label="Play Next" onPress={handlePlayNext} />
        <SheetAction icon="list-outline" label="Add to Queue" onPress={handleAddToQueue} />
        <SheetAction
          icon={isLiked ? 'heart' : 'heart-outline'}
          color={isLiked ? P.primary : undefined}
          label={isLiked ? 'Unlike' : 'Like'}
          onPress={handleLike}
        />
        {!isDeviceLocalTrack(track) && (
          <SheetAction
            icon={isDownloaded ? 'trash-outline' : 'arrow-down-circle-outline'}
            label={isDownloaded ? 'Remove Download' : isDownloading ? 'Downloading' : isDownloadPaused ? 'Resume Download' : 'Download'}
            destructive={isDownloaded}
            busy={isDownloading}
            onPress={handleDownload}
          />
        )}
      </SheetGroup>
      {(track.albumId || track.artistId) && (
        <SheetGroup>
          {track.albumId && <SheetAction icon="disc-outline" label="Go to Album" onPress={handleGoToAlbum} />}
          {track.artistId && <SheetAction icon="person-outline" label="Go to Artist" onPress={handleGoToArtist} />}
        </SheetGroup>
      )}
    </LiquidSheet>
  );
});

const styles = StyleSheet.create({ art: { width: 52, height: 52, borderRadius: 12 } });
