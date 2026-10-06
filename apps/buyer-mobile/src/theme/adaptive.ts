/**
 * Adaptive layout utilities (P3-08).
 * Provides screen-size breakpoints for tablet/foldable layouts.
 */
import { Dimensions } from 'react-native';

export type ScreenSize = 'phone' | 'tablet' | 'desktop';

export function getScreenSize(): ScreenSize {
  const { width } = Dimensions.get('window');
  if (width >= 1024) return 'desktop';
  if (width >= 768) return 'tablet';
  return 'phone';
}

/** Number of columns for a product grid based on screen size. */
export function productGridColumns(): number {
  const size = getScreenSize();
  if (size === 'desktop') return 4;
  if (size === 'tablet') return 3;
  return 2;
}

/** Max content width for readability on large screens. */
export function maxContentWidth(): number {
  const { width } = Dimensions.get('window');
  return Math.min(width, 960);
}

/** Tile width for a 2/3/4-col product grid (16dp page pad, 8dp gap). */
export function productTileWidth(hPad = 32, gap = 8): number {
  const cols = productGridColumns();
  return Math.floor((maxContentWidth() - hPad - gap * (cols - 1)) / cols);
}
