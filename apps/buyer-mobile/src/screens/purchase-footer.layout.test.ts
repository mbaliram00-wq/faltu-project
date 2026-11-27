// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

const read = (file: string) => readFileSync(new URL(file, import.meta.url), 'utf8');
const cart = read('./CartScreen.tsx');
const checkout = read('./CheckoutScreen.tsx');

describe('purchase footer presentation', () => {
  it('stacks both purchase actions on narrow screens or large text', () => {
    for (const source of [cart, checkout]) {
      expect(source).toContain('useWindowDimensions()');
      expect(source).toContain('width <= 360 || fontScale >= 1.3');
      expect(source).toContain('compactFooter && styles.footerStack');
      expect(source).toContain('compactFooter && styles.footerActionStack');
      expect(source).toContain("footerStack: { flexDirection: 'column', alignItems: 'stretch' }");
      expect(source).toContain("footerActionStack: { alignSelf: 'stretch' }");
    }
  });

  it('keeps cart recovery actions at the app touch target', () => {
    expect(cart.match(/style=\{styles\.alertAction\}/g)).toHaveLength(3);
    expect(cart).toContain('alertAction: { minHeight: MIN_TAP_TARGET, minWidth: MIN_TAP_TARGET');
  });

  it('keeps stable purchase controls and announces total changes', () => {
    expect(cart).toContain('testID="cart-checkout"');
    expect(checkout).toContain('testID="checkout-place-order"');
    expect(cart).toContain('testID="cart-to-pay" accessibilityLiveRegion="polite"');
    expect(checkout).toContain('testID="checkout-to-pay" accessibilityLiveRegion="polite"');
  });
});

describe('checkout screen handoff ownership', () => {
  const pay = checkout.slice(checkout.indexOf('const pay = useCallback'), checkout.indexOf('const styles = useMemo'));
  it('uses session ownership separate from a cart quote that may clear after commit', () => {
    expect(checkout).toContain('const paymentSession = useMemo(() => ({}), [token, authLoading])');
    expect(checkout).toContain('activePaymentSession.current = null');
    expect(pay).toContain('if (!currentSession() || inFlight.current) return');
    expect(pay).toContain('if (!currentSession()) return;\n      // CartProvider owns background cart reconciliation.');
    expect(pay).toContain('if (currentSession() && inFlight.current === flight)');
  });
  it('fences delayed payment navigation and old errors without replaying checkout', () => {
    expect(pay).toContain('await Linking.openURL(hostedCheckoutUrl);\n            if (!currentSession()) return;');
    expect(pay).toContain('} catch (e) {\n      if (!currentSession()) return;');
    expect(pay.match(/if \(currentSession\(\)\) nav\.navigate\('orders',/g)).toHaveLength(3);
    expect(pay.match(/await doCheckout\(/g)).toHaveLength(1);
  });
});
