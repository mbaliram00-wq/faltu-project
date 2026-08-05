import { createHmac } from 'node:crypto';
import { describe, it, expect } from 'vitest';
import {
  createWebhook,
  listWebhooks,
  updateWebhook,
  deleteWebhook,
  deliverWebhook,
  signPartnerWebhook,
  nextWebhookRetryDelayMs,
  shouldDisableWebhook,
  WEBHOOK_MAX_FAILURES,
} from './service.js';
import type { PartnerWebhookRow, WebhookServiceDeps } from './service.js';

interface Row extends PartnerWebhookRow {
  createdAt?: Date;
  updatedAt?: Date;
}

function makeDeps(overrides: Partial<WebhookServiceDeps> = {}): WebhookServiceDeps & {
  rows: Map<string, Row>;
  posts: { url: string; headers: Record<string, string> }[];
} {
  const rows = new Map<string, Row>();
  const posts: { url: string; headers: Record<string, string> }[] = [];
  const deps: WebhookServiceDeps & {
    rows: Map<string, Row>;
    posts: { url: string; headers: Record<string, string> }[];
  } = {
    rows,
    posts,
    prisma: {
      partnerWebhook: {
        create: async (args: { data: Record<string, unknown> }) => {
          const row = {
            id: `wh-${rows.size + 1}`,
            enabled: true,
            failureCount: 0,
            lastFailureAt: null,
            lastSuccessAt: null,
            disabledAt: null,
            createdAt: new Date('2026-01-01T00:00:00Z'),
            updatedAt: new Date('2026-01-01T00:00:00Z'),
            ...args.data,
          } as Row;
          rows.set(row.id, row);
          return row;
        },
        findMany: async (args: { where?: { storeId?: string } }) => {
          const out = [...rows.values()];
          const storeId = args.where?.storeId;
          if (storeId) return out.filter((r) => r.storeId === storeId);
          return out;
        },
        findUnique: async (args: { where: { id: string } }) => rows.get(args.where.id) ?? null,
        update: async (args: { where: { id: string }; data: Record<string, unknown> }) => {
          const row = rows.get(args.where.id);
          if (!row) throw new Error('not found');
          const updated = { ...row, ...args.data, updatedAt: new Date('2026-01-02T00:00:00Z') } as Row;
          rows.set(row.id, updated);
          return updated;
        },
        delete: async (args: { where: { id: string } }) => {
          if (!rows.delete(args.where.id)) throw new Error('not found');
        },
      },
    },
    post: async (url: string, init: { headers: Record<string, string> }) => {
      posts.push({ url, headers: init.headers });
      return { ok: true, status: 200 };
    },
    sleep: async () => {},
    now: () => new Date('2026-01-03T00:00:00Z'),
    ...overrides,
  };
  return deps;
}

const baseRow = (id: string, overrides: Partial<Row> = {}): Row => ({
  id,
  storeId: 's1',
  url: 'https://partner.example.com/hook',
  secret: 'super-secret-value-123',
  enabled: true,
  failureCount: 0,
  lastFailureAt: null,
  lastSuccessAt: null,
  disabledAt: null,
  createdAt: new Date('2026-01-01T00:00:00Z'),
  updatedAt: new Date('2026-01-01T00:00:00Z'),
  ...overrides,
});

describe('outbound signing + backoff helpers', () => {
  it('signPartnerWebhook emits sha256= hex of HMAC-SHA256 over the body', () => {
    const secret = 's3cret';
    const body = '{"orderId":"o1"}';
    const expected = createHmac('sha256', secret).update(body).digest('hex');
    expect(signPartnerWebhook(secret, body)).toBe(`sha256=${expected}`);
    expect(signPartnerWebhook(secret, body)).toMatch(/^sha256=[0-9a-f]{64}$/);
    expect(signPartnerWebhook(secret, body)).not.toBe(signPartnerWebhook('other', body));
  });

  it('nextWebhookRetryDelayMs doubles exponentially, capped', () => {
    expect(nextWebhookRetryDelayMs(0)).toBe(0);
    expect(nextWebhookRetryDelayMs(1)).toBe(2_000);
    expect(nextWebhookRetryDelayMs(2)).toBe(4_000);
    expect(nextWebhookRetryDelayMs(3)).toBe(8_000);
    expect(nextWebhookRetryDelayMs(4)).toBe(16_000);
    expect(nextWebhookRetryDelayMs(20)).toBe(60_000);
  });

  it('shouldDisableWebhook flips at WEBHOOK_MAX_FAILURES', () => {
    expect(shouldDisableWebhook(WEBHOOK_MAX_FAILURES - 1)).toBe(false);
    expect(shouldDisableWebhook(WEBHOOK_MAX_FAILURES)).toBe(true);
  });
});

describe('webhook CRUD', () => {
  it('createWebhook stores input url, auto-generates a secret', async () => {
    const deps = makeDeps();
    const wh = await createWebhook(deps, { storeId: 's1', url: 'https://p.example.com/h' });
    expect(wh.secret).toMatch(/^[0-9a-f]{64}$/);
    expect(wh.url).toBe('https://p.example.com/h');
    expect(wh.enabled).toBe(true);
  });

  it('createWebhook honors an explicit secret', async () => {
    const deps = makeDeps();
    const wh = await createWebhook(deps, { storeId: 's1', url: 'https://p.example.com/h', secret: 'my-custom-secret-1' });
    expect(wh.secret).toBe('my-custom-secret-1');
  });

  it('listWebhooks never exposes the secret and filters by store', async () => {
    const deps = makeDeps();
    await createWebhook(deps, { storeId: 's1', url: 'https://a.example.com/h' });
    await createWebhook(deps, { storeId: 's2', url: 'https://b.example.com/h' });
    const all = await listWebhooks(deps);
    expect(all).toHaveLength(2);
    for (const w of all) expect(w).not.toHaveProperty('secret');
    const s1 = await listWebhooks(deps, 's1');
    expect(s1).toHaveLength(1);
    expect(s1[0]?.storeId).toBe('s1');
  });

  it('updateWebhook re-enable resets failure streak and disabledAt', async () => {
    const deps = makeDeps();
    await createWebhook(deps, { storeId: 's1', url: 'https://a.example.com/h' });
    const row = deps.rows.get('wh-1')!;
    row.enabled = false;
    row.failureCount = 5;
    row.disabledAt = new Date('2026-01-02T00:00:00Z');
    const updated = await updateWebhook(deps, 'wh-1', { enabled: true });
    expect(updated.enabled).toBe(true);
    expect(updated.failureCount).toBe(0);
    expect(updated.disabledAt).toBeNull();
  });

  it('updateWebhook 404s unknown id', async () => {
    const deps = makeDeps();
    await expect(updateWebhook(deps, 'nope', { enabled: false })).rejects.toThrow();
  });

  it('deleteWebhook removes the row', async () => {
    const deps = makeDeps();
    await createWebhook(deps, { storeId: 's1', url: 'https://a.example.com/h' });
    await deleteWebhook(deps, 'wh-1');
    expect(deps.rows.size).toBe(0);
  });
});

describe('deliverWebhook', () => {
  it('posts signed JSON and resets the failure streak on success', async () => {
    const deps = makeDeps();
    const row = baseRow('w1', { failureCount: 3 });
    deps.rows.set('w1', row);
    const ok = await deliverWebhook(deps, row, { event: 'order.status.changed', orderId: 'o1' });
    expect(ok).toBe(true);
    expect(deps.posts).toHaveLength(1);
    expect(deps.posts[0]?.url).toBe(row.url);
    expect(deps.posts[0]?.headers['X-WerOne-Event']).toBe('order.status.changed');
    expect(deps.posts[0]?.headers['X-WerOne-Signature']).toMatch(/^sha256=[0-9a-f]{64}$/);
    expect(deps.rows.get('w1')).toMatchObject({ failureCount: 0, lastFailureAt: null });
    expect(deps.rows.get('w1')?.lastSuccessAt).toEqual(new Date('2026-01-03T00:00:00Z'));
  });

  it('retries with exponential backoff, increments failures, disables at threshold', async () => {
    const delays: number[] = [];
    let fails = 0;
    const deps = makeDeps({
      post: async () => {
        fails += 1;
        return { ok: false, status: 503 };
      },
      sleep: async (ms: number) => {
        delays.push(ms);
      },
    });
    const row = baseRow('w1');
    deps.rows.set('w1', row);
    const ok = await deliverWebhook(deps, row, { event: 'e' });
    expect(ok).toBe(false);
    expect(fails).toBe(5);
    expect(delays).toEqual([2_000, 4_000, 8_000, 16_000]);
    expect(deps.rows.get('w1')).toMatchObject({ failureCount: 5, enabled: false });
    expect(deps.rows.get('w1')?.disabledAt).toEqual(new Date('2026-01-03T00:00:00Z'));
  });

  it('recovers on a later retry and resets the streak', async () => {
    let fails = 0;
    const deps = makeDeps({
      post: async () => {
        fails += 1;
        return { ok: fails >= 3, status: fails >= 3 ? 200 : 500 };
      },
      sleep: async () => {},
    });
    const row = baseRow('w1');
    deps.rows.set('w1', row);
    const ok = await deliverWebhook(deps, row, { event: 'e' });
    expect(ok).toBe(true);
    expect(fails).toBe(3);
    expect(deps.rows.get('w1')).toMatchObject({ failureCount: 0, enabled: true });
  });

  it('never throws on transport errors', async () => {
    const deps = makeDeps({
      post: async () => {
        throw new Error('ECONNREFUSED');
      },
    });
    const row = baseRow('w1');
    deps.rows.set('w1', row);
    await expect(deliverWebhook(deps, row, { event: 'e' })).resolves.toBe(false);
  });
});
