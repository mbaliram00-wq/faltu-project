import { useCallback } from 'react';
import { Alert } from 'react-native';
import { useCart } from '../state/CartProvider';
import { toast } from '../components/ToastContainer';

export function useCartConflict(storeId: string) {
  const { cart, addToCart, clearCart } = useCart();

  const handleAddToCart = useCallback(async (productId: string) => {
    if (!storeId) return;
    const cartStoreId = cart?.storeId;
    if (cartStoreId && cartStoreId !== storeId) {
      Alert.alert('Different store', 'Your cart has items from another store. Clear cart and add from this store?', [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Clear & add', onPress: async () => { await clearCart(); await addToCart(storeId, productId); toast('success', 'Added to cart'); } },
      ]);
      return;
    }
    try {
      await addToCart(storeId, productId);
      toast('success', 'Added to cart');
    } catch {
      toast('error', 'Failed to add to cart');
    }
  }, [addToCart, storeId, cart, clearCart]);

  return { handleAddToCart };
}
