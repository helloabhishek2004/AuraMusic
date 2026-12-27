import React, { memo, useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { FlashList } from '@shopify/flash-list';
import { ScrollPhysics } from '@/src/design/scroll-physics';
import { palette } from '@/src/design/tokens';
import { TopTrackRow } from './home-cards';
import { PAD, TOP_WIDTH } from './home-styles';

interface ShelfProps<T> {
  title: string;
  subtitle?: string;
  action?: React.ReactNode;
  data: T[];
  keyOf: (item: T, index: number) => string;
  render: (item: T, index: number) => React.ReactElement;
  snap?: number;
}

/** A titled row that scrolls sideways. */
export function Shelf<T>({ title, subtitle, action, data, keyOf, render, snap }: ShelfProps<T>) {
  return (
    <View style={styles.shelf}>
      <View style={styles.header}>
        <View style={styles.fill}>
          <Text style={styles.title} accessibilityRole="header">{title}</Text>
          {!!subtitle && <Text style={styles.subtitle} numberOfLines={2}>{subtitle}</Text>}
        </View>
        {action}
      </View>
      <FlashList
        horizontal
        data={data}
        keyExtractor={keyOf}
        renderItem={({ item, index }) => render(item, index)}
        contentContainerStyle={styles.content}
        snapToInterval={snap}
        {...ScrollPhysics.SNAPPY}
      />
    </View>
  );
}

const ROWS = 4;

export const TopTracksSection = memo(({ data, onPlay, onMore }: {
  data: any[];
  onPlay: (track: any) => void;
  onMore: (track: any) => void;
}) => {
  const columns = useMemo(() => {
    const top = data.slice(0, 12);
    return Array.from({ length: Math.ceil(top.length / ROWS) }, (_, at) => top.slice(at * ROWS, (at + 1) * ROWS));
  }, [data]);
  return (
    <Shelf
      title="Your Top Songs"
      data={columns}
      keyOf={(column) => column[0].id}
      snap={TOP_WIDTH}
      render={(column, at) => (
        <View style={styles.column}>
          {column.map((track, row) => (
            <TopTrackRow key={track.id} track={track} rank={at * ROWS + row + 1} onPress={() => onPlay(track)} onMore={() => onMore(track)} />
          ))}
        </View>
      )}
    />
  );
});
TopTracksSection.displayName = 'TopTracksSection';

const styles = StyleSheet.create({
  shelf: { marginBottom: 32 },
  fill: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: PAD, marginBottom: 13 },
  title: { fontFamily: 'Manrope_700Bold', fontSize: 21, letterSpacing: -0.4, color: palette.ink },
  subtitle: { fontFamily: 'Inter_400Regular', fontSize: 14, lineHeight: 19, color: palette.inkMuted, marginTop: 2 },
  content: { paddingLeft: PAD, paddingRight: PAD - 14 },
  column: { width: TOP_WIDTH, paddingRight: 16 },
});
