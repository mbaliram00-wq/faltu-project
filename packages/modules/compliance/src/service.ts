import { prisma } from '@faltu/db';
import { notFound } from '@faltu/utils/error';
import type { VehicleClass, WelfareAccrualRow, WelfareFilingRow, WelfareSummary } from './types.js';

/**
 * Karnataka Platform-Based Gig Workers Act, 2025 — welfare fee per ride by
 * vehicle class (HC refused stay Jul 3, 2026; fee must be deposited).
 */
export const WELFARE_FEE_PAISA: Record<VehicleClass, number> = {
  '2W': 50, // ₹0.50
  '3W': 75, // ₹0.75
  '4W': 100, // ₹1.00
};

/** vehicleType → vehicle class. Missing → 2W (fleet is bikes/scooters). */
export function vehicleClassFor(vehicleType?: string | null): VehicleClass {
  const t = (vehicleType ?? '').toLowerCase();
  if (t.includes('car')) return '4W';
  if (t.includes('auto') || t.includes('rickshaw')) return '3W';
  return '2W';
}

/** e.g. 2026-07-31 → "2026-Q3". */
export function quarterFor(d: Date = new Date()): string {
  return `${d.getUTCFullYear()}-Q${Math.floor(d.getUTCMonth() / 3) + 1}`;
}

export interface ComplianceAccrueInput {
  orderId: string;
  riderId: string;
  state: string;
  vehicleType?: string | null;
  at?: Date;
}

/**
 * Record one delivered ride's welfare accrual. Idempotent per orderId
 * (a duplicated DELIVERED transition must not double-accrue).
 */
export async function accrueDelivery(
  input: ComplianceAccrueInput,
): Promise<WelfareAccrualRow | null> {
  const vehicleClass = vehicleClassFor(input.vehicleType);
  const at = input.at ?? new Date();
  const row = await prisma.welfareAccrual.upsert({
    where: { orderId: input.orderId },
    update: {},
    create: {
      orderId: input.orderId,
      riderId: input.riderId,
      state: input.state,
      quarter: quarterFor(at),
      vehicleClass,
      feePaisa: WELFARE_FEE_PAISA[vehicleClass],
    },
  });
  return mapAccrual(row);
}

export async function getWelfareSummary(
  state: string,
  quarter: string,
): Promise<WelfareSummary> {
  const [accruals, filing] = await Promise.all([
    prisma.welfareAccrual.findMany({ where: { state, quarter } }),
    prisma.welfareFiling.findUnique({ where: { state_quarter: { state, quarter } } }),
  ]);
  const count = (cls: VehicleClass) =>
    accruals.filter((a) => a.vehicleClass === cls).length;
  const rides2W = count('2W');
  const rides3W = count('3W');
  const rides4W = count('4W');
  return {
    state,
    quarter,
    rides2W,
    rides3W,
    rides4W,
    feePaisa:
      rides2W * WELFARE_FEE_PAISA['2W'] +
      rides3W * WELFARE_FEE_PAISA['3W'] +
      rides4W * WELFARE_FEE_PAISA['4W'],
    filing: filing ? mapFiling(filing) : null,
  };
}

export async function listAccruals(opts: {
  riderId?: string;
  state?: string;
  quarter?: string;
  limit?: number;
}): Promise<WelfareAccrualRow[]> {
  const rows = await prisma.welfareAccrual.findMany({
    where: {
      ...(opts.riderId ? { riderId: opts.riderId } : {}),
      ...(opts.state ? { state: opts.state } : {}),
      ...(opts.quarter ? { quarter: opts.quarter } : {}),
    },
    orderBy: { createdAt: 'desc' },
    take: Math.min(opts.limit ?? 50, 200),
  });
  return rows.map(mapAccrual);
}

/** Mark a quarterly filing deposited (ops/admin). */
export async function markFilingDeposited(
  state: string,
  quarter: string,
  body: { depositDate?: string; receiptUrl?: string },
): Promise<WelfareFilingRow> {
  const row = await prisma.welfareFiling.upsert({
    where: { state_quarter: { state, quarter } },
    update: {
      deposited: true,
      depositDate: body.depositDate ? new Date(body.depositDate) : new Date(),
      receiptUrl: body.receiptUrl,
    },
    create: {
      state,
      quarter,
      deposited: true,
      depositDate: body.depositDate ? new Date(body.depositDate) : new Date(),
      receiptUrl: body.receiptUrl,
    },
  });
  return mapFiling(row);
}

/** For wiring validation — ensure a store exists and return its state. */
export async function getStoreState(storeId: string): Promise<string> {
  const store = await prisma.store.findUnique({ where: { id: storeId } });
  if (!store) throw notFound('Store');
  return store.state;
}

function mapAccrual(row: {
  id: string;
  orderId: string;
  riderId: string;
  state: string;
  quarter: string;
  vehicleClass: string;
  feePaisa: number;
  createdAt: Date;
}): WelfareAccrualRow {
  return {
    id: row.id,
    orderId: row.orderId,
    riderId: row.riderId,
    state: row.state,
    quarter: row.quarter,
    vehicleClass: row.vehicleClass as VehicleClass,
    feePaisa: row.feePaisa,
    createdAt: row.createdAt.toISOString(),
  };
}

function mapFiling(row: {
  id: string;
  state: string;
  quarter: string;
  deposited: boolean;
  depositDate: Date | null;
  receiptUrl: string | null;
  createdAt: Date;
  updatedAt: Date;
}): WelfareFilingRow {
  return {
    id: row.id,
    state: row.state,
    quarter: row.quarter,
    deposited: row.deposited,
    depositDate: row.depositDate ? row.depositDate.toISOString() : null,
    receiptUrl: row.receiptUrl,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}
