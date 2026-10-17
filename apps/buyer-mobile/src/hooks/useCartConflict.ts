import { useCallback, useRef, useState, type ReactNode } from 'react';
import { useCart } from '../state/CartProvider';
import { toast } from '../components/ToastContainer';
import { normalizeError } from '../errors/normalizeError';
import { logEvent } from '../observability/logger';
import { DialogModal } from '../components/DialogModal';
import React from 'react';

/**
 * `onResult` reports only real outcomes: true = line exists, false = API
 * failure. It is never called on cancel or while the conflict dialog is
 * still open — callers must not treat silence as success.
 *
 * `itemStoreId` overrides `storeId` for calls where the item carries its own
 * store (cross-store search results). The conflict check and the clear-and-add
 * path both use the effective store.
 */
export function useCartConflict(storeId: string): {
  handleAddToCart: (
    productId: string,
    onResult?: (ok: boolean) => void,
    itemStoreId?: string,
    /** Zomato parity: add-on lines carry their customizations through conflict-clear too. */
    customizations?: { name: string; value: string; pricePaisa?: number }[],
  ) => Promise<void>;
  dialog: ReactNode;
} {
  const { cart, addToCart, clearCart } = useCart();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const pendingId = useRef<string | null>(null);
  const pendingStore = useRef<string | null>(null);
  const pendingMods = useRef<{ name: string; value: string; pricePaisa?: number }[] | undefined>(undefined);
  const pendingResult = useRef<((ok: boolean) => void) | null>(null);

  const handleAddToCart = useCallback(
    async (
      productId: string,
      onResult?: (ok: boolean) => void,
      itemStoreId?: string,
      customizations?: { name: string; value: string; pricePaisa?: number }[],
    ) => {
      const target = itemStoreId || storeId;
      if (!target) return;
      const cartStoreId = cart?.storeId;
      if (cartStoreId && cartStoreId !== target) {
        pendingId.current = productId;
        pendingStore.current = target;
        pendingMods.current = customizations;
        pendingResult.current = onResult ?? null;
        setOpen(true);
        return;
      }
      try {
        await addToCart(target, productId, customizations);
        toast('success', 'Added to cart');
        onResult?.(true);
      } catch (e) {
        // Non-retryable (out of stock, invalid product) vs network flap —
        // only the former means the product itself is unavailable.
        if (!normalizeError(e).retryable) {
          logEvent('product_unavailable', { productId });
        }
        toast('error', 'Failed to add to cart');
        onResult?.(false);
      }
    },
    [addToCart, storeId, cart],
  );

  const dropPending = () => {
    pendingId.current = null;
    pendingStore.current = null;
    pendingMods.current = undefined;
    pendingResult.current = null;
  };

  const dialog = React.createElement(DialogModal, {
    visible: open,
    loading: busy,
    title: 'Different store',
    body: 'Your cart has items from another store. Clear cart and add from this store?',
    onClose: () => {
      if (busy) return;
      setOpen(false);
      dropPending();
    },
    actions: [
      {
        label: 'Keep cart',
        kind: 'secondary',
        onPress: () => {
          dropPending();
        },
      },
      {
        label: 'Clear & add',
        kind: 'destructive',
        onPress: async () => {
          const id = pendingId.current;
          const sid = pendingStore.current ?? storeId;
          const mods = pendingMods.current;
          const onResult = pendingResult.current;
          dropPending();
          setBusy(true);
          try {
            await clearCart();
            if (id) await addToCart(sid, id, mods);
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
