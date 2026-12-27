import { Dimensions } from 'react-native';

export const PAD = 20;
export const SONG_WIDTH = 146;
export const MIX_WIDTH = 164;
/** Leaves the edge of the next column showing, so the shelf reads as scrollable */
const { width, height } = Dimensions.get('window');
export const TOP_WIDTH = Math.min(Math.min(width, height) - PAD * 2 - 24, 420);
