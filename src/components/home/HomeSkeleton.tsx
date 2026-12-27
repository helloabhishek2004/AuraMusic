import React, { memo } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Skeleton } from '@/src/components/ui/skeleton';
import { usePlaybackInsets } from '@/src/hooks/use-playback-insets';
import { MIX_WIDTH, PAD } from './home-styles';

const ShelfSkeleton = () => (
  <View style={styles.shelf}>
    <Skeleton width={170} height={22} />
    <View style={styles.row}>
      {[0, 1, 2].map((key) => (
        <View key={key} style={styles.tile}>
          <Skeleton width={MIX_WIDTH} height={MIX_WIDTH} radius={14} />
          <Skeleton width={MIX_WIDTH * 0.8} height={14} />
          <Skeleton width={MIX_WIDTH * 0.5} height={12} />
        </View>
      ))}
    </View>
  </View>
);

/** Home's shape while the first mixes are made. */
export const HomeSkeleton = memo(function HomeSkeleton() {
  const insets = useSafeAreaInsets();
  const { bottomPadding } = usePlaybackInsets();
  return (
    <ScrollView
      scrollEnabled={false}
      accessible
      accessibilityLabel="Loading your music"
      contentContainerStyle={{ paddingHorizontal: PAD, paddingTop: insets.top + 18, paddingBottom: bottomPadding }}
    >
      <Skeleton width="68%" height={34} radius={10} />
      <Skeleton width="100%" height={320} radius={24} style={styles.hero} />
      <ShelfSkeleton />
      <ShelfSkeleton />
    </ScrollView>
  );
});

const styles = StyleSheet.create({
  hero: { marginTop: 20 },
  shelf: { marginTop: 32, gap: 14 },
  row: { flexDirection: 'row', gap: 14 },
  tile: { gap: 9 },
});
