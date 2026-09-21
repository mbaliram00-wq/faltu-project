import { useCallback, useRef, useState, type ReactNode } from 'react';
import { useCart } from '../state/CartProvider';
import { toast } from '../components/ToastContainer';
import { DialogModal } from '../components/DialogModal';
import React from 'react';

export function useCartConflict(storeId: string): {
  handleAddToCart: (productId: string) => Promise<void>;
  dialog: ReactNode;
} {
  const { cart, addToCart, clearCart } = useCart();
  const [open, setOpen] = useState(false);
  const pendingId = useRef<string | null>(null);

  const handleAddToCart = useCallback(async (productId: string) => {
    if (!storeId) return;
    const cartStoreId = cart?.storeId;
    if (cartStoreId && cartStoreId !== storeId) {
      pendingId.current = productId;
      setOpen(true);
      return;
    }
    try {
      await addToCart(storeId, productId);
      toast('success', 'Added to cart');
    } catch {
      toast('error', 'Failed to add to cart');
    }
  }, [addToCart, storeId, cart]);

  const dialog = React.createElement(DialogModal, {
    visible: open,
    title: 'Different store',
    body: 'Your cart has items from another store. Clear cart and add from this store?',
    onClose: () => { setOpen(false); pendingId.current = null; },
    actions: [
      { label: 'Keep cart', kind: 'secondary', onPress: () => { pendingId.current = null; } },
      {
        label: 'Clear & add',
        kind: 'destructive',
        onPress: () => {
          const id = pendingId.current;
          pendingId.current = null;
          void (async () => {
            await clearCart();
            if (id) {
              await addToCart(storeId, id);
              toast('success', 'Added to cart');
            }
          })();
        },
      },
    ],
  });

  return { handleAddToCart, dialog };
}
