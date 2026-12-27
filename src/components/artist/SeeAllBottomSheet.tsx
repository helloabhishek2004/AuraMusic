import React, { memo, useCallback } from 'react';
import { ActivityIndicator, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { FlashList } from '@shopify/flash-list';
import { AuraArtwork } from '@/src/components/ui/aura-artwork';
import { LiquidSheet } from '@/src/components/ui/glass';
import { PressScale } from '@/src/components/ui/press-scale';
import { useNowPlayingTrack } from '@/src/context/MusicContext';
import { palette } from '@/src/design/tokens';
import { resolveArtwork } from '@/src/features/player/utils/artwork-resolver';
import type { AlbumDetails, MusicTrack } from '@/src/types/music';
import { SongRow } from './artist-shelves';

interface SeeAllBottomSheetProps {
  visible: boolean;
  title: string;
  data: any[];
  type: 'tracks' | 'albums';
  isFetching: boolean;
  onClose: () => void;
  onTrackPress: (track: MusicTrack) => void;
  onAlbumPress: (albumId: string) => void;
}

export const SeeAllBottomSheet = memo(({
  visible,
  title,
  data,
  type,
  isFetching,
  onClose,
  onTrackPress,
  onAlbumPress,
}: SeeAllBottomSheetProps) => {
  const { width } = useWindowDimensions();
  const currentId = useNowPlayingTrack()?.id;
  const artSize = (Math.min(width, 560) - 20 * 2 - 16) / 2;

  const renderItem = useCallback(({ item, index }: { item: MusicTrack & AlbumDetails; index: number }) =>
    type === 'tracks' ? (
      <View style={styles.row}>
        <SongRow song={item} current={item.id === currentId} onPress={onTrackPress} />
      </View>
    ) : (
      <PressScale
        scaleTo={0.97}
        onPress={() => onAlbumPress(item.id)}
        style={[styles.album, index % 2 === 0 ? styles.left : styles.right]}
        accessibilityRole="button"
        accessibilityLabel={item.title}
      >
        <AuraArtwork
          source={resolveArtwork({ art: item.thumbnail, title: item.title }, 'album')}
          entityName={item.title}
          entityType="album"
          style={{ width: artSize, height: artSize }}
          borderRadius={10}
        />
        <Text style={styles.title} numberOfLines={1}>{item.title}</Text>
        {!!item.year && <Text style={styles.detail}>{item.year}</Text>}
      </PressScale>
    ), [artSize, currentId, onAlbumPress, onTrackPress, type]);

  return (
    <LiquidSheet visible={visible} onClose={onClose} title={title} closeButton tall>
      <FlashList
        key={type}
        data={data}
        renderItem={renderItem as any}
        keyExtractor={(item: any) => item.id}
        numColumns={type === 'tracks' ? 1 : 2}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.content}
        ListFooterComponent={isFetching ? <ActivityIndicator style={styles.more} color={palette.inkMuted} /> : null}
      />
    </LiquidSheet>
  );
});
SeeAllBottomSheet.displayName = 'SeeAllBottomSheet';

const styles = StyleSheet.create({
  content: { paddingTop: 8, paddingBottom: 48 },
  row: { paddingHorizontal: 20 },
  album: { paddingBottom: 20 },
  left: { paddingLeft: 20 },
  right: { paddingLeft: 8 },
  title: { marginTop: 8, paddingRight: 12, fontFamily: 'Inter_500Medium', fontSize: 15, lineHeight: 20, color: palette.ink },
  detail: { fontFamily: 'Inter_400Regular', fontSize: 13, lineHeight: 18, color: palette.inkMuted },
  more: { marginVertical: 24 },
});
