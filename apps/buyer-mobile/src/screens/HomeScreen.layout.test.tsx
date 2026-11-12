// Source-grep test only (reads HomeScreen.tsx; no DOM needed).
// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

const source = readFileSync(new URL('./HomeScreen.tsx', import.meta.url), 'utf8');

describe('buyer home information hierarchy', () => {
  it('presents delivery context, service choice, then search', () => {
    const location = source.indexOf('<LocationBar />');
    const deliveryContext = source.indexOf('testID="home-delivery-context"');
    const inlineSwitcher = source.indexOf('<ServiceSwitcher available=');
    const search = source.indexOf('testID="home-search-entry"');

    expect(location).toBeGreaterThan(-1);
    expect(deliveryContext).toBeGreaterThan(location);
    expect(inlineSwitcher).toBeGreaterThan(deliveryContext);
    expect(search).toBeGreaterThan(inlineSwitcher);
  });

  it('keeps exactly one inline switcher and one compact floating switcher', () => {
    const matches = source.match(/<ServiceSwitcher\b/g) ?? [];
    expect(matches).toHaveLength(2);
    expect(source).toContain('compact bare');
  });

  it('does not present the global store directory as geo-scoped nearby delivery', () => {
    expect(source).toContain('"Restaurants on Faltu"');
    expect(source).toContain('"Restaurants delivering here"');
    expect(source).toContain('serviceableStoreIds.includes(String(s.id))');
    expect(source).toContain('available for this address');
    expect(source).toContain('${foodStores.length} listed');
    expect(source).not.toContain('title="Nearby"');
    expect(source).not.toContain('stores delivering');
    expect(source).toContain('title="Grocery stores on Faltu"');
    expect(source).not.toContain('Stores delivering to you');
    expect(source).toContain('layout="row"\n                    store={item}');
    expect(source).not.toContain('openNow: delivery?.openNow');
    expect(source).toContain("eyebrow: 'Restaurant spotlight'");
    expect(source).toContain("cta: 'View menu'");
    expect(source).not.toContain("eyebrow: 'Delivering now'");
  });

  it('keeps the active service context ahead of service-specific suggestions', () => {
    const switcher = source.indexOf('<ServiceSwitcher available=');
    const promo = source.indexOf('{promoChips.length > 0');
    const contextual = source.indexOf('showContextualChips(serviceMode)');
    const recent = source.indexOf('searchChips.length > 0');

    expect(promo).toBeGreaterThan(switcher);
    expect(contextual).toBeGreaterThan(switcher);
    expect(recent).toBeGreaterThan(switcher);
  });
});
