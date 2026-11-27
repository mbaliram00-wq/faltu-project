import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render } from '@testing-library/react';

const mocks = vi.hoisted(() => {
  const listFavorites = vi.fn();
  const loadInbox = vi.fn();
  const toggleFavorite = vi.fn();
  return { listFavorites, loadInbox, toggleFavorite, navigate: vi.fn(), auth: { token: 'tok-1' }, api: { listFavorites, loadInbox } };
});

vi.mock('react-native', async () => {
  const { createElement } = await import('react');
  interface HostProps { children?: React.ReactNode; }
  interface Row { id?: string; productId?: string; }
  return {
    StyleSheet: { create: <T,>(styles: T): T => styles, hairlineWidth: 1 },
    View: ({ children }: HostProps) => createElement('div', null, children),
    Text: ({ children }: HostProps) => createElement('span', null, children),
    TouchableOpacity: ({ children, onPress, accessibilityLabel }: HostProps & {
      onPress?: () => void; accessibilityLabel?: string;
    }) => createElement('button', { onClick: onPress, 'aria-label': accessibilityLabel }, children),
    RefreshControl: ({ refreshing, onRefresh }: { refreshing: boolean; onRefresh: () => void }) =>
      createElement('button', { onClick: onRefresh, 'aria-label': 'refresh', 'aria-busy': refreshing }),
    FlatList: ({ data, renderItem, refreshControl, ListEmptyComponent }: {
      data: Row[];
      renderItem: (arg: { item: Row }) => React.ReactNode;
      refreshControl: React.ReactNode;
      ListEmptyComponent: React.ReactNode;
    }) => createElement('div', null, refreshControl,
      data.length
        ? data.map((item) => createElement('div', { key: item.id ?? item.productId }, renderItem({ item })))
        : ListEmptyComponent),
  };
});
vi.mock('@react-navigation/native', async () => {
  const { useEffect } = await import('react');
  return {
    useFocusEffect: (effect: () => void | (() => void)) => useEffect(effect, [effect]),
    useNavigation: () => ({ goBack: vi.fn(), navigate: mocks.navigate }),
  };
});
vi.mock('@expo/vector-icons', () => ({ Feather: () => null }));
vi.mock('../theme/ThemeProvider', () => ({
  useTheme: () => ({ colors: {}, radius: { md: 8, sm: 4 }, space: { sm: 12, xs: 8, xl: 32 } }),
}));
vi.mock('../theme/adaptive', () => ({
  maxContentWidth: () => 480, productGridColumns: () => 2, productTileWidth: () => 200,
}));
vi.mock('../hooks/useAuth', () => ({ useAuth: () => mocks.auth }));
vi.mock('../hooks/useBuyerApi', () => ({
  useBuyerApi: () => mocks.api, errorMessage: (e: unknown) => String(e),
}));
vi.mock('../components/EmptyStateView', () => ({
  EmptyStateView: ({ kind, onCTA }: { kind: string; onCTA: () => void }) =>
    <button onClick={onCTA}>{kind}</button>,
}));
vi.mock('../components/SkeletonView', () => ({ SkeletonView: () => <div>loading</div> }));
vi.mock('../components/ScreenHeader', () => ({ ScreenHeader: () => null }));
vi.mock('../components/AppButton', () => ({ AppButton: () => null }));
vi.mock('../components/ProductTile', () => ({ ProductTile: () => null }));
vi.mock('../components/ToastContainer', () => ({ toast: vi.fn() }));
vi.mock('../state/CatalogContext', () => ({ useCatalog: () => ({ products: [] }) }));
vi.mock('../state/CartProvider', () => ({ useCart: () => ({ cart: null }) }));
vi.mock('../state/FavoritesContext', () => ({
  useFavorites: () => ({ removeFavorite: mocks.toggleFavorite }),
}));
vi.mock('../utils/statusLabel', () => ({ localizedStatusLabel: (s: string) => s }));
vi.mock('../i18n/LocaleProvider', () => ({
  useLocale: () => ({ t: (key: string) => key, locale: 'en' }),
}));

import { FavoritesScreen } from './FavoritesScreen';
import { NotificationsScreen } from './NotificationsScreen';

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: Error) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}
const favorite = (name: string) => ({ productId: name, storeId: 'store', name });
const notice = (title: string) => ({
  id: title, title, createdAt: '2026-11-26T00:00:00Z', read: false, data: {},
});

beforeEach(() => {
  mocks.auth.token = 'tok-1';
  mocks.listFavorites.mockReset();
  mocks.loadInbox.mockReset();
  mocks.toggleFavorite.mockReset();
  mocks.navigate.mockReset();
});
afterEach(cleanup);

describe('FavoritesScreen', () => {
  it('drops old private rows and ignores late responses on account switch', async () => {
    const old = deferred<{ items: ReturnType<typeof favorite>[] }>();
    mocks.listFavorites.mockResolvedValueOnce({ items: [favorite('Private A')] })
      .mockReturnValueOnce(old.promise)
      .mockResolvedValueOnce({ items: [favorite('Private B')] });
    const ui = render(<FavoritesScreen />);
    await ui.findByText('Private A');
    fireEvent.click(ui.getByRole('button', { name: 'refresh' }));
    mocks.auth.token = 'tok-2';
    ui.rerender(<FavoritesScreen />);
    expect(ui.queryByText('Private A')).toBeNull();
    await ui.findByText('Private B');
    await act(async () => { old.resolve({ items: [favorite('Late A')] }); });
    expect(ui.queryByText('Late A')).toBeNull();
    mocks.auth.token = '';
    ui.rerender(<FavoritesScreen />);
    expect(ui.queryByText('Private B')).toBeNull();
    expect(mocks.listFavorites).toHaveBeenCalledTimes(3);
  });

  it('ignores a stale result after refresh', async () => {
    const a = deferred<{ items: ReturnType<typeof favorite>[] }>();
    const b = deferred<{ items: ReturnType<typeof favorite>[] }>();
    mocks.listFavorites.mockReturnValueOnce(a.promise).mockReturnValueOnce(b.promise);
    const ui = render(<FavoritesScreen />);
    fireEvent.click(ui.getByRole('button', { name: 'refresh' }));
    await act(async () => { b.resolve({ items: [favorite('New item')] }); });
    await act(async () => { a.resolve({ items: [favorite('Old item')] }); });
    expect(ui.getByText('New item')).toBeTruthy();
    expect(ui.queryByText('Old item')).toBeNull();
  });

  it('waits for removal before fetching and ignores a second tap', async () => {
    const removal = deferred<void>();
    mocks.listFavorites.mockResolvedValueOnce({ items: [favorite('Milk')] })
      .mockResolvedValueOnce({ items: [] });
    mocks.toggleFavorite.mockReturnValueOnce(removal.promise);
    const ui = render(<FavoritesScreen />);
    const button = await ui.findByRole('button', { name: 'favorites.removeA11y' });
    fireEvent.click(button);
    fireEvent.click(button);
    expect(mocks.toggleFavorite).toHaveBeenCalledTimes(1);
    expect(mocks.listFavorites).toHaveBeenCalledTimes(1);
    await act(async () => { removal.resolve(undefined); });
    expect(mocks.listFavorites).toHaveBeenCalledTimes(2);
    expect(ui.queryByText('Milk')).toBeNull();
    expect(ui.getByText('favorites')).toBeTruthy();
  });
});

describe('NotificationsScreen', () => {
  it('drops previous-account notices and ignores late results after account switch', async () => {
    const old = deferred<ReturnType<typeof notice>[]>();
    mocks.loadInbox.mockResolvedValueOnce([notice('Private A')])
      .mockReturnValueOnce(old.promise)
      .mockResolvedValueOnce([notice('Private B')]);
    const ui = render(<NotificationsScreen />);
    await ui.findByText('Private A');
    fireEvent.click(ui.getByRole('button', { name: 'refresh' }));
    mocks.auth.token = 'tok-2';
    ui.rerender(<NotificationsScreen />);
    expect(ui.queryByText('Private A')).toBeNull();
    await ui.findByText('Private B');
    await act(async () => { old.resolve([notice('Late A')]); });
    expect(ui.queryByText('Late A')).toBeNull();
    mocks.auth.token = '';
    ui.rerender(<NotificationsScreen />);
    expect(ui.queryByText('Private B')).toBeNull();
    fireEvent.click(ui.getByRole('button', { name: 'refresh' }));
    expect(mocks.loadInbox).toHaveBeenCalledTimes(3);
  });

  it('ignores an older focus request failure after refresh succeeds', async () => {
    const a = deferred<ReturnType<typeof notice>[]>();
    const b = deferred<ReturnType<typeof notice>[]>();
    mocks.loadInbox.mockReturnValueOnce(a.promise).mockReturnValueOnce(b.promise);
    const ui = render(<NotificationsScreen />);
    fireEvent.click(ui.getByRole('button', { name: 'refresh' }));
    await act(async () => { b.resolve([notice('Fresh notice')]); });
    await act(async () => { a.reject(new Error('old failure')); });
    expect(ui.getByText('Fresh notice')).toBeTruthy();
    expect(ui.queryByText('offline')).toBeNull();
  });

  it('retains confirmed notices after a transient refresh failure and recovers on retry', async () => {
    mocks.loadInbox.mockResolvedValueOnce([notice('Confirmed notice')])
      .mockRejectedValueOnce(new Error('network unavailable'))
      .mockResolvedValueOnce([notice('Recovered notice')]);
    const ui = render(<NotificationsScreen />);
    await ui.findByText('Confirmed notice');
    fireEvent.click(ui.getByRole('button', { name: 'refresh' }));
    await ui.findByText('aux.loadFailed');
    expect(ui.getByText('Confirmed notice')).toBeTruthy();
    fireEvent.click(ui.getByRole('button', { name: 'notifications.retry' }));
    await ui.findByText('Recovered notice');
    expect(ui.queryByText('Confirmed notice')).toBeNull();
    expect(ui.queryByText('aux.loadFailed')).toBeNull();
  });

  it.each([401, 403])('clears confirmed notices after HTTP %s authorization failure', async (status) => {
    mocks.loadInbox.mockResolvedValueOnce([notice('Private notice')])
      .mockRejectedValueOnce(Object.assign(new Error('network-looking error'), { status }));
    const ui = render(<NotificationsScreen />);
    await ui.findByText('Private notice');
    fireEvent.click(ui.getByRole('button', { name: 'refresh' }));
    await ui.findByText('offline');
    expect(ui.queryByText('Private notice')).toBeNull();
  });

  it('shows pending feedback when retrying an empty failed inbox', async () => {
    const a = deferred<ReturnType<typeof notice>[]>();
    const b = deferred<ReturnType<typeof notice>[]>();
    mocks.loadInbox.mockReturnValueOnce(a.promise).mockReturnValueOnce(b.promise);
    const ui = render(<NotificationsScreen />);
    await act(async () => { a.reject(new Error('network')); });
    fireEvent.click(ui.getByRole('button', { name: 'offline' }));
    expect(ui.getByText('loading')).toBeTruthy();
    expect(ui.queryByText('notifications')).toBeNull();
    await act(async () => { b.resolve([]); });
    expect(ui.getByText('notifications')).toBeTruthy();
    expect(ui.getByRole('button', { name: 'refresh' }).getAttribute('aria-busy')).toBe('false');
  });
});

describe('NotificationsScreen action semantics', () => {
  it('does not expose informational messages as buttons', async () => {
    mocks.loadInbox.mockResolvedValueOnce([{ ...notice('Information'), body: 'Read this complete message.' }]);
    const ui = render(<NotificationsScreen />);
    await ui.findByText('Information');
    expect(ui.getByText('Read this complete message.')).toBeTruthy();
    expect(ui.queryByRole('button', { name: /Information/ })).toBeNull();
  });

  it('keeps actionable notifications navigable', async () => {
    mocks.loadInbox.mockResolvedValueOnce([
      { ...notice('Order update'), data: { orderId: 'order-1' } },
      { ...notice('New offer'), type: 'promo' },
    ]);
    const ui = render(<NotificationsScreen />);
    fireEvent.click(await ui.findByRole('button', { name: /Order update/ }));
    expect(mocks.navigate).toHaveBeenCalledWith('orders', { screen: 'orderTracking', params: { orderId: 'order-1' } });
    fireEvent.click(ui.getByRole('button', { name: /New offer/ }));
    expect(mocks.navigate).toHaveBeenCalledWith('offers');
  });
});
