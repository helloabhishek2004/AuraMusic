import { Ionicons } from "@expo/vector-icons";
import React from "react";
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useLikesStore } from "@/src/features/likes/store/likes.store";
import { BackPriority, useBackHandler } from "@/src/navigation/back";
import type { PlayerTrack } from "../types/player";

export type QueueMenuAnchor = { x: number; y: number; width: number; height: number };

interface QueueActionSheetProps {
  anchor: QueueMenuAnchor;
  track: PlayerTrack;
  onClose: () => void;
  onPlayNext?: () => void;
  onRemove?: () => void;
  onAddToPlaylist: () => void;
}

export const QueueActionSheet = ({ anchor, track, onClose, onPlayNext, onRemove, onAddToPlaylist }: QueueActionSheetProps) => {
  const liked = useLikesStore((state) => !!state.likedTrackIds[track.id]);
  const toggleLike = useLikesStore((state) => state.toggleLike);
  const { width, height, fontScale } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  useBackHandler({
    id: "queue-action-sheet",
    enabled: true,
    priority: BackPriority.ACTION_SHEET,
    onBack: () => {
      onClose();
      return true;
    },
  });

  const actions: {
    label: string;
    icon: React.ComponentProps<typeof Ionicons>["name"];
    run: () => void;
    destructive?: boolean;
  }[] = [
    { label: liked ? "Unlike" : "Like", icon: liked ? "heart" : "heart-outline", run: () => toggleLike(track) },
  ];
  if (onPlayNext) actions.push({ label: "Play Next", icon: "play-forward-outline", run: onPlayNext });
  actions.push({ label: "Add to Playlist", icon: "list-outline", run: onAddToPlaylist });
  if (onRemove) actions.push({ label: "Remove from Queue", icon: "trash-outline", run: onRemove, destructive: true });

  const menuWidth = Math.min(width - insets.left - insets.right - 24, 244 * Math.max(1, fontScale));
  const rowHeight = Math.max(48, Math.ceil(24 * fontScale));
  const menuHeight = rowHeight * actions.length + 10;
  const left = Math.max(insets.left + 12, Math.min(anchor.x + anchor.width - menuWidth, width - insets.right - 12 - menuWidth));
  const below = anchor.y + anchor.height + 6;
  const lowerLimit = height - insets.bottom - menuHeight - 12;
  const top = Math.max(insets.top + 8, below <= lowerLimit ? below : Math.min(anchor.y - menuHeight - 6, lowerLimit));

  return (
    <View style={StyleSheet.absoluteFill} accessibilityViewIsModal>
      <Pressable accessibilityRole="button" accessibilityLabel="Close track options" style={StyleSheet.absoluteFill} onPress={onClose} />
      <View style={[styles.menu, { top, left, width: menuWidth }]}>
        {actions.map(({ label, icon, run, destructive }) => (
          <Pressable
            key={label}
            accessibilityRole="button"
            onPress={() => {
              onClose();
              run();
            }}
            style={({ pressed }) => [styles.action, { minHeight: rowHeight }, pressed && styles.pressed]}
          >
            <Ionicons name={icon} size={19} color={destructive ? "#FF9C9B" : "#F5F1F6"} />
            <Text style={[styles.actionText, destructive && styles.destructive]}>{label}</Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  menu: {
    position: "absolute",
    backgroundColor: "#242129",
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255,255,255,0.22)",
    paddingVertical: 4,
    elevation: 12,
    shadowColor: "#000",
    shadowOpacity: 0.36,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 8 },
  },
  action: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 14 },
  pressed: { backgroundColor: "rgba(255,255,255,0.10)" },
  actionText: { flex: 1, color: "#F5F1F6", fontSize: 14, fontWeight: "600" },
  destructive: { color: "#FF9C9B" },
});
