import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');

describe('guest checkout auth navigation', () => {
  it('opens sign-in inside CartStack with the checkout destination and promo', () => {
    const cart = read('../screens/CartScreen.tsx');
    const stacks = read('../nav/stacks.tsx');

    expect(cart).toContain("navigate('auth', { returnTo: 'checkout', promoCode })");
    expect(stacks).toContain('<Stack.Screen name="auth" component={AuthScreen} />');
  });

  it('replaces cart-scoped auth with checkout after successful sign-in', () => {
    const auth = read('../screens/AuthScreen.tsx');
    expect(auth).toContain('checkoutResumeParams(route.params)');
    expect(auth).toContain("navigation.replace('checkout', resumeCheckout)");
    expect(auth).toContain('testID="auth-back-to-cart"');
    expect(auth).toContain("t('auth.checkoutSubtitle')");
  });

  it('does not route ordinary Orders/Profile authentication into checkout', () => {
    const auth = read('../screens/AuthScreen.tsx');
    expect(auth).toContain('if (resumeCheckout)');
  });
});


describe('checkout payment-entry resilience', () => {
  it('keeps checkout in the auth continuation when no session token is present', () => {
    const checkout = read('../screens/CheckoutScreen.tsx');
    expect(checkout).toContain("replace('auth', { returnTo: 'checkout', promoCode: promoCode.trim() })");
    expect(checkout).toContain('if (authLoading || token || lines.length === 0) return;');
    // Successful or pending hosted-payment flows legitimately navigate to Orders.
    // Scope this assertion to the unauthenticated entry effect instead.
    const authStart = checkout.indexOf('if (authLoading || token || lines.length === 0) return;');
    const authEnd = checkout.indexOf('}, [authLoading, token, lines.length, navigation, promoCode]);', authStart);
    expect(authEnd).toBeGreaterThan(authStart);
    const authEntry = checkout.slice(authStart, authEnd);
    expect(authEntry).toContain("replace('auth', { returnTo: 'checkout', promoCode: promoCode.trim() })");
    expect(authEntry).not.toContain("navigate('orders')");
  });

  it('locks checkout before biometric authentication and exposes the busy state', () => {
    const checkout = read('../screens/CheckoutScreen.tsx');
    const payStart = checkout.indexOf('const pay = useCallback(async () => {');
    const payEnd = checkout.indexOf('}, [token, serviceable, doCheckout', payStart);
    const payBody = checkout.slice(payStart, payEnd);
    expect(payBody.indexOf('inFlight.current = flight;')).toBeGreaterThan(-1);
    expect(payBody.indexOf('inFlight.current = flight;')).toBeLessThan(payBody.indexOf('await requireBiometric('));
    expect(checkout).toContain('const submitting = placing || payStarting;');
    expect(checkout).toContain("payStarting ? t('checkout.authenticating')");
  });
});
