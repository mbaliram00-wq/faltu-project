/**
 * Real PostgreSQL concurrency proof for payout settlement claims.
 *
 * Runs only under vitest.integration.ts against its disposable TEST_DATABASE_URL.
 * No provider/PSP operations are involved; payout rows must remain PENDING.
 */
import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

const testDatabaseUrl = process.env['TEST_DATABASE_URL'];
const devDatabaseUrl = process.env['DEV_DATABASE_URL'];

type SettlementFixture = {
  id: string;
  payeeId: string;
  netPaisa: number;
};

let prisma: (typeof import('@faltu/db'))['prisma'];
let createPayout: typeof import('./service.js')['createPayout'];
const settlementIds: string[] = [];

function assertIsolatedTestDatabase(): void {
  if (!testDatabaseUrl) {
    throw new Error('payout integration requires TEST_DATABASE_URL');
  }

  let testUrl: URL;
  try {
    testUrl = new URL(testDatabaseUrl);
  } catch {
    throw new Error('payout integration TEST_DATABASE_URL must be a valid URL');
  }
  if (!/^postgres(ql)?:$/.test(testUrl.protocol) || !/test/i.test(testUrl.pathname)) {
    throw new Error('payout integration requires a PostgreSQL database whose name contains "test"');
  }

  if (devDatabaseUrl) {
    const devUrl = new URL(devDatabaseUrl);
    const sameDatabase =
      testUrl.hostname === devUrl.hostname &&
      (testUrl.port || '5432') === (devUrl.port || '5432') &&
      testUrl.pathname === devUrl.pathname;
    if (sameDatabase) {
      throw new Error('payout integration refuses to run against the development database');
    }
  }
}

async function seedSettlement(): Promise<SettlementFixture> {
  const id = randomUUID();
  const payeeId = randomUUID();
  const netPaisa = 12_750;

  await prisma.payoutSettlement.create({
    data: {
      id,
      payeeId,
      payeeType: 'rider',
      week: '2026-W45',
      grossPaisa: netPaisa,
      deductionsPaisa: 0,
      netPaisa,
      status: 'READY',
      orderIds: [],
    },
  });
  settlementIds.push(id);
  return { id, payeeId, netPaisa };
}

function payoutInput(
  settlement: SettlementFixture,
  idempotencyKey: string,
) {
  return {
    payeeId: settlement.payeeId,
    payeeType: 'rider' as const,
    settlementId: settlement.id,
    amountPaisa: settlement.netPaisa,
    method: 'bank',
    accountSnapshot: {},
    idempotencyKey,
  };
}

beforeAll(async () => {
  assertIsolatedTestDatabase();
  process.env['DATABASE_URL'] = testDatabaseUrl!;
  ({ prisma } = await import('@faltu/db'));
  ({ createPayout } = await import('./service.js'));
});

afterEach(async () => {
  if (settlementIds.length === 0) return;
  const ids = settlementIds.splice(0);
  await prisma.payout.deleteMany({ where: { settlementId: { in: ids } } });
  await prisma.payoutSettlement.deleteMany({ where: { id: { in: ids } } });
});

afterAll(async () => {
  if (prisma) await prisma.$disconnect();
});

describe('payout settlement claim (real PostgreSQL)', () => {
  it('allows only one payout when different idempotency keys race for one settlement', async () => {
    const settlement = await seedSettlement();

    const results = await Promise.allSettled([
      createPayout(payoutInput(settlement, 'race-a:' + randomUUID())),
      createPayout(payoutInput(settlement, 'race-b:' + randomUUID())),
    ]);

    const fulfilled = results.filter((result) => result.status === 'fulfilled');
    const rejected = results.filter((result) => result.status === 'rejected');
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    if (rejected[0]?.status === 'rejected') {
      expect(rejected[0].reason).toMatchObject({
        statusCode: 409,
        details: { code: 'SETTLEMENT_NOT_READY' },
      });
    }

    const [payouts, storedSettlement] = await Promise.all([
      prisma.payout.findMany({ where: { settlementId: settlement.id } }),
      prisma.payoutSettlement.findUnique({ where: { id: settlement.id } }),
    ]);
    expect(payouts).toHaveLength(1);
    expect(payouts[0]).toMatchObject({
      settlementId: settlement.id,
      payeeId: settlement.payeeId,
      payeeType: 'rider',
      amountPaisa: settlement.netPaisa,
      status: 'PENDING',
      gatewayPayoutId: null,
      processedAt: null,
    });
    expect(storedSettlement).toMatchObject({ status: 'PAYOUT_CREATED' });
  });

  it('rolls back the settlement claim when the payout insert hits settlement uniqueness', async () => {
    const settlement = await seedSettlement();
    await createPayout(payoutInput(settlement, 'existing:' + randomUUID()));

    // Simulate a legacy/inconsistent READY row with an existing payout. The
    // insert must fail, and the attempted claim must roll back with it.
    await prisma.payoutSettlement.update({
      where: { id: settlement.id },
      data: { status: 'READY' },
    });

    await expect(createPayout(payoutInput(settlement, 'fresh:' + randomUUID()))).rejects.toMatchObject({
      statusCode: 409,
      details: { code: 'PAYOUT_ALREADY_CREATED' },
    });

    expect(await prisma.payout.count({ where: { settlementId: settlement.id } })).toBe(1);
    expect(await prisma.payoutSettlement.findUnique({ where: { id: settlement.id } }))
      .toMatchObject({ status: 'READY' });
  });

  it('returns the same ledger row for concurrent retries with one idempotency key', async () => {
    const settlement = await seedSettlement();
    const idempotencyKey = 'same-key:' + randomUUID();

    const payouts = await Promise.all([
      createPayout(payoutInput(settlement, idempotencyKey)),
      createPayout(payoutInput(settlement, idempotencyKey)),
    ]);

    expect(payouts[0]?.id).toBe(payouts[1]?.id);
    expect(await prisma.payout.count({ where: { settlementId: settlement.id } })).toBe(1);
    expect(await prisma.payoutSettlement.findUnique({ where: { id: settlement.id } }))
      .toMatchObject({ status: 'PAYOUT_CREATED' });
  });
});
