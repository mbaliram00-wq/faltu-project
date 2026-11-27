import React from 'react';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LocaleProvider, LOCALE_KEY, useLocale } from './LocaleProvider';

const mocks = vi.hoisted(() => ({
  getItem: vi.fn(),
  setItem: vi.fn(),
  logEvent: vi.fn(),
}));

vi.mock('@react-native-async-storage/async-storage', () => ({
  default: { getItem: mocks.getItem, setItem: mocks.setItem },
}));
vi.mock('../observability/logger', () => ({ logEvent: mocks.logEvent }));

beforeEach(() => {
  vi.resetAllMocks();
  mocks.getItem.mockResolvedValue(null);
  mocks.setItem.mockResolvedValue(undefined);
});
afterEach(cleanup);

describe('LocaleProvider', () => {
  it('restores a supported persisted locale', async () => {
    mocks.getItem.mockResolvedValueOnce('hi');
    const { result } = renderHook(useLocale, { wrapper: LocaleProvider });
    await waitFor(() => expect(result.current.locale).toBe('hi'));
  });

  it('does not let delayed hydration replace an explicit language choice', async () => {
    let resolve!: (value: string | null) => void;
    mocks.getItem.mockReturnValueOnce(new Promise<string | null>((done) => { resolve = done; }));
    const { result } = renderHook(useLocale, { wrapper: LocaleProvider });
    act(() => result.current.setLocale('bho'));
    await act(async () => resolve('hi'));
    expect(result.current.locale).toBe('bho');
    expect(mocks.setItem).toHaveBeenCalledWith(LOCALE_KEY, 'bho');
  });

  it('keeps the default locale when reading storage fails', async () => {
    mocks.getItem.mockRejectedValueOnce(new Error('read failed'));
    const { result } = renderHook(useLocale, { wrapper: LocaleProvider });
    await waitFor(() => expect(mocks.logEvent).toHaveBeenCalledWith('locale_restore_failed'));
    expect(result.current.locale).toBe('en');
  });

  it('keeps the selected locale for the session when persistence fails', async () => {
    mocks.setItem.mockRejectedValueOnce(new Error('write failed'));
    const { result } = renderHook(useLocale, { wrapper: LocaleProvider });
    act(() => result.current.setLocale('hi'));
    await waitFor(() => expect(mocks.logEvent).toHaveBeenCalledWith('locale_persist_failed'));
    expect(result.current.locale).toBe('hi');
  });
});
