/**
 * FavoritesContext — structural + logic tests.
 * Component rendering tests require @testing-library/react-native (RN 0.76 dep).
 */
import { describe, it, expect } from 'vitest';
import { FavoritesProvider } from './FavoritesContext';

describe('FavoritesContext exports', () => {
  it('FavoritesProvider is defined', () => {
    expect(FavoritesProvider).toBeDefined();
  });

  it('FavoritesProvider is a function (React component)', () => {
    expect(typeof FavoritesProvider).toBe('function');
  });
});
