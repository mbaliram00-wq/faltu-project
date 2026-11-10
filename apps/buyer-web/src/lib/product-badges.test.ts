import { describe, expect, it } from 'vitest';
import { productBadges } from './product-badges';

describe('product badges', () => {
  it('does not infer bestseller or popularity from rating or lifetime order count', () => {
    const html = productBadges({ id: 'product-1', rating: 5, ordersCount: 500 }, new Map());
    expect(html).toBe('');
    expect(html).not.toContain('Bestseller');
    expect(html).not.toContain('Popular');
  });

  it('shows the sponsored label only when a scored placement exists', () => {
    const sponsored = new Map([['product-1', 'campaign-1']]);
    expect(productBadges({ id: 'product-1', rating: 3 }, sponsored)).toContain('Sponsored');
    expect(productBadges({ id: 'product-2', rating: 5, ordersCount: 500 }, sponsored)).toBe('');
    expect(productBadges({ rating: 5 }, sponsored)).toBe('');
  });
});
