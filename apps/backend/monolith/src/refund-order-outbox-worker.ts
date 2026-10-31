import { prisma } from '@faltu/db';
import { advanceToRefunded, type OrderServiceDeps } from '@faltu/modules/order';
import { logger } from '@faltu/utils/logger';

const REFUND_ORDER_OUTBOX_BATCH = 20;

interface ClaimedRefundOrderSideEffect {
  id: string;
  orderId: string;
  actorId: string | null;
  attempts: number;
  leaseToken: string;
}

type WorkerDatabase = Pick<typeof prisma, '$transaction' | 'refundOrderOutbox'>;
type WorkerLogger = Pick<typeof logger, 'warn' | 'error'>;

export interface RefundOrderOutboxWorkerOptions {
  /** Test seam; production uses the shared Prisma client. */
  db?: WorkerDatabase;
  /** Test seam; production uses the order module's idempotent operation. */
  advance?: typeof advanceToRefunded;
  /** Test seam; production uses the application logger. */
  log?: WorkerLogger;
  /** Test seam for deterministic retry scheduling. */
  now?: () => Date;
}

/**
 * Claim and deliver a bounded batch of full-refund order side effects.
 *
 * PostgreSQL row locks coordinate replicas. The per-claim token fences stale
 * workers from acknowledging or rescheduling a newer claim. The order
 * transition is idempotent because a process can die after applying it but
 * before acknowledging the outbox row.
 */
export async function processRefundOrderSideEffects(
  orderDeps: OrderServiceDeps,
  options: RefundOrderOutboxWorkerOptions = {},
): Promise<number> {
  const db = options.db ?? prisma;
  const advance = options.advance ?? advanceToRefunded;
  const log = options.log ?? logger;
  const now = options.now ?? (() => new Date());

  const claimed = await db.$transaction((tx) =>
    tx.$queryRaw<ClaimedRefundOrderSideEffect[]>`
      WITH due AS (
        SELECT "id"
        FROM "RefundOrderOutbox"
        WHERE
          ("status" = 'PENDING' AND "nextAttemptAt" <= NOW())
          OR
          ("status" = 'PROCESSING' AND "lockedUntil" IS NOT NULL AND "lockedUntil" <= NOW())
        ORDER BY "createdAt" ASC
        LIMIT ${REFUND_ORDER_OUTBOX_BATCH}
        FOR UPDATE SKIP LOCKED
      )
      UPDATE "RefundOrderOutbox" AS outbox
      SET
        "status" = 'PROCESSING',
        "lockedUntil" = NOW() + INTERVAL '2 minutes',
        "leaseToken" = gen_random_uuid()::text,
        "attempts" = outbox."attempts" + 1,
        "updatedAt" = NOW()
      FROM due
      WHERE outbox."id" = due."id"
      RETURNING outbox."id", outbox."orderId", outbox."actorId", outbox."attempts", outbox."leaseToken"
    `,
  );

  let handled = 0;
  for (const item of claimed) {
    try {
      const order = await advance(
        item.orderId,
        item.actorId ?? 'system:refund-outbox',
        orderDeps,
      );
      if (!order) throw new Error('REFUND_ORDER_SIDE_EFFECT_ORDER_NOT_FOUND');
      // Delivered/returned physical lifecycle states are intentionally retained.
      if (!['REFUNDED', 'DELIVERED', 'RETURNED', 'REJECTED', 'SETTLEMENT_PENDING', 'SETTLED'].includes(order.status)) {
        throw new Error(`REFUND_ORDER_SIDE_EFFECT_NOT_APPLIED:${order.status}`);
      }
      const acknowledged = await db.refundOrderOutbox.updateMany({
        where: { id: item.id, status: 'PROCESSING', leaseToken: item.leaseToken },
        data: { status: 'PROCESSED', processedAt: now(), lockedUntil: null, leaseToken: null, lastError: null },
      });
      if (acknowledged.count === 1) handled += 1;
    } catch (err) {
      const delayMs = Math.min(15 * 60_000, 1_000 * 2 ** Math.min(item.attempts, 10));
      await db.refundOrderOutbox.updateMany({
        where: { id: item.id, status: 'PROCESSING', leaseToken: item.leaseToken },
        data: {
          status: 'PENDING',
          nextAttemptAt: new Date(now().getTime() + delayMs),
          lockedUntil: null,
          leaseToken: null,
          lastError: (err instanceof Error ? err.message : String(err)).slice(0, 500),
        },
      });
      const fields = { outboxId: item.id, orderId: item.orderId, attempts: item.attempts, delayMs, err };
      if (item.attempts >= 10) log.error(fields, 'Refund order side effect repeatedly failing');
      else log.warn(fields, 'Refund order side effect will retry');
    }
  }
  return handled;
}
