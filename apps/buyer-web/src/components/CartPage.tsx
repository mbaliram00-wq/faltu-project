import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useStore } from '../state/store';
import { Stepper } from './ui/Stepper';
import { Badge } from './ui/Badge';
import { Button } from './ui/Button';
import { EmptyState } from './ui/EmptyState';
import { PageContainer } from './ui/PageContainer';
import { toast } from '../lib/toast';

export function CartPage() {
  const cart = useStore((s) => s.cart);
  const cartStock = useStore((s) => s.cartStock);
  const products = useStore((s) => s.products ?? []);
  const stores = useStore((s) => s.stores ?? []);
  const bootLoading = useStore((s) => s.bootLoading ?? false);
  const fmtPaisa = useStore((s) => s.fmtPaisa!);
  const cartTotals = useStore((s) => s.cartTotals);
  const updateQty = useStore((s) => s.updateCartItemQty);
  const removeItem = useStore((s) => s.removeCartItem);
  const clearCartFn = useStore((s) => s.clearCart);
  const trimStockFn = useStore((s) => s.trimCartStock);
  const startCheckout = useStore((s) => s.startCheckout);
  const [stockTrimBusy, setStockTrimBusy] = useState(false);
  const checkoutActionInFlight = useRef(false);

  const totals = cartTotals?.();
  const items = cart?.items ?? [];
  const store = stores.find((s) => String(s.id) === String(cart?.storeId));

  if (bootLoading) {
    return (
      <PageContainer narrow>
        <section className="card cart-section" aria-label="Cart">
          <h2>Cart</h2>
          <div className="skeleton-row" /><div className="skeleton-row" /><div className="skeleton-row" />
        </section>
      </PageContainer>
    );
  }

  if (!items.length) {
    return (
      <PageContainer narrow>
        <section className="card cart-section" aria-label="Cart">
          <EmptyState
            title="Your cart is waiting"
            subtitle="Add something tasty — or restock the pantry"
            action={<Link to="/" className="primary" style={{ display: 'inline-block', padding: '.5rem 1rem' }}>Start shopping</Link>}
          />
        </section>
      </PageContainer>
    );
  }

  const hasStockIssue = cartStock != null && !cartStock.ok;

  // The CTA promises to trim unavailable quantities before opening checkout.
  // The server response is authoritative and updates both cart and stock state.
  const runStockTrim = async (): Promise<boolean> => {
    if (checkoutActionInFlight.current) return false;
    if (!trimStockFn) {
      toast("Couldn't update item availability. Refresh the cart and try again.", 'error');
      return false;
    }
    checkoutActionInFlight.current = true;
    setStockTrimBusy(true);
    try {
      await trimStockFn();
      return true;
    } catch {
      toast("Couldn't update item availability. Refresh the cart and try again.", 'error');
      return false;
    } finally {
      checkoutActionInFlight.current = false;
      setStockTrimBusy(false);
    }
  };

  const handleProceedToCheckout = async () => {
    if (checkoutActionInFlight.current) return;
    if (hasStockIssue) {
      const trimmed = await runStockTrim();
      if (!trimmed) return;
    }
    if (checkoutActionInFlight.current) return;
    checkoutActionInFlight.current = true;
    try {
      startCheckout?.();
    } finally {
      checkoutActionInFlight.current = false;
    }
  };

  return (
    <PageContainer narrow>
      <section className="card cart-section" aria-label="Cart" id="cart-section">
        <div className="row-header">
          <h2 className="u-m0" aria-live="polite">
            Cart ({items.length})
            {store && <span className="muted"> · {store.name}</span>}
            {cartStock && !cartStock.ok && <span className="badge badge-warning">Some items are short</span>}
          </h2>
        </div>

        {totals && (
          <div className="cart-fee-summary">
            <div className="row u-row-between u-m0"><span className="muted">Items</span><span>{fmtPaisa(totals.subtotalPaisa)}</span></div>
            {totals.savingsPaisa > 0 && <div className="row u-row-between u-m0"><span className="muted">You save</span><span style={{ color: 'var(--color-status-success)', fontWeight: 600 }}>{fmtPaisa(totals.savingsPaisa)}</span></div>}
            <div className="row u-row-between u-m0"><span className="muted">Delivery</span><span>{!totals.feeKnown ? <span className="muted">At checkout</span> : totals.feePaisa === 0 && totals.freeAbove > 0 ? <span style={{ color: 'var(--color-status-success)' }}>Free</span> : fmtPaisa(totals.feePaisa)}</span></div>
            <div className="row u-row-between u-m0" style={{ borderTop: '1px solid var(--color-border)', paddingTop: '.35rem', fontWeight: 600 }}>
              <span>To pay</span><span>{fmtPaisa(totals.totalPaisa)}</span>
            </div>
          </div>
        )}

        {totals && totals.freeAbove > 0 && (
          <div className={`free-delivery-progress ${totals.remaining <= 0 ? 'free-delivery-progress--unlocked' : ''}`}>
            {totals.remaining > 0
              ? <>Add {fmtPaisa(totals.remaining)} more for <strong>free delivery</strong></>
              : <strong>Free delivery unlocked</strong>}
            <div className="progress-track"><div className="progress-fill" style={{ width: `${totals.progress * 100}%` }} /></div>
          </div>
        )}

        <ul className="list" aria-label="Cart items">
          {items.map((item) => {
            const product = products.find((p) => p.id === item.productId);
            const stock = cartStock?.lines?.find((l) => l.productId === item.productId);
            const displayName = product?.name ?? `Item ${item.productId.slice(0, 8)}`;
            const oos = stock && stock.available === 0;

            return (
              <li key={item.productId}>
                <div>
                  <span>{displayName}</span>
                  {stock && (
                    stock.ok
                      ? <span className="muted"> · {stock.available} avail</span>
                      : <Badge variant="warning">{oos ? 'Out of stock' : `need ${stock.quantity}, have ${stock.available}`}</Badge>
                  )}
                </div>
                <div className="row u-row u-m0">
                  <Stepper
                    value={item.quantity}
                    onChange={(qty) => {
                      if (qty < 1) void removeItem?.(item.productId);
                      else void updateQty?.(item.productId, qty);
                    }}
                    min={0}
                    max={99}
                    disabled={stockTrimBusy}
                  />
                  <Button variant="subtle" disabled={stockTrimBusy} onClick={() => {
                    const qty = item.quantity;
                    void removeItem?.(item.productId);
                    toast(`Removed ${displayName}`, 'info', {
                      label: 'Undo',
                      fn: () => { void updateQty?.(item.productId, qty); },
                    });
                  }}>Remove</Button>
                </div>
              </li>
            );
          })}
        </ul>

        <div className="row u-row-between u-m0" style={{ marginTop: '.5rem' }}>
          <Button variant="ghost" disabled={stockTrimBusy} onClick={() => void clearCartFn?.()}>Clear</Button>
          {hasStockIssue && <Button variant="ghost" disabled={stockTrimBusy} onClick={() => void runStockTrim()}>
            {stockTrimBusy ? 'Updating stock…' : 'Trim stock'}
          </Button>}
          <Button variant="primary" disabled={stockTrimBusy} onClick={() => void handleProceedToCheckout()}>
            {stockTrimBusy ? 'Updating stock…' : hasStockIssue ? 'Trim & checkout' : `Pay ${totals ? fmtPaisa(totals.totalPaisa) : ''} →`}
          </Button>
        </div>
      </section>
    </PageContainer>
  );
}
