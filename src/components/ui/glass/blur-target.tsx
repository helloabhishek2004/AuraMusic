import React, { createContext, useCallback, useContext, useMemo, useState } from 'react';
import { Platform, StyleProp, View, ViewStyle } from 'react-native';
import { BlurTargetView } from 'expo-blur';

/**
 * Android can only blur a view it is told about, so floating glass has to name what sits behind it.
 *  - content: the current page, blurred by the nav bar and mini player
 *  - window:  everything on screen, blurred by sheets and dialogs
 * Glass must never be a child of the target it blurs.
 */
type Target = React.RefObject<View | null>;
type Layer = 'content' | 'window';
type Targets = Partial<Record<Layer, Target>>;

const TargetsContext = createContext<Targets>({});
const RegisterContext = createContext<(layer: Layer, node: View | null) => void>(() => undefined);

/** Real blur is a GPU effect from Android 12; older versions get a solid tint instead. */
export const CAN_BLUR = Platform.OS === 'ios' || (Platform.OS === 'android' && Number(Platform.Version) >= 31);

export function GlassProvider({ children }: { children: React.ReactNode }) {
  const [targets, setTargets] = useState<Targets>({});
  // A new ref object per node lets BlurView notice when its target appears or changes
  const register = useCallback((layer: Layer, node: View | null) => {
    setTargets((current) => {
      if ((current[layer]?.current ?? null) === node) return current;
      return { ...current, [layer]: node ? { current: node } : undefined };
    });
  }, []);
  return (
    <RegisterContext.Provider value={register}>
      <TargetsContext.Provider value={targets}>{children}</TargetsContext.Provider>
    </RegisterContext.Provider>
  );
}

export function GlassTarget({ layer, onNode, style, children }: {
  layer?: Layer;
  /** Hands over the node instead of registering it for the whole app */
  onNode?: (node: View | null) => void;
  style?: StyleProp<ViewStyle>;
  children: React.ReactNode;
}) {
  const register = useContext(RegisterContext);
  const ref = useCallback((node: View | null) => {
    if (layer) register(layer, node);
    onNode?.(node);
  }, [layer, onNode, register]);
  return (
    <BlurTargetView ref={ref as unknown as Target} style={style}>
      {children}
    </BlurTargetView>
  );
}

/** Points glass inside `children` at a different page, e.g. the active tab. */
export function GlassContentOverride({ target, children }: { target?: Target; children: React.ReactNode }) {
  const parent = useContext(TargetsContext);
  const value = useMemo(() => ({ ...parent, content: target }), [parent, target]);
  return <TargetsContext.Provider value={value}>{children}</TargetsContext.Provider>;
}

export function useGlassTarget(layer: Layer): Target | undefined {
  return useContext(TargetsContext)[layer];
}
