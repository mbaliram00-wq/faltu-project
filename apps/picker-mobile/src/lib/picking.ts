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

/** Floor job. Packer shares this app; they only seal bags. */
export type FloorJob = 'picker' | 'packer';

export function floorJob(role: string | null | undefined): FloorJob {
  return role === 'packer' ? 'packer' : 'picker';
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

/** Same transitions, cut to the job. A packer never starts a pick. */
export function floorTransition(status: string, job: FloorJob = 'picker'): PickerTransition | null {
  const next = pickerTransition(status);
  if (!next) return null;
  if (job === 'packer' && next.action !== 'pack') return null;
  return next;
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
   * Lines the picker physically confirmed with FEWER units than ordered. The
   * catalogue said the stock existed, so this is a shelf-vs-system mismatch,
   * not a catalogue shortfall — and it must be resolved before the bag closes.
   */
  shortPickedLines: number;
  /** Units missing because of those short picks. */
  shortPickedUnits: number;
  /**
   * Whether the order may be packed without an explicit override. False while
   * any line cannot be fulfilled and has not been substituted, or while the
   * picker has recorded a short pick.
   */
  canPack: boolean;
  /** One-line explanation of why packing is blocked. */
  blockReason: string | null;
}

export function summarisePick(
  order: Pick<Order, 'items'>,
  availableOf: (productId: string) => number,
  /** Optional local pick record, keyed by lineKey(productId, itemIndex). */
  progress?: ProgressMap,
): PickSummary {
  const items = order.items ?? [];
  const lines = items.map((it) => resolveLine(it, availableOf));
  const blocked = lines.filter((l) => l.issue === 'OUT_OF_STOCK' || l.issue === 'SHORT');
  const totalUnits = lines.reduce((n, l) => n + l.quantity, 0);
  const fulfilableUnits = lines.reduce((n, l) => n + l.fulfilable, 0);

  let shortPickedLines = 0;
  let shortPickedUnits = 0;
  lines.forEach((line, i) => {
    const record = progress?.[lineKey(line.productId, i)];
    if (!record) return;
    const missing = line.quantity - record.pickedQty;
    if (missing > 0) {
      shortPickedLines += 1;
      shortPickedUnits += missing;
    }
  });

  const reasons: string[] = [];
  if (blocked.length > 0) {
    const units = totalUnits - fulfilableUnits;
    reasons.push(
      `${blocked.length} line${blocked.length === 1 ? '' : 's'} cannot be fulfilled (${units} unit${units === 1 ? '' : 's'} short)`,
    );
  }
  if (shortPickedLines > 0) {
    reasons.push(
      `${shortPickedLines} line${shortPickedLines === 1 ? '' : 's'} picked short (${shortPickedUnits} unit${shortPickedUnits === 1 ? '' : 's'} missing from the shelf)`,
    );
  }

  return {
    lines,
    totalLines: lines.length,
    totalUnits,
    fulfilableUnits,
    blocked,
    shortfallUnits: totalUnits - fulfilableUnits,
    substitutedLines: lines.filter((l) => l.issue === 'SUBSTITUTED').length,
    shortPickedLines,
    shortPickedUnits,
    canPack: blocked.length === 0 && shortPickedLines === 0,
    blockReason:
      reasons.length === 0 ? null : `${reasons.join('; ')}. Substitute or override before packing.`,
  };
}

// ── Local pick progress (§7, §10) ───────────────────────────────────────────
//
// The order read carries no per-line "picked" flag, so progress is tracked ON
// THIS DEVICE: the picker confirms each line and the app remembers it. It is a
// local record, labelled as such, and it never writes an order status. Its job
// is to answer "how much is left?" and to feed the pack gate.

/** Stable key for a line within an order. */
export function lineKey(productId: string, index: number): string {
  return `${productId}#${index}`;
}

export interface LineProgress {
  /** Units the picker physically placed in the bag. */
  pickedQty: number;
}

export type ProgressMap = Record<string, LineProgress>;

export type LineState = 'PENDING' | 'DONE' | 'SHORT' | 'EXCESS';

/** Classify one line from what the picker recorded against what was ordered. */
export function lineStateOf(need: number, progress: LineProgress | undefined): LineState {
  if (!progress) return 'PENDING';
  if (progress.pickedQty > need) return 'EXCESS';
  if (progress.pickedQty < need) return 'SHORT';
  return 'DONE';
}

export interface ProgressSummary {
  totalLines: number;
  /** Lines the picker has finished with (done or short). */
  handledLines: number;
  remainingLines: number;
  /** Whole-number percent of lines handled. */
  percent: number;
  doneLines: number;
  shortLines: number;
  excessLines: number;
  /** Units still to place in the bag across untouched lines. */
  unitsRemaining: number;
}

/**
 * Progress across the order's lines. A line counts as handled once the picker
 * has recorded a quantity for it — including a short pick, because the picker
 * has finished with that line either way.
 */
export function progressSummary(
  lines: ResolvedLine[],
  keys: string[],
  progress: ProgressMap,
): ProgressSummary {
  const total = lines.length;
  let done = 0;
  let short = 0;
  let excess = 0;
  let unitsRemaining = 0;

  lines.forEach((line, i) => {
    const key = keys[i] ?? lineKey(line.productId, i);
    const state = lineStateOf(line.quantity, progress[key]);
    if (state === 'DONE') done += 1;
    else if (state === 'SHORT') short += 1;
    else if (state === 'EXCESS') excess += 1;
    else unitsRemaining += line.quantity;
  });

  const handled = done + short + excess;
  return {
    totalLines: total,
    handledLines: handled,
    remainingLines: total - handled,
    percent: total > 0 ? Math.round((handled / total) * 100) : 0,
    doneLines: done,
    shortLines: short,
    excessLines: excess,
    unitsRemaining,
  };
}

/** Keys for an order's lines, in display order. */
export function keysFor(lines: { productId: string }[]): string[] {
  return lines.map((l, i) => lineKey(l.productId, i));
}

/**
 * Group lines by catalogue category. The catalogue has no aisle or shelf, so
 * this is the only real grouping available — and it is labelled as a category,
 * never as a zone.
 */
export interface CategoryGroup<T> {
  category: string;
  lines: T[];
}

export function groupByCategory<T extends { productId: string }>(
  lines: T[],
  categoryOf: (productId: string) => string | null | undefined,
): CategoryGroup<T>[] {
  const groups = new Map<string, T[]>();
  for (const line of lines) {
    const cat = categoryOf(line.productId) || 'Other';
    const bucket = groups.get(cat);
    if (bucket) bucket.push(line);
    else groups.set(cat, [line]);
  }
  return [...groups.entries()]
    .map(([category, list]) => ({ category, lines: list }))
    .sort((a, b) => b.lines.length - a.lines.length || a.category.localeCompare(b.category));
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
export function groupQueue<T extends { status: string; createdAt?: string }>(
  orders: T[],
  job: FloorJob = 'picker',
): QueueLane<T>[] {
  const stages: PickerStage[] = job === 'packer' ? ['PICKING', 'PACKED'] : STAGE_ORDER;
  const lanes: QueueLane<T>[] = [];
  for (const stage of stages) {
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
