export const palette = {
  ink: '#ffffff',
  inkMuted: 'rgba(226, 221, 238, 0.72)',
  inkDim: 'rgba(226, 221, 238, 0.48)',
  background: '#07070c',
  backgroundRaised: '#101016',
  glass: 'rgba(20, 20, 28, 0.68)',
  glassDense: 'rgba(12, 12, 18, 0.82)',
  glassSoft: 'rgba(255, 255, 255, 0.055)',
  border: 'rgba(255, 255, 255, 0.10)',
  borderStrong: 'rgba(255, 255, 255, 0.18)',
  edge: 'rgba(255, 255, 255, 0.24)',
  primary: '#bf5af2',
  primaryMid: '#9b38da',
  primaryDeep: '#6f2bbe',
  blue: '#2f8cff',
  coral: '#ff7a8a',
  amber: '#ffd166',
  success: '#47e39a',
};

export const radius = {
  sm: 12,
  md: 16,
  lg: 22,
  xl: 28,
  pill: 999,
};

export const motion = {
  duration: {
    instant: 90,
    fast: 160,
    base: 240,
    slow: 360,
  },
  spring: {
    nav: { tension: 86, friction: 12 },
    press: { tension: 260, friction: 13 },
    sheet: { tension: 58, friction: 12 },
    soft: { tension: 68, friction: 11 },
  },
};

/** Floating glass, by thickness. `solid` replaces blur where the device can't do it. */
export const glassMaterial = {
  thin: { blur: 44, tint: 'rgba(18, 15, 27, 0.34)', solid: 'rgba(20, 17, 29, 0.94)' },
  thick: { blur: 72, tint: 'rgba(20, 17, 29, 0.46)', solid: 'rgba(24, 21, 33, 0.98)' },
};

export const sheet = {
  radius: 34,
  innerRadius: 22,
  margin: 8,
  padding: 16,
  rowHeight: 52,
  maxWidth: 560,
};

export const glass = {
  navBlur: 48,
  surfaceBlur: 54,
  denseBlur: 64,
  androidBlurLimit: 38,
};
