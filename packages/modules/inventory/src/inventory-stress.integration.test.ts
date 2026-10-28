/**
 * Stress workload — real PostgreSQL, disposable test DB.
 *
 * Definition of "20×": concurrency level = 20 in-flight requests per operation,
 * repeated over 10 iterations (200 operations per scenario, 800 total). Each
 * iteration uses a fresh store/product so cross-iteration state cannot mask a
 * failure. Assertions are invariants, not timings.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../../../..');

function rootEnv(name: string): string | undefined {
  if (process.env[name]) return process.env[name];
  try {
    return readFileSync(join(ROOT, '.env'), 'utf8').match(new RegExp(`^${name}=(.*)$`, 'm'))?.[1];
  } catch {
    return undefined;
  }
}

const testDbUrl = rootEnv('TEST_DATABASE_URL');

beforeAll(() => {
  if (!testDbUrl || !/test/.test(new URL(testDbUrl).pathname)) {
    throw new Error('stress test requires isolated TEST_DATABASE_URL');
  }
  // vitest.integration.ts preserves the original working DB URL before it
  // overrides DATABASE_URL with TEST_DATABASE_URL for this worker. When these
  // files are run standalone, use the local .env if present.
  let devUrl = process.env['DEV_DATABASE_URL'];
  if (!devUrl) {
    try {
      devUrl = readFileSync(join(ROOT, '.env'), 'utf8').match(/^DATABASE_URL=(.*)$/m)?.[1];
    } catch {
      // CI has no .env; the top-level test-db guard validated the two URLs.
    }
  }
  if (devUrl && new URL(devUrl).pathname === new URL(testDbUrl).pathname) {
    throw new Error('refuses dev database');
  }
  process.env.DATABASE_URL = testDbUrl;
});

let prisma: (typeof import('@faltu/db'))['prisma'];
let svc: Awaited<typeof import('./service.js')>;

beforeAll(async () => {
  const db = await import('@faltu/db');
  prisma = db.prisma;
  svc = await import('./service.js');
});

afterAll(async () => {
  await prisma?.$disconnect();
});

async function seed(): Promise<{ storeId: string; productId: string }> {
  const storeId = randomUUID();
  const productId = randomUUID();
  await prisma.store.create({ data: { id: storeId, name: `stress-${storeId}` } });
  await prisma.product.create({ data: { id: productId, storeId, name: 'Milk', pricePaisa: 10000 } });
  return { storeId, productId };
}

const CONCURRENCY = 20;
const ITERATIONS = 10;

describe('stress: 20× concurrency', () => {
  it('reserve competition: exactly one winner per 20 concurrent on the last unit', async () => {
    for (let i = 0; i < ITERATIONS; i++) {
      const { storeId, productId } = await seed();
      await svc.restock(productId, storeId, 1);
      const results = await Promise.all(
        Array.from({ length: CONCURRENCY }, () => svc.reserveLines(storeId, [{ productId, quantity: 1 }])),
      );
      expect(results.filter(Boolean).length).toBe(1);
      const level = await svc.getLevel(storeId, productId);
      expect(level.available).toBe(0);
      expect(level.reserved).toBe(1);
    }
  });

  it('same-key replay: 20 concurrent identical requests apply the movement once', async () => {
    for (let i = 0; i < ITERATIONS; i++) {
      const { storeId, productId } = await seed();
      await svc.restock(productId, storeId, 5);
      const key = `stress:replay:${randomUUID()}`;
      const results = await Promise.all(
        Array.from({ length: CONCURRENCY }, () =>
          svc.reserveLines(storeId, [{ productId, quantity: 1 }], undefined, key),
        ),
      );
      expect(results.every(Boolean)).toBe(true);
      const level = await svc.getLevel(storeId, productId);
      expect(level.available).toBe(4);
      expect(level.reserved).toBe(1);
      expect(await prisma.stockOperation.count({ where: { operationKey: key } })).toBe(1);
    }
  });

  it('different-body conflict: 19 of 20 concurrent conflicting requests throw', async () => {
    for (let i = 0; i < ITERATIONS; i++) {
      const { storeId, productId } = await seed();
      await svc.restock(productId, storeId, 5);
      const key = `stress:conflict:${randomUUID()}`;
      await svc.reserveLines(storeId, [{ productId, quantity: 2 }], undefined, key); // commit
      const settled = await Promise.allSettled(
        Array.from({ length: CONCURRENCY }, () =>
          svc.reserveLines(storeId, [{ productId, quantity: 3 }], undefined, key),
        ),
      );
      const rejected = settled.filter((r) => r.status === 'rejected').length;
      expect(rejected).toBe(CONCURRENCY);
      const level = await svc.getLevel(storeId, productId);
      expect(level.available).toBe(3);
      expect(level.reserved).toBe(2);
      expect(await prisma.stockOperation.count({ where: { operationKey: key } })).toBe(1);
    }
  });

  it('release race: 20 concurrent identical releases apply once', async () => {
    for (let i = 0; i < ITERATIONS; i++) {
      const { storeId, productId } = await seed();
      await svc.restock(productId, storeId, 2);
      const buyer = await prisma.user.create({ data: { id: randomUUID() } });
      await svc.softReserveLines(storeId, [{ productId, quantity: 2 }], undefined, buyer.id, `sr-${i}`);
      await svc.promoteLines(storeId, [{ productId, quantity: 2 }], buyer.id, `pr-${i}`);
      const key = `stress:release:${randomUUID()}`;
      const results = await Promise.all(
        Array.from({ length: CONCURRENCY }, () =>
          svc.releaseLines(storeId, [{ productId, quantity: 2 }], undefined, key),
        ),
      );
      expect(results.every(Boolean)).toBe(true);
      const level = await svc.getLevel(storeId, productId);
      expect(level.available).toBe(2);
      expect(level.reserved).toBe(0);
      expect(await prisma.stockOperation.count({ where: { operationKey: key } })).toBe(1);
    }
  });
});
