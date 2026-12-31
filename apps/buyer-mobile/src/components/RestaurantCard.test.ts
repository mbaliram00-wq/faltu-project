// Source-grep test only (reads RestaurantCard.tsx; no DOM needed).
// @vitest-environment node
import { describe, expect, it } from 'vitest';
import path from 'node:path';
import { readFileSync } from 'node:fs';

const source = readFileSync(path.join(import.meta.dirname, './RestaurantCard.tsx'), 'utf8');

describe('RestaurantCard availability contract', () => {
  it('does not default missing availability to open', () => {
    expect(source).not.toContain('store.openNow ?? true');
    expect(source).toContain('restaurantAvailability(store.openNow)');
  });

  it('renders an explicit neutral state when availability is unknown', () => {
    expect(source).toContain("availability === 'unknown'");
    expect(source).toContain("t('store.availabilityUnconfirmed')");
    expect(source).toContain("t('store.availabilityUnknown')");
  });

  it('does not imply a store is new when rating metadata is absent', () => {
    expect(source).not.toContain('>NEW</Text>');
    expect(source).toContain('rating != null && rating > 0');
  });

  it('only dims a restaurant when confirmed closed while keeping its menu reachable', () => {
    expect(source).toContain('{isClosed ? <View style={styles.closedDim}');
  });
});
