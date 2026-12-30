import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));

const main = readFileSync(join(here, '../main.ts'), 'utf8');
const page = readFileSync(join(here, './StoreDetailPage.tsx'), 'utf8');
const card = readFileSync(join(here, './ui/RestaurantCard.tsx'), 'utf8');
const locale = readFileSync(join(here, './ui/LocaleProvider.tsx'), 'utf8');

describe('store detail route wiring', () => {
  it('does not let global restaurant search replace the requested outlet', () => {
    expect(main).toContain("!isStoreDetail && serviceMode === 'restaurants'");
    expect(main).toContain('!isStoreDetail && productQuery');
    expect(main).toContain('client().searchCatalog(requestedStoreId');
    expect(main).toContain('reqId !== productsRequestId || requestedStoreId !== selectedStoreId');
  });
  it('connects outlet filtering, recovery and selected category semantics', () => {
    expect(page).toContain('productsForStore(products, storeId)');
    expect(page).toContain("menuState === 'error'");
    expect(page).toContain('aria-pressed={category === c}');
  });
  it('uses localized approximate ETA and closed copy without claiming reopening time', () => {
    expect(card).toContain("t('store.estimatedMinutes')");
    expect(card).toContain("t('store.closed')");
    expect(page).toContain("label('store.closed')");
    expect(locale.match(/"store.estimatedMinutes":/g)).toHaveLength(3);
  });
});

describe('restaurant detail delivery confirmation', () => {
  it('keys the detail read to outlet and selected pin and fences retired responses', () => {
    expect(main).toContain('requestId === detailDeliveryRequestId && selectedStoreId === storeId');
    expect(main).toContain("(selectedSearchPin()?.key ?? 'no-pin') === pinKey");
    expect(page).toContain('detailDelivery?.storeId === storeId && detailDelivery?.pinKey === deliveryPinKey');
    expect(page).toContain("deliveryState === 'available'");
    expect(page).toContain('orderable={orderable}');
  });
  it('rechecks the selected pin and exact outlet before first-add cart dispatch', () => {
    const flow = main.slice(main.indexOf('async function addFlow('), main.indexOf('function openAddonPicker('));
    expect(flow).toContain('selectedSearchPin()?.key === pin.key');
    expect(flow).toContain('resolveOutletDelivery(await client().checkServiceability({ lat: pin.lat, lng: pin.lng, storeId }), storeId)');
    expect(flow).toContain("if (delivery.state !== 'available')");
    expect(flow.indexOf("if (delivery.state !== 'available')")).toBeLessThan(flow.indexOf('await addToCart(productId, storeId, chosen)'));
  });
});
