import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { cartStockForLines } from '@faltu/buyer-app';
import { useStore } from '../state/store';
import { Stepper } from './ui/Stepper';
import { Badge } from './ui/Badge';
import { Button } from './ui/Button';
import { EmptyState } from './ui/EmptyState';
import { PageContainer } from './ui/PageContainer';
import { toast } from '../lib/toast';
import { useWebLocale } from './ui/LocaleProvider';

export function CartPage() {
  const { t } = useWebLocale();
  const cart = useStore((s) => s.cart);
  const snapshot = useStore((s) => s.cartStock);
  const cartStock = cartStockForLines(cart ?? null, snapshot ?? null);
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
        <section className="card cart-section" aria-label={t('cart.title')}>
          <h2>{t('cart.title')}</h2>
          <div className="skeleton-row" /><div className="skeleton-row" /><div className="skeleton-row" />
        </section>
      </PageContainer>
    );
  }

  if (!items.length) {
    return (
      <PageContainer narrow>
        <section className="card cart-section" aria-label={t('cart.title')}>
          <EmptyState
            title={t('cart.waiting')}
            subtitle={t('cart.addSomething')}
            action={<Link to="/" className="primary" style={{ display: 'inline-block', padding: '.5rem 1rem' }}>{t('cart.startShopping')}</Link>}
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
      toast(t('cart.stockUpdateError'), 'error');
      return false;
    }
    checkoutActionInFlight.current = true;
    setStockTrimBusy(true);
    try {
      await trimStockFn();
      return true;
    } catch {
      toast(t('cart.stockUpdateError'), 'error');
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
      <section className="card cart-section" aria-label={t('cart.title')} id="cart-section">
        <div className="row-header">
          <h2 className="u-m0" aria-live="polite">
            {t('cart.title')} ({items.length})
            {store && <span className="muted"> · {store.name}</span>}
            {cartStock && !cartStock.ok && <span className="badge badge-warning">{t('cart.someShort')}</span>}
          </h2>
        </div>

        {totals && (
          <div className="cart-fee-summary">
            <div className="row u-row-between u-m0"><span className="muted">{t('cart.items')}</span><span>{fmtPaisa(totals.subtotalPaisa)}</span></div>
            {totals.savingsPaisa > 0 && <div className="row u-row-between u-m0"><span className="muted">{t('cart.youSave')}</span><span style={{ color: 'var(--color-status-success)', fontWeight: 600 }}>{fmtPaisa(totals.savingsPaisa)}</span></div>}
            <div className="row u-row-between u-m0"><span className="muted">{t('cart.delivery')}</span><span>{!totals.feeKnown ? <span className="muted">{t('cart.atCheckout')}</span> : totals.feePaisa === 0 && totals.freeAbove > 0 ? <span style={{ color: 'var(--color-status-success)' }}>{t('cart.free')}</span> : fmtPaisa(totals.feePaisa)}</span></div>
            <div className="row u-row-between u-m0" style={{ borderTop: '1px solid var(--color-border)', paddingTop: '.35rem', fontWeight: 600 }}>
              <span>{t('cart.toPay')}</span><span>{fmtPaisa(totals.totalPaisa)}</span>
            </div>
          </div>
        )}

        {totals && totals.freeAbove > 0 && (
          <div className={`free-delivery-progress ${totals.remaining <= 0 ? 'free-delivery-progress--unlocked' : ''}`}>
            {totals.remaining > 0
              ? <>{t('cart.addMore').replace('{amount}', fmtPaisa(totals.remaining))} <strong>{t('cart.freeDelivery')}</strong></>
              : <strong>{t('cart.freeUnlocked')}</strong>}
            <div className="progress-track"><div className="progress-fill" style={{ width: `${totals.progress * 100}%` }} /></div>
          </div>
        )}

        <ul className="list" aria-label={t('cart.items')}>
          {items.map((item, index) => {
            const product = products.find((p) => p.id === item.productId);
            const stock = cartStock?.lines[index];
            const displayName = product?.name ?? `Item ${item.productId.slice(0, 8)}`;
            const oos = stock && stock.available === 0;

            return (
              <li key={item.productId + '-' + index}>
                <div>
                  <span>{displayName}</span>
                  {stock?.available != null && (
                    stock.ok
                      ? <span className="muted"> · {t('cart.availableCount').replace('{count}', String(stock.available))}</span>
                      : <Badge variant="warning">{oos ? t('cart.outOfStock') : t('cart.needHave').replace('{need}', String(stock.quantity)).replace('{have}', String(stock.available))}</Badge>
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
                    canInc={stock?.available == null || item.quantity < stock.available}
                    disabled={stockTrimBusy}
                  />
                  <Button variant="subtle" disabled={stockTrimBusy} onClick={() => {
                    const qty = item.quantity;
                    void removeItem?.(item.productId);
                    toast(t('cart.removedItem').replace('{item}', displayName), 'info', {
                      label: t('cart.undo'),
                      fn: () => { void updateQty?.(item.productId, qty); },
                    });
                  }}>{t('cart.remove')}</Button>
                </div>
              </li>
            );
          })}
        </ul>

        <div className="row u-row-between u-m0" style={{ marginTop: '.5rem' }}>
          <Button variant="ghost" disabled={stockTrimBusy} onClick={() => void clearCartFn?.()}>{t('cart.clear')}</Button>
          {hasStockIssue && <Button variant="ghost" disabled={stockTrimBusy} onClick={() => void runStockTrim()}>
            {stockTrimBusy ? t('cart.updatingStock') : t('cart.trimStock')}
          </Button>}
          <Button variant="primary" disabled={stockTrimBusy} onClick={() => void handleProceedToCheckout()}>
            {stockTrimBusy ? t('cart.updatingStock') : hasStockIssue ? t('cart.trimCheckout') : `${t('cart.toPay')} ${totals ? fmtPaisa(totals.totalPaisa) : ''} →`}
          </Button>
        </div>
      </section>
    </PageContainer>
  );
}
