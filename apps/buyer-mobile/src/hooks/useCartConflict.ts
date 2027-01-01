import { useCallback, useRef, useState, type ReactNode } from 'react';
import { useCart } from '../state/CartProvider';
import { toast } from '../components/ToastContainer';
import { normalizeError } from '../errors/normalizeError';
import { logEvent } from '../observability/logger';
import { DialogModal } from '../components/DialogModal';
import { useLocale } from '../i18n/LocaleProvider';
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
  const { t } = useLocale();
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
      const customizationSignature = (mods: { name: string; value: string; pricePaisa?: number }[] | undefined) =>
        JSON.stringify((mods ?? []).map((m) => ({ name: m.name, value: m.value, pricePaisa: m.pricePaisa ?? null })).sort((a, b) => `${a.name}:${a.value}`.localeCompare(`${b.name}:${b.value}`)));
      const existing = cart?.items?.find((i) => String(i.productId) === productId);
      if (existing && customizationSignature(existing.customizations as any) !== customizationSignature(customizations)) {
        toast('error', t('cart.addonConflict'));
        onResult?.(false);
        return;
      }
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
        toast('success', t('cart.added'));
        onResult?.(true);
      } catch (e) {
        const normalized = normalizeError(e);
        if (normalized.code === 'CART_ADDON_CONFLICT') {
          toast('error', t('cart.addonConflict'));
        } else {
          // Non-retryable (out of stock, invalid product) vs network flap —
          // only the former means the product itself is unavailable.
          if (!normalized.retryable) {
            logEvent('product_unavailable', { productId });
          }
          toast('error', t('cart.addFailed'));
        }
        onResult?.(false);
      }
    },
    [addToCart, storeId, cart, t],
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
    title: t('cart.differentStoreTitle'),
    body: t('cart.differentStoreBody'),
    onClose: () => {
      if (busy) return;
      setOpen(false);
      dropPending();
    },
    actions: [
      {
        label: t('cart.keepCart'),
        kind: 'secondary',
        onPress: () => {
          dropPending();
        },
      },
      {
        label: t('cart.clearAndAdd'),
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
            toast('success', t('cart.added'));
            onResult?.(true);
          } catch {
            toast('error', t('cart.clearAddFailed'));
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
