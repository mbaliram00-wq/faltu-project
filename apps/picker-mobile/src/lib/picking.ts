/**
 * Picking logic — the operational core.
 *
 * Pure and tested, so the picker's rules live in one place rather than in
 * render code.
 *
 * TRUTHFULNESS — what the backend actually gives us:
 *   ✓ the order's lines (productId, quantity, substituteOfProductId)
 *   ✓ per-product available stock
 *   ✓ Product.barcode (GTIN) + Product.location (shelf) on the catalogue read
 *   ✓ server per-line pickedQty via GET /orders/:id/picklist
 *   ✗ no weighted-goods precision, so quantity is whole units only
 *
 * Everything below is derived from those real inputs. The one judgement it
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
  /** Explicit short-pick lines not already represented by catalogue-short lines. */
  shortPickedLines: number;
  /** Additional units missing beyond the catalogue-predicted shortfall. */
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
  // Inventory availability is SKU-level, not line-level. If the same SKU
  // appears on multiple order lines, allocate its available units across the
  // lines instead of showing the full shelf quantity against every line.
  const remainingByProduct = new Map<string, number>();
  const lines = items.map((it) => {
    const productId = String(it.productId);
    const available = remainingByProduct.has(productId)
      ? remainingByProduct.get(productId) ?? 0
      : Math.max(0, Number(availableOf(productId)) || 0);
    const line = resolveLine(it, () => available);
    // A substituted line is already resolved by a replacement choice. Do not
    // consume the original SKU's shelf availability a second time.
    if (!line.substituted) {
      remainingByProduct.set(productId, Math.max(0, available - line.fulfilable));
    }
    return line;
  });
  const blocked = lines.filter((l) => l.issue === 'OUT_OF_STOCK' || l.issue === 'SHORT');
  const totalUnits = lines.reduce((n, l) => n + l.quantity, 0);
  const fulfilableUnits = lines.reduce((n, l) => n + l.fulfilable, 0);

  let shortPickedLines = 0;
  let shortPickedUnits = 0;
  lines.forEach((line, i) => {
    const record = progress?.[lineKey(line.productId, i)];
    if (!record) return;
    const missing = line.quantity - record.pickedQty;
    // Picklist rows are created with pickedQty=0. Only a reason proves that
    // the picker has finished this line short; otherwise it is still pending.
    if (missing > 0 && record.reason != null) {
      const catalogueShortfall = line.quantity - line.fulfilable;
      // Do not count the same missing units twice when the catalogue already
      // predicted a shortage. Only the additional shelf-vs-system deficit is
      // added to the catalogue shortfall.
      shortPickedUnits += Math.max(0, missing - catalogueShortfall);
      if (line.issue !== 'SHORT' && line.issue !== 'OUT_OF_STOCK') shortPickedLines += 1;
    }
  });

  const reasons: string[] = [];
  if (blocked.length > 0) {
    const units = totalUnits - fulfilableUnits;
    reasons.push(
      `${blocked.length} line${blocked.length === 1 ? '' : 's'} cannot be fulfilled (${units} unit${units === 1 ? '' : 's'} short)`,
    );
  }
  if (shortPickedLines > 0 || shortPickedUnits > 0) {
    const label = shortPickedLines > 0
      ? `${shortPickedLines} additional line${shortPickedLines === 1 ? '' : 's'} picked short`
      : 'Picker-confirmed additional shelf shortfall';
    reasons.push(`${label} (${shortPickedUnits} additional unit${shortPickedUnits === 1 ? '' : 's'} missing)`);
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

// ── Pick progress ───────────────────────────────────────────────────────────
//
// TRUTHFULNESS (rewired): the server owns per-line progress. `GET
// /orders/:id/picklist` returns `pickedQty` per line and `PATCH
// /orders/:id/picklist/item` writes it as an ABSOLUTE value, which makes a retry
// safe and a duplicate scan idempotent. This device keeps no authoritative
// counter — it renders what the server said and survives crash/second device.

/** Stable key for a line within an order. */
export function lineKey(productId: string, index: number): string {
  return `${productId}#${index}`;
}

/** Stable identity for an in-flight write or error on one order line. */
export function pickLineMutationKey(orderId: string, productId: string): string {
  return JSON.stringify([String(orderId), String(productId)]);
}

export interface LineProgress {
  /** Units the picker physically placed in the bag. */
  pickedQty: number;
  /** Why the line ended short, when the picker named a reason. */
  reason?: string | null;
}

/**
 * The server's per-line record. `picked` is redundant with `pickedQty > 0` but
 * the API sends both, so both are read rather than derived.
 */
export interface ServerPickItem {
  id?: string;
  productId: string;
  quantity: number;
  pickedQty: number;
  picked?: boolean;
  reason?: string | null;
}

/**
 * Build the per-line progress map from the server picklist.
 *
 * `lineOrder` is the order's own item order — the picklist rows come back in
 * whatever order Postgres returns, NOT the order's, so keying by the picklist
 * index would attach a count to the wrong line. Each order line claims the
 * first unconsumed picklist row with its productId, which also handles the same
 * product appearing on two lines.
 *
 * A line with no matching row (added after the picklist was built) is left
 * absent, so it reads as PENDING rather than as 0 picked with a stale row.
 */
export function progressFromPicklist(
  lineOrder: { productId: string }[],
  items: ServerPickItem[],
): ProgressMap {
  const remaining = [...items];
  const out: ProgressMap = {};
  lineOrder.forEach((line, i) => {
    const at = remaining.findIndex((it) => String(it.productId) === String(line.productId));
    if (at === -1) return;
    const [row] = remaining.splice(at, 1);
    out[lineKey(String(line.productId), i)] = {
      pickedQty: Math.max(0, Math.floor(Number(row.pickedQty) || 0)),
      reason: row.reason ?? null,
    };
  });
  return out;
}

/** Clamp a picker-entered quantity to [0, needed] for one line. */
export function clampPickedQty(need: number, pickedQty: number): number {
  const max = Math.max(0, Math.floor(need));
  const n = Math.floor(Number(pickedQty));
  if (!Number.isFinite(n)) return 0;
  return Math.min(max, Math.max(0, n));
}

export type ProgressMap = Record<string, LineProgress>;

export type LineState = 'PENDING' | 'DONE' | 'SHORT' | 'EXCESS';

/** Classify one line from what the picker recorded against what was ordered. */
export function lineStateOf(need: number, progress: LineProgress | undefined): LineState {
  if (!progress) return 'PENDING';
  if (progress.pickedQty > need) return 'EXCESS';
  if (progress.pickedQty === need) return 'DONE';
  // A picklist row exists before work starts. A partial/zero quantity is not a
  // short-pick decision until the picker records an explicit reason.
  if (progress.reason != null) return 'SHORT';
  return 'PENDING';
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

/** True only when the server supplied a record for every order line. */
export function hasCompletePickProgress(lines: { productId: string }[], progress: ProgressMap): boolean {
  return keysFor(lines).every((key) => Object.prototype.hasOwnProperty.call(progress, key));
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

// ── Scan confirm ────────────────────────────────────────────────────────────

/** Why a scan did or did not confirm the line the picker is on. */
export type ScanVerdict =
  /** The scanned code belongs to the expected product. */
  | 'MATCH'
  /** The code resolves to a different product in this store. */
  | 'WRONG_PRODUCT'
  /** The code resolves to nothing in this store's catalogue. */
  | 'UNKNOWN'
  /** The expected product has no barcode, so scanning cannot confirm it. */
  | 'NO_BARCODE';

/**
 * Does a scanned code confirm this line?
 *
 * The picker may only mark a line picked when the code identifies the product
 * they were told to pick. Two ways to get there:
 *   - the code equals the expected product's own GTIN, or
 *   - the code resolved to a catalogue product whose id is the expected id.
 * Anything else is WRONG_PRODUCT so the picker is told, not silently charged.
 */
export function scanVerdict(
  scanned: string,
  expected: { productId: string; barcode?: string | null },
  resolvedProductId?: string | null,
): ScanVerdict {
  if (!expected.barcode) return 'NO_BARCODE';
  const code = scanned.trim();
  if (!code) return 'UNKNOWN';
  if (code === String(expected.barcode).trim()) return 'MATCH';
  if (resolvedProductId && String(resolvedProductId) === String(expected.productId)) return 'MATCH';
  return resolvedProductId ? 'WRONG_PRODUCT' : 'UNKNOWN';
}

/**
 * A barcode scan proves one physical unit matches the expected SKU; it does
 * not prove that the whole ordered quantity was picked. Return the next
 * absolute line count, preserving prior server-confirmed units and capping at
 * the order quantity. Short quantities remain an explicit picker decision.
 */
export function scannedQty(need: number, alreadyPicked = 0): number {
  const max = Number.isFinite(need) ? Math.max(0, Math.floor(need)) : 0;
  const current = Number.isFinite(alreadyPicked) ? Math.max(0, Math.floor(alreadyPicked)) : 0;
  return Math.min(max, current + 1);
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
 * Orders that cannot be packed as they stand: a catalogue shortfall, a
 * picker-confirmed short pick, or both. Only orders already in PICKING are
 * substitutable — the server rejects substitution in any other status.
 *
 * `progressOf` supplies the server pick record per order; without it a short
 * pick is invisible here, which would under-report the work.
 */
export function deriveBlockers(
  orders: Order[],
  availableOf: (productId: string) => number,
  progressOf?: (orderId: string) => ProgressMap | undefined,
): Blocker[] {
  const out: Blocker[] = [];
  for (const o of orders) {
    const stage = stageOf(String(o.status));
    if (stage !== 'PICKING' && stage !== 'TO_START') continue;
    const s = summarisePick(o, availableOf, progressOf?.(String(o.id)));
    const blockedLines = s.blocked.length + s.shortPickedLines;
    if (blockedLines === 0) continue;
    out.push({
      orderId: String(o.id),
      orderRef: `#${String(o.id).slice(0, 6).toUpperCase()}`,
      blockedLines,
      shortfallUnits: s.shortfallUnits + s.shortPickedUnits,
      substitutable: stage === 'PICKING',
    });
  }
  // Most short units first — the worst blockage is the one to fix first.
  return out.sort((a, b) => b.shortfallUnits - a.shortfallUnits);
}
