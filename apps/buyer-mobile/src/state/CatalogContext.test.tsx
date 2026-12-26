import React from 'react';
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  token: 'a',
  lat: 26.1,
  lng: 85.1,
  citySlug: 'motihari',
  serviceable: true as boolean | null,
  api: { searchCatalog: vi.fn(), listStores: vi.fn() },
}));
vi.mock('../hooks/useBuyerApi', () => ({ useBuyerApi: () => mocks.api }));
vi.mock('./SecureAuthProvider', () => ({
  useSecureAuth: () => ({ token: mocks.token, loading: false }),
  useBuyerId: () => null,
}));

vi.mock('./LocationContext', () => ({ useLocation: () => ({ lat: mocks.lat, lng: mocks.lng, citySlug: mocks.citySlug, serviceable: mocks.serviceable }) }));

import { CatalogProvider, useCatalog, type CatalogContextValue } from './CatalogContext';

let ctx: CatalogContextValue;
function Probe() { ctx = useCatalog(); return null; }
const tree = () => <CatalogProvider><Probe /></CatalogProvider>;
const result = (id: string, storeId: string) => ({ products: [{ id, storeId }], categories: [], backend: 'test' });
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => { resolve = r; });
  return { promise, resolve };
}
beforeEach(() => {
  mocks.token = 'a';
  mocks.lat = 26.1;
  mocks.lng = 85.1;
  mocks.citySlug = 'motihari';
  mocks.serviceable = true;
  mocks.api.searchCatalog.mockReset();
  mocks.api.listStores.mockReset();
});
afterEach(cleanup);

describe('catalog read ownership', () => {
  it('ignores an abandoned store request and filters foreign outlet rows', async () => {
    const older = deferred<ReturnType<typeof result>>();
    mocks.api.searchCatalog.mockReturnValueOnce(older.promise)
      .mockResolvedValueOnce({ ...result('new', 'b'), products: [{ id: 'new', storeId: 'b' }, { id: 'foreign', storeId: 'a' }] });
    render(tree());
    let pending!: Promise<unknown>;
    act(() => { pending = ctx.loadProducts('a', '', ''); });
    await act(async () => { await ctx.loadProducts('b', '', ''); });
    await act(async () => { older.resolve(result('old', 'a')); await pending; });
    expect(ctx.products.map((p) => p.id)).toEqual(['new']);
  });

  it('hides prior credential snapshots and rejects their pending directory response', async () => {
    mocks.api.searchCatalog.mockResolvedValueOnce(result('old', 'a'));
    const older = deferred<{ id: string }[]>();
    mocks.api.listStores.mockReturnValueOnce(older.promise);
    const view = render(tree());
    await act(async () => { await ctx.loadProducts('a', '', ''); });
    let pending!: Promise<unknown>;
    act(() => { pending = ctx.loadStores(); });
    mocks.token = 'b';
    view.rerender(tree());
    expect(ctx.products).toEqual([]);
    expect(ctx.stores).toEqual([]);
    await act(async () => { older.resolve([{ id: 'old' }]); await pending; });
    expect(ctx.stores).toEqual([]);
  });
});

describe('catalog delivery-pin ownership', () => {
  it('hides a previous address and ignores a late response after returning to its coordinates', async () => {
    const old = deferred<ReturnType<typeof result>>();
    mocks.api.searchCatalog.mockResolvedValueOnce(result('initial', 'a')).mockReturnValueOnce(old.promise)
      .mockResolvedValueOnce(result('current', 'b'));
    const view = render(tree());
    await act(async () => { await ctx.loadProducts('a', '', ''); });
    let pending!: Promise<unknown>;
    act(() => { pending = ctx.loadProducts('a', '', ''); });
    mocks.lat = 26.2;
    view.rerender(tree());
    expect(ctx.products).toEqual([]);
    mocks.lat = 26.1;
    view.rerender(tree());
    await act(async () => { await ctx.loadProducts('b', '', ''); });
    await act(async () => { old.resolve(result('old', 'a')); await pending; });
    expect(ctx.products.map((p) => p.id)).toEqual(['current']);
  });

  it('clears directory data when a delivery pin becomes unconfirmed', async () => {
    mocks.api.listStores.mockResolvedValueOnce([{ id: 'store-a' }]);
    const view = render(tree());
    await act(async () => { await ctx.loadStores(); });
    expect(ctx.stores).toHaveLength(1);
    mocks.serviceable = null;
    view.rerender(tree());
    expect(ctx.stores).toEqual([]);
  });
});
