// @vitest-environment node
// Source-contract coverage; native behavior is verified separately on Android.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

const read = (name: string) => readFileSync(new URL(name, import.meta.url), 'utf8');
const restaurant = read('./RestaurantDetailScreen.tsx');
const store = read('./StoreDetailScreen.tsx');
const product = read('./ProductDetailScreen.tsx');
const stacks = read('../nav/stacks.tsx');

describe('buyer detail screen recovery wiring', () => {
  it('keeps back navigation available on outlet loading, failure and non-delivery screens', () => {
    for (const [source, key] of [[restaurant, 'restaurantTitle'], [store, 'storeTitle']]) {
      const header = "<ScreenHeader title={t('detail." + key + "')} onBack={() => navigation.goBack()} />";
      expect(source.split(header).length - 1).toBe(3);
    }
  });

  it('distinguishes pending, failed, filtered and genuinely empty menu states', () => {
    for (const source of [restaurant, store]) {
      const empty = source.slice(source.indexOf('ListEmptyComponent={'));
      expect(empty).toContain('loading || menuRefreshing || refreshing');
      expect(empty).toContain("title={t('aux.loadFailed')}");
      expect(empty).toContain("kind=\"catalog\"");
      expect(empty).toContain('onCTA={retryMenu}');
    }
    expect(restaurant).toContain("query.trim() || vegOnly");
    expect(restaurant).toContain("t('detail.noDishesTitle')");
  });

  it('lets the latest grocery menu request own refresh feedback and retry the active query', () => {
    expect(store).toContain('setMenuRefreshing(true)');
    expect(store).toContain('if (requestId === menuRequestIdRef.current) setMenuRefreshing(false);');
    expect(store).toContain("testID=\"store-menu-stale-warning\"");
    expect(store).toContain('void loadMenu(query.trim() || undefined)');
  });

  it('resets outlet detail state on route identity changes and rejects stale grocery probes', () => {
    expect(store).toContain('<StoreDetailContent key={storeId} storeId={storeId}');
    expect(restaurant).toContain('<RestaurantDetailContent key={storeId} storeId={storeId}');
    expect(store).toContain('serviceabilityResult.scope === deliveryScope');
    expect(store).toContain('requestId !== serviceRequestIdRef.current');
    expect(store).toContain('resolveSearchOutletAvailability(r, storeId)');
    expect(store).toContain('serviceRequestIdRef.current += 1');
  });

  it('blocks grocery additions during stale or unverified outlet reads', () => {
    expect(store).toContain("deliveryState === 'available'");
    expect(store).toContain('!menuError && !menuRefreshing');
    expect(store).toContain('orderable={canAddItems}');
    expect(store).toContain('orderabilityLabel={orderabilityLabel}');
    expect(store).toContain('testID="store-retry-delivery"');
  });

  it('isolates product and customization state on product identity changes', () => {
    expect(product).toContain('<ProductDetailContent key={productId}');
    expect(product).toContain('String(routeProduct.id) === productId ? routeProduct : null');
    expect(product).toContain('String(r.storeId) === storeId && String(r.id) !== currentId');
    expect(product).toContain("String(cart?.storeId ?? '') === storeId");
  });

  it('provides exact-outlet retry and address navigation without relaxing the existing purchase gate', () => {
    expect(product).toContain('testID="product-retry-delivery"');
    expect(product).toContain('setDeliveryRetry((n) => n + 1)');
    expect(product).toContain('outletProbeKey, deliveryRetry]');
    expect(product).toContain("navigate('addressPicker')");
    expect(product).toContain('const canAdd = cta.enabled && outletCanAdd;');
    expect(product).toContain('canAdd={outletCanAdd}');
  });

  it('registers address recovery in the stack used by search detail screens', () => {
    const searchStack = stacks.slice(stacks.indexOf('export function SearchStack'), stacks.indexOf('export function CartStack'));
    expect(searchStack).toContain('name="addressPicker" component={AddressPickerScreen}');
  });

  it('exposes product recovery and stock labels with localized prices and minimum touch targets', () => {
    expect(product).toContain('testID="product-refresh-retry"');
    expect(product).toContain('onPress={() => void refresh()}');
    expect(product).toContain("s.available === 0 ? <Text");
    expect(product).toContain("'product.priceWithExtras' : 'product.priceLabel'");
    expect(product).toContain('minHeight: MIN_TAP_TARGET');
  });
});
