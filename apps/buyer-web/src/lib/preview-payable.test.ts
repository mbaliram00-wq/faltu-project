import { describe, expect, it } from 'vitest';
import { previewPayablePaisa } from './preview-payable';

describe('previewPayablePaisa', () => {
  it('matches server createOrder: subtotal + fee + tip, no 5% tax', () => {
    expect(previewPayablePaisa(10_000, 2_900, 0)).toBe(12_900);
    expect(previewPayablePaisa(10_000, 2_900, 300)).toBe(13_200);
    expect(previewPayablePaisa(10_000, 2_900, 0, 500)).toBe(12_400);
    expect(previewPayablePaisa(100, 0, 0, 500)).toBe(0);
  });
});
