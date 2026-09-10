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
