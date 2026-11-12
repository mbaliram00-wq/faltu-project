import { describe, expect, it } from 'vitest';
import { searchTrendingFor } from './searchSuggestions';

describe('searchTrendingFor', () => {
  it('shows restaurant and dish queries in Food mode', () => {
    const terms = searchTrendingFor('food');
    expect(terms).toContain('Biryani');
    expect(terms).toContain('Thali');
    expect(terms).not.toContain('Milk');
    expect(terms).not.toContain('Bread');
  });

  it('shows grocery queries in Grocery mode', () => {
    const terms = searchTrendingFor('grocery');
    expect(terms).toContain('Milk');
    expect(terms).toContain('Atta');
    expect(terms).not.toContain('Biryani');
    expect(terms).not.toContain('Pizza');
  });
});
