/**
 * Pure facility-health derivation for the Manager Overview.
 *
 * Kept out of the screen so operational rules are unit-testable and the view
 * only formats (architecture fitness: no business logic hidden in screens).
 *
 * Everything here is derived from authoritative server data passed in — the
 * module never invents capacity, SLA, or facility status.
 */

/** Low-stock ceiling used across the manager surface. */
export const LOW_STOCK_QTY = 5;

/** Active fulfilment states counted as in-flight work. */
export const ACTIVE_STATES = [
  'PAYMENT_CONFIRMED',
  'STORE_ACCEPTED',
  'PICKING',
  'PACKED',
  'ASSIGNED',
  'PICKED_UP',
  'IN_TRANSIT',
] as const;

/** Age (minutes) past which the oldest active order is surfaced as attention. */
export const AGING_MINUTES = 15;

export type Severity = 'CRITICAL' | 'HIGH' | 'MEDIUM';

export interface Attention {
  severity: Severity;
  text: string;
}

export interface FacilityHealthInput {
  orders: { status: string; createdAt?: string }[];
  products: { id: string }[];
  inventory: { productId: string; available?: number | null }[];
  dispatchQueue: {
    status: string;
    assignment?: { riderId?: string | null } | null;
  }[];
  riderLoads: { active?: number | null }[];
}

export interface FacilityHealth {
  counts: {
    awaitingAccept: number;
    preparing: number;
    picking: number;
    ready: number;
    inTransit: number;
    ridersActive: number;
    lowStock: number;
    outOfStock: number;
  };
  activeCount: number;
  oldestActiveMinutes: number | null;
  attention: Attention[];
  allClear: boolean;
}

function ageMinutes(iso: string | undefined, now: number): number | null {
  if (!iso) return null;
  const t = new Date(iso).getTime();
  if (!Number.isFinite(t)) return null;
  return Math.max(0, Math.floor((now - t) / 60_000));
}

export function deriveFacilityHealth(
  input: FacilityHealthInput,
  now: number = Date.now(),
): FacilityHealth {
  const availableByProduct = new Map<string, number | null>();
  for (const row of input.inventory) {
    availableByProduct.set(String(row.productId), row.available ?? null);
  }

  const statusOf = (o: { status: string }) => String(o.status);
  const count = (s: string) => input.orders.filter((o) => statusOf(o) === s).length;

  const awaitingAccept = count('PAYMENT_CONFIRMED');
  const preparing = count('STORE_ACCEPTED');
  const picking = count('PICKING');
  const ready = count('PACKED');
  const inTransit = ['ASSIGNED', 'PICKED_UP', 'IN_TRANSIT'].reduce((n, s) => n + count(s), 0);

  const active = input.orders.filter((o) =>
    (ACTIVE_STATES as readonly string[]).includes(statusOf(o)),
  );

  const outOfStock = input.products.filter(
    (p) => (availableByProduct.get(String(p.id)) ?? 0) <= 0,
  ).length;
  const lowStock = input.products.filter((p) => {
    const a = availableByProduct.get(String(p.id)) ?? 0;
    return a > 0 && a <= LOW_STOCK_QTY;
  }).length;

  const unassigned = input.dispatchQueue.filter(
    (q) => String(q.status) === 'PACKED' && !q.assignment?.riderId,
  ).length;

  const ridersActive = input.riderLoads.filter((r) => Number(r.active) > 0).length;

  const oldest = active
    .slice()
    .sort((a, b) => String(a.createdAt ?? '').localeCompare(String(b.createdAt ?? '')))[0];
  const oldestActiveMinutes = ageMinutes(oldest?.createdAt, now);

  const attention: Attention[] = [];
  if (outOfStock > 0) attention.push({ severity: 'CRITICAL', text: `${outOfStock} product(s) out of stock` });
  if (unassigned > 0) attention.push({ severity: 'HIGH', text: `${unassigned} ready order(s) awaiting a rider` });
  if (awaitingAccept > 0) attention.push({ severity: 'HIGH', text: `${awaitingAccept} order(s) awaiting store acceptance` });
  if (oldestActiveMinutes != null && oldestActiveMinutes >= AGING_MINUTES) {
    attention.push({ severity: 'MEDIUM', text: `Oldest active order is ${oldestActiveMinutes}m old` });
  }
  if (lowStock > 0) attention.push({ severity: 'MEDIUM', text: `${lowStock} product(s) low on stock` });

  return {
    counts: {
      awaitingAccept,
      preparing,
      picking,
      ready,
      inTransit,
      ridersActive,
      lowStock,
      outOfStock,
    },
    activeCount: active.length,
    oldestActiveMinutes,
    attention,
    allClear: active.length === 0 && attention.length === 0,
  };
}
