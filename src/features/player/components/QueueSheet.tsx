import { Ionicons } from '@expo/vector-icons';
import React, { memo, useCallback, useEffect, useState } from 'react';
import { LayoutAnimation, Pressable, StyleSheet, Text, View } from 'react-native';
import DraggableFlatList, { RenderItemParams, ScaleDecorator } from 'react-native-draggable-flatlist';
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AuraArtwork } from '@/src/components/ui/aura-artwork';
import { LiquidSheet } from '@/src/components/ui/glass';
import { PressScale } from '@/src/components/ui/press-scale';
import { palette } from '@/src/design/tokens';
import AddToPlaylistSheet from '@/src/features/playlist/components/AddToPlaylistSheet';
import { useSettingsStore } from '@/src/features/settings/store/settings.store';
import { useReducedMotionPreference } from '@/src/hooks/use-accessibility-preferences';
import * as Haptics from '@/src/utils/haptics';
import { usePlayerStore } from '../store/player.store';
import type { PlayerTrack } from '../types/player';
import { resolveArtwork } from '../utils/artwork-resolver';
import { QueueActionSheet } from './QueueActionSheet';

const ROW_H = 64;

const Bar = ({ playing, delay }: { playing: boolean; delay: number }) => {
  const height = useSharedValue(0.35);
  useEffect(() => {
    height.value = playing
      ? withDelay(delay, withRepeat(withTiming(1, { duration: 420, easing: Easing.inOut(Easing.sin) }), -1, true))
      : withTiming(0.35, { duration: 200 });
    return () => cancelAnimation(height);
  }, [delay, height, playing]);
  const style = useAnimatedStyle(() => ({ transform: [{ scaleY: height.value }] }));
  return <Animated.View style={[s.bar, style]} />;
};

const NowPlayingBars = () => {
  const isPlaying = usePlayerStore((state) => state.isPlaying);
  const reduceMotion = useReducedMotionPreference();
  const playing = isPlaying && !reduceMotion;
  return (
    <View style={s.bars}>
      <Bar playing={playing} delay={0} />
      <Bar playing={playing} delay={160} />
      <Bar playing={playing} delay={80} />
    </View>
  );
};

function Toggle({ icon, label, on, onPress }: {
  icon: React.ComponentProps<typeof Ionicons>['name'];
  label: string;
  on: boolean;
  onPress: () => void;
}) {
  return (
    <PressScale
      wrapperStyle={s.toggleWrap}
      style={[s.toggle, on && s.toggleOn]}
      haptic={Haptics.ImpactFeedbackStyle.Light}
      onPress={onPress}
      accessibilityRole="switch"
      accessibilityLabel={label}
      accessibilityState={{ checked: on }}
    >
      <Ionicons name={icon} size={20} color={on ? '#17131F' : palette.ink} />
    </PressScale>
  );
}

interface QueueRowProps {
  item: PlayerTrack;
  isCurrent: boolean;
  isPast: boolean;
  isActive: boolean;
  onPress: () => void;
  onMenu: () => void;
  drag: () => void;
}

const QueueRow = memo(({ item, isCurrent, isPast, isActive, onPress, onMenu, drag }: QueueRowProps) => (
  <View style={[s.row, isActive && s.rowLifted, isCurrent && s.rowCurrent]}>
    <Pressable
      style={({ pressed }) => [s.rowMain, isPast && s.past, pressed && s.pressed]}
      onPress={onPress}
      onLongPress={drag}
      delayLongPress={260}
      disabled={isActive}
      accessibilityRole="button"
      accessibilityLabel={`${item.title}, ${item.artist}`}
      accessibilityState={{ selected: isCurrent }}
    >
      <View>
        <AuraArtwork
          source={resolveArtwork(item, 'card')}
          entityName={item.title}
          entityType="song"
          style={s.art}
          borderRadius={8}
          transition={120}
        />
        {isCurrent && <View style={s.artShade}><NowPlayingBars /></View>}
      </View>
      <View style={s.text}>
        <Text style={s.title} numberOfLines={1}>{item.title || '—'}</Text>
        <Text style={s.artist} numberOfLines={1}>{item.artist || 'Unknown Artist'}</Text>
      </View>
    </Pressable>
    <Pressable
      onPress={onMenu}
      disabled={isActive}
      style={({ pressed }) => [s.iconButton, pressed && s.pressed]}
      accessibilityRole="button"
      accessibilityLabel={`Options for ${item.title}`}
    >
      <Ionicons name="ellipsis-horizontal" size={18} color="rgba(255,255,255,0.6)" />
    </Pressable>
    <Pressable
      onPressIn={drag}
      disabled={isActive}
      style={s.iconButton}
      accessibilityRole="button"
      accessibilityLabel={`Move ${item.title}`}
      accessibilityHint="Hold and drag"
    >
      <Ionicons name="reorder-three-outline" size={24} color="rgba(255,255,255,0.4)" />
    </Pressable>
  </View>
));
QueueRow.displayName = 'QueueRow';

/** Mounted only while the sheet is up, so it always opens at the current song. */
function QueueList({ onMenu, onPlayed }: { onMenu: (track: PlayerTrack, index: number) => void; onPlayed: () => void }) {
  const insets = useSafeAreaInsets();
  const queue = usePlayerStore((state) => state.queue);
  const currentIndex = usePlayerStore((state) => state.currentIndex);
  const reorderQueue = usePlayerStore((state) => state.reorderQueue);
  // The list keeps its own order, so a dropped row doesn't wait for the player
  const [items, setItems] = useState(queue);
  const [source, setSource] = useState(queue);
  if (source !== queue) {
    setSource(queue);
    setItems(queue);
  }
  const [startAt, setStartAt] = useState<number | null>(null);
  const bottomPad = insets.bottom + 24;
  const [unique] = useState(() => new Set(queue.map((track: PlayerTrack) => track.id)).size === queue.length);

  const play = useCallback((index: number) => {
    const state = usePlayerStore.getState();
    if (index < 0 || index >= state.queue.length || index === state.currentIndex) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    void state.jumpToQueueIndex(index);
    onPlayed();
  }, [onPlayed]);

  const renderItem = useCallback(({ item, getIndex, drag, isActive }: RenderItemParams<PlayerTrack>) => {
    const index = getIndex() ?? -1;
    return (
      <ScaleDecorator activeScale={1.03}>
        <QueueRow
          item={item}
          isCurrent={index === currentIndex}
          isPast={index >= 0 && index < currentIndex}
          isActive={isActive}
          onPress={() => play(index)}
          onMenu={() => onMenu(item, index)}
          drag={drag}
        />
      </ScaleDecorator>
    );
  }, [currentIndex, onMenu, play]);

  if (queue.length === 0) {
    return (
      <View style={s.empty}>
        <Text style={s.emptyTitle}>Nothing Queued</Text>
        <Text style={s.emptyText}>Songs you play or add will show up here.</Text>
      </View>
    );
  }

  // Starting further down than the list can scroll would leave a blank space above the first row
  if (startAt === null) {
    return (
      <View
        style={s.fill}
        onLayout={(event) => {
          const furthest = (queue.length * ROW_H + bottomPad - event.nativeEvent.layout.height) / ROW_H;
          setStartAt(Math.max(0, Math.min(currentIndex, Math.floor(furthest))));
        }}
      />
    );
  }

  return (
    <DraggableFlatList
      data={items}
      extraData={currentIndex}
      keyExtractor={(item, index) => (unique ? item.id : `${item.id}_${index}`)}
      renderItem={renderItem}
      getItemLayout={(_, index) => ({ length: ROW_H, offset: ROW_H * index, index })}
      initialScrollIndex={startAt}
      initialNumToRender={14}
      activationDistance={12}
      onDragBegin={() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium)}
      onPlaceholderIndexChange={() => Haptics.selectionAsync()}
      onDragEnd={({ data, from, to }) => {
        setItems(data);
        if (from !== to) reorderQueue(from, to);
      }}
      showsVerticalScrollIndicator={false}
      overScrollMode="never"
      containerStyle={s.fill}
      contentContainerStyle={{ paddingBottom: bottomPad }}
    />
  );
}

interface QueueSheetProps {
  isVisible: boolean;
  onClose: () => void;
}

export const QueueSheet = ({ isVisible, onClose }: QueueSheetProps) => {
  const count = usePlayerStore((state) => state.queue.length);
  const queue = usePlayerStore((state) => state.queue);
  const currentIndex = usePlayerStore((state) => state.currentIndex);
  const isShuffle = usePlayerStore((state) => state.isShuffle);
  const repeatMode = usePlayerStore((state) => state.repeatMode);
  const autoplay = useSettingsStore((state) => state.autoplayEnabled);

  const [menu, setMenu] = useState<{ track: PlayerTrack; index: number } | null>(null);
  const [playlistTrack, setPlaylistTrack] = useState<PlayerTrack | null>(null);
  if (!isVisible && menu) setMenu(null);

  const openMenu = useCallback((track: PlayerTrack, index: number) => {
    if (index < 0) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setMenu({ track, index });
  }, []);

  /** The queue may have moved on while the menu was open */
  const menuTarget = () => {
    const state = usePlayerStore.getState();
    if (!menu || state.queue[menu.index] !== menu.track || menu.index === state.currentIndex) return null;
    return { state, index: menu.index };
  };
  const remove = () => {
    const target = menuTarget();
    if (!target) return;
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    target.state.removeFromQueue(target.index);
  };
  const playNext = () => {
    const target = menuTarget();
    if (!target) return;
    const { state, index } = target;
    state.reorderQueue(index, Math.max(0, state.currentIndex + (index > state.currentIndex ? 1 : 0)));
  };

  const cycleRepeat = () => {
    const state = usePlayerStore.getState();
    state.setRepeatMode(state.repeatMode === 'off' ? 'queue' : state.repeatMode === 'queue' ? 'track' : 'off');
  };

  const upcoming = Math.max(0, count - currentIndex - 1);

  return (
    <>
      <LiquidSheet
        visible={isVisible}
        onClose={onClose}
        tall
        closeButton
        title="Queue"
        subtitle={upcoming === 0 ? 'Last song' : `${upcoming} ${upcoming === 1 ? 'song' : 'songs'} to come`}
      >
        <View style={s.toggles}>
          <Toggle icon="shuffle" label="Shuffle" on={isShuffle} onPress={() => { void usePlayerStore.getState().toggleShuffle(); }} />
          <View style={s.toggleWrap}>
            <Toggle
              icon={repeatMode === 'off' ? 'repeat-outline' : 'repeat'}
              label={repeatMode === 'track' ? 'Repeat this song' : repeatMode === 'queue' ? 'Repeat queue' : 'Repeat'}
              on={repeatMode !== 'off'}
              onPress={cycleRepeat}
            />
            {repeatMode === 'track' && <Text pointerEvents="none" style={s.repeatOne}>1</Text>}
          </View>
          <Toggle icon="infinite" label="Autoplay similar songs" on={autoplay} onPress={() => useSettingsStore.getState().toggleSetting('autoplayEnabled')} />
        </View>
        <QueueList onMenu={openMenu} onPlayed={onClose} />
        <QueueActionSheet
          visible={!!menu && queue[menu.index] === menu.track}
          track={menu?.track ?? null}
          onClose={() => setMenu(null)}
          onPlayNext={menu && menu.index !== currentIndex && menu.index !== currentIndex + 1 ? playNext : undefined}
          onRemove={menu && menu.index !== currentIndex ? remove : undefined}
          onAddToPlaylist={() => { if (menu) setPlaylistTrack(menu.track); }}
        />
      </LiquidSheet>
      <AddToPlaylistSheet
        visible={playlistTrack !== null}
        track={playlistTrack}
        onClose={() => setPlaylistTrack(null)}
      />
    </>
  );
};

const s = StyleSheet.create({
  fill: { flex: 1 },
  toggles: { flexDirection: 'row', gap: 10, paddingHorizontal: 20, paddingTop: 10, paddingBottom: 14 },
  toggleWrap: { flex: 1 },
  toggle: { height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.12)' },
  toggleOn: { backgroundColor: 'rgba(255,255,255,0.92)' },
  repeatOne: { position: 'absolute', top: 6, left: '50%', marginLeft: 10, fontFamily: 'Inter_600SemiBold', fontSize: 10, color: '#17131F' },
  row: { height: ROW_H, flexDirection: 'row', alignItems: 'center', paddingRight: 8 },
  rowLifted: { backgroundColor: 'rgba(58,52,72,0.98)', borderRadius: 14, elevation: 8 },
  rowCurrent: { backgroundColor: 'rgba(255,255,255,0.08)' },
  rowMain: { flex: 1, height: ROW_H, flexDirection: 'row', alignItems: 'center', gap: 13, paddingLeft: 20 },
  past: { opacity: 0.5 },
  pressed: { opacity: 0.55 },
  art: { width: 46, height: 46 },
  artShade: { ...StyleSheet.absoluteFillObject, borderRadius: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.45)' },
  bars: { flexDirection: 'row', alignItems: 'center', gap: 3 },
  bar: { width: 3, height: 17, borderRadius: 1.5, backgroundColor: palette.ink },
  text: { flex: 1, gap: 1 },
  title: { fontFamily: 'Inter_500Medium', fontSize: 16, lineHeight: 21, letterSpacing: -0.2, color: palette.ink },
  artist: { fontFamily: 'Inter_400Regular', fontSize: 13, lineHeight: 18, color: palette.inkMuted },
  iconButton: { width: 44, height: ROW_H, alignItems: 'center', justifyContent: 'center' },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 6, paddingHorizontal: 40, paddingBottom: 80 },
  emptyTitle: { fontFamily: 'Manrope_700Bold', fontSize: 20, lineHeight: 26, color: palette.ink },
  emptyText: { fontFamily: 'Inter_400Regular', fontSize: 15, lineHeight: 21, color: palette.inkMuted, textAlign: 'center' },
});
