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
    <ol className="checkout-steps" aria-label="Checkout progress">
      {STEPS.map((s, i) => (
        <li key={s.id} className={`checkout-step ${i <= idx ? 'checkout-step--active' : ''} ${i < idx ? 'checkout-step--done' : ''}`} aria-current={i === idx ? 'step' : undefined}>
          <span className="checkout-step-icon" aria-hidden="true">{i < idx ? '✓' : i + 1}</span>
          <span className="checkout-step-label">{s.label}</span>
        </li>
      ))}
    </ol>
  );
}

function formatCoordinates(lat: number, lng: number): string {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return 'Location details unavailable';
  return `${lat.toFixed(4)}, ${lng.toFixed(4)}`;
}

function isValidDeliveryAddress(address: { id?: string; lat?: number | null; lng?: number | null } | null | undefined): boolean {
  if (!address?.id?.trim() || address.lat == null || address.lng == null) return false;
  const latText = String(address.lat).trim();
  const lngText = String(address.lng).trim();
  if (!latText || !lngText) return false;
  const lat = Number(latText);
  const lng = Number(lngText);
  return Number.isFinite(lat) && lat >= -90 && lat <= 90
    && Number.isFinite(lng) && lng >= -180 && lng <= 180;
}

function AddressStep() {
  const addressBook = useStore((s) => s.addressBook ?? []);
  const selectAddr = useStore((s) => s.selectCheckoutAddress);
  const selectedAddressId = useStore((s) => s.selectedCheckoutAddressId ?? '');
  const addressSelectionBusy = useStore((s) => s.addressSelectionBusy ?? false);
  const addressBookError = useStore((s) => s.addressBookError ?? null);
  const addressBookLoading = useStore((s) => s.addressBookLoading ?? false);
  const refreshAddressBook = useStore((s) => s.refreshAddressBook);
  const validAddresses = addressBook.filter(isValidDeliveryAddress);
  return (
    <div className="checkout-section">
      <h3 className="checkout-section-title">Delivery address</h3>
      {addressBookError ? (
        <div role="alert" className="checkout-address-load-error">
          <p>{validAddresses.length ? 'Could not verify the latest saved-location list. Refresh before continuing.' : addressBookError}</p>
          <Button variant="secondary" disabled={addressBookLoading} onClick={() => void refreshAddressBook?.()}>{addressBookLoading ? 'Retrying…' : 'Retry'}</Button>
        </div>
      ) : null}
      {validAddresses.length ? (
        <div className="checkout-address-list" role="group" aria-label="Choose delivery address">
          {validAddresses.map((a) => {
            const selected = selectedAddressId === a.id;
            return (
              <button
                key={a.id}
                type="button"
                className={`checkout-address-card ${selected ? 'checkout-address-card--selected' : ''}`}
                onClick={() => void selectAddr?.(a.id)}
                disabled={addressSelectionBusy || addressBookLoading}
                aria-pressed={selected}
              >
                <span className="checkout-address-icon" aria-hidden="true">⌖</span>
                <span className="checkout-address-info">
                  <span className="checkout-address-label">{a.label?.trim() || 'Saved delivery pin'}</span>
                  <span className="checkout-address-text">{a.label?.includes(' — ') ? a.label.split(' — ').slice(1).join(' — ') : a.citySlug ? a.citySlug.replace(/-/g, ' ') : 'Delivery location saved'}</span>
                  <span className="checkout-address-coordinates">{formatCoordinates(a.lat, a.lng)} · map pin</span>
                </span>
                <span className="checkout-address-check" aria-hidden="true">{selected ? '✓' : ''}</span>
              </button>
            );
          })}
        </div>
      ) : addressBookError ? null : (
        <EmptyState title="No saved address" subtitle="Add a delivery location to continue" action={<Link to="/addresses">Add delivery location</Link>} />
      )}
      <p className="checkout-address-note">The label identifies your saved pin. Confirm that the map pin is placed at your exact drop-off location.</p>
      <Link to="/addresses" className="checkout-manage-addresses">Manage saved locations</Link>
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
          value={promoCode}
          aria-label="Promo code"
          onChange={(e) => setPromo?.(e.target.value)}
          autoComplete="off"
          style={{ flex: 1, padding: '.5rem', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-sm)' }}
        />
        <span className="muted">Checked at checkout</span>
      </div>
      <p className="muted">Your promo is validated before the order is placed. Your cart stays unchanged if it is not eligible.</p>
    </div>
  );
}

function PaymentStep() {
  const method = useStore((s) => s.checkoutPaymentMethod ?? 'cod');
  const setMethod = useStore((s) => s.setCheckoutPaymentMethod);
  const options = [
    { value: 'cod', label: 'Cash on delivery' },
    { value: 'prepaid', label: 'Pay online' },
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
      {method === 'prepaid' && <p className="muted" role="note">Online payment availability depends on the payment options enabled for your account and region.</p>}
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
        ) : (
          <div key={item.productId} className="checkout-summary-item">
            <span>Item unavailable in the current catalog</span>
            <span>×{item.quantity}</span>
            <span>—</span>
          </div>
        );
      })}
      {t && (
        <div className="checkout-summary-breakdown">
          <div className="checkout-summary-row"><span>Delivery</span><span>{fmtPaisa(t.feePaisa)}</span></div>
          {t.savingsPaisa > 0 && <div className="checkout-summary-row"><span>You save</span><span>-{fmtPaisa(t.savingsPaisa)}</span></div>}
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
  const addressBook = useStore((s) => s.addressBook ?? []);
  const selectedAddressId = useStore((s) => s.selectedCheckoutAddressId ?? '');
  const addressBookError = useStore((s) => s.addressBookError ?? null);
  const addressBookLoading = useStore((s) => s.addressBookLoading ?? false);

  const selectedAddress = addressBook.find((address) => address.id === selectedAddressId);
  const canContinueFromAddress = !addressBookError && !addressBookLoading && isValidDeliveryAddress(selectedAddress);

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
            {current === 'address' && (
              <>
                <AddressStep />
                {!canContinueFromAddress && (
                  <p className="checkout-address-error" role="status">
                    Choose a saved delivery address to continue.
                  </p>
                )}
              </>
            )}
            {current === 'offer' && <OfferStep />}
            {current === 'payment' && <PaymentStep />}
            {current === 'confirm' && <ConfirmStep />}
            {paymentStatus === 'processing' && <p role="status" aria-live="polite">Processing payment…</p>}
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
              <span className="checkout-total-amount">{t ? fmtPaisa(t.totalPaisa) : '—'}</span>
            </div>
            {isConfirm
              ? <Button variant="primary" disabled={paymentStatus === 'processing'} onClick={() => void placeOrder?.()}>
                  {paymentStatus === 'processing' ? 'Processing…' : 'Place order'}
                </Button>
              : <Button variant="primary" disabled={current === 'address' && !canContinueFromAddress} onClick={() => goNext?.()}>Continue</Button>}
          </div>
        </div>
        <SummaryRail />
      </main>
    </PageContainer>
  );
}
