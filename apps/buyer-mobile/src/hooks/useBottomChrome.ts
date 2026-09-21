import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { TAB_BAR_HEIGHT } from '../nav/TabBar';

export const STICKY_CART_HEIGHT = 48;

export function useBottomChrome(stickyCart = false): number {
  const insets = useSafeAreaInsets();
  return TAB_BAR_HEIGHT + insets.bottom + (stickyCart ? STICKY_CART_HEIGHT : 0) + 16;
}
