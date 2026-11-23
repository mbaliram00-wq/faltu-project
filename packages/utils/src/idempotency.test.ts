import { describe, expect, it, vi } from 'vitest';
import { createIdempotencyKeyStore, runIdempotentMutation } from './idempotency.js';

describe('idempotent mutation attempts', () => {
  it('retains the same key after an ambiguous failure and clears it only after success', async () => {
    const generate = vi.fn()
      .mockReturnValueOnce('op-first-key')
      .mockReturnValueOnce('op-second-key');
    const store = createIdempotencyKeyStore(generate);
    const operation = vi.fn()
      .mockRejectedValueOnce(new Error('network timeout'))
      .mockResolvedValueOnce({ ok: true })
      .mockResolvedValueOnce({ ok: true });

    await expect(runIdempotentMutation(store, 'restock:store-a:product-1:10', operation))
      .rejects.toThrow('network timeout');
    expect(operation).toHaveBeenNthCalledWith(1, 'op-first-key');

    await expect(runIdempotentMutation(store, 'restock:store-a:product-1:10', operation))
      .resolves.toEqual({ ok: true });
    expect(operation).toHaveBeenNthCalledWith(2, 'op-first-key');

    await expect(runIdempotentMutation(store, 'restock:store-a:product-1:10', operation))
      .resolves.toEqual({ ok: true });
    expect(operation).toHaveBeenNthCalledWith(3, 'op-second-key');
    expect(generate).toHaveBeenCalledTimes(2);
  });

  it('ignores a concurrent duplicate while the first write is unresolved', async () => {
    const store = createIdempotencyKeyStore(() => 'op-concurrent-key');
    let resolveFirst!: (value: string) => void;
    const first = runIdempotentMutation(store, 'count:store-a:lines-1', () =>
      new Promise<string>((resolve) => { resolveFirst = resolve; }),
    );

    await expect(runIdempotentMutation(store, 'count:store-a:lines-1', vi.fn()))
      .resolves.toBeUndefined();
    resolveFirst('saved');
    await expect(first).resolves.toBe('saved');
  });

  it('keeps separate keys for different stores or payloads', () => {
    const store = createIdempotencyKeyStore(vi.fn()
      .mockReturnValueOnce('op-store-a')
      .mockReturnValueOnce('op-store-b'));
    expect(store.keyFor('restock:store-a:p1:10')).toBe('op-store-a');
    expect(store.keyFor('restock:store-b:p1:10')).toBe('op-store-b');
  });
});
