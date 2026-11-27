/**
 * FavoritesContext — structural + logic tests.
 * Provider renders no RN primitives, so jsdom (@testing-library/react) suffices.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import React from 'react';
import { render, cleanup, waitFor, act } from '@testing-library/react';

// Stable mock identities: a fresh object per call would re-create load()'s
// useCallback every render → effect loop → OOM (hit exactly once, here).
const m = vi.hoisted(() => ({
  auth: { token: 'tok-1' },
  toast: vi.fn(),
  api: { listFavorites: vi.fn(), addFavorite: vi.fn(), removeFavorite: vi.fn() },
}));
vi.mock('../hooks/useAuth', () => ({ useAuth: () => m.auth }));
vi.mock('../hooks/useBuyerApi', () => ({ useBuyerApi: () => m.api }));
vi.mock('../i18n/LocaleProvider', () => ({ useLocale: () => ({ t: (key: string) => key }) }));
vi.mock('./ToastProvider', () => ({ toast: m.toast }));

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
    m.toast.mockReset();
    m.api.addFavorite.mockReset();
    m.api.removeFavorite.mockReset();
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

  function deferred<T>() {
    let resolve!: (value: T) => void;
    let reject!: (reason: Error) => void;
    const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
    return { promise, resolve, reject };
  }
  const list = (...ids: string[]) => ({ items: ids.map((productId) => ({ productId })) });

  it('ignores a previous-account read after switching tokens', async () => {
    const old = deferred<ReturnType<typeof list>>();
    m.api.listFavorites.mockReset().mockReturnValueOnce(old.promise)
      .mockResolvedValueOnce(list('account-b'));
    const ui = render(<FavoritesProvider><Probe /></FavoritesProvider>);
    await waitFor(() => expect(m.api.listFavorites).toHaveBeenCalledTimes(1));
    m.auth.token = 'tok-2';
    ui.rerender(<FavoritesProvider><Probe /></FavoritesProvider>);
    await waitFor(() => expect(snap.favorites.has('account-b')).toBe(true));
    await act(async () => { old.resolve(list('account-a')); });
    expect([...snap.favorites]).toEqual(['account-b']);
  });

  it('does not revive hearts after logout or send signed-out writes', async () => {
    const old = deferred<ReturnType<typeof list>>();
    m.api.listFavorites.mockReset().mockReturnValueOnce(old.promise);
    const ui = render(<FavoritesProvider><Probe /></FavoritesProvider>);
    await waitFor(() => expect(m.api.listFavorites).toHaveBeenCalledTimes(1));
    m.auth.token = '';
    ui.rerender(<FavoritesProvider><Probe /></FavoritesProvider>);
    await act(async () => {
      old.resolve(list('private'));
      await snap.toggleFavorite('store', 'p1');
    });
    expect(snap.favorites.size).toBe(0);
    expect(m.api.addFavorite).not.toHaveBeenCalled();
    expect(m.api.removeFavorite).not.toHaveBeenCalled();
  });

  it('coalesces duplicate taps and serializes distinct mutations', async () => {
    const first = deferred<ReturnType<typeof list>>();
    const second = deferred<ReturnType<typeof list>>();
    m.api.addFavorite.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    render(<FavoritesProvider><Probe /></FavoritesProvider>);
    await waitFor(() => expect(snap.favorites.has('p1')).toBe(true));
    let a!: Promise<void>;
    let b!: Promise<void>;
    let duplicate!: Promise<void>;
    act(() => {
      a = snap.toggleFavorite('store', 'p2');
      duplicate = snap.toggleFavorite('store', 'p2');
      b = snap.toggleFavorite('store', 'p3');
    });
    expect(a).toBe(duplicate);
    await waitFor(() => expect(m.api.addFavorite).toHaveBeenCalledTimes(1));
    await act(async () => { first.resolve(list('p2', 'p1')); await a; });
    await waitFor(() => expect(m.api.addFavorite).toHaveBeenCalledTimes(2));
    await act(async () => { second.resolve(list('p3', 'p2')); await b; });
    expect([...snap.favorites]).toEqual(['p3', 'p2']);
  });

  it('does not roll back into a new account or dispatch queued old writes', async () => {
    const removal = deferred<ReturnType<typeof list>>();
    m.api.removeFavorite.mockReturnValueOnce(removal.promise);
    const ui = render(<FavoritesProvider><Probe /></FavoritesProvider>);
    await waitFor(() => expect(snap.favorites.has('p1')).toBe(true));
    let a!: Promise<void>;
    let b!: Promise<void>;
    act(() => {
      a = snap.toggleFavorite('store', 'p1');
      b = snap.toggleFavorite('store', 'queued');
    });
    await waitFor(() => expect(m.api.removeFavorite).toHaveBeenCalledTimes(1));
    m.api.listFavorites.mockResolvedValue(list('account-b'));
    m.auth.token = 'tok-2';
    ui.rerender(<FavoritesProvider><Probe /></FavoritesProvider>);
    await waitFor(() => expect(snap.favorites.has('account-b')).toBe(true));
    await act(async () => { removal.reject(new Error('old failure')); await Promise.all([a, b]); });
    expect([...snap.favorites]).toEqual(['account-b']);
    expect(m.api.addFavorite).not.toHaveBeenCalled();
    expect(m.toast).not.toHaveBeenCalled();
  });

  it('preserves confirmed hearts when a refresh or mutation fails', async () => {
    render(<FavoritesProvider><Probe /></FavoritesProvider>);
    await waitFor(() => expect(snap.favorites.has('p1')).toBe(true));
    m.api.listFavorites.mockRejectedValue(new Error('offline'));
    m.api.removeFavorite.mockRejectedValue(new Error('offline'));
    await act(async () => { await snap.refresh(); await snap.toggleFavorite('store', 'p1'); });
    expect([...snap.favorites]).toEqual(['p1']);
    expect(snap.loading).toBe(false);
  });

  it('reports one failure for coalesced taps and restores the confirmed hearts', async () => {
    const pending = deferred<ReturnType<typeof list>>();
    m.api.removeFavorite.mockReturnValueOnce(pending.promise);
    render(<FavoritesProvider><Probe /></FavoritesProvider>);
    await waitFor(() => expect(snap.favorites.has('p1')).toBe(true));
    let first!: Promise<void>;
    act(() => {
      first = snap.toggleFavorite('store', 'p1');
      expect(snap.toggleFavorite('store', 'p1')).toBe(first);
    });
    await waitFor(() => expect(m.api.removeFavorite).toHaveBeenCalledTimes(1));
    await act(async () => { pending.reject(new Error('offline')); await first; });
    expect(snap.favorites.has('p1')).toBe(true);
    expect(m.toast).toHaveBeenCalledTimes(1);
    expect(m.toast).toHaveBeenCalledWith('error', 'favorites.updateFailed', 'aux.loadFailedBody');
  });

  it('reports a failed prerequisite read without dispatching a blind write', async () => {
    m.api.listFavorites.mockRejectedValue(new Error('offline'));
    render(<FavoritesProvider><Probe /></FavoritesProvider>);
    await waitFor(() => expect(snap.loading).toBe(false));
    expect(m.toast).not.toHaveBeenCalled();
    await act(async () => { await snap.toggleFavorite('store', 'p2'); });
    expect(m.api.addFavorite).not.toHaveBeenCalled();
    expect(m.toast).toHaveBeenCalledWith('error', 'favorites.updateFailed', 'aux.loadFailedBody');
  });

  it('reconciles a committed removal whose response was lost without repeating the write', async () => {
    m.api.removeFavorite.mockRejectedValueOnce(new Error('response lost'));
    render(<FavoritesProvider><Probe /></FavoritesProvider>);
    await waitFor(() => expect(snap.favorites.has('p1')).toBe(true));
    m.api.listFavorites.mockResolvedValueOnce(list());
    await act(async () => { await snap.removeFavorite('p1'); });
    expect(snap.favorites.has('p1')).toBe(false);
    expect(m.api.removeFavorite).toHaveBeenCalledTimes(1);
    expect(m.api.listFavorites).toHaveBeenCalledTimes(2);
    expect(m.toast).not.toHaveBeenCalled();
  });

  it('requires a confirmed read before the next queued toggle after an unresolved write', async () => {
    m.api.removeFavorite.mockRejectedValueOnce(new Error('response lost'));
    render(<FavoritesProvider><Probe /></FavoritesProvider>);
    await waitFor(() => expect(snap.favorites.has('p1')).toBe(true));
    m.api.listFavorites.mockRejectedValue(new Error('offline'));
    await act(async () => {
      await Promise.all([snap.removeFavorite('p1'), snap.toggleFavorite('store', 'p2')]);
    });
    expect(m.api.removeFavorite).toHaveBeenCalledTimes(1);
    expect(m.api.addFavorite).not.toHaveBeenCalled();
    expect(snap.favorites.has('p1')).toBe(true);
  });

  it('explicit remove cannot accidentally add a missing favorite', async () => {
    m.api.removeFavorite.mockResolvedValue(list('p1'));
    render(<FavoritesProvider><Probe /></FavoritesProvider>);
    await waitFor(() => expect(snap.favorites.has('p1')).toBe(true));
    await act(async () => { await snap.removeFavorite('missing'); });
    expect(m.api.removeFavorite).toHaveBeenCalledWith('missing');
    expect(m.api.addFavorite).not.toHaveBeenCalled();
  });

});
