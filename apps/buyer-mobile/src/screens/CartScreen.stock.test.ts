// @vitest-environment node
// Source-contract regression tests: cart stock truth must be server-confirmed.
import { describe, expect, it } from 'vitest';
import path from 'node:path';
import { readFileSync } from 'node:fs';

const source = readFileSync(path.join(import.meta.dirname, './CartScreen.tsx'), 'utf8');

describe('cart stock verification truth', () => {
  it('models idle, checking, verified and error states', () => {
    expect(source).toContain("'idle' | 'checking' | 'verified' | 'error'");
    expect(source).toContain("state: 'checking'");
    expect(source).toContain("state: 'verified'");
    expect(source).toContain("state: 'error'");
  });

  it('keys stock snapshots to the exact store and cart quantities', () => {
    expect(source).toContain('const stockKey = String(cart?.storeId ??');
    expect(source).toContain('stockResult.key === stockKey');
    expect(source).toContain('[api, stockKey, stockRetry]');
  });

  it('never falls back to catalog availability when server stock is unknown', () => {
    expect(source).toContain('cartStockForLines(cart, res)');
    expect(source).toContain("available: stockCheckState === 'verified' ? stockAvailability[index] ?? null : null");
    expect(source).not.toContain('stockAvailability[index] ?? p?.available');
    expect(source).not.toContain('stockAvailability[String(line.productId)] ?? p?.available');
  });

  it('shows an explicit retryable notice instead of a false available/empty state', () => {
    expect(source).toContain('testID="cart-stock-unknown"');
    expect(source).toContain("t('cart.stockUnknown')");
    expect(source).toContain("t('cart.stockRetry')");
    expect(source).toContain('setStockRetry((current) => current + 1)');
  });
});
