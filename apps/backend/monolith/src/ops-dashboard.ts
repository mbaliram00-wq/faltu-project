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
}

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
