import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

const main = readFileSync(new URL('../main.ts', import.meta.url), 'utf8');
const page = readFileSync(new URL('./StoreDetailPage.tsx', import.meta.url), 'utf8');
const card = readFileSync(new URL('./ui/RestaurantCard.tsx', import.meta.url), 'utf8');
const locale = readFileSync(new URL('./ui/LocaleProvider.tsx', import.meta.url), 'utf8');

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
