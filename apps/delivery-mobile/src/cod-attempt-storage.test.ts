import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const secureStore = vi.hoisted(() => {
  const values = new Map<string, string>();
  return {
    values,
    getItemAsync: vi.fn(async (key: string) => values.get(key) ?? null),
    setItemAsync: vi.fn(async (key: string, value: string) => {
      values.set(key, value);
    }),
    deleteItemAsync: vi.fn(async (key: string) => {
      values.delete(key);
    }),
  };
});

vi.mock('expo-secure-store', () => ({
  getItemAsync: secureStore.getItemAsync,
  setItemAsync: secureStore.setItemAsync,
  deleteItemAsync: secureStore.deleteItemAsync,
}));

import { clearCodAttempt, loadCodAttempts, saveCodAttempt, type StoredCodAttempt } from './api.js';

const STORAGE_KEY = 'faltu_rider_cod_attempts';
const ORDER_A = '11111111-1111-4111-8111-111111111111';
const ORDER_B = '22222222-2222-4222-8222-222222222222';

const cashAttempt: StoredCodAttempt = {
  idempotencyKey: 'cod:attempt_0001',
  amountPaisa: 12_500,
  method: 'CASH',
  createdAt: 1_798_000_000_000,
};

beforeEach(() => {
  secureStore.values.clear();
  vi.clearAllMocks();
  // Force the native path; web preview uses localStorage by design.
  vi.stubGlobal('localStorage', undefined);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('COD attempt storage', () => {
  it('persists and reloads the exact immutable request tuple', async () => {
    await saveCodAttempt(ORDER_A, cashAttempt);

    expect(secureStore.values.get(STORAGE_KEY)).toBe(
      JSON.stringify({ [ORDER_A]: cashAttempt }),
    );
    await expect(loadCodAttempts()).resolves.toEqual({ [ORDER_A]: cashAttempt });
  });

  it('clears only the resolved order and retains other pending attempts', async () => {
    const upiAttempt: StoredCodAttempt = {
      idempotencyKey: 'cod:attempt_0002',
      amountPaisa: 5_000,
      method: 'UPI',
      createdAt: cashAttempt.createdAt + 1,
    };
    await saveCodAttempt(ORDER_A, cashAttempt);
    await saveCodAttempt(ORDER_B, upiAttempt);

    await clearCodAttempt(ORDER_A);

    await expect(loadCodAttempts()).resolves.toEqual({ [ORDER_B]: upiAttempt });
  });

  it('fails closed on malformed persisted JSON', async () => {
    secureStore.values.set(STORAGE_KEY, '{not-json');

    await expect(loadCodAttempts()).rejects.toMatchObject({
      code: 'COD_ATTEMPT_STORAGE_CORRUPT',
    });
  });

  it('fails closed when a saved attempt has an invalid tender or key', async () => {
    secureStore.values.set(
      STORAGE_KEY,
      JSON.stringify({
        [ORDER_A]: { ...cashAttempt, method: 'BANK', idempotencyKey: 'bad' },
      }),
    );

    await expect(loadCodAttempts()).rejects.toMatchObject({
      code: 'COD_ATTEMPT_STORAGE_CORRUPT',
    });
  });

  it('does not allow a collection to start when secure storage cannot persist the key', async () => {
    secureStore.setItemAsync.mockRejectedValueOnce(new Error('Keychain unavailable'));

    await expect(saveCodAttempt(ORDER_A, cashAttempt)).rejects.toMatchObject({
      code: 'COD_ATTEMPT_STORAGE_UNAVAILABLE',
    });
    expect(secureStore.values.has(STORAGE_KEY)).toBe(false);
  });
});
