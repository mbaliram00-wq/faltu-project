// @vitest-environment node
// Source-contract checks, not substitutes for native checkout acceptance.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
const read = (file: string) => readFileSync(new URL(file, import.meta.url), 'utf8');
const cart = read('./CartScreen.tsx');
const checkout = read('./CheckoutScreen.tsx');

describe('cart and checkout presentation', () => {
  it('distinguishes estimated cart totals from final checkout pricing', () => {
    expect(cart).toContain("t('cart.estimatedTotal')");
    expect(cart).toContain("t('cart.estimateNote')");
    expect(cart).toContain("t('cart.promoReview')");
  });

  it('provides explicit coupon clearing on both screens', () => {
    for (const [source, id] of [[cart, 'cart-promo-clear'], [checkout, 'checkout-promo-clear']]) {
      expect(source).toContain('testID="' + id + '"');
      expect(source).toContain("onPress={() => setPromoCode('')}");
      expect(source).toContain("accessibilityLabel={t('cart.clearPromo')}");
      expect(source).toContain('autoCorrect={false}');
    }
  });

  it('shows the bill only after a quote arrives and refresh completes', () => {
    expect(checkout).toContain('{checkoutQuote && !quoteLoading ? (');
    expect(checkout).toContain('quotedTotalPaisa={checkoutQuote?.pricing.totalPaisa ?? null}');
    expect(checkout).toContain('testID="checkout-bill-pending"');
    expect(checkout).toContain("t('checkout.billPending')");
    expect(checkout).toContain("onPress={() => void refreshQuote()}");
    expect(checkout).toContain('testID="checkout-quote-retry"');
  });

  it('preserves complete item names and makes the no-tip option explicit', () => {
    expect(checkout).not.toContain('String(it.name ?? it.productId).slice(0, 40)');
    expect(checkout).toContain("t('checkout.noTip')");
    expect(checkout).toContain("t('checkout.selectedAddress')");
  });

  it('includes customization add-ons in local subtotal and displays selected add-ons', () => {
    expect(checkout).toContain("import { customizationExtraPaisa, formatCustomizations } from '../utils/cartLineDisplay';");
    expect(checkout).toContain('addonPaisa: customizationExtraPaisa(line.customizations)');
    expect(checkout).toContain('mods: formatCustomizations(line.customizations)');
    expect(checkout).toContain('(i.unitPricePaisa + i.addonPaisa) * (i.quantity ?? 0)');
    expect(checkout).toContain('{it.mods ?');
    expect(checkout).toContain("accessibilityLiveRegion=\"polite\">{t('cart.minimum')");
  });

  it('shares visible and spoken pay action text and preserves payment gates', () => {
    expect(checkout).toContain('accessibilityLabel={payActionText}');
    expect(checkout).toContain('{payActionText}</Text>');
    expect(checkout).toContain('disabled={blocked}');
    expect(checkout).toContain("METHODS.filter((m) => __DEV__ || m === 'COD')");
    expect(checkout).toContain("t('checkout.payment.upiWarning')");
  });
});
