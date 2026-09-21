/**
 * Picking logic — the operational core.
 *
 * Pure and tested, so the picker's rules live in one place rather than in
 * render code.
 *
 * TRUTHFULNESS — what the backend actually gives us:
 *   ✓ the order's lines (productId, quantity, substituteOfProductId)
 *   ✓ per-product available stock
 *   ✗ NO per-line "picked" flag, so this module never claims "7 of 12 picked"
 *   ✗ NO barcode, aisle, shelf or bin, so there is no scan or walk guidance
 *
 * Everything below is derived from those two real inputs. The one judgement it
 * makes — whether an order is safe to pack — is a *guard* for the operator, not
 * an order-state decision: the server stays authoritative, and an override is
 * always available with the shortfall named explicitly.
 */

import type { Order } from '@faltu/api-client';

/**
 * The order-line shape this module reads. `OrderItem` is not exported from the
 * api-client, so the structural minimum is declared here — it matches
 * `Order['items'][number]` exactly.
 */
export interface PickableItem {
  productId: string;
  quantity: number;
  unitPricePaisa?: number;
  substituteOfProductId?: string | null;
}

export type PickerStage = 'TO_START' | 'PICKING' | 'PACKED' | 'OTHER';

/** Statuses the picker owns an action on (PICKER_TO = PICKING, PACKED). */
export function stageOf(status: string): PickerStage {
  switch (String(status)) {
    case 'STORE_ACCEPTED':
      return 'TO_START';
    case 'PICKING':
      return 'PICKING';
    case 'PACKED':
      return 'PACKED';
    default:
      return 'OTHER';
  }
}

export function stageLabel(stage: PickerStage): string {
  switch (stage) {
    case 'TO_START':
      return 'To start';
    case 'PICKING':
      return 'Picking';
    case 'PACKED':
      return 'Packed';
    default:
      return 'Other';
  }
}

/** The single forward action the picker owns for this status. */
export type PickerAction = 'start' | 'pack';

export interface PickerTransition {
  action: PickerAction;
  to: string;
}

export function pickerTransition(status: string): PickerTransition | null {
  switch (String(status)) {
    case 'STORE_ACCEPTED':
      return { action: 'start', to: 'PICKING' };
    case 'PICKING':
      return { action: 'pack', to: 'PACKED' };
    default:
      return null;
  }
}

// ── Line resolution ─────────────────────────────────────────────────────────

export type LineIssue = 'OK' | 'SUBSTITUTED' | 'SHORT' | 'OUT_OF_STOCK';

export interface ResolvedLine {
  productId: string;
  /** Quantity the customer ordered. */
  quantity: number;
  /** Stock the store currently reports for this product. */
  available: number;
  issue: LineIssue;
  /** Units the store can actually fulfil for this line right now. */
  fulfilable: number;
  /** The picker already replaced this line. */
  substituted: boolean;
  /** Original product id when this line is itself a substitution. */
  substituteOfProductId: string | null;
}

/**
 * Resolve one order line against live stock.
 * A line already substituted is treated as resolved — the picker handled it.
 */
export function resolveLine(item: PickableItem, availableOf: (productId: string) => number): ResolvedLine {
  const productId = String(item.productId);
  const quantity = Math.max(0, Number(item.quantity ?? 0));
  const available = Math.max(0, availableOf(productId));
  const substituted = Boolean(item.substituteOfProductId);

  let issue: LineIssue = 'OK';
  if (substituted) issue = 'SUBSTITUTED';
  else if (available <= 0) issue = 'OUT_OF_STOCK';
  else if (available < quantity) issue = 'SHORT';

  return {
    productId,
    quantity,
    available,
    issue,
    fulfilable: issue === 'SUBSTITUTED' ? quantity : Math.min(quantity, available),
    substituted,
    substituteOfProductId: item.substituteOfProductId ? String(item.substituteOfProductId) : null,
  };
}

export interface PickSummary {
  lines: ResolvedLine[];
  totalLines: number;
  totalUnits: number;
  /** Units the store can actually fulfil across all lines. */
  fulfilableUnits: number;
  /** Lines the operator must resolve before packing. */
  blocked: ResolvedLine[];
  shortfallUnits: number;
  substitutedLines: number;
  /**
   * Whether the order may be packed without an explicit override. False while
   * any line cannot be fulfilled and has not been substituted.
   */
  canPack: boolean;
  /** One-line explanation of why packing is blocked. */
  blockReason: string | null;
}

export function summarisePick(order: Pick<Order, 'items'>, availableOf: (productId: string) => number): PickSummary {
  const lines = (order.items ?? []).map((it) => resolveLine(it, availableOf));
  const blocked = lines.filter((l) => l.issue === 'OUT_OF_STOCK' || l.issue === 'SHORT');
  const totalUnits = lines.reduce((n, l) => n + l.quantity, 0);
  const fulfilableUnits = lines.reduce((n, l) => n + l.fulfilable, 0);

  return {
    lines,
    totalLines: lines.length,
    totalUnits,
    fulfilableUnits,
    blocked,
    shortfallUnits: totalUnits - fulfilableUnits,
    substitutedLines: lines.filter((l) => l.issue === 'SUBSTITUTED').length,
    canPack: blocked.length === 0,
    blockReason:
      blocked.length === 0
        ? null
        : `${blocked.length} line${blocked.length === 1 ? '' : 's'} cannot be fulfilled (${totalUnits - fulfilableUnits} unit${totalUnits - fulfilableUnits === 1 ? '' : 's'} short). Substitute or override before packing.`,
  };
}

// ── Work queue ──────────────────────────────────────────────────────────────

const STAGE_ORDER: PickerStage[] = ['PICKING', 'TO_START', 'PACKED'];

export interface QueueLane<T> {
  stage: PickerStage;
  orders: T[];
}

/**
 * Queue order: work already in progress first, then work waiting to start, then
 * packed orders awaiting handoff. Oldest first within a lane.
 */
export function groupQueue<T extends { status: string; createdAt?: string }>(orders: T[]): QueueLane<T>[] {
  const lanes: QueueLane<T>[] = [];
  for (const stage of STAGE_ORDER) {
    const inLane = orders
      .filter((o) => stageOf(String(o.status)) === stage)
      .sort((a, b) => {
        const ca = String(a.createdAt ?? '');
        const cb = String(b.createdAt ?? '');
        return ca < cb ? -1 : ca > cb ? 1 : 0;
      });
    if (inLane.length) lanes.push({ stage, orders: inLane });
  }
  return lanes;
}

export interface WorkSnapshot {
  toStart: number;
  picking: number;
  packed: number;
  /** Orders the picker can act on right now. */
  actionable: number;
}

export function workSnapshot(orders: Order[]): WorkSnapshot {
  const toStart = orders.filter((o) => stageOf(String(o.status)) === 'TO_START').length;
  const picking = orders.filter((o) => stageOf(String(o.status)) === 'PICKING').length;
  const packed = orders.filter((o) => stageOf(String(o.status)) === 'PACKED').length;
  return { toStart, picking, packed, actionable: toStart + picking + packed };
}

// ── Blocking work (real exceptions only) ────────────────────────────────────

export interface Blocker {
  orderId: string;
  orderRef: string;
  /** Number of lines that cannot be fulfilled. */
  blockedLines: number;
  shortfallUnits: number;
  /** True while the order is in PICKING, so substitution is allowed. */
  substitutable: boolean;
}

/**
 * Orders that cannot be packed as they stand. Only orders already in PICKING
 * are substitutable — the server rejects substitution in any other status.
 */
export function deriveBlockers(orders: Order[], availableOf: (productId: string) => number): Blocker[] {
  const out: Blocker[] = [];
  for (const o of orders) {
    const stage = stageOf(String(o.status));
    if (stage !== 'PICKING' && stage !== 'TO_START') continue;
    const s = summarisePick(o, availableOf);
    if (s.blocked.length === 0) continue;
    out.push({
      orderId: String(o.id),
      orderRef: `#${String(o.id).slice(0, 6).toUpperCase()}`,
      blockedLines: s.blocked.length,
      shortfallUnits: s.shortfallUnits,
      substitutable: stage === 'PICKING',
    });
  }
  // Most short units first — the worst blockage is the one to fix first.
  return out.sort((a, b) => b.shortfallUnits - a.shortfallUnits);
}
