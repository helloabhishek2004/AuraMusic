import React from "react";
import { StyleSheet } from "react-native";
import { AuraArtwork } from "@/src/components/ui/aura-artwork";
import { LiquidSheet, SheetAction, SheetGroup, useLastValue } from "@/src/components/ui/glass";
import { useLikesStore } from "@/src/features/likes/store/likes.store";
import type { PlayerTrack } from "../types/player";
import { resolveArtwork } from "../utils/artwork-resolver";

interface QueueActionSheetProps {
  visible: boolean;
  track: PlayerTrack | null;
  onClose: () => void;
  onPlayNext?: () => void;
  onRemove?: () => void;
  onAddToPlaylist: () => void;
}

export const QueueActionSheet = ({ visible, track: current, onClose, onPlayNext, onRemove, onAddToPlaylist }: QueueActionSheetProps) => {
  const track = useLastValue(current);
  const liked = useLikesStore((state) => !!track && !!state.likedTrackIds[track.id]);
  const toggleLike = useLikesStore((state) => state.toggleLike);
  if (!track) return null;

  const run = (action: () => void) => () => {
    onClose();
    action();
  };

  return (
    <LiquidSheet
      visible={visible}
      onClose={onClose}
      title={track.title}
      subtitle={track.artist}
      leading={
        <AuraArtwork
          source={resolveArtwork(track, "card")}
          entityName={track.title}
          entityType="song"
          style={styles.art}
          contentFit="cover"
          borderRadius={12}
        />
      }
    >
      <SheetGroup>
        <SheetAction icon={liked ? "heart" : "heart-outline"} label={liked ? "Unlike" : "Like"} onPress={run(() => toggleLike(track))} />
        {onPlayNext && <SheetAction icon="play-forward-outline" label="Play Next" onPress={run(onPlayNext)} />}
        <SheetAction icon="add-circle-outline" label="Add to Playlist" onPress={run(onAddToPlaylist)} />
      </SheetGroup>
      {onRemove && (
        <SheetGroup>
          <SheetAction icon="trash-outline" label="Remove from Queue" destructive onPress={run(onRemove)} />
        </SheetGroup>
      )}
    </LiquidSheet>
  );
};

const styles = StyleSheet.create({ art: { width: 52, height: 52, borderRadius: 12 } });
