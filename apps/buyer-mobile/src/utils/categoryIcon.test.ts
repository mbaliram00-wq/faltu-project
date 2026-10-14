import { describe, it, expect } from 'vitest';
import { categoryIcon } from './categoryIcon';

it('keyword-matches known categories', () => {
  expect(categoryIcon('Dairy')).toBe('droplet');
  expect(categoryIcon('Bakery & Cakes')).toBe('coffee');
  expect(categoryIcon('Fresh Fruits')).toBe('sun');
  expect(categoryIcon('Meat & Eggs')).toBe('target');
});

it('unknown category falls back to the bag icon', () => {
  expect(categoryIcon('Everything Else')).toBe('shopping-bag');
  expect(categoryIcon('')).toBe('shopping-bag');
});
