// @vitest-environment node
import { describe, expect, it } from 'vitest';
import path from 'node:path';
import { readFileSync } from 'node:fs';

// Contract checks for the React context's async handoff. Pure guard behavior
// is covered in utils/checkoutGate.test.ts; device/process-death UAT remains
// mandatory before production.
const source = readFileSync(path.join(import.meta.dirname, './CartProvider.tsx'), 'utf8');
const start = source.indexOf('// Persist the order/quote identity before sending the buyer out');
const end = source.indexOf("logEvent('cart.checkout_success'", start);
const handoff = start >= 0 && end > start ? source.slice(start, end) : '';

describe('buyer-mobile YouPI checkout handoff', () => {
  it('persists buyer-scoped order and its quote before returning a hosted URL', () => {
    expect(handoff).toContain('await wait(saveCheckoutPointer(buyerId, order.id, opts.quoteId,');
    expect(source).toContain("await AsyncStorage.setMany({ [pendingKey]: orderId, [pendingKey + ':quote']: quoteId })");
    expect(handoff).toContain('if (hostedCheckoutUrl) throw new PendingOnlinePaymentError(order.id, error)');
    expect(handoff).toContain("setCheckoutState({ phase: hostedCheckoutUrl ? 'PAYMENT_PENDING' : 'SUCCESS'");
  });

  it('does not make external payment-page launch depend on cart refresh', () => {
    expect(handoff).toContain('void api.getCart().then(');
    expect(handoff).not.toContain('await api.getCart()');
    expect(handoff).toContain('if (current()) setCart(refreshedCart)');
  });

  it('preserves the durable checkout pointer when startup order recovery fails', () => {
    const start = source.indexOf('// A failed status read cannot disprove a committed order.');
    const end = source.indexOf('if (!raw) return;', start);
    expect(start).toBeGreaterThanOrEqual(0);
    expect(end).toBeGreaterThan(start);
    const recovery = source.slice(start, end);
    expect(recovery).toContain('setPendingOrderId(orderId)');
    expect(recovery).toContain("phase: 'UNKNOWN'");
    expect(recovery).not.toContain('multiRemove');
    expect(recovery).not.toContain('removeMany');
    expect(source).toContain("await wait(AsyncStorage.removeMany([pendingKey, pendingKey + ':quote']))");
    expect(recovery).not.toContain('pendingQuoteIdRef.current = null');
  });

  it('never revives another buyer or an unrelated old quote', () => {
    expect(source).toContain('matchesPendingCheckoutQuote(pendingQuoteIdRef.current, opts.quoteId)');
    expect(source).toContain('const current = () => isCurrentCartSession() && isCurrentBuyer(buyerId)');
    expect(source).not.toContain('!pendingQuoteIdRef.current || pendingQuoteIdRef.current === opts.quoteId');
  });
});

describe('cart session continuation ownership', () => {
  const checkout = source.slice(source.indexOf('const checkout = useCallback'), source.indexOf('<CartCtx.Provider'));
  const load = source.slice(source.indexOf('const loadCart = useCallback'), source.indexOf('// Cache and pending checkout recovery'));
  it('retires an old token epoch even when the buyer subject is unchanged', () => {
    expect(source).toContain('const cartSession = useMemo(() => ({}), [token, buyerId])');
    expect(source).toContain('activeCartSession.current = null');
    expect(source).toContain('activeCartSession.current === cartSession && tokenRef.current === token');
    expect(load).toContain('if (!isCurrentCartSession()) return');
    expect(load).toContain('if (current()) setLoading(false)');
  });
  it('checks session ownership before retryable checkout and hosted-session requests', () => {
    expect(checkout).toContain('const current = () => isCurrentCartSession() && isCurrentBuyer(buyerId)');
    expect(checkout).toContain('assertCurrent();\n            const result = await wait(api.checkoutCart(o))');
    expect(checkout).toContain('assertCurrent();\n            return wait(api.createPaymentCheckout(orderId, options))');
    expect(checkout).toContain('if (!current()) {\n        // Do not propagate');
    expect(checkout).toContain('if (current()) setCart(refreshedCart)');
  });
});
