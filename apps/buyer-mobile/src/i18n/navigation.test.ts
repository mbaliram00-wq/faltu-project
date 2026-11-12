import { describe, expect, it } from 'vitest';
import { DICTS, type Locale } from './account';

const navigationKeys = [
  'nav.primary',
  'nav.home',
  'nav.discover',
  'nav.cart',
  'nav.orders',
  'nav.you',
  'nav.foodCart',
  'nav.groceryCart',
  'nav.bothCarts',
  'nav.checkoutSeparate',
  'nav.oneItem',
  'nav.itemCount',
] as const;

describe('buyer bottom-navigation translations', () => {
  it.each(['en', 'hi', 'bho'] as const)('defines every navigation string in %s', (locale: Locale) => {
    for (const key of navigationKeys) {
      expect(DICTS[locale][key], `${locale} is missing ${key}`).toBeTruthy();
      expect(DICTS[locale][key]).not.toBe(key);
    }
  });

  it('keeps a count placeholder for localized cart item labels', () => {
    for (const locale of ['en', 'hi', 'bho'] as const) {
      expect(DICTS[locale]['nav.oneItem']).toContain('{count}');
      expect(DICTS[locale]['nav.itemCount']).toContain('{count}');
    }
  });
});
