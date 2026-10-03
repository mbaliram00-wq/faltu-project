import { useCallback, useRef, useState, type ReactNode } from 'react';
import { useCart } from '../state/CartProvider';
import { toast } from '../components/ToastContainer';
import { DialogModal } from '../components/DialogModal';
import React from 'react';

/**
 * `onResult` reports only real outcomes: true = line exists, false = API
 * failure. It is never called on cancel or while the conflict dialog is
 * still open — callers must not treat silence as success.
 */
export function useCartConflict(storeId: string): {
  handleAddToCart: (productId: string, onResult?: (ok: boolean) => void) => Promise<void>;
  dialog: ReactNode;
} {
  const { cart, addToCart, clearCart } = useCart();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const pendingId = useRef<string | null>(null);
  const pendingResult = useRef<((ok: boolean) => void) | null>(null);

  const handleAddToCart = useCallback(
    async (productId: string, onResult?: (ok: boolean) => void) => {
      if (!storeId) return;
      const cartStoreId = cart?.storeId;
      if (cartStoreId && cartStoreId !== storeId) {
        pendingId.current = productId;
        pendingResult.current = onResult ?? null;
        setOpen(true);
        return;
      }
      try {
        await addToCart(storeId, productId);
        toast('success', 'Added to cart');
        onResult?.(true);
      } catch {
        toast('error', 'Failed to add to cart');
        onResult?.(false);
      }
    },
    [addToCart, storeId, cart],
  );

  const dialog = React.createElement(DialogModal, {
    visible: open,
    loading: busy,
    title: 'Different store',
    body: 'Your cart has items from another store. Clear cart and add from this store?',
    onClose: () => {
      if (busy) return;
      setOpen(false);
      pendingId.current = null;
      pendingResult.current = null;
    },
    actions: [
      {
        label: 'Keep cart',
        kind: 'secondary',
        onPress: () => {
          pendingId.current = null;
          pendingResult.current = null;
        },
      },
      {
        label: 'Clear & add',
        kind: 'destructive',
        onPress: async () => {
          const id = pendingId.current;
          const onResult = pendingResult.current;
          pendingId.current = null;
          pendingResult.current = null;
          setBusy(true);
          try {
            await clearCart();
            if (id) await addToCart(storeId, id);
            toast('success', 'Added to cart');
            onResult?.(true);
          } catch {
            toast('error', 'Failed to clear cart & add');
            onResult?.(false);
          } finally {
            setBusy(false);
            setOpen(false);
          }
        },
      },
    ],
  });

  return { handleAddToCart, dialog };
}
