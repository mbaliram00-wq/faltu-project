// @vitest-environment node
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { DICTS, LOCALES, t } from '../i18n/account';

const search = readFileSync(path.join(import.meta.dirname, './SearchScreen.tsx'), 'utf8');
const checkout = readFileSync(path.join(import.meta.dirname, './CheckoutScreen.tsx'), 'utf8');

describe('buyer recovery copy contracts', () => {
  it('provides unconfirmed-order guidance for all supported buyer locales', () => {
    const key = 'checkout.orderUnconfirmed';
    for (const locale of LOCALES) {
      expect(DICTS[locale][key]).toBeTruthy();
      expect(t(locale, key)).not.toBe(key);
    }
    expect(t('hi', key)).not.toBe(t('en', key));
    expect(t('bho', key)).not.toBe(t('en', key));
    expect(checkout).toContain("t('checkout.orderUnconfirmed')");
  });
  it('provides cart feedback in every supported locale', () => {
    for (const key of ['cart.removed', 'cart.qtyUpdateFailed', 'cart.removeFailed']) {
      for (const locale of LOCALES) {
        expect(DICTS[locale][key]).toBeTruthy();
        expect(t(locale, key)).not.toBe(key);
      }
      expect(t('hi', key)).not.toBe(t('en', key));
      expect(t('bho', key)).not.toBe(t('en', key));
      expect(search).toContain("t('" + key + "')");
    }
    expect(search).not.toContain("toast('info', 'Removed from cart')");
    expect(search).not.toContain("toast('error', 'Failed to update quantity')");
    expect(search).not.toContain("toast('error', 'Failed to remove from cart')");
  });

  it('does not announce a favorites success solely from a void mutation result', () => {
    expect(search).not.toContain("'Removed from favorites' : 'Saved'");
    expect(search).toContain('await toggleFavorite(itemStoreId, productId)');
  });

  it('uses localized quote-expiry feedback in both immediate and timer paths', () => {
    expect(search).toContain("const { locale, t } = useLocale()");
    expect(checkout.match(/setQuoteError\(t\('checkout\.quoteExpired'\)\)/g)).toHaveLength(2);
    expect(checkout).not.toContain("setQuoteError('Your price quote expired.");
  });
});
