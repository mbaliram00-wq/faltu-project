/**
 * i18n translations — minimal key-based framework.
 * P3-03: only hardcodes that appear in multiple screens are extracted.
 * ponytail: English-only for single-market prototype; full i18n when multi-locale.
 */

const en = {
  'cart.title': 'Cart ({count})',
  'cart.empty': 'Your cart is empty',
  'cart.checkout': 'Checkout & pay',
  'cart.clear': 'Clear',
  'cart.order_again': 'Order again',
  'cart.delivery_note': 'Delivery note (optional)',
  'cart.promo_code': 'Promo code',
  'cart.tip': 'Tip ₹',
  'cart.status_ordered': 'Ordered {id}… · {status}',
  'cart.status_placed': 'Cart paid · {id}… · {status}',
  'cart.conflict_title': 'Different store',
  'cart.conflict_message': 'Your cart has items from another store. Clear cart and add from this store?',
  'cart.conflict_confirm': 'Clear & add',
  'search.title': 'Search',
  'search.placeholder': 'Search products…',
  'search.no_results': 'No results for "{query}"',
  'orders.title': 'Orders',
  'orders.empty': 'No orders yet',
  'profile.title': 'Profile',
  'common.cancel': 'Cancel',
  'common.retry': 'Retry',
  'common.loading': 'Loading…',
  'common.error': 'Something went wrong',
} as const;

export type TranslationKey = keyof typeof en;

let _locale = 'en';

export function t(key: TranslationKey, vars?: Record<string, string | number>): string {
  const template = en[key] ?? key;
  if (!vars) return template;
  let result: string = template;
  for (const [k, v] of Object.entries(vars)) {
    result = result.replace(new RegExp(`\\{${k}\\}`, 'g'), String(v));
  }
  return result;
}

export function setLocale(locale: string): void {
  _locale = locale;
}

export function getLocale(): string {
  return _locale;
}
