const SIZES = [160, 320, 544, 1080];

/**
 * YouTube serves covers at whatever size the address asks for, and lists ask for tiny ones.
 * This asks for a size that is sharp at the width being drawn, and never for a smaller one.
 */
export function sharpArtwork(uri: string, widthPx: number): string {
  if (!/^https:\/\/[a-z0-9.-]+\.(googleusercontent|ggpht)\.com\//.test(uri)) return uri;
  const match = uri.match(/=w(\d+)-h(\d+)(-|$)/);
  if (!match || match[1] !== match[2]) return uri;
  // A little stretching isn't visible, so a tile just over a size doesn't need the next one up
  const wanted = SIZES.find((size) => size * 1.15 >= widthPx) ?? SIZES[SIZES.length - 1];
  if (wanted <= Number(match[1])) return uri;
  return uri.replace(match[0], `=w${wanted}-h${wanted}${match[3]}`);
}
