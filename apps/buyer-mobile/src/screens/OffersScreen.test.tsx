import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render } from '@testing-library/react';

const mocks = vi.hoisted(() => {
  const listPromos = vi.fn();
  return { listPromos, api: { raw: { listPromos } }, navigate: vi.fn(), cart: null as { items: unknown[] } | null };
});

vi.mock('react-native', async () => {
  const { createElement } = await import('react');
  interface HostProps { children?: React.ReactNode; }
  interface Row { code: string; }
  return {
    StyleSheet: { create: <T,>(styles: T): T => styles },
    View: ({ children }: HostProps) => createElement('div', null, children),
    Text: ({ children }: HostProps) => createElement('span', null, children),
    TouchableOpacity: ({ children, onPress, accessibilityLabel }: HostProps & {
      onPress?: () => void; accessibilityLabel?: string;
    }) => createElement('button', { onClick: onPress, 'aria-label': accessibilityLabel }, children),
    RefreshControl: ({ refreshing, onRefresh }: { refreshing: boolean; onRefresh: () => void }) =>
      createElement('button', { onClick: onRefresh, 'aria-label': 'refresh', 'aria-busy': refreshing }, 'refresh'),
    FlatList: ({ data, renderItem, refreshControl, ListEmptyComponent }: {
      data: Row[];
      renderItem: (arg: { item: Row }) => React.ReactNode;
      refreshControl: React.ReactNode;
      ListEmptyComponent: React.ReactNode;
    }) => createElement('div', null, refreshControl,
      data.length
        ? data.map((item) => createElement('div', { key: item.code }, renderItem({ item })))
        : ListEmptyComponent),
  };
});
vi.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ goBack: vi.fn(), navigate: mocks.navigate }),
}));
vi.mock('../theme/ThemeProvider', () => ({
  useTheme: () => ({ colors: {}, radius: { md: 8, sm: 4 } }),
}));
vi.mock('../theme/adaptive', () => ({ maxContentWidth: () => 480 }));
vi.mock('../hooks/useBuyerApi', () => ({
  useBuyerApi: () => mocks.api,
  errorMessage: (e: unknown) => String(e),
}));
vi.mock('../components/EmptyStateView', () => ({
  EmptyStateView: ({ kind, onCTA }: { kind: string; onCTA: () => void }) =>
    <button onClick={onCTA}>{kind}</button>,
}));
vi.mock('../components/SkeletonView', () => ({ SkeletonView: () => <div>loading</div> }));
vi.mock('../components/ScreenHeader', () => ({ ScreenHeader: () => null }));
vi.mock('../components/PriceText', () => ({ formatPaisa: String }));
vi.mock('../components/ToastContainer', () => ({ toast: vi.fn() }));
vi.mock('../state/CartProvider', () => ({ useCart: () => ({ cart: mocks.cart }) }));
vi.mock('../utils/statusLabel', () => ({ localizedStatusLabel: (s: string) => s }));
vi.mock('../i18n/LocaleProvider', () => ({
  useLocale: () => ({ t: (key: string) => key }),
}));

import { OffersScreen } from './OffersScreen';

function deferred() {
  let resolve!: (value: { code: string; enabled?: boolean }[]) => void;
  let reject!: (reason: Error) => void;
  const promise = new Promise<{ code: string; enabled?: boolean }[]>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

beforeEach(() => { mocks.listPromos.mockReset(); mocks.navigate.mockReset(); mocks.cart = null; });
afterEach(cleanup);

describe('OffersScreen request ordering', () => {
  it('ignores an older success that arrives after a newer refresh', async () => {
    const older = deferred();
    const newer = deferred();
    mocks.listPromos.mockReturnValueOnce(older.promise).mockReturnValueOnce(newer.promise);
    const ui = render(<OffersScreen />);
    fireEvent.click(ui.getByRole('button', { name: 'refresh' }));
    await act(async () => { newer.resolve([{ code: 'NEW' }]); });
    await act(async () => { older.resolve([{ code: 'OLD' }]); });
    expect(ui.getByText('NEW')).toBeTruthy();
    expect(ui.queryByText('OLD')).toBeNull();
  });

  it('keeps newer offers when an older request fails', async () => {
    const older = deferred();
    const newer = deferred();
    mocks.listPromos.mockReturnValueOnce(older.promise).mockReturnValueOnce(newer.promise);
    const ui = render(<OffersScreen />);
    fireEvent.click(ui.getByRole('button', { name: 'refresh' }));
    await act(async () => { newer.resolve([{ code: 'NEW' }]); });
    await act(async () => { older.reject(new Error('stale failure')); });
    expect(ui.getByText('NEW')).toBeTruthy();
    expect(ui.queryByText('error')).toBeNull();
  });

  it('keeps the refresh indicator active until the latest request settles', async () => {
    const older = deferred();
    const newer = deferred();
    mocks.listPromos.mockReturnValueOnce(older.promise).mockReturnValueOnce(newer.promise);
    const ui = render(<OffersScreen />);
    const refresh = ui.getByRole('button', { name: 'refresh' });
    fireEvent.click(refresh);
    await act(async () => { older.resolve([]); });
    expect(refresh.getAttribute('aria-busy')).toBe('true');
    expect(ui.getByText('loading')).toBeTruthy();
    expect(ui.queryByText('offers')).toBeNull();
    await act(async () => { newer.resolve([]); });
    expect(refresh.getAttribute('aria-busy')).toBe('false');
    expect(ui.getByText('offers')).toBeTruthy();
  });

  it('shows loading during retry and excludes disabled offers after recovery', async () => {
    const initial = deferred();
    const retry = deferred();
    mocks.listPromos.mockReturnValueOnce(initial.promise).mockReturnValueOnce(retry.promise);
    const ui = render(<OffersScreen />);
    await act(async () => { initial.reject(new Error('network')); });
    fireEvent.click(ui.getByRole('button', { name: 'error' }));
    expect(ui.getByText('loading')).toBeTruthy();
    expect(ui.queryByText('error')).toBeNull();
    await act(async () => { retry.resolve([{ code: 'ACTIVE' }, { code: 'DISABLED', enabled: false }]); });
    expect(ui.getByText('ACTIVE')).toBeTruthy();
    expect(ui.queryByText('DISABLED')).toBeNull();
  });
});

describe('OffersScreen action guidance', () => {
  it('guides an empty cart to shopping rather than claiming the offer is applied', async () => {
    mocks.listPromos.mockResolvedValueOnce([{ code: 'SAVE' }]);
    const ui = render(<OffersScreen />);
    await ui.findByText('SAVE');
    expect(ui.getByText('offers.emptyCartHint')).toBeTruthy();
    fireEvent.click(ui.getByRole('button', { name: 'offers.shopLabel' }));
    expect(mocks.navigate).toHaveBeenCalledWith('home');
  });

  it('prefills checkout when the cart has items', async () => {
    mocks.cart = { items: [{}] };
    mocks.listPromos.mockResolvedValueOnce([{ code: 'SAVE' }]);
    const ui = render(<OffersScreen />);
    await ui.findByText('SAVE');
    expect(ui.queryByText('offers.emptyCartHint')).toBeNull();
    fireEvent.click(ui.getByRole('button', { name: 'offers.applyLabel' }));
    expect(mocks.navigate).toHaveBeenCalledWith('cart', { screen: 'checkout', params: { promoCode: 'SAVE' } });
  });
});
