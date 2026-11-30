import { useState } from 'react';
import { useStore } from '../../state/store';
import { Button } from './Button';
import { Stepper } from './Stepper';
import { useWebLocale } from './LocaleProvider';

export function AddToCartButton({ productId, storeId, canAdd = true, orderabilityLabel }: { productId: string; storeId?: string; canAdd?: boolean; orderabilityLabel?: string }) {
  const { t } = useWebLocale();
  const cart = useStore((s) => s.cart);
  const stores = useStore((s) => s.stores ?? []);
  const addToCart = useStore((s) => s.addToCart);
  const updateQty = useStore((s) => s.updateCartItemQty);
  const removeItem = useStore((s) => s.removeCartItem);
  const [adding, setAdding] = useState(false);
  const isRestaurant = useStore((s) => s.serviceMode === 'restaurants');
  const deliveryPinKey = useStore((s) => s.deliveryPinKey ?? 'no-pin');
  const detailDelivery = useStore((s) => s.storeDetailDelivery);

  const line = cart?.items?.find((i) => i.productId === productId);
  const qty = line?.quantity ?? 0;
  const targetStore = storeId ?? cart?.storeId;
  const isRestaurantDetail = isRestaurant && window.location.pathname.startsWith('/store/');
  const confirmedDetail = detailDelivery?.storeId === targetStore && detailDelivery?.pinKey === deliveryPinKey ? detailDelivery?.result : undefined;
  const storeClosed = isRestaurantDetail ? confirmedDetail?.openNow === false
    : stores.find((s) => String(s.id) === String(targetStore))?.openNow === false;
  const addAllowed = canAdd && !storeClosed && (!isRestaurantDetail || confirmedDetail?.state === 'available');

  const handleAdd = async () => {
    if (!addAllowed) return;
    setAdding(true);
    try {
      await addToCart?.(productId, storeId);
    } finally {
      setAdding(false);
    }
  };

  if (qty > 0) {
    return (
      <Stepper
        value={qty}
        onChange={(newQty) => {
          if (newQty < 1) void removeItem?.(productId);
          else if (newQty < qty || addAllowed) void updateQty?.(productId, newQty);
        }}
        min={0}
        max={99}
        canInc={addAllowed}
      />
    );
  }

  return (
    <Button
      variant="primary"
      onClick={() => void handleAdd()}
      disabled={adding || !addAllowed}
      aria-busy={adding}
      title={!addAllowed ? (storeClosed ? t('store.closed') : orderabilityLabel) : undefined}
      style={{ minWidth: 64, fontSize: '.8rem', padding: '.35rem .75rem', fontWeight: 700 }}
    >
      {!addAllowed && !storeClosed ? t('cart.unavailable') : storeClosed ? t('store.closed') : adding ? t('cart.adding') : t('cart.addAction')}
    </Button>
  );
}
