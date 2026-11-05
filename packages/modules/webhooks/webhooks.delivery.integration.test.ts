/**
 * Real PostgreSQL concurrency proofs for the outbound webhook outbox.
 * Runs only under vitest.integration.ts with the disposable TEST_DATABASE_URL.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { processWebhookDeliveries } from './src/service.js';

type PrismaClient = typeof import('@faltu/db').prisma;
let prisma: PrismaClient | undefined;

function dbClient(): PrismaClient {
  if (!prisma) throw new Error('integration database has not been initialized');
  return prisma;
}

const testDatabaseUrl = process.env['TEST_DATABASE_URL'];
const cleanupTasks: Array<() => Promise<void>> = [];

beforeAll(async () => {
  if (!testDatabaseUrl || !/test/i.test(new URL(testDatabaseUrl).pathname)) {
    throw new Error('webhooks.delivery.integration requires a disposable TEST_DATABASE_URL');
  }
  const devDatabaseUrl = process.env['DEV_DATABASE_URL'];
  if (devDatabaseUrl && new URL(devDatabaseUrl).pathname === new URL(testDatabaseUrl).pathname) {
    throw new Error('webhooks.delivery.integration refuses the developer database');
  }
  process.env['DATABASE_URL'] = testDatabaseUrl;
  const db = await import('@faltu/db');
  prisma = db.prisma;
});

afterEach(async () => {
  const tasks = cleanupTasks.splice(0);
  for (const cleanup of tasks) await cleanup();
});

afterAll(async () => {
  if (prisma) await prisma.$disconnect();
});

async function seedWebhook(deliveryCount: number, failureCount = 0) {
  const db = dbClient();
  const storeId = randomUUID();
  const webhookId = randomUUID();
  const deliveryIds = Array.from({ length: deliveryCount }, () => randomUUID());

  await db.store.create({
    data: { id: storeId, name: `webhook-integration-${storeId}` },
  });
  await db.partnerWebhook.create({
    data: {
      id: webhookId,
      storeId,
      url: 'https://partner.example.com/webhooks/faltu',
      secret: 'integration-test-secret-123456789',
      failureCount,
    },
  });
  await db.webhookDelivery.createMany({
    data: deliveryIds.map((id, index) => ({
      id,
      webhookId,
      event: 'order.status.changed',
      payload: { event: 'order.status.changed', orderId: `order-${index}` },
    })),
  });

  cleanupTasks.push(async () => {
    await db.webhookDelivery.deleteMany({ where: { webhookId } });
    await db.partnerWebhook.deleteMany({ where: { id: webhookId } });
    await db.store.deleteMany({ where: { id: storeId } });
  });

  return { storeId, webhookId, deliveryIds };
}

describe('outbound webhook PostgreSQL concurrency', () => {
  it('bounds a delayed sender and prevents a second worker from posting its leased row', async () => {
    const db = dbClient();
    const seeded = await seedWebhook(1);
    let markStarted!: () => void;
    const firstStarted = new Promise<void>((resolve) => { markStarted = resolve; });
    let firstPosts = 0;
    let secondPosts = 0;
    let aborted = false;

    const firstWorker = processWebhookDeliveries({
      prisma: db,
      allowPrivateHosts: true,
      // Simulate a receiver that would take 60s to respond. The sender deadline
      // is deliberately shortened in this test; production uses 8s, far below
      // the 45s renewed lease.
      httpTimeoutMs: 250,
      post: async (_url, init) => {
        firstPosts += 1;
        markStarted();
        if (!init.signal) throw new Error('sender must receive AbortSignal');
        return new Promise<{ ok: boolean; status: number }>((resolve, reject) => {
          const responseTimer = setTimeout(() => resolve({ ok: true, status: 200 }), 60_000);
          init.signal!.addEventListener('abort', () => {
            aborted = true;
            clearTimeout(responseTimer);
            reject(new Error('simulated slow receiver aborted by sender deadline'));
          }, { once: true });
        });
      },
    });

    await firstStarted;
    const secondHandled = await processWebhookDeliveries({
      prisma: db,
      allowPrivateHosts: true,
      post: async () => {
        secondPosts += 1;
        return { ok: true, status: 200 };
      },
    });

    expect(secondHandled).toBe(0);
    expect(secondPosts).toBe(0);
    await expect(firstWorker).resolves.toBe(1);
    expect(firstPosts).toBe(1);
    expect(aborted).toBe(true);

    const row = await db.webhookDelivery.findUnique({
      where: { id: seeded.deliveryIds[0]! },
    });
    expect(row?.deliveredAt).toBeNull();
    expect(row?.attempts).toBe(1);
    expect(row?.leaseToken).toBeNull();
    expect(row?.lockedUntil).toBeNull();
  }, 30_000);

  it('serializes five simultaneous failures into the auto-disable threshold', async () => {
    const db = dbClient();
    const seeded = await seedWebhook(5);
    let posts = 0;

    const handled = await processWebhookDeliveries({
      prisma: db,
      allowPrivateHosts: true,
      post: async () => {
        posts += 1;
        return { ok: false, status: 503 };
      },
    });

    expect(handled).toBe(5);
    expect(posts).toBe(5);
    const webhook = await db.partnerWebhook.findUnique({
      where: { id: seeded.webhookId },
    });
    expect(webhook).toMatchObject({
      failureCount: 5,
      enabled: false,
    });
    expect(webhook?.disabledAt).toBeInstanceOf(Date);

    const deliveries = await db.webhookDelivery.findMany({
      where: { id: { in: seeded.deliveryIds } },
    });
    expect(deliveries).toHaveLength(5);
    expect(deliveries.every((row) => row.attempts === 1)).toBe(true);
    expect(deliveries.some((row) => row.deliveredAt !== null)).toBe(true);
  }, 30_000);

  it('lets two PostgreSQL workers claim disjoint batches without duplicate delivery IDs', async () => {
    const db = dbClient();
    const seeded = await seedWebhook(10);
    const postedIds = new Set<string>();
    let postCount = 0;
    let releasePosts!: () => void;
    const allPostsStarted = new Promise<void>((resolve) => { releasePosts = resolve; });

    const sender = async (_url: string, init: {
      headers: Record<string, string>;
      signal?: AbortSignal;
    }) => {
      const deliveryId = init.headers['X-Faltu-Delivery-Id'];
      if (!deliveryId) throw new Error('delivery ID header is required');
      postedIds.add(deliveryId);
      postCount += 1;
      if (postCount === 10) releasePosts();
      await allPostsStarted;
      return { ok: true, status: 200 };
    };

    const [firstHandled, secondHandled] = await Promise.all([
      processWebhookDeliveries({
        prisma: db,
        allowPrivateHosts: true,
        post: sender,
      }),
      processWebhookDeliveries({
        prisma: db,
        allowPrivateHosts: true,
        post: sender,
      }),
    ]);

    expect(firstHandled).toBe(5);
    expect(secondHandled).toBe(5);
    expect(postCount).toBe(10);
    expect(postedIds).toEqual(new Set(seeded.deliveryIds));
    const delivered = await db.webhookDelivery.count({
      where: { id: { in: seeded.deliveryIds }, deliveredAt: { not: null } },
    });
    expect(delivered).toBe(10);
  }, 30_000);
});
