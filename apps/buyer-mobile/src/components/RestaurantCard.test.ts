// Source-grep test only (reads RestaurantCard.tsx; no DOM needed).
// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

const source = readFileSync(new URL('./RestaurantCard.tsx', import.meta.url), 'utf8');

describe('RestaurantCard availability contract', () => {
  it('does not default missing availability to open', () => {
    expect(source).not.toContain('store.openNow ?? true');
    expect(source).toContain('restaurantAvailability(store.openNow)');
  });

  it('renders an explicit neutral state when availability is unknown', () => {
    expect(source).toContain("availability === 'unknown'");
    expect(source).toContain('Availability unconfirmed');
    expect(source).toContain('availability unconfirmed');
  });

  it('only dims a restaurant when confirmed closed while keeping its menu reachable', () => {
    expect(source).toContain('{isClosed ? <View style={styles.closedDim}');
  });
});
