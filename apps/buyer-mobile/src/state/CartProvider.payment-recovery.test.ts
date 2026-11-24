import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

// Contract checks for the React context's async handoff. Pure guard behavior
// is covered in utils/checkoutGate.test.ts; device/process-death UAT remains
// mandatory before production.
const source = readFileSync(new URL('./CartProvider.tsx', import.meta.url), 'utf8');
const start = source.indexOf('// Persist the order/quote identity before sending the buyer out');
const end = source.indexOf("logEvent('cart.checkout_success'", start);
const handoff = start >= 0 && end > start ? source.slice(start, end) : '';

describe('buyer-mobile YouPI checkout handoff', () => {
  it('persists buyer-scoped order and its quote before returning a hosted URL', () => {
    expect(handoff).toContain('await AsyncStorage.setMany({ [pendingKey]: order.id, [pendingKey + \':quote\']: opts.quoteId })');
    expect(handoff).toContain('if (hostedCheckoutUrl) throw new PendingOnlinePaymentError(order.id, error)');
    expect(handoff).toContain("setCheckoutState({ phase: hostedCheckoutUrl ? 'PAYMENT_PENDING' : 'SUCCESS'");
  });

  it('does not make external payment-page launch depend on cart refresh', () => {
    expect(handoff).toContain('void api.getCart().then(');
    expect(handoff).not.toContain('await api.getCart()');
    expect(handoff).toContain('isCurrentBuyer(buyerId)');
  });

  it('preserves the durable checkout pointer when startup order recovery fails', () => {
    const start = source.indexOf('// A failed status read cannot disprove a committed order.');
    const end = source.indexOf('}).catch(() => {', start);
    expect(start).toBeGreaterThanOrEqual(0);
    expect(end).toBeGreaterThan(start);
    const recovery = source.slice(start, end);
    expect(recovery).toContain('setPendingOrderId(orderId)');
    expect(recovery).toContain("phase: 'UNKNOWN'");
    expect(recovery).not.toContain('multiRemove');
    expect(recovery).not.toContain('removeMany');
    expect(source).toContain("void AsyncStorage.removeMany([pendingKey, pendingKey + ':quote']).catch(() => undefined)");
    expect(recovery).not.toContain('pendingQuoteIdRef.current = null');
  });

  it('never revives another buyer or an unrelated old quote', () => {
    expect(source).toContain('matchesPendingCheckoutQuote(pendingQuoteIdRef.current, opts.quoteId)');
    expect(source).toContain('if (!isCurrentBuyer(buyerId))');
    expect(source).not.toContain('!pendingQuoteIdRef.current || pendingQuoteIdRef.current === opts.quoteId');
  });
});
