// @vitest-environment node
// Source-contract tests for checkout quote recovery and truthful disabled actions.
import { describe, expect, it } from 'vitest';
import path from 'node:path';
import { readFileSync } from 'node:fs';

const source = readFileSync(path.join(import.meta.dirname, './CheckoutScreen.tsx'), 'utf8');

describe('checkout quote recovery', () => {
  it('routes ambiguous submission errors to Orders without changing quote-read recovery', () => {
    expect(source).toContain('let awaitingCheckout = false;');
    expect(source).toContain('awaitingCheckout = true;\n      const { order, hostedCheckoutUrl, paymentPending } = await doCheckout(');
    expect(source).toContain('awaitingCheckout = false;\n      if (!currentSession()) return;');
    const start = source.indexOf('else if (awaitingCheckout && isUnconfirmedCheckoutError(e))');
    const end = source.indexOf("toast('error', checkoutErrorCopy(e))", start);
    expect(start).toBeGreaterThan(-1);
    expect(end).toBeGreaterThan(start);
    const recovery = source.slice(start, end);
    expect(recovery).toContain("t('checkout.orderUnconfirmed')");
    expect(recovery).toContain("navigate('orders')");
    expect(recovery).toContain('return;');
    expect(recovery).not.toContain('refreshQuote(');
    expect(recovery).not.toContain('doCheckout(');
    expect(source).toContain('setQuoteError(checkoutErrorCopy(e))');
  });
  it('routes an invalid server order total to Orders rather than refreshing and resubmitting', () => {
    const start = source.indexOf('if (e instanceof InvalidServerOrderTotalError)');
    const end = source.indexOf('const err = e as', start);
    expect(start).toBeGreaterThan(-1);
    expect(end).toBeGreaterThan(start);
    const recovery = source.slice(start, end);
    expect(recovery).toContain("t('checkout.orderUnconfirmed')");
    expect(recovery).toContain("nav.navigate('orders')");
    expect(recovery).toContain("typeof orderId === 'string'");
    expect(recovery).toContain('.test(orderId)');
    expect(recovery).toContain("if (currentSession()) nav.navigate('orders', { screen: 'orderTracking', params: { orderId } })");
    expect(recovery).toContain('return;');
    expect(recovery).not.toContain('refreshQuote(');
    expect(recovery).not.toContain('doCheckout(');
    expect(recovery).not.toContain('Linking.openURL(');
    expect(recovery).not.toContain("toast('success'");
  });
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

  it('never displays a quote from an abandoned checkout input scope', () => {
    expect(source).toContain('quoteResult?.scope === quoteScope');
    expect(source).toContain('setCheckoutQuote({ scope: quoteScope, value: next })');
    expect(source).toContain('activeQuoteScope.current !== quoteScope');
    expect(source).toContain('[addressScope, pinsLoaded, serviceable, cartQuoteKey, quoteOptions, quoteEligible]');
  });

  it('refuses an old quote after biometric authentication if inputs or request ownership changed', () => {
    const start = source.indexOf('const authed = await requireBiometric');
    const end = source.indexOf('await doCheckout(', start);
    const beforeSubmit = source.slice(start, end);
    expect(beforeSubmit).toContain('activeQuoteScope.current !== quoteScope');
    expect(beforeSubmit).toContain('quoteRequestId.current !== reviewedRequestId');
  });

  it('offers UPI only as a development YouPI test with a visible pending state', () => {
    expect(source).toContain("METHODS.filter((m) => __DEV__ || m === 'COD')");
    expect(source).toContain("const disabled = submitting || (m === 'UPI' && (!upiAvailable || upiChecking));");
    expect(source).toContain("if (method === 'UPI' && (!__DEV__ || !upiAvailable || upiChecking))");
    expect(source).toContain("await Linking.openURL(hostedCheckoutUrl)");
    expect(source).toContain("t('checkout.payment.upiWarning')");
    expect(source).toContain("t('checkout.payment.upiOpenFailed')");
    expect(source).toContain("t('checkout.payment.upiPending')");
    expect(source).toContain("screen: 'orderTracking', params: { orderId: order.id }");
    expect(source).toContain('e instanceof PendingOnlinePaymentError');
    expect(source).not.toContain("toast('success', 'Payment confirmed')");
  });

  it('keeps address, quote and payment recovery states accessible', () => {
    expect(source).toContain("t('checkout.checkingAddress')");
    expect(source).toContain("t('checkout.addressVerificationFailed')");
    expect(source).toContain("accessibilityLabel={t('checkout.retryAddress')}");
    expect(source).toContain("accessibilityState={{ disabled: blocked, busy: submitting }}");
  });
});
