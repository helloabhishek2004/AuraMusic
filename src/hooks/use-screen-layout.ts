import { useWindowDimensions } from 'react-native';

/** Reading and choosing is easier in a column than across a whole tablet. */
const COLUMN = 680;

/**
 * How much room there is right now. It changes when a tablet turns or shares
 * its screen, so nothing that depends on it can be worked out once at launch.
 */
export function useScreenLayout() {
  const { width, height } = useWindowDimensions();
  const wide = width >= 700;
  const pad = wide ? 32 : 20;
  return {
    width,
    height,
    /** Room for more than a phone's single column */
    wide,
    landscape: width > height,
    /** The space at each side of a page */
    pad,
    /** The space at each side that keeps lists and forms to a readable column */
    gutter: Math.max(pad, Math.round((width - COLUMN) / 2)),
  };
}
