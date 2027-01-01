// Source-grep test only (reads RestaurantDetailScreen.tsx; no DOM needed).
// @vitest-environment node
import { describe, expect, it } from 'vitest';
import path from 'node:path';
import { readFileSync } from 'node:fs';

const source = readFileSync(path.join(import.meta.dirname, './RestaurantDetailScreen.tsx'), 'utf8');

describe('restaurant detail availability provenance', () => {
  it('uses the selected restaurant store payload, not the generic city delivery hit', () => {
    expect(source).toContain('restaurantAvailability(store?.openNow)');
    expect(source).not.toContain('restaurantAvailability(delivery?.openNow, store?.openNow)');
  });

  it('shows opening hours from the restaurant store payload', () => {
    expect(source).toContain('store?.openLocal && store?.closeLocal');
    expect(source).toContain("t('store.hours').replace('{hours}', `${store.openLocal} – ${store.closeLocal}`)");
  });

  it('keeps unknown availability neutral and blocks ADD only when confirmed closed', () => {
    expect(source).toContain("const closed = availability === 'closed';");
    expect(source).toContain("t('store.availabilityNotConfirmed')");
  });
});
