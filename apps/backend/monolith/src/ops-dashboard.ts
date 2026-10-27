/**
 * REALTIME_OPS_DASHBOARD.md aggregation legs — data behind the admin
 * `/ops/metrics` and `/ops/alerts` routes: active orders by status, order
 * velocity (rolling window), SLA breach list.
 *
 * Duck-typed prisma surface so tests inject fakes; the monolith passes the
 * real client. Incidents/PagerDuty section is out of scope until the paging
 * seam exists (status doc keeps it ❌).
 */

/** State-machine rows that represent open work (no DELIVERED/terminal rows). */
export const OPEN_ORDER_STATUSES = [
  'CREATED',
  'PENDING_PAYMENT',
  'PAYMENT_CONFIRMED',
  'STORE_ACCEPTED',
  'PICKING',
  'PACKED',
  'ASSIGNED',
  'PICKED_UP',
  'IN_TRANSIT',
  'RETURN_REQUESTED',
  'FAILED_DELIVERY',
  'RE_ATTEMPT',
] as const;

/**
 * Fulfilment-active statuses the SLA clock actually runs against — mirrors
 * server.ts STUCK_ORDER_STATUSES (the /metrics stuck gauge) so the alert list
 * and the gauge never disagree about the same order.
 */
export const SLA_STUCK_STATUSES = [
  'STORE_ACCEPTED',
  'PICKING',
  'PACKED',
  'ASSIGNED',
  'PICKED_UP',
  'IN_TRANSIT',
  'FAILED_DELIVERY',
] as const;

/** Same stuck threshold as the /metrics scrape gauge. */
export const SLA_BREACH_MS = 45 * 60 * 1000;

const MIN = 60_000;

export interface OpsDashboardDeps {
  order: {
    groupBy(args: unknown): Promise<{ status: string; _count: { _all: number } }[]>;
    count(args: unknown): Promise<number>;
    findMany(args: unknown): Promise<
      { id: string; status: string; storeId: string; updatedAt: Date }[]
    >;
  };
  /** Stage 1 W7: money exceptions (stuck refunds, failed payments on open orders). */
  payment?: {
    findMany(args: unknown): Promise<
      {
        id: string;
        orderId: string;
        status: string;
        amountPaisa: number;
        refundRetryCount: number;
        order?: { id: string; status: string } | null;
      }[]
    >;
  };
}

/** A money exception ops must see: the ledger and the order disagree. */
export interface MoneyException {
  kind: 'REFUND_STUCK' | 'PAYMENT_FAILED_OPEN_ORDER';
  paymentId: string;
  orderId: string;
  orderStatus: string | null;
  amountPaisa: number;
  /** Refund attempts the PSP has not settled (REFUND_STUCK only). */
  refundRetryCount: number;
  minutesWaiting: number;
}

/**
 * Stage 1 W7 — money exceptions for the admin console.
 *
 * - REFUND_STUCK: the payment is still CONFIRMED but the refund was retried
 *   (the PSP held it, or the refund failed): the buyer is owed money and
 *   nobody has settled it. This is the exception the refund ledger (ADR-045)
 *   made visible — before it, a stuck refund was invisible.
 * - PAYMENT_FAILED_OPEN_ORDER: the payment failed but the order is still open
 *   (the cancel-on-failure path did not run) — an order that looks payable
 *   but cannot be paid.
 */
export async function moneyExceptions(
  deps: OpsDashboardDeps,
  _now: Date = new Date(),
): Promise<MoneyException[]> {
  if (!deps.payment) return [];
  const rows = await deps.payment.findMany({
    where: {
      OR: [
        { status: 'CONFIRMED', refundRetryCount: { gt: 0 } },
        { status: 'FAILED' },
      ],
    },
    select: {
      id: true,
      orderId: true,
      status: true,
      amountPaisa: true,
      refundRetryCount: true,
      order: { select: { id: true, status: true } },
    },
    take: 100,
  });
  const out: MoneyException[] = [];
  for (const r of rows) {
    const orderStatus = r.order?.status ?? null;
    if (r.status === 'CONFIRMED' && r.refundRetryCount > 0) {
      out.push({
        kind: 'REFUND_STUCK',
        paymentId: r.id,
        orderId: r.orderId,
        orderStatus,
        amountPaisa: r.amountPaisa,
        refundRetryCount: r.refundRetryCount,
        minutesWaiting: 0,
      });
      continue;
    }
    if (r.status === 'FAILED' && orderStatus && !TERMINAL_ORDER_STATUSES.has(orderStatus)) {
      out.push({
        kind: 'PAYMENT_FAILED_OPEN_ORDER',
        paymentId: r.id,
        orderId: r.orderId,
        orderStatus,
        amountPaisa: r.amountPaisa,
        refundRetryCount: r.refundRetryCount,
        minutesWaiting: 0,
      });
    }
  }
  return out;
}

/** Order states that need no ops action (the failure path finished its job). */
const TERMINAL_ORDER_STATUSES = new Set([
  'CANCELLED',
  'REFUNDED',
  'SETTLED',
  'RETURNED',
  'REJECTED',
]);

export interface SlaBreach {
  orderId: string;
  status: string;
  storeId: string;
  minutesStuck: number;
}

export async function activeOrdersByStatus(deps: OpsDashboardDeps): Promise<Record<string, number>> {
  const rows = await deps.order.groupBy({
    by: ['status'],
    where: { status: { in: [...OPEN_ORDER_STATUSES] } },
    _count: { _all: true },
  });
  const out: Record<string, number> = {};
  for (const r of rows) out[String(r.status)] = r._count._all;
  return out;
}

export async function orderVelocity(
  deps: OpsDashboardDeps,
  now: Date = new Date(),
  windowMinutes = 5,
): Promise<{ perMinute: number; windowMinutes: number; sampledAt: string }> {
  const count = await deps.order.count({
    where: { createdAt: { gte: new Date(now.getTime() - windowMinutes * MIN) } },
  });
  return {
    perMinute: Math.round((count / windowMinutes) * 100) / 100,
    windowMinutes,
    sampledAt: now.toISOString(),
  };
}

export async function slaBreaches(
  deps: OpsDashboardDeps,
  now: Date = new Date(),
): Promise<SlaBreach[]> {
  // ponytail: capped at 100 worst rows — a breach storm pages via the alerting
  // seam when it exists, not through this endpoint's payload size.
  const rows = await deps.order.findMany({
    where: {
      status: { in: [...SLA_STUCK_STATUSES] },
      updatedAt: { lt: new Date(now.getTime() - SLA_BREACH_MS) },
    },
    select: { id: true, status: true, storeId: true, updatedAt: true },
    orderBy: { updatedAt: 'asc' },
    take: 100,
  });
  return rows
    .map((r) => ({
      orderId: r.id,
      status: r.status,
      storeId: r.storeId,
      minutesStuck: Math.floor((now.getTime() - new Date(r.updatedAt).getTime()) / MIN),
    }))
    .sort((a, b) => b.minutesStuck - a.minutesStuck);
}
