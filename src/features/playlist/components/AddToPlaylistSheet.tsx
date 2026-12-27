import React, { useCallback, useMemo, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Pressable,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from '@/src/utils/haptics';
import { useRouter } from 'expo-router';
import { usePlayerUIStore } from '@/src/features/player/store/player-ui.store';
import type { PlayerTrack } from '@/src/features/player/types/player';
import { usePlaylistStore } from '../store/playlist.store';
import { getShortStats } from '../utils/playlist-metrics';
import PlaylistArtwork from './PlaylistArtwork';
import type { Playlist } from '../types/playlist';
import { palette } from '@/src/design/tokens';
import { resolveArtwork } from '@/src/features/player/utils/artwork-resolver';
import { AuraArtwork } from '@/src/components/ui/aura-artwork';
import { LiquidSheet, SheetAction, SheetGroup, useLastValue } from '@/src/components/ui/glass';

interface AddToPlaylistSheetProps {
  visible: boolean;
  track: PlayerTrack | null;
  onClose: () => void;
}

interface FeedbackState {
  playlistId: string;
  type: 'added' | 'duplicate';
}

const AddToPlaylistSheet = React.memo(
  ({ visible, track: current, onClose }: AddToPlaylistSheetProps) => {
    const router = useRouter();
    const track = useLastValue(current);

    const playlistsMap = usePlaylistStore(s => s.playlists);
    const sortBy = usePlaylistStore(s => s.sortBy);
    const playlistOrder = usePlaylistStore(s => s.playlistOrder);
    
    const playlists = useMemo(
      () => usePlaylistStore.getState().getSortedPlaylists(),
      [playlistsMap, sortBy, playlistOrder]
    );
    const lastUsedPlaylistId = usePlaylistStore((s) => s.lastUsedPlaylistId);
    // The one used last comes first, since songs often go to the same place
    const ordered = useMemo(
      () => [...playlists].sort((a, b) => Number(b.id === lastUsedPlaylistId) - Number(a.id === lastUsedPlaylistId)),
      [playlists, lastUsedPlaylistId]
    );

    const [feedback, setFeedback] = useState<FeedbackState | null>(null);

    // Which playlists already contain this track
    const containingPlaylistIds = useMemo(() => {
      if (!track) return new Set<string>();
      return new Set(
        playlists
          .filter((p) => p.trackIds.includes(track.id))
          .map((p) => p.id)
      );
    }, [playlists, track]);

    const handleAdd = useCallback(
      (playlist: Playlist) => {
        if (!track) return;

        const result = usePlaylistStore.getState().addTrack(playlist.id, track);

        if (result === 'duplicate') {
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
          setFeedback({ playlistId: playlist.id, type: 'duplicate' });
          setTimeout(() => setFeedback(null), 1800);
        } else {
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
          usePlaylistStore.getState().setLastUsedPlaylist(playlist.id);
          setFeedback({ playlistId: playlist.id, type: 'added' });
          setTimeout(() => {
            setFeedback(null);
            onClose();
          }, 600);
        }
      },
      [track, onClose]
    );

    const handleCreateNew = useCallback(() => {
      onClose();
      usePlayerUIStore.getState().collapse();
      router.push('/create_playlist');
    }, [onClose, router]);

    if (!track) return null;

    return (
      <LiquidSheet
        visible={visible}
        onClose={onClose}
        title="Add to Playlist"
        subtitle={`${track.title} · ${track.artist}`}
        leading={
          <AuraArtwork
            source={resolveArtwork(track, 'card')}
            entityName={track.title}
            entityType="song"
            style={styles.trackArt}
            contentFit="cover"
            transition={250}
            cachePolicy="memory-disk"
            borderRadius={12}
          />
        }
      >
        <SheetGroup>
          <SheetAction icon="add" label="New Playlist" onPress={handleCreateNew} />
        </SheetGroup>
        {ordered.length > 0 && (
          <SheetGroup>
            {ordered.map((playlist) => {
              const state = feedback?.playlistId === playlist.id ? feedback.type : null;
              const contains = containingPlaylistIds.has(playlist.id);
              return (
                <Pressable
                  key={playlist.id}
                  style={({ pressed }) => [styles.row, pressed && styles.pressed]}
                  onPress={() => handleAdd(playlist)}
                  disabled={state === 'added'}
                  accessibilityRole="button"
                  accessibilityLabel={`${contains ? 'Already in' : 'Add to'} ${playlist.name}, ${getShortStats(playlist)}`}
                >
                  <PlaylistArtwork playlist={playlist} size={46} borderRadius={10} cachePolicy="memory-disk" />
                  <View style={styles.info}>
                    <Text style={styles.name} numberOfLines={1}>{playlist.name}</Text>
                    <Text style={styles.count} numberOfLines={1} accessibilityLiveRegion="polite">
                      {state === 'duplicate' ? 'Already in this playlist' : state === 'added' ? 'Added' : getShortStats(playlist)}
                    </Text>
                  </View>
                  {(contains || state === 'added') && <Ionicons name="checkmark" size={22} color={palette.primary} />}
                </Pressable>
              );
            })}
          </SheetGroup>
        )}
      </LiquidSheet>
    );
  }
);

AddToPlaylistSheet.displayName = 'AddToPlaylistSheet';

const styles = StyleSheet.create({
  trackArt: { width: 52, height: 52, borderRadius: 12 },
  row: { minHeight: 66, flexDirection: 'row', alignItems: 'center', gap: 13, paddingVertical: 9, paddingHorizontal: 14 },
  pressed: { backgroundColor: 'rgba(255,255,255,0.12)' },
  info: { flex: 1, minWidth: 0, gap: 1 },
  name: { fontFamily: 'Inter_500Medium', fontSize: 16, lineHeight: 22, color: palette.ink },
  count: { fontFamily: 'Inter_400Regular', fontSize: 13, lineHeight: 18, color: palette.inkMuted },
});

export default AddToPlaylistSheet;
