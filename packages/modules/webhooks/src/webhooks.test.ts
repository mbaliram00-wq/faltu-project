import { createHmac } from 'node:crypto';
import { describe, it, expect } from 'vitest';
import {
  createWebhook,
  listWebhooks,
  updateWebhook,
  deleteWebhook,
  enqueueWebhookDelivery,
  processWebhookDeliveries,
  signPartnerWebhook,
  nextWebhookRetryDelayMs,
  shouldDisableWebhook,
  WEBHOOK_MAX_FAILURES,
  WEBHOOK_WORKER_BATCH,
} from './service.js';
import type { PartnerWebhookRow, WebhookDeliveryRow, WebhookServiceDeps } from './service.js';

interface Row extends PartnerWebhookRow {
  createdAt?: Date;
  updatedAt?: Date;
}

interface Delivery extends WebhookDeliveryRow {
  updatedAt?: Date;
}

function makeDeps(overrides: Partial<WebhookServiceDeps> = {}): WebhookServiceDeps & {
  rows: Map<string, Row>;
  deliveries: Map<string, Delivery>;
  posts: { url: string; headers: Record<string, string>; body: string }[];
} {
  const rows = new Map<string, Row>();
  const deliveries = new Map<string, Delivery>();
  const posts: { url: string; headers: Record<string, string>; body: string }[] = [];
  const deps: WebhookServiceDeps & {
    rows: Map<string, Row>;
    deliveries: Map<string, Delivery>;
    posts: { url: string; headers: Record<string, string>; body: string }[];
  } = {
    rows,
    deliveries,
    posts,
    prisma: {
      $transaction: async <T>(fn: (tx: { $queryRaw: (strings: TemplateStringsArray, ...values: unknown[]) => Promise<Delivery[]> }) => Promise<T>): Promise<T> =>
        fn({
          $queryRaw: async (_strings: TemplateStringsArray, ...values: unknown[]) => {
            const [dueAt, _dueAt2, _batch, leaseUntil, leaseToken] = values as [Date, Date, number, Date, string];
            return [...deliveries.values()]
              .filter((d) => d.deliveredAt === null && d.nextAttemptAt <= dueAt && (!d.lockedUntil || d.lockedUntil <= dueAt))
              .sort((a, b) => a.createdAt!.getTime() - b.createdAt!.getTime())
              .slice(0, WEBHOOK_WORKER_BATCH)
              .map((d) => {
                const claimed = { ...d, lockedUntil: leaseUntil, leaseToken };
                deliveries.set(d.id, claimed);
                return claimed;
              });
          },
        }),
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
          const data = { ...args.data };
          const increment = data['failureCount'] as { increment?: number } | undefined;
          if (increment && typeof increment.increment === 'number') {
            data['failureCount'] = row.failureCount + increment.increment;
          }
          const updated = { ...row, ...data, updatedAt: new Date('2026-01-02T00:00:00Z') } as Row;
          rows.set(row.id, updated);
          return updated;
        },
        delete: async (args: { where: { id: string } }) => {
          if (!rows.delete(args.where.id)) throw new Error('not found');
        },
      },
      webhookDelivery: {
        create: async (args: { data: Record<string, unknown> }) => {
          const row = {
            id: `del-${deliveries.size + 1}`,
            attempts: 0,
            deliveredAt: null,
            nextAttemptAt: new Date('2026-01-01T00:00:00Z'),
            createdAt: new Date('2026-01-01T00:00:00Z'),
            updatedAt: new Date('2026-01-01T00:00:00Z'),
            ...args.data,
          } as Delivery;
          deliveries.set(row.id, row);
          return row;
        },
        findMany: async (args: {
          where?: { deliveredAt?: null; nextAttemptAt?: { lte: Date } };
          take?: number;
        }) => {
          const now = args.where?.nextAttemptAt?.lte ?? new Date('2026-01-03T00:00:00Z');
          const out = [...deliveries.values()]
            .filter((d) => d.deliveredAt === null && d.nextAttemptAt <= now)
            .sort((a, b) => a.createdAt!.getTime() - b.createdAt!.getTime())
            .slice(0, args.take ?? 50);
          return out;
        },
        update: async (args: { where: { id: string }; data: Record<string, unknown> }) => {
          const row = deliveries.get(args.where.id);
          if (!row) throw new Error('not found');
          const updated = { ...row, ...args.data, updatedAt: new Date('2026-01-02T00:00:00Z') } as Delivery;
          deliveries.set(row.id, updated);
          return updated;
        },
        updateMany: async (args: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
          const row = deliveries.get(String(args.where['id']));
          const leaseFilter = args.where['lockedUntil'] as { gt?: Date } | undefined;
          if (
            !row ||
            row.leaseToken !== args.where['leaseToken'] ||
            row.deliveredAt !== null ||
            (leaseFilter?.gt !== undefined && (!row.lockedUntil || row.lockedUntil <= leaseFilter.gt))
          ) return { count: 0 };
          deliveries.set(row.id, { ...row, ...args.data } as Delivery);
          return { count: 1 };
        },
      },
    },
    post: async (url: string, init: { headers: Record<string, string>; body: string }) => {
      posts.push({ url, headers: init.headers, body: init.body });
      return { ok: true, status: 200 };
    },
    // audit H3: stub DNS so delivery re-check passes (host resolves public)
    lookupHost: async () => [{ address: '93.184.216.34', family: 4 }],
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

const baseDelivery = (id: string, webhookId: string, overrides: Partial<Delivery> = {}): Delivery => ({
  id,
  webhookId,
  event: 'order.status.changed',
  payload: { event: 'order.status.changed', orderId: 'o1' },
  attempts: 0,
  deliveredAt: null,
  nextAttemptAt: new Date('2026-01-01T00:00:00Z'),
  createdAt: new Date('2026-01-01T00:00:00Z'),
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

describe('webhook outbox', () => {
  it('enqueueWebhookDelivery persists a pending outbox row', async () => {
    const deps = makeDeps();
    deps.rows.set('w1', baseRow('w1'));
    const del = await enqueueWebhookDelivery(deps, { id: 'w1' }, { event: 'order.status.changed', orderId: 'o1' });
    expect(del.webhookId).toBe('w1');
    expect(del.deliveredAt).toBeNull();
    expect(deliveryStoreFor(deps).size).toBe(1);
  });

  it('does not POST when the row lease is no longer fresh at send time', async () => {
    const deps = makeDeps();
    deps.rows.set('w1', baseRow('w1'));
    deps.deliveries.set('d1', baseDelivery('d1', 'w1'));
    const model = deps.prisma as unknown as {
      webhookDelivery: {
        updateMany: (args: { where: Record<string, unknown>; data: Record<string, unknown> }) => Promise<{ count: number }>;
      };
    };
    const original = model.webhookDelivery.updateMany;
    model.webhookDelivery.updateMany = async (args) => {
      // The pre-POST renewal carries lockedUntil; simulate a lease reclaimed
      // by another worker between the DNS check and the send decision.
      if (args.data['lockedUntil'] instanceof Date) return { count: 0 };
      return original(args);
    };
    const handled = await processWebhookDeliveries(deps);
    expect(handled).toBe(0);
    expect(deps.posts).toHaveLength(0);
    expect(deps.deliveries.get('d1')?.deliveredAt).toBeNull();
  });

  it('limits one worker tick to the bounded claim batch', async () => {
    const deps = makeDeps();
    deps.rows.set('w1', baseRow('w1'));
    for (let i = 1; i <= WEBHOOK_WORKER_BATCH + 1; i += 1) {
      deps.deliveries.set(`d${i}`, baseDelivery(`d${i}`, 'w1'));
    }
    const handled = await processWebhookDeliveries(deps);
    expect(handled).toBe(WEBHOOK_WORKER_BATCH);
    expect(deps.posts).toHaveLength(WEBHOOK_WORKER_BATCH);
    const unclaimed = deps.deliveries.get(`d${WEBHOOK_WORKER_BATCH + 1}`);
    expect(unclaimed?.leaseToken).toBeUndefined();
  });

  it('uses atomic failure increments across concurrent deliveries for one webhook', async () => {
    const deps = makeDeps({ post: async () => ({ ok: false, status: 503 }) });
    deps.rows.set('w1', baseRow('w1'));
    for (let i = 1; i <= WEBHOOK_WORKER_BATCH; i += 1) {
      deps.deliveries.set(`d${i}`, baseDelivery(`d${i}`, 'w1'));
    }
    const handled = await processWebhookDeliveries(deps);
    expect(handled).toBe(WEBHOOK_WORKER_BATCH);
    expect(deps.rows.get('w1')).toMatchObject({
      failureCount: WEBHOOK_WORKER_BATCH,
      enabled: false,
    });
  });

  it('does not claim an already leased row from a concurrent worker tick', async () => {
    let release!: () => void;
    let started!: () => void;
    const waiting = new Promise<void>((resolve) => { release = resolve; });
    const firstPostStarted = new Promise<void>((resolve) => { started = resolve; });
    const deps = makeDeps({
      post: async () => {
        started();
        await waiting;
        return { ok: true, status: 200 };
      },
    });
    deps.rows.set('w1', baseRow('w1'));
    deps.deliveries.set('d1', baseDelivery('d1', 'w1'));
    const first = processWebhookDeliveries(deps);
    await firstPostStarted;
    const second = await processWebhookDeliveries(deps);
    expect(second).toBe(0);
    release();
    expect(await first).toBe(1);
    expect(deps.posts).toHaveLength(0);
    expect(deps.deliveries.get('d1')?.deliveredAt).not.toBeNull();
  });

  it('processWebhookDeliveries posts signed JSON and delivers the row on success', async () => {
    const deps = makeDeps();
    deps.rows.set('w1', baseRow('w1', { failureCount: 3 }));
    deps.deliveries.set('d1', baseDelivery('d1', 'w1'));
    const handled = await processWebhookDeliveries(deps);
    expect(handled).toBe(1);
    expect(deps.posts).toHaveLength(1);
    expect(deps.posts[0]?.url).toBe('https://partner.example.com/hook');
    expect(deps.posts[0]?.headers['X-Faltu-Event']).toBe('order.status.changed');
    expect(deps.posts[0]?.headers['X-Faltu-Delivery-Id']).toBe('d1');
    expect(deps.posts[0]?.headers['X-Faltu-Signature']).toMatch(/^sha256=[0-9a-f]{64}$/);
    expect(JSON.parse(deps.posts[0]!.body)).toMatchObject({ event: 'order.status.changed', orderId: 'o1' });
    expect(deps.deliveries.get('d1')?.deliveredAt).toEqual(new Date('2026-01-03T00:00:00Z'));
    expect(deps.rows.get('w1')).toMatchObject({ failureCount: 0, lastFailureAt: null });
    expect(deps.rows.get('w1')?.lastSuccessAt).toEqual(new Date('2026-01-03T00:00:00Z'));
  });

  it('refuses delivery when the host resolves into private space (audit H3, DNS rebinding)', async () => {
    const deps = makeDeps({
      lookupHost: async () => [{ address: '10.0.0.5', family: 4 }],
    });
    deps.rows.set('w1', baseRow('w1'));
    deps.deliveries.set('d1', baseDelivery('d1', 'w1'));
    await processWebhookDeliveries(deps);
    expect(deps.posts).toHaveLength(0);
    expect(deps.deliveries.get('d1')?.deliveredAt).toBeNull();
    expect(deps.deliveries.get('d1')?.attempts).toBe(1);
  });

  it('failed attempt schedules a backoff retry, incrementing attempts', async () => {
    const deps = makeDeps({
      post: async () => ({ ok: false, status: 503 }),
    });
    deps.rows.set('w1', baseRow('w1'));
    deps.deliveries.set('d1', baseDelivery('d1', 'w1'));
    await processWebhookDeliveries(deps);
    const del = deps.deliveries.get('d1')!;
    expect(del.deliveredAt).toBeNull();
    expect(del.attempts).toBe(1);
    expect(del.nextAttemptAt).toEqual(new Date('2026-01-03T00:00:02Z'));
    expect(deps.rows.get('w1')).toMatchObject({ failureCount: 1, enabled: true });
  });

  it('disables the webhook and dead-letters the row at the failure threshold', async () => {
    const deps = makeDeps({
      post: async () => ({ ok: false, status: 503 }),
    });
    deps.rows.set('w1', baseRow('w1', { failureCount: WEBHOOK_MAX_FAILURES - 1 }));
    deps.deliveries.set('d1', baseDelivery('d1', 'w1'));
    await processWebhookDeliveries(deps);
    expect(deps.deliveries.get('d1')?.deliveredAt).toEqual(new Date('2026-01-03T00:00:00Z'));
    expect(deps.rows.get('w1')).toMatchObject({ failureCount: WEBHOOK_MAX_FAILURES, enabled: false });
    expect(deps.rows.get('w1')?.disabledAt).toEqual(new Date('2026-01-03T00:00:00Z'));
  });

  it('retries are not lost across worker ticks — row stays pending until delivered', async () => {
    let clock = new Date('2026-01-03T00:00:00Z');
    let fails = 0;
    const deps = makeDeps({
      now: () => new Date(clock.getTime()),
      post: async () => {
        fails += 1;
        return { ok: fails >= 3, status: fails >= 3 ? 200 : 500 };
      },
    });
    deps.rows.set('w1', baseRow('w1'));
    deps.deliveries.set('d1', baseDelivery('d1', 'w1'));
    await processWebhookDeliveries(deps); // fail 1 → backoff 2s
    expect(deps.deliveries.get('d1')?.deliveredAt).toBeNull();
    clock.setSeconds(clock.getSeconds() + 60);
    await processWebhookDeliveries(deps); // fail 2 → backoff 4s
    expect(deps.deliveries.get('d1')?.deliveredAt).toBeNull();
    clock.setSeconds(clock.getSeconds() + 60);
    await processWebhookDeliveries(deps); // fail 3 → success
    expect(deps.deliveries.get('d1')?.deliveredAt).toEqual(new Date(clock.toISOString()));
    expect(fails).toBe(3);
    expect(deps.rows.get('w1')).toMatchObject({ failureCount: 0, enabled: true });
  });

  it('dead-letters rows whose webhook was disabled or deleted', async () => {
    const deps = makeDeps();
    deps.rows.set('w1', baseRow('w1', { enabled: false }));
    deps.deliveries.set('d1', baseDelivery('d1', 'w1'));
    deps.deliveries.set('d2', baseDelivery('d2', 'gone'));
    const handled = await processWebhookDeliveries(deps);
    expect(handled).toBe(2);
    expect(deps.posts).toHaveLength(0);
    expect(deps.deliveries.get('d1')?.deliveredAt).toEqual(new Date('2026-01-03T00:00:00Z'));
    expect(deps.deliveries.get('d2')?.deliveredAt).toEqual(new Date('2026-01-03T00:00:00Z'));
  });

  it('never throws on transport errors', async () => {
    const deps = makeDeps({
      post: async () => {
        throw new Error('ECONNREFUSED');
      },
    });
    deps.rows.set('w1', baseRow('w1'));
    deps.deliveries.set('d1', baseDelivery('d1', 'w1'));
    await expect(processWebhookDeliveries(deps)).resolves.toBe(1);
    expect(deps.deliveries.get('d1')?.deliveredAt).toBeNull();
  });
});

function deliveryStoreFor(deps: WebhookServiceDeps & { deliveries: Map<string, Delivery> }) {
  return deps.deliveries;
}
