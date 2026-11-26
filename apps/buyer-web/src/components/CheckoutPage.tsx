import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { useStore } from '../state/store';
import { Button } from './ui/Button';
import { EmptyState } from './ui/EmptyState';
import { PageContainer } from './ui/PageContainer';
import { useWebLocale } from './ui/LocaleProvider';

type Step = 'address' | 'offer' | 'payment' | 'confirm';

function StepIndicator({ current }: { current: Step }) {
  const { t: label } = useWebLocale();
  const steps: { id: Step; label: string }[] = [
    { id: 'address', label: label('checkout.address') },
    { id: 'offer', label: label('checkout.offer') },
    { id: 'payment', label: label('checkout.payment') },
    { id: 'confirm', label: label('checkout.confirm') },
  ];
  const idx = steps.findIndex((s) => s.id === current);
  return (
    <ol className="checkout-steps" aria-label={label('checkout.progress')}>
      {steps.map((s, i) => (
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
  const { t: label } = useWebLocale();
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
      <h3 className="checkout-section-title">{label('checkout.deliveryAddress')}</h3>
      {addressBookError ? (
        <div role="alert" className="checkout-address-load-error">
          <p>{validAddresses.length ? label('checkout.couldNotVerify') : addressBookError}</p>
          <Button variant="secondary" disabled={addressBookLoading} onClick={() => void refreshAddressBook?.()}>{addressBookLoading ? label('checkout.retrying') : label('checkout.retry')}</Button>
        </div>
      ) : null}
      {validAddresses.length ? (
        <div className="checkout-address-list" role="group" aria-label={label('checkout.chooseDeliveryAddress')}>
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
                  <span className="checkout-address-label">{a.label?.trim() || label('checkout.savedPin')}</span>
                  <span className="checkout-address-text">{a.label?.includes(' — ') ? a.label.split(' — ').slice(1).join(' — ') : a.citySlug ? a.citySlug.replace(/-/g, ' ') : label('checkout.locationSaved')}</span>
                  <span className="checkout-address-coordinates">{formatCoordinates(a.lat, a.lng)} · map pin</span>
                </span>
                <span className="checkout-address-check" aria-hidden="true">{selected ? '✓' : ''}</span>
              </button>
            );
          })}
        </div>
      ) : addressBookError ? null : (
        <EmptyState title={label("checkout.noSavedAddress")} subtitle={label("checkout.addLocation")} action={<Link to="/addresses">{label("checkout.addLocationAction")}</Link>} />
      )}
      <p className="checkout-address-note">{label("checkout.addressPinNote")}</p>
      <Link to="/addresses" className="checkout-manage-addresses">{label('checkout.manageLocations')}</Link>
    </div>
  );
}

function OfferStep() {
  const { t: label } = useWebLocale();
  const promoCode = useStore((s) => s.promoCode ?? '');
  const setPromo = useStore((s) => s.setPromoCode);
  return (
    <div className="checkout-section">
      <h3 className="checkout-section-title">{label('checkout.offers')}</h3>
      <div className="row">
        <input
          type="text"
          placeholder={label("checkout.promoCode")}
          value={promoCode}
          aria-label={label("checkout.promoCode")}
          onChange={(e) => setPromo?.(e.target.value)}
          autoComplete="off"
          style={{ flex: 1, padding: '.5rem', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-sm)' }}
        />
        <span className="muted">{label('checkout.checkedAtCheckout')}</span>
      </div>
      <p className="muted">{label('checkout.promoNote')}</p>
    </div>
  );
}

function PaymentStep() {
  const { t: label } = useWebLocale();
  const method = useStore((s) => s.checkoutPaymentMethod ?? 'cod');
  const setMethod = useStore((s) => s.setCheckoutPaymentMethod);
  const upiAvailable = useStore((s) => s.youpiUpiAvailable === true);
  const checking = useStore((s) => s.paymentMethodsChecking === true);
  const busy = useStore((s) => s.checkoutBusy === true);
  const retry = useStore((s) => s.refreshPaymentMethods);
  const options = [
    { value: 'cod', label: label('checkout.payment.cash'), detail: label('checkout.payment.cashDetail') },
    ...(!import.meta.env.PROD ? [{ value: 'prepaid', label: label('checkout.payment.upiTest'), detail: checking ? label('checkout.payment.upiChecking') : upiAvailable ? label('checkout.payment.upiHosted') : label('checkout.payment.upiUnavailable') }] : []),
  ];
  return (
    <fieldset className="checkout-section">
      <legend className="checkout-section-title">{label('checkout.paymentMethod')}</legend>
      <div className="checkout-payment-options">
        {options.map((opt) => (
          <label key={opt.value} className={`checkout-payment-option ${method === opt.value ? 'checkout-payment-option--selected' : ''}`}>
            <input type="radio" name="payment" value={opt.value} checked={method === opt.value} disabled={busy || (opt.value === 'prepaid' && (!upiAvailable || checking))} onChange={() => setMethod?.(opt.value)} />
            <span className="checkout-payment-label"><strong>{opt.label}</strong><small>{opt.detail}</small></span>
          </label>
        ))}
      </div>
      <p className="muted" role="status">{method === 'cod' ? label('checkout.payment.cashNote') : upiAvailable ? label('checkout.payment.upiWarning') : label('checkout.payment.upiRetryNote')}</p>
      {!import.meta.env.PROD && !upiAvailable && !checking && <Button variant="primary" disabled={busy} onClick={() => void retry?.()}>{label('checkout.payment.upiRetry')}</Button>}
    </fieldset>
  );
}

function ConfirmStep() {
  const { t: label } = useWebLocale();
  const cart = useStore((s) => s.cart);
  const products = useStore((s) => s.products ?? []);
  const fmtPaisa = useStore((s) => s.fmtPaisa!);
  const totals = useStore((s) => s.cartTotals);
  const t = totals?.();
  const items = cart?.items ?? [];
  return (
    <div className="checkout-section">
      <h3 className="checkout-section-title">{label('checkout.orderSummary')}</h3>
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
            <span>{label('checkout.itemUnavailable')}</span>
            <span>×{item.quantity}</span>
            <span>—</span>
          </div>
        );
      })}
      {t && (
        <div className="checkout-summary-breakdown">
          <div className="checkout-summary-row"><span>{label('checkout.delivery')}</span><span>{fmtPaisa(t.feePaisa)}</span></div>
          {t.savingsPaisa > 0 && <div className="checkout-summary-row"><span>{label('checkout.youSave')}</span><span>-{fmtPaisa(t.savingsPaisa)}</span></div>}
          <div className="checkout-summary-total"><span>{label('checkout.toPay')}</span><span>{fmtPaisa(t.totalPaisa)}</span></div>
        </div>
      )}
    </div>
  );
}

function SummaryRail() {
  const { t: label } = useWebLocale();
  const fmtPaisa = useStore((s) => s.fmtPaisa!);
  const totals = useStore((s) => s.cartTotals);
  const t = totals?.();
  if (!t) return null;
  return (
    <aside className="checkout-rail" aria-label={label('checkout.total')}>
      <div className="checkout-summary-row"><span>{label('checkout.items')}</span><span>{fmtPaisa(t.subtotalPaisa)}</span></div>
      <div className="checkout-summary-row"><span>{label('checkout.delivery')}</span><span>{fmtPaisa(t.feePaisa)}</span></div>
      <div className="checkout-summary-total"><span>{label('checkout.toPay')}</span><span>{fmtPaisa(t.totalPaisa)}</span></div>
    </aside>
  );
}

export function CheckoutPage() {
  const { t: label } = useWebLocale();
  const step = useStore((s) => s.checkoutStep);
  const cart = useStore((s) => s.cart);
  const fmtPaisa = useStore((s) => s.fmtPaisa!);
  const totals = useStore((s) => s.cartTotals);
  const goBack = useStore((s) => s.prevCheckoutStep);
  const goNext = useStore((s) => s.nextCheckoutStep);
  const start = useStore((s) => s.startCheckout);
  const placeOrder = useStore((s) => s.placeOrder);
  const paymentStatus = useStore((s) => s.paymentStatus ?? 'idle');
  const method = useStore((s) => s.checkoutPaymentMethod);
  const upiAvailable = useStore((s) => s.youpiUpiAvailable === true);
  const checking = useStore((s) => s.paymentMethodsChecking === true);
  const checkoutBusy = useStore((s) => s.checkoutBusy === true);
  const unavailableTender = method === 'prepaid' && (!upiAvailable || checking);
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
        <EmptyState title={label("checkout.cartEmpty")} subtitle={label("checkout.addItems")} action={<Link to="/">{label("checkout.shop")}</Link>} />
      </PageContainer>
    );
  }

  const t = totals?.();
  const isConfirm = current === 'confirm';

  return (
    <PageContainer>
      <main id="main" className="checkout-layout" aria-label={label('checkout.title')}>
        <div className="checkout-sheet">
          <div className="checkout-header">
            <button type="button" className="checkout-back" onClick={() => goBack?.()} aria-label={label('checkout.back')}>←</button>
            <span className="checkout-title">{label('checkout.title')}</span>
          </div>
          <StepIndicator current={current} />
          <div className="checkout-body">
            {current === 'address' && (
              <>
                <AddressStep />
                {!canContinueFromAddress && (
                  <p className="checkout-address-error" role="status">
                    {label('checkout.chooseSavedAddress')}
                  </p>
                )}
              </>
            )}
            {current === 'offer' && <OfferStep />}
            {current === 'payment' && <PaymentStep />}
            {current === 'confirm' && <ConfirmStep />}
            {paymentStatus === 'processing' && <p role="status" aria-live="polite">{label('checkout.processing')}</p>}
            {paymentStatus === 'failed' && (
              <div className="card" role="alert">
                <p>{label('checkout.paymentFailed')}</p>
                <Button variant="primary" onClick={() => void placeOrder?.()}>{label('checkout.tryAgain')}</Button>
              </div>
            )}
          </div>
          <div className="checkout-footer">
            <div className="checkout-total">
              <span>{label('checkout.total')}</span>
              <span className="checkout-total-amount">{t ? fmtPaisa(t.totalPaisa) : '—'}</span>
            </div>
            {isConfirm
              ? <Button variant="primary" disabled={checkoutBusy || unavailableTender || paymentStatus === 'processing'} onClick={() => void placeOrder?.()}>
                  {checkoutBusy || paymentStatus === 'processing' ? label('checkout.processing') : method === 'prepaid' ? label('checkout.payment.continueUpi') : label('checkout.payment.placeCash')}
                </Button>
              : <Button variant="primary" disabled={checkoutBusy || (current === 'address' && !canContinueFromAddress) || (current === 'payment' && unavailableTender)} onClick={() => goNext?.()}>{label('checkout.continue')}</Button>}
          </div>
        </div>
        <SummaryRail />
      </main>
    </PageContainer>
  );
}
