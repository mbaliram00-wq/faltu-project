import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { TAB_BAR_HEIGHT, TAB_BAR_FLOAT_GAP } from '../nav/TabBar';

export const STICKY_CART_HEIGHT = 48;

export function useBottomChrome(stickyCart = false): number {
  const insets = useSafeAreaInsets();
  return TAB_BAR_HEIGHT + TAB_BAR_FLOAT_GAP + Math.max(insets.bottom, 8) + (stickyCart ? STICKY_CART_HEIGHT : 0) + 16;
}
