/**
 * Outbound partner webhook concurrency proofs against disposable PostgreSQL.
 *
 * These tests use the real Prisma client and PostgreSQL row claims.
 * TEST_DATABASE_URL must identify the isolated integration database.
 */
import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '@faltu/db';
import { processWebhookDeliveries } from './src/service.js';

const testDatabaseUrl = process.env['TEST_DATABASE_URL'];
const cleanupTasks: Array<() => Promise<void>> = [];

beforeAll(() => {
  if (!testDatabaseUrl || !/test/.test(new URL(testDatabaseUrl).pathname)) {
    throw new Error('webhook delivery integration tests require an isolated TEST_DATABASE_URL');
  }
  const devUrl = process.env['DEV_DATABASE_URL'] ?? process.env['DATABASE_URL'];
  if (devUrl && new URL(devUrl).pathname === new URL(testDatabaseUrl).pathname) {
    throw new Error('webhook delivery integration tests refuse the development database');
  }
});

afterEach(async () => {
  const tasks = cleanupTasks.splice(0);
  for (const cleanup of tasks) await cleanup();
});

afterAll(async () => {
  await prisma.$disconnect();
});

async function seedWebhook(deliveryCount: number, failureCount = 0) {
  const suffix = randomUUID();
  const storeId = randomUUID();
  const webhookId = randomUUID();
  await prisma.store.create({
    data: { id: storeId, name: `webhook-integration-${suffix}` },
  });
  const webhook = await prisma.partnerWebhook.create({
    data: {
      id: webhookId,
      storeId,
      url: 'https://partner.example.com/events',
      secret: 'integration-webhook-secret-value',
      failureCount,
    },
  });
  const deliveries = await Promise.all(
    Array.from({ length: deliveryCount }, (_, index) =>
      prisma.webhookDelivery.create({
        data: {
          webhookId,
          event: 'order.status.changed',
          payload: { event: 'order.status.changed', orderId: `order-${suffix}-${index}` },
          nextAttemptAt: new Date(Date.now() - 1_000),
        },
      }),
    ),
  );

  cleanupTasks.push(async () => {
    await prisma.webhookDelivery.deleteMany({ where: { webhookId } });
    await prisma.partnerWebhook.deleteMany({ where: { id: webhookId } });
    await prisma.store.deleteMany({ where: { id: storeId } });
  });
  return { webhook, deliveries };
}

async function waitForDelivery(id: string): Promise<void> {
  const deadline = Date.now() + 10_000;
  while (Date.now() < deadline) {
    const row = await prisma.webhookDelivery.findUnique({ where: { id } });
    if (row?.deliveredAt) return;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error(`timed out waiting for delivery ${id}`);
}

describe('partner webhook delivery (real PostgreSQL)', () => {
  it('keeps one active POST when the receiver runs longer than the original 45-second lease', async () => {
    const fixture = await seedWebhook(1);
    let markStarted!: () => void;
    let release!: () => void;
    const started = new Promise<void>((resolve) => { markStarted = resolve; });
    const gate = new Promise<void>((resolve) => { release = resolve; });
    let activePosts = 0;
    let maximumActivePosts = 0;
    let postCalls = 0;

    const workerOne = processWebhookDeliveries({
      prisma,
      lookupHost: async () => [{ address: '93.184.216.34', family: 4 }],
      post: async () => {
        postCalls += 1;
        activePosts += 1;
        maximumActivePosts = Math.max(maximumActivePosts, activePosts);
        markStarted();
        try {
          await gate;
          return { ok: true, status: 200 };
        } finally {
          activePosts -= 1;
        }
      },
      postTimeoutMs: 65_000,
      leaseHeartbeatMs: 5_000,
    });

    try {
      await started;
      await new Promise((resolve) => setTimeout(resolve, 46_000));
      const workerTwo = await processWebhookDeliveries({
        prisma,
        post: async () => {
          postCalls += 1;
          activePosts += 1;
          maximumActivePosts = Math.max(maximumActivePosts, activePosts);
          activePosts -= 1;
          return { ok: true, status: 200 };
        },
        leaseHeartbeatMs: 5_000,
      });

      expect(workerTwo).toBe(0);
      expect(postCalls).toBe(1);
      expect(activePosts).toBe(1);
      release();
      expect(await workerOne).toBe(1);
      expect(maximumActivePosts).toBe(1);
      const stored = await prisma.webhookDelivery.findUnique({
        where: { id: fixture.deliveries[0]!.id },
      });
      expect(stored).toMatchObject({ deliveredAt: expect.any(Date), leaseToken: null, lockedUntil: null });
    } finally {
      release();
      await workerOne.catch(() => undefined);
    }
  }, 120_000);
  // 75s was the wall for the ~46s real-lease wait when the suite's parallel
  // files stampede the 1-CPU database (observed timeouts at 750xxms twice);
  // 120s keeps the same assertions with headroom for connection acquisition.

  it('serializes concurrent failures for one webhook and disables at the exact threshold', async () => {
    const fixture = await seedWebhook(5);
    let activePosts = 0;
    let maximumActivePosts = 0;

    const processed = await processWebhookDeliveries({
      prisma,
      lookupHost: async () => [{ address: '93.184.216.34', family: 4 }],
      post: async () => {
        activePosts += 1;
        maximumActivePosts = Math.max(maximumActivePosts, activePosts);
        // Hold the socket open for one beat — a single-microtask window can
        // unrealistically miss overlapping posts staggered by renew I/O.
        await new Promise((r) => setTimeout(r, 20));
        activePosts -= 1;
        return { ok: false, status: 503 };
      },
    });

    const [webhook, rows] = await Promise.all([
      prisma.partnerWebhook.findUnique({ where: { id: fixture.webhook.id } }),
      prisma.webhookDelivery.findMany({ where: { webhookId: fixture.webhook.id } }),
    ]);
    expect(processed).toBe(5);
    expect(maximumActivePosts).toBeGreaterThan(1);
    expect(webhook).toMatchObject({
      failureCount: 5,
      enabled: false,
      disabledAt: expect.any(Date),
    });
    expect(rows).toHaveLength(5);
    // Pre-threshold failures stay retryable (deliveredAt null, backoff set);
    // the threshold-crosser marks its own row terminal.
    expect(rows.some((row) => row.deliveredAt instanceof Date)).toBe(true);
    expect(rows.every((row) => row.attempts === 1)).toBe(true);
    expect(rows.every((row) => row.leaseToken === null && row.lockedUntil === null)).toBe(true);
  });

  it('serializes a success reset before a later failure for the same endpoint', async () => {
    const fixture = await seedWebhook(2, 3);
    const failureId = fixture.deliveries[0]!.id;
    const successId = fixture.deliveries[1]!.id;
    let releaseFailure!: () => void;
    let markFailureStarted!: () => void;
    const failureGate = new Promise<void>((resolve) => { releaseFailure = resolve; });
    const failureStarted = new Promise<void>((resolve) => { markFailureStarted = resolve; });

    const run = processWebhookDeliveries({
      prisma,
      lookupHost: async () => [{ address: '93.184.216.34', family: 4 }],
      post: async (_url, init) => {
        const deliveryId = init.headers['X-Faltu-Delivery-Id'];
        if (deliveryId === failureId) {
          markFailureStarted();
          await failureGate;
          return { ok: false, status: 503 };
        }
        return { ok: true, status: 200 };
      },
    });

    try {
      await failureStarted;
      await waitForDelivery(successId);
      releaseFailure();
      expect(await run).toBe(2);
      const webhook = await prisma.partnerWebhook.findUnique({ where: { id: fixture.webhook.id } });
      expect(webhook).toMatchObject({ failureCount: 1, enabled: true });
    } finally {
      releaseFailure();
      await run.catch(() => undefined);
    }
  });

  it('does not POST after its delivery lease was superseded during DNS validation', async () => {
    const fixture = await seedWebhook(1);
    let postCalls = 0;
    const deliveryId = fixture.deliveries[0]!.id;

    const processed = await processWebhookDeliveries({
      prisma,
      lookupHost: async () => {
        await prisma.webhookDelivery.update({
          where: { id: deliveryId },
          data: { leaseToken: 'newer-worker-lease-token' },
        });
        return [{ address: '93.184.216.34', family: 4 }];
      },
      post: async () => {
        postCalls += 1;
        return { ok: true, status: 200 };
      },
    });

    expect(processed).toBe(0);
    expect(postCalls).toBe(0);
    expect(await prisma.webhookDelivery.findUnique({ where: { id: deliveryId } })).toMatchObject({
      deliveredAt: null,
      leaseToken: 'newer-worker-lease-token',
    });
  });
});
