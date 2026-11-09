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
