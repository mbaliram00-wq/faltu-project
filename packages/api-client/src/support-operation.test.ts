import { it, expect, vi } from 'vitest';
import { createApiClient } from './index.js';

function fixture() {
  const disk = new Map<string, string>();
  let token = 'actor-one';
  const storage = {
    getItemAsync: vi.fn(async (k: string) => disk.get(k) ?? null),
    setItemAsync: vi.fn(async (k: string, v: string) => { disk.set(k, v); }),
    deleteItemAsync: vi.fn(async (k: string) => { disk.delete(k); }),
  };
  const send = vi.fn(async () => new Response('{}', { status: 201 }));
  const requests: { key: string | null; body: string }[] = [];
  const client = () => createApiClient({
    baseUrl: 'https://api.example.test', getToken: () => token,
    supportRetryStore: async () => storage,
    fetchImpl: async (_url, init) => {
      requests.push({ key: new Headers(init?.headers).get('Idempotency-Key'), body: String(init?.body) });
      return send();
    },
  });
  return { disk, client, send, requests, storage, switchAccount: () => { token = 'actor-two'; } };
}

const input = { subject: 'Late order', message: 'Synthetic message' };
it.each(['create', 'reply', 'store-create', 'store-reply'])('reuses a lost %s response key across restart and rotates after success', async (op) => {
  const f = fixture();
  const run = () => {
    const api = f.client();
    if (op === 'create') return api.createSupportCase(input);
    if (op === 'reply') return api.replySupportCase('case', { body: input.message });
    if (op === 'store-create') return api.createStoreSupportCase('store', input);
    return api.replyStoreSupportCase('store', 'case', { body: input.message });
  };
  f.send.mockRejectedValueOnce(new Error('offline'));
  await expect(run()).rejects.toThrow('offline');
  expect(f.disk.size).toBe(1);
  expect(JSON.stringify([...f.disk])).not.toMatch(/actor-one|Synthetic|Late order/);
  await run();
  expect(f.disk.size).toBe(0);
  await run();
  expect(f.requests[0]?.key).toMatch(/^[A-Za-z0-9._:-]{8,128}$/);
  expect(f.requests[1]?.key).toBe(f.requests[0]?.key);
  expect(f.requests[2]?.key).not.toBe(f.requests[0]?.key);
});

it('keeps operations, tenants and changed payloads separate and shares a double tap key', async () => {
  const f = fixture();
  f.send.mockRejectedValue(new Error('offline'));
  const api = f.client();
  await Promise.allSettled([api.createSupportCase(input), api.createSupportCase(input)]);
  await api.createSupportCase({ ...input, message: 'Changed' }).catch(() => undefined);
  await api.createStoreSupportCase('store-a', input).catch(() => undefined);
  await api.createStoreSupportCase('store-b', input).catch(() => undefined);
  f.switchAccount();
  await api.createSupportCase(input).catch(() => undefined);
  expect(f.requests).toHaveLength(6);
  expect(f.requests[0]?.key).toBe(f.requests[1]?.key);
  expect(new Set(f.requests.map((r) => r.key)).size).toBe(5);
});

it('forwards explicit keys on the header only and never sends after a failed save or retirement', async () => {
  const f = fixture();
  const api = f.client();
  await api.createSupportCase({ ...input, idempotencyKey: 'client-key' });
  expect(f.requests[0]).toEqual({ key: 'client-key', body: JSON.stringify(input) });
  f.storage.setItemAsync.mockRejectedValueOnce(new Error('storage full'));
  await expect(api.createSupportCase(input)).rejects.toThrow('storage full');
  f.storage.setItemAsync.mockImplementationOnce(async () => { f.switchAccount(); });
  await expect(api.createSupportCase(input)).rejects.toMatchObject({ code: 'SESSION_RETIRED' });
  expect(f.requests).toHaveLength(1);
});

it('reuses a verified actor key after credential rotation, even when recreating the client', async () => {
  const f = fixture();
  const keys: (string | null)[] = [];
  const submit = (token: string) => createApiClient({
    baseUrl: 'https://api.example.test', getToken: () => token,
    getSupportActor: () => 'rider-a', supportRetryStore: async () => f.storage,
    fetchImpl: async (_url, init) => {
      keys.push(new Headers(init?.headers).get('Idempotency-Key'));
      if (keys.length === 1) throw new Error('lost response');
      return Response.json({});
    },
  }).createSupportCase(input);
  await expect(submit('before')).rejects.toThrow('lost response');
  await submit('after');
  expect(keys[0]).toBeTruthy();
  expect(keys[1]).toBe(keys[0]);
});
