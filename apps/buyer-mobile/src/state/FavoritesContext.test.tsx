/**
 * FavoritesContext — structural + logic tests.
 * Provider renders no RN primitives, so jsdom (@testing-library/react) suffices.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import React from 'react';
import { render, cleanup, waitFor } from '@testing-library/react';

// Stable mock identities: a fresh object per call would re-create load()'s
// useCallback every render → effect loop → OOM (hit exactly once, here).
const m = vi.hoisted(() => ({
  auth: { token: 'tok-1' },
  api: { listFavorites: vi.fn() },
}));
vi.mock('../hooks/useAuth', () => ({ useAuth: () => m.auth }));
vi.mock('../hooks/useBuyerApi', () => ({ useBuyerApi: () => m.api }));

import { FavoritesProvider, useFavorites, type FavoritesContextValue } from './FavoritesContext';

describe('FavoritesContext exports', () => {
  it('FavoritesProvider is defined', () => {
    expect(FavoritesProvider).toBeDefined();
  });

  it('FavoritesProvider is a function (React component)', () => {
    expect(typeof FavoritesProvider).toBe('function');
  });
});

describe('FavoritesContext — account isolation', () => {
  let snap: FavoritesContextValue;
  function Probe() {
    snap = useFavorites();
    return null;
  }

  beforeEach(() => {
    m.auth.token = 'tok-1';
    m.api.listFavorites.mockReset().mockResolvedValue({ items: [{ productId: 'p1' }] });
  });

  afterEach(cleanup);

  it('drops the previous account favorites once the session is signed out', async () => {
    const { rerender } = render(
      <FavoritesProvider>
        <Probe />
      </FavoritesProvider>,
    );
    await waitFor(() => expect(snap.favorites.has('p1')).toBe(true));

    m.auth.token = '';
    rerender(
      <FavoritesProvider>
        <Probe />
      </FavoritesProvider>,
    );

    await waitFor(() => expect(snap.favorites.size).toBe(0));
    expect(m.api.listFavorites).toHaveBeenCalledTimes(1); // never refetches while signed out
  });
});
