import { useState } from 'react';
import { useStore } from '../../state/store';
import { Button } from './Button';
import { Stepper } from './Stepper';

export function AddToCartButton({ productId, storeId }: { productId: string; storeId?: string }) {
  const cart = useStore((s) => s.cart);
  const addToCart = useStore((s) => s.addToCart);
  const updateQty = useStore((s) => s.updateCartItemQty);
  const removeItem = useStore((s) => s.removeCartItem);
  const [adding, setAdding] = useState(false);

  const line = cart?.items?.find((i) => i.productId === productId);
  const qty = line?.quantity ?? 0;

  const handleAdd = async () => {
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
          else void updateQty?.(productId, newQty);
        }}
        min={0}
        max={99}
      />
    );
  }

  return (
    <Button variant="primary" onClick={() => void handleAdd()} disabled={adding} style={{ minWidth: 64, fontSize: '.8rem', padding: '.35rem .75rem', fontWeight: 700 }}>
      {adding ? '…' : 'ADD'}
    </Button>
  );
}
