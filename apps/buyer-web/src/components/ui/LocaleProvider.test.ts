import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { WEB_LOCALES, WEB_LOCALE_DICTIONARIES, WEB_LOCALE_STORAGE_KEY, translateWebLocale } from './LocaleProvider';

describe('buyer web locale dictionaries', () => {
  it('keeps English, Hindi and Bhojpuri on the same unique key set', () => {
    const enKeys = Object.keys(WEB_LOCALE_DICTIONARIES.en).sort();
    for (const locale of WEB_LOCALES) {
      const keys = Object.keys(WEB_LOCALE_DICTIONARIES[locale]);
      expect(new Set(keys).size, `${locale} duplicate keys`).toBe(keys.length);
      expect(keys.sort(), locale).toEqual(enKeys);
    }
  });

  it("translates the buyer's core navigation and checkout language choices", () => {
    expect(translateWebLocale('en', 'nav.orders')).toBe('Orders');
    expect(translateWebLocale('hi', 'nav.orders')).toBe('ऑर्डर');
    expect(translateWebLocale('bho', 'home.whatsOnMind')).toBe('आज रउरा का चाहीं?');
    expect(translateWebLocale('hi', 'checkout.paymentFailed')).toContain('कार्ट सुरक्षित है');
    expect(translateWebLocale('hi', 'home.goodMorning')).toBe('सुप्रभात!');
    expect(translateWebLocale('bho', 'home.lateNight')).toContain('रात में');
    expect(translateWebLocale('hi', 'cart.stockUpdateError')).toContain('उपलब्धता');
    expect(translateWebLocale('bho', 'tracking.minutesAgo')).toContain('{minutes}');
    expect(translateWebLocale('hi', 'returns.reason.wrongItem')).toBe('गलत सामान');
    expect(translateWebLocale('hi', 'cart.availableCount')).toContain('{count}');
    expect(translateWebLocale('bho', 'cart.removedItem')).toContain('{item}');
    expect(translateWebLocale('hi', 'tracking.distanceAway')).toContain('{distance}');
    expect(translateWebLocale('en', 'home.searchAllProducts')).toBe('Search all products');
    expect(translateWebLocale('hi', 'home.searchAllProducts')).toBe('सभी सामान खोजें');
    expect(translateWebLocale('bho', 'home.searchAllProducts')).toBe('सब सामान खोजीं');
    expect(translateWebLocale('en', 'search.showingCount')).toContain('{shown}');
    expect(translateWebLocale('hi', 'search.loadMore')).toBe('और दिखाएँ');
    expect(translateWebLocale('bho', 'search.retryLoadMore')).toContain('फेर से लोड');
    expect(translateWebLocale('bho', 'search.loadMoreFailed')).toContain('फेर से कोशिश');
  });

  it('falls back to English and then to the original key', () => {
    expect(translateWebLocale('bho', 'nav.signIn')).toBe('साइन इन');
    expect(translateWebLocale('hi', 'key.not.present')).toBe('key.not.present');
  });

  it('persists locale under an app-specific storage key', () => {
    expect(WEB_LOCALE_STORAGE_KEY).toBe('faltu:web:locale');
  });
});

describe('buyer web locale provider wiring', () => {
  const read = (path: string) =>
    readFileSync(new URL(path, import.meta.url), 'utf8');

  it('mounts locale context around the buyer routes', () => {
    const app = read('../../App.tsx');
    expect(app).toContain('<LocaleProvider>');
    expect(app).toContain('</LocaleProvider>');
  });

  it('exposes the language selector in the shared navigation', () => {
    const nav = read('../NavBar.tsx');
    expect(nav).toContain('useWebLocale');
    expect(nav).toContain('value={locale}');
    expect(nav).toContain('value="hi"');
    expect(nav).toContain('value="bho"');
  });

  it('localizes Home, Search, Cart and Tracking recovery states', () => {
    const home = read('../HomePage.tsx');
    const search = read('../SearchPage.tsx');
    const cart = read('../CartPage.tsx');
    const tracking = read('../OrderTrackingPage.tsx');

    expect(home).toContain("t('home.goodMorning')");
    expect(home).toContain("t('home.lateNightRestaurants')");
    expect(home).not.toContain("text: 'Good morning!'");
    expect(search).toContain("t('search.retryAction')");
    expect(search).toContain("t('search.showingCount')");
    expect(search).toContain("t('search.loadMoreFailed')");
    expect(cart).toContain("t('cart.stockUpdateError')");
    expect(cart).toContain("t('cart.availableCount')");
    expect(cart).toContain("t('cart.removedItem')");
    expect(tracking).toContain("label('tracking.minutesAgo')");
    expect(tracking).toContain("label(RETURN_REASON_KEYS[code])");
    expect(tracking).toContain("label('tracking.distanceAway')");
  });

  it('uses one locale context on Home, Search, Cart, Orders and transactional routes', () => {
    const screens = [
      '../HomePage.tsx',
      '../SearchPage.tsx',
      '../CartPage.tsx',
      '../OrderHistoryPage.tsx',
      '../CheckoutPage.tsx',
      '../StoreDetailPage.tsx',
      '../OrderTrackingPage.tsx',
    ];
    for (const screen of screens) {
      expect(read(screen), screen).toContain('useWebLocale');
    }
  });
});


describe('localized cart and add-on controls', () => {
  it('has all purchase and accessibility labels in every supported locale', () => {
    for (const locale of ['en', 'hi', 'bho'] as const) {
      for (const key of ["cart.addAction","cart.adding","cart.unavailable","cart.decrease","cart.increase","addon.choose","addon.estimate","addon.cancel","addon.confirm","addon.readFailed","addon.itemChanged","addon.otherStore","addon.cartChanged"]) {
        expect(translateWebLocale(locale, key)).not.toBe(key);
      }
      expect(translateWebLocale(locale, 'addon.estimate')).toContain('{amount}');
    }
  });
});
