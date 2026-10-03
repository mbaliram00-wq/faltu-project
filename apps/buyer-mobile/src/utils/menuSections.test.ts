import { describe, it, expect } from 'vitest';
import { buildMenuSections, quickFilterProducts } from '../utils/menuSections';
import type { StoreProduct } from '@faltu/api-client';

describe('buildMenuSections', () => {
const products: StoreProduct[] = [
    { id: '1', name: 'Butter Chicken', pricePaisa: 25000, category: 'Main', storeId: 's1' },
    { id: '2', name: 'Naan', pricePaisa: 500, category: 'Main', storeId: 's1' },
    { id: '3', name: 'Raita', pricePaisa: 300, category: 'Side', storeId: 's1' },
    { id: '4', name: 'Gulab Jamun', pricePaisa: 400, category: 'Dessert', storeId: 's1' },
    { id: '5', name: 'Paneer Tikka', pricePaisa: 350, category: 'Main', storeId: 's1' },
  ];

  const categories: { value: string; count: number }[] = [
    { value: 'Main', count: 3 },
    { value: 'Side', count: 1 },
    { value: 'Dessert', count: 1 },
  ];

  it('groups products by facet order', () => {
    const { sections } = buildMenuSections(products, categories);
    expect(sections.length).toBe(3);
    expect(sections[0].title).toBe('Main (3)');
    expect(sections[0].data.length).toBe(3);
    expect(sections[1].title).toBe('Side (1)');
    expect(sections[1].data.length).toBe(1);
    expect(sections[2].title).toBe('Dessert (1)');
    expect(sections[2].data.length).toBe(1);
  });

  it('includes uncategorized products in a last section', () => {
    const productsWithNoCategory = [
      ...products,
      { id: '6', name: 'Unknown Item', pricePaisa: 100, storeId: 's1' },
    ];
    const { sections } = buildMenuSections(productsWithNoCategory, categories);
    expect(sections[sections.length - 1].title).toBe('Other');
    expect(sections[sections.length - 1].data.length).toBe(1);
  });

  it('applies local filter when query is provided', () => {
    const { sections, truncated } = buildMenuSections(products, categories, 'chicken');
    expect(truncated).toBe(false);
    // Function preserves all category sections; filtering changes data within each
    expect(sections.length).toBe(3);
    expect(sections[0].title).toBe('Main (3)');
    expect(sections[0].data.length).toBe(1);
    expect(sections[0].data[0].name).toBe('Butter Chicken');
    expect(sections[1].data.length).toBe(0);
    expect(sections[2].data.length).toBe(0);
  });

  it('returns all products when no query', () => {
    const { sections, originalCount } = buildMenuSections(products, categories);
    expect(originalCount).toBe(5);
    expect(sections.length).toBe(3);
  });

  it('filterProducts local quick filter', () => {
    const filtered = quickFilterProducts(products, 'chicken');
    expect(filtered.length).toBe(1);
    expect(filtered[0].name).toBe('Butter Chicken');
  });

  it('quick filter is case-insensitive', () => {
    const filtered = quickFilterProducts(products, 'CHICKEN');
    expect(filtered.length).toBe(1);
  });

  it('quick filter returns empty when no match', () => {
    const filtered = quickFilterProducts(products, 'NonExistent');
    expect(filtered.length).toBe(0);
  });
});