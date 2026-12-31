// Source-grep test only (reads HomeScreen.tsx; no DOM needed).
// @vitest-environment node
import { describe, expect, it } from 'vitest';
import path from 'node:path';
import { readFileSync } from 'node:fs';

const source = readFileSync(path.join(import.meta.dirname, './HomeScreen.tsx'), 'utf8');

describe('buyer home information hierarchy', () => {
  it('keeps live-order ticking isolated from Home shelves', () => {
    const child = source.indexOf('function HomeLiveOrderText(');
    const screen = source.indexOf('export function HomeScreen()');
    expect(child).toBeGreaterThan(-1);
    expect(screen).toBeGreaterThan(child);
    expect(source.slice(child, screen)).toContain('setInterval(');
    expect(source.slice(screen)).not.toContain('setInterval(');
    expect(source).toContain('<HomeLiveOrderText');
    expect(source).toContain('const visible = focused && foreground');
    expect(source).toContain('snapshot?.scope === scope');
    expect(source).toContain('if (!visible || !anchor) return;');
  });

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
    expect(source).toContain("t('home.restaurantsOnFaltu')");
    expect(source).toContain("t('home.restaurantsDelivering')");
    expect(source).toContain('serviceableStoreIds.includes(String(s.id))');
    expect(source).toContain("t('home.availableHere')");
    expect(source).toContain("t('home.listed')");
    expect(source).not.toContain('title="Nearby"');
    expect(source).not.toContain('stores delivering');
    expect(source).toContain("title={t('home.groceryStores')}");
    expect(source).not.toContain('Stores delivering to you');
    expect(source).toContain('layout="row"\n                    store={item}');
    expect(source).not.toContain('openNow: delivery?.openNow');
    expect(source).toContain("eyebrow: t('home.heroSpotlight')");
    expect(source).toContain("cta: t('home.heroViewMenu')");
    expect(source).not.toContain("eyebrow: 'Delivering now'");
    expect(source).toContain('visibleFoodStores.slice(0, 8)');
    expect(source).toContain('initialNumToRender={8}');
    expect(source).toContain('testID="home-restaurants-expand"');
  });

  it('bounds the initial grocery store directory and uses compact expandable rows', () => {
    const start = source.indexOf("title={t('home.groceryStores')}");
    const end = source.indexOf('/* Promotions sit after shoppable content', start);
    const groceryDirectory = source.slice(start, end);

    expect(start).toBeGreaterThan(-1);
    expect(end).toBeGreaterThan(start);
    expect(groceryDirectory).toContain('(groceryStoresExpanded ? groceryStores : groceryStores.slice(0, 8))');
    expect(groceryDirectory).toContain('layout="row"');
    expect(groceryDirectory).toContain('testID="home-grocery-stores-expand"');
    expect(groceryDirectory).toContain('accessibilityState={{ expanded: groceryStoresExpanded }}');
    expect(source).toContain('setGroceryStoresExpanded(false)');
    expect(groceryDirectory).toContain("t('home.showAllGroceryStores')");
    expect(groceryDirectory).toContain("t('home.showFewerGroceryStores')");
  });

  it('filters grocery outlets when the serviceability result names eligible stores', () => {
    const start = source.indexOf('const groceryStores = useMemo(');
    const end = source.indexOf('const foodReorderOrders', start);
    expect(source.slice(start, end)).toContain('serviceableStoreIds === null || serviceableStoreIds.includes(String(s.id))');
  });

  it('hides personalized food rails for a confirmed unavailable address', () => {
    expect(source).toContain("{!notServiceable && serviceMode === 'food' && eligibleFeedSections.length > 0");
    expect(source).toContain('eligibleFeedSections.map');
  });

  it('resets floating navigation on mode switch and uses only one empty-state recovery', () => {
    expect(source).toContain('setCompactSwitch(false);');
    expect(source).not.toContain('{products.length === 0 && !loading && !notServiceable ?');
    expect(source).toContain('products.length === 0 && groceryStores.length === 0');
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

  
  it('offers a bounded Food reorder shelf for completed orders from known restaurant stores', () => {
    expect(source).toContain("selectRecentDeliveredFoodOrders(recentOrders, stores, serviceableStoreIds)");
    expect(source).toContain('{foodReorderOrders.length > 0 ? (');
    expect(source).toContain('testID="home-food-reorder"');
    expect(source).toContain('data={foodReorderOrders}');
    expect(source).toContain('onPress={() => requestFoodReorder(orderId)}');
    expect(source).toContain('if (cartCount > 0)');
    expect(source).toContain('void handleReorder(orderId)');
    expect(source).toContain("title={t('cart.replaceTitle')}");
  });
});
