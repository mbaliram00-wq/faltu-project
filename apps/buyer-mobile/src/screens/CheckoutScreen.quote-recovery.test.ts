// Source-contract tests for checkout quote recovery and truthful disabled actions.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

const source = readFileSync(new URL('./CheckoutScreen.tsx', import.meta.url), 'utf8');

describe('checkout quote recovery', () => {
  it('keeps quote refresh as an explicit retry action when a quote failed', () => {
    expect(source).toContain("testID=\"checkout-quote-error\"");
    expect(source).toContain("onPress={() => void refreshQuote()}");
    expect(source).toContain("t('checkout.refreshTotal')");
  });

  it('does not label the disabled pay button as a refresh action', () => {
    expect(source).toContain("t('checkout.totalUnavailable')");
    expect(source).toContain("t('checkout.waitingTotal')");
    expect(source).not.toContain(": 'Refresh total'}</Text>");
  });

  it('keeps quote expiry and server errors actionable without exposing route details', () => {
    expect(source).toContain("setQuoteError(checkoutErrorCopy(e))");
    expect(source).toContain("t('checkout.quoteExpired')");
    expect(source).toContain("quoteRequestId");
  });

  it('opens existing order tracking on a durable already-placed response', () => {
    expect(source).toContain('getAlreadyPlacedCheckoutOrderId(e)');
    expect(source).toContain("nav.navigate('orders')");
    expect(source).toContain("screen: 'orderTracking', params: { orderId: existingOrderId }");
    expect(source).toContain("Order already placed. Opening tracking; check payment status.");
  });

  it('keeps address, quote and payment recovery states accessible', () => {
    expect(source).toContain("t('checkout.checkingAddress')");
    expect(source).toContain("t('checkout.addressVerificationFailed')");
    expect(source).toContain("accessibilityLabel={t('checkout.retryAddress')}");
    expect(source).toContain("accessibilityState={{ disabled: blocked, busy: submitting }}");
  });
});
