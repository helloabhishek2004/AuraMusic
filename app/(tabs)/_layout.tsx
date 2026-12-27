import React, { useCallback, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Tabs } from 'expo-router';
import { FloatingNavBar } from '@/src/components/navigation/FloatingNavBar';
import { GlassContentOverride, GlassTarget } from '@/src/components/ui/glass';
import { palette } from '@/src/design/tokens';

type SceneTargets = Record<string, React.RefObject<View | null> | undefined>;

/** The nav bar can only blur a view it isn't inside, so each tab's page is its own blur target. */
function TabScene({ name, onTarget, children }: {
  name: string;
  onTarget: (name: string, node: View | null) => void;
  children: React.ReactNode;
}) {
  const onNode = useCallback((node: View | null) => onTarget(name, node), [name, onTarget]);
  return <GlassTarget onNode={onNode} style={styles.scene}>{children}</GlassTarget>;
}

export default function TabLayout() {
  const [targets, setTargets] = useState<SceneTargets>({});
  const onTarget = useCallback((name: string, node: View | null) => {
    setTargets((current) => ({ ...current, [name]: node ? { current: node } : undefined }));
  }, []);

  const renderTabBar = useCallback((props: any) => (
    <GlassContentOverride target={targets[props.state.routes[props.state.index]?.name]}>
      <FloatingNavBar {...props} />
    </GlassContentOverride>
  ), [targets]);

  return (
      <Tabs
        backBehavior="history"
        detachInactiveScreens
        tabBar={renderTabBar}
        screenLayout={({ route, children }) => (
          <TabScene name={route.name} onTarget={onTarget}>{children}</TabScene>
        )}
        screenOptions={{
          headerShown: false,
          lazy: true,
          freezeOnBlur: true,
          sceneStyle: { backgroundColor: palette.background },
        }}
      >
        <Tabs.Screen
          name="index"
          options={{
            title: 'Home',
          }}
        />
        <Tabs.Screen
          name="search"
          options={{
            title: 'Search',
          }}
        />
        <Tabs.Screen
          name="library"
          options={{
            title: 'Library',
          }}
        />
        <Tabs.Screen
          name="settings"
          options={{
            title: 'Settings',
          }}
        />
      </Tabs>
  );
}

const styles = StyleSheet.create({ scene: { flex: 1 } });
