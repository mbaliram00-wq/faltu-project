// Source-contract tests for the buyer Profile hub.
// @vitest-environment node
import { describe, expect, it } from 'vitest';
import path from 'node:path';
import { readFileSync } from 'node:fs';

const source = readFileSync(path.join(import.meta.dirname, './ProfileScreen.tsx'), 'utf8');
const ordersSource = readFileSync(path.join(import.meta.dirname, '../state/OrdersContext.tsx'), 'utf8');

describe('buyer profile data trust', () => {
  it('clears private profile reads across credential changes and abandons old focus reads', () => {
    expect(source).toContain('session.token !== token');
    expect(source).toContain('<ProfileContent key={session.generation}');
    expect(source).toContain('if (!token || authLoading) return null;');
    expect(source).toContain('profileRequestRef.current += 1');
    expect(source).toContain('addressRequestRef.current += 1');
  });

  it('does not convert an address read failure into an empty address book', () => {
    expect(source).toContain('const loadAddresses = useCallback');
    expect(source).toContain('setAddressError(errorMessage(e))');
    expect(source).toContain('addressesLoaded');
    expect(source).toContain('profile-addresses-retry');
    expect(source).not.toContain("api.listDeliveryPins().catch(() => ({ items: [] }))");
  });

  it('shows an explicit retry when order history could not be loaded', () => {
    expect(source).toContain('ordersError');
    expect(source).toContain('profile-orders-load-error');
    expect(source).toContain('profile-orders-retry');
    expect(source).toContain('ordersHasMore ?');
    expect(ordersSource).toContain('setLoading(true)');
    expect(ordersSource).toContain("logEvent('orders.load_error')");
  });

  it('keeps Customer Support first and does not expose an unbacked wallet row', () => {
    const accountGroup = source.indexOf('<SettingsGroup>');
    const support = source.indexOf('testID="profile-help"');
    const orders = source.indexOf('testID="profile-orders"');
    expect(support).toBeGreaterThan(accountGroup);
    expect(orders).toBeGreaterThan(support);
    expect(source).not.toContain('profile-wallet');
  });
});
