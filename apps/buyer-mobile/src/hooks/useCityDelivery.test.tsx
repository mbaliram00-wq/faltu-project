/**
 * City fee view must never infer Gurgaon or reuse a previous location's
 * pricing. Order/checkout totals are always server-authoritative.
 */
import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useCityDelivery } from './useCityDelivery';

const mocks = vi.hoisted(() => ({
  citySlug: null as string | null,
  serviceable: null as boolean | null,
  token: 'buyer-token',
  getCity: vi.fn(),
  appState: { currentState: 'active' as string },
  onAppStateChange: null as ((state: string) => void) | null,
}));

vi.mock('react-native', () => ({
  AppState: {
    get currentState() { return mocks.appState.currentState; },
    addEventListener: (_event: string, listener: (state: string) => void) => {
      mocks.onAppStateChange = listener;
      return { remove: () => { if (mocks.onAppStateChange === listener) mocks.onAppStateChange = null; } };
    },
  },
}));

vi.mock('../state/LocationContext', () => ({
  useLocation: () => ({ citySlug: mocks.citySlug, serviceable: mocks.serviceable }),
}));
vi.mock('./useAuth', () => ({
  useAuth: () => ({ token: mocks.token }),
}));
vi.mock('../infrastructure/apiClient', () => ({
  getApiClient: () => ({ getCity: mocks.getCity }),
}));

function feeCity(slug: string, feePaisa: number) {
  return { slug, name: slug, deliveryFeePaisa: feePaisa, freeDeliveryAbovePaisa: 20_000 };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

beforeEach(() => {
  mocks.citySlug = null;
  mocks.serviceable = null;
  mocks.token = 'buyer-token';
  mocks.getCity.mockReset();
  mocks.appState.currentState = 'active';
  mocks.onAppStateChange = null;
});

afterEach(() => { vi.useRealTimers(); });

describe('useCityDelivery — verified location only', () => {
  it('does not request Gurgaon or display a free fee without a selected city', () => {
    const { result } = renderHook(() => useCityDelivery());
    expect(result.current).toEqual({ city: null, loading: false });
    expect(mocks.getCity).not.toHaveBeenCalled();
  });

  it('clears a previously loaded fee synchronously when the address is cleared', async () => {
    mocks.citySlug = 'patna-fee-hook-a';
    mocks.serviceable = true;
    mocks.getCity.mockResolvedValueOnce(feeCity('patna-fee-hook-a', 2900));
    const { result, rerender } = renderHook(() => useCityDelivery());
    await waitFor(() => expect(result.current.city?.deliveryFeePaisa).toBe(2900));

    mocks.citySlug = null;
    rerender();
    expect(result.current).toEqual({ city: null, loading: false });
    expect(mocks.getCity).toHaveBeenCalledTimes(1);
  });

  it('does not show the old price while a new city is loading or after its request fails', async () => {
    mocks.citySlug = 'patna-fee-hook-b';
    mocks.serviceable = true;
    mocks.getCity.mockResolvedValueOnce(feeCity('patna-fee-hook-b', 2900));
    const { result, rerender } = renderHook(() => useCityDelivery());
    await waitFor(() => expect(result.current.city?.deliveryFeePaisa).toBe(2900));

    const pending = deferred<ReturnType<typeof feeCity>>();
    mocks.getCity.mockImplementationOnce(() => pending.promise);
    mocks.citySlug = 'motihari-fee-hook-b';
    rerender();
    // This must hold immediately, before useEffect can start the new fetch.
    expect(result.current.city).toBeNull();
    expect(result.current.loading).toBe(true);
    await act(async () => pending.reject(new Error('offline')));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.city).toBeNull();
  });

  it('ignores a late result from an old address after the user switches cities', async () => {
    const first = deferred<ReturnType<typeof feeCity>>();
    const second = deferred<ReturnType<typeof feeCity>>();
    mocks.getCity
      .mockImplementationOnce(() => first.promise)
      .mockImplementationOnce(() => second.promise);
    mocks.citySlug = 'patna-fee-hook-c';
    mocks.serviceable = true;
    const { result, rerender } = renderHook(() => useCityDelivery());
    await waitFor(() => expect(mocks.getCity).toHaveBeenCalledTimes(1));

    mocks.citySlug = 'gaya-fee-hook-c';
    rerender();
    await waitFor(() => expect(mocks.getCity).toHaveBeenCalledTimes(2));

    await act(async () => second.resolve(feeCity('gaya-fee-hook-c', 1900)));
    await waitFor(() => expect(result.current.city?.deliveryFeePaisa).toBe(1900));
    await act(async () => first.resolve(feeCity('patna-fee-hook-c', 2900)));
    expect(result.current.city?.slug).toBe('gaya-fee-hook-c');
    expect(result.current.city?.deliveryFeePaisa).toBe(1900);
  });

  it('does not cache an abandoned city response after a newer request resolves', async () => {
    const abandoned = deferred<ReturnType<typeof feeCity>>();
    const current = deferred<ReturnType<typeof feeCity>>();
    const slug = 'patna-fee-hook-cache-race';
    mocks.getCity
      .mockImplementationOnce(() => abandoned.promise)
      .mockImplementationOnce(() => current.promise);
    mocks.citySlug = slug;
    mocks.serviceable = true;
    const { result, rerender, unmount } = renderHook(() => useCityDelivery());
    await waitFor(() => expect(mocks.getCity).toHaveBeenCalledTimes(1));

    mocks.serviceable = false;
    rerender();
    expect(result.current.city).toBeNull();
    mocks.serviceable = true;
    rerender();
    await waitFor(() => expect(mocks.getCity).toHaveBeenCalledTimes(2));

    await act(async () => current.resolve(feeCity(slug, 1900)));
    await waitFor(() => expect(result.current.city?.deliveryFeePaisa).toBe(1900));
    await act(async () => abandoned.resolve(feeCity(slug, 2900)));
    expect(result.current.city?.deliveryFeePaisa).toBe(1900);

    unmount();
    const fresh = renderHook(() => useCityDelivery());
    expect(fresh.result.current.city?.deliveryFeePaisa).toBe(1900);
    expect(mocks.getCity).toHaveBeenCalledTimes(2);
    fresh.unmount();
  });

  it('hides a stale city fee when location serviceability becomes unknown or unavailable', async () => {
    mocks.citySlug = 'patna-fee-hook-e';
    mocks.serviceable = true;
    mocks.getCity.mockResolvedValueOnce(feeCity('patna-fee-hook-e', 2500));
    const { result, rerender } = renderHook(() => useCityDelivery());
    await waitFor(() => expect(result.current.city?.deliveryFeePaisa).toBe(2500));

    // LocationContext may preserve its old citySlug after a failed check;
    // that old slug must never cause a still-valid fee preview.
    mocks.serviceable = null;
    rerender();
    expect(result.current).toEqual({ city: null, loading: false });
    mocks.serviceable = false;
    rerender();
    expect(result.current.city).toBeNull();
    expect(mocks.getCity).toHaveBeenCalledTimes(1);
  });

  it('expires the cached preview and revalidates before publishing the changed fee', async () => {
    vi.useFakeTimers();
    const slug = 'patna-fee-hook-expiry';
    mocks.citySlug = slug;
    mocks.serviceable = true;
    const pending = deferred<ReturnType<typeof feeCity>>();
    mocks.getCity.mockResolvedValueOnce(feeCity(slug, 2900)).mockImplementationOnce(() => pending.promise);
    const { result, unmount } = renderHook(() => useCityDelivery());
    await act(async () => {});
    expect(result.current.city?.deliveryFeePaisa).toBe(2900);
    await act(async () => { await vi.advanceTimersByTimeAsync(5 * 60_000); });
    expect(result.current.city).toBeNull();
    expect(mocks.getCity).toHaveBeenCalledTimes(2);
    await act(async () => pending.resolve(feeCity(slug, 3500)));
    expect(result.current.city?.deliveryFeePaisa).toBe(3500);
    unmount();
  });

  it('does not fetch an expired preview in the background and refreshes on foreground', async () => {
    vi.useFakeTimers();
    const slug = 'patna-fee-hook-background';
    mocks.citySlug = slug;
    mocks.serviceable = true;
    mocks.getCity.mockResolvedValueOnce(feeCity(slug, 2900)).mockResolvedValueOnce(feeCity(slug, 3500));
    const { result, unmount } = renderHook(() => useCityDelivery());
    await act(async () => {});
    expect(result.current.city?.deliveryFeePaisa).toBe(2900);
    mocks.appState.currentState = 'background';
    await act(async () => { await vi.advanceTimersByTimeAsync(5 * 60_000); });
    expect(result.current.city).toBeNull();
    expect(mocks.getCity).toHaveBeenCalledTimes(1);
    mocks.appState.currentState = 'active';
    await act(async () => { mocks.onAppStateChange?.('active'); });
    expect(mocks.getCity).toHaveBeenCalledTimes(2);
    expect(result.current.city?.deliveryFeePaisa).toBe(3500);
    unmount();
  });

  it('rejects a successful response carrying a different city identity', async () => {
    mocks.citySlug = 'patna-fee-hook-mismatch';
    mocks.serviceable = true;
    mocks.getCity.mockResolvedValueOnce(feeCity('other-city', 0));
    const { result } = renderHook(() => useCityDelivery());
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.city).toBeNull();
  });

  it('retries an unavailable city on login without treating the failure as free', async () => {
    mocks.citySlug = 'siwan-fee-hook-d';
    mocks.serviceable = true;
    mocks.getCity.mockRejectedValueOnce(new Error('auth required'))
      .mockResolvedValueOnce(feeCity('siwan-fee-hook-d', 1500));
    const { result, rerender } = renderHook(() => useCityDelivery());
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.city).toBeNull();

    mocks.token = 'new-buyer-token';
    rerender();
    await waitFor(() => expect(result.current.city?.deliveryFeePaisa).toBe(1500));
    expect(mocks.getCity).toHaveBeenCalledTimes(2);
  });
});
