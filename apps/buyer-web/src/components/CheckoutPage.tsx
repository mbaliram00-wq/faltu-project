import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { useStore } from '../state/store';
import { Button } from './ui/Button';
import { EmptyState } from './ui/EmptyState';
import { PageContainer } from './ui/PageContainer';

type Step = 'address' | 'offer' | 'payment' | 'confirm';

const STEPS: { id: Step; label: string }[] = [
  { id: 'address', label: 'Address' },
  { id: 'offer', label: 'Offer' },
  { id: 'payment', label: 'Payment' },
  { id: 'confirm', label: 'Confirm' },
];

function StepIndicator({ current }: { current: Step }) {
  const idx = STEPS.findIndex((s) => s.id === current);
  return (
    <ol className="checkout-steps">
      {STEPS.map((s, i) => (
        <li key={s.id} className={`checkout-step ${i <= idx ? 'checkout-step--active' : ''} ${i < idx ? 'checkout-step--done' : ''}`}>
          <span className="checkout-step-icon">{i < idx ? '✓' : i + 1}</span>
          <span className="checkout-step-label">{s.label}</span>
        </li>
      ))}
    </ol>
  );
}

function AddressStep() {
  const addressBook = useStore((s) => s.addressBook ?? []);
  const selectAddr = useStore((s) => s.selectCheckoutAddress);
  return (
    <div className="checkout-section">
      <h3 className="checkout-section-title">Delivery address</h3>
      {addressBook.length ? addressBook.map((a) => (
        <button key={a.id} type="button" className="checkout-address-card" onClick={() => selectAddr?.(a.id)}>
          <div className="checkout-address-info">
            <div className="checkout-address-label">{a.label ?? 'Saved address'}</div>
            <div className="checkout-address-text">{a.lat.toFixed(3)}, {a.lng.toFixed(3)}{a.citySlug ? ` · ${a.citySlug}` : ''}</div>
          </div>
        </button>
      )) : (
        <EmptyState title="No saved address" subtitle="Add one to continue" action={<Link to="/addresses">Address book</Link>} />
      )}
    </div>
  );
}

function OfferStep() {
  const promoCode = useStore((s) => s.promoCode ?? '');
  const setPromo = useStore((s) => s.setPromoCode);
  return (
    <div className="checkout-section">
      <h3 className="checkout-section-title">Offers</h3>
      <div className="row">
        <input
          type="text"
          placeholder="Promo code"
          defaultValue={promoCode}
          aria-label="Promo code"
          onBlur={(e) => setPromo?.(e.target.value)}
          style={{ flex: 1, padding: '.5rem', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-sm)' }}
        />
        <Button variant="secondary" onClick={() => { /* applied at pay */ }}>Apply at pay</Button>
      </div>
      <p className="muted">Promo is validated when you place the order. Cart stays as-is if it fails.</p>
    </div>
  );
}

function PaymentStep() {
  const method = useStore((s) => s.checkoutPaymentMethod ?? 'cod');
  const setMethod = useStore((s) => s.setCheckoutPaymentMethod);
  const options = [
    { value: 'cod', label: 'Cash on delivery' },
    { value: 'upi', label: 'UPI' },
    { value: 'wallet', label: 'Wallet' },
    { value: 'card', label: 'Card' },
  ];
  return (
    <fieldset className="checkout-section">
      <legend className="checkout-section-title">Payment method</legend>
      <div className="checkout-payment-options">
        {options.map((opt) => (
          <label key={opt.value} className={`checkout-payment-option ${method === opt.value ? 'checkout-payment-option--selected' : ''}`}>
            <input type="radio" name="payment" value={opt.value} checked={method === opt.value} onChange={() => setMethod?.(opt.value)} />
            <span className="checkout-payment-label">{opt.label}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function ConfirmStep() {
  const cart = useStore((s) => s.cart);
  const products = useStore((s) => s.products ?? []);
  const fmtPaisa = useStore((s) => s.fmtPaisa!);
  const totals = useStore((s) => s.cartTotals);
  const t = totals?.();
  const items = cart?.items ?? [];
  return (
    <div className="checkout-section">
      <h3 className="checkout-section-title">Order summary</h3>
      {items.map((item) => {
        const p = products.find((pr) => pr.id === item.productId);
        return p ? (
          <div key={item.productId} className="checkout-summary-item">
            <span>{p.name}</span>
            <span>×{item.quantity}</span>
            <span>{fmtPaisa(item.quantity * p.pricePaisa)}</span>
          </div>
        ) : null;
      })}
      {t && (
        <div className="checkout-summary-breakdown">
          <div className="checkout-summary-row"><span>Delivery</span><span>{fmtPaisa(t.feePaisa)}</span></div>
          {t.savingsPaisa > 0 && <div className="checkout-summary-row" style={{ color: 'var(--color-status-success)' }}><span>You save</span><span>-{fmtPaisa(t.savingsPaisa)}</span></div>}
          <div className="checkout-summary-total"><span>To pay</span><span>{fmtPaisa(t.totalPaisa)}</span></div>
        </div>
      )}
    </div>
  );
}

function SummaryRail() {
  const fmtPaisa = useStore((s) => s.fmtPaisa!);
  const totals = useStore((s) => s.cartTotals);
  const t = totals?.();
  if (!t) return null;
  return (
    <aside className="checkout-rail" aria-label="Order total">
      <div className="checkout-summary-row"><span>Items</span><span>{fmtPaisa(t.subtotalPaisa)}</span></div>
      <div className="checkout-summary-row"><span>Delivery</span><span>{fmtPaisa(t.feePaisa)}</span></div>
      <div className="checkout-summary-total"><span>To pay</span><span>{fmtPaisa(t.totalPaisa)}</span></div>
    </aside>
  );
}

export function CheckoutPage() {
  const step = useStore((s) => s.checkoutStep);
  const cart = useStore((s) => s.cart);
  const fmtPaisa = useStore((s) => s.fmtPaisa!);
  const totals = useStore((s) => s.cartTotals);
  const goBack = useStore((s) => s.prevCheckoutStep);
  const goNext = useStore((s) => s.nextCheckoutStep);
  const start = useStore((s) => s.startCheckout);
  const placeOrder = useStore((s) => s.placeOrder);
  const paymentStatus = useStore((s) => s.paymentStatus ?? 'idle');

  const items = cart?.items ?? [];
  const current: Step = step ?? 'address';

  useEffect(() => {
    if (!step && items.length) start?.();
  }, [step, items.length, start]);

  if (!items.length && paymentStatus !== 'success') {
    return (
      <PageContainer narrow>
        <EmptyState title="Cart is empty" subtitle="Add items before checkout" action={<Link to="/">Shop</Link>} />
      </PageContainer>
    );
  }

  const t = totals?.();
  const isConfirm = current === 'confirm';

  return (
    <PageContainer>
      <main id="main" className="checkout-layout" aria-label="Checkout">
        <div className="checkout-sheet">
          <div className="checkout-header">
            <button type="button" className="checkout-back" onClick={() => goBack?.()} aria-label="Back">←</button>
            <span className="checkout-title">Checkout</span>
          </div>
          <StepIndicator current={current} />
          <div className="checkout-body">
            {current === 'address' && <AddressStep />}
            {current === 'offer' && <OfferStep />}
            {current === 'payment' && <PaymentStep />}
            {current === 'confirm' && <ConfirmStep />}
            {paymentStatus === 'processing' && <p role="status">Processing payment…</p>}
            {paymentStatus === 'failed' && (
              <div className="card" role="alert">
                <p>Payment failed. Your cart is safe.</p>
                <Button variant="primary" onClick={() => void placeOrder?.()}>Try again</Button>
              </div>
            )}
          </div>
          <div className="checkout-footer">
            <div className="checkout-total">
              <span>Total</span>
              <span className="checkout-total-amount">{t ? fmtPaisa(t.totalPaisa) : ''}</span>
            </div>
            {isConfirm
              ? <Button variant="primary" disabled={paymentStatus === 'processing'} onClick={() => void placeOrder?.()}>
                  {paymentStatus === 'processing' ? 'Processing…' : 'Place order'}
                </Button>
              : <Button variant="primary" onClick={() => goNext?.()}>Continue</Button>}
          </div>
        </div>
        <SummaryRail />
      </main>
    </PageContainer>
  );
}
