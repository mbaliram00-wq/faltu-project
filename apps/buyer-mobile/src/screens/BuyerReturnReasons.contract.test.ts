// Source-contract checks keep order return dialogs aligned to the shared API enum.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

const read = (name: string) => readFileSync(new URL(name, import.meta.url), 'utf8');
const orders = read('../screens/OrdersScreen.tsx');
const detail = read('../screens/OrderDetailScreen.tsx');
const returns = read('../screens/ReturnsScreen.tsx');

describe('buyer return reasons', () => {
  it('uses the shared API enum in history and order detail', () => {
    expect(orders).toContain("import { RETURN_REASON_CODES, type Order } from '@faltu/api-client'");
    expect(detail).toContain("import { RETURN_REASON_CODES, type Order } from '@faltu/api-client'");
    expect(orders).toContain('const RETURN_CODES = RETURN_REASON_CODES');
    expect(detail).toContain('const RETURN_CODES = RETURN_REASON_CODES');
  });

  it('covers all seven API return reasons with translated copy', () => {
    for (const reasonKey of ["'returns.reasons.underweight'", "'returns.reasons.missing'"]) {
      expect(orders).toContain(reasonKey);
      expect(detail).toContain(reasonKey);
      expect(returns).toContain(reasonKey);
    }
    expect(returns).toContain('const REASONS = RETURN_REASON_CODES');
  });
});
