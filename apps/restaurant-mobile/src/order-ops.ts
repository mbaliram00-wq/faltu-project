/**
 * Partner order-board operations that are display-only. The server owns
 * transitions, money and dispatch; these helpers never invent state.
 */
import { paisa } from '@faltu/utils/ui';
import { bucketOf } from './labels';

export type OrderLane = 'new' | 'accepted' | 'preparing' | 'ready' | 'picked' | 'cancelled';

/** An authorized empty board is meaningful even while unrelated reads are pending. */
export function orderBoardEmptyState(
  board: 'unknown' | 'confirmed' | 'unavailable',
  refreshing: boolean,
  filtered: boolean,
): 'loading' | 'unavailable' | 'filtered' | 'empty' {
  if (board !== 'confirmed') return refreshing ? 'loading' : 'unavailable';
  return filtered ? 'filtered' : 'empty';
}

/** Display SLA only when the order, selection and loaded store all agree. */
export function orderSlaMinutes(orderStoreId: string | null | undefined, selectedStoreId: string, store: { id: string; slaMinutes?: number | null } | null): number {
  if (!selectedStoreId || orderStoreId !== selectedStoreId || store?.id !== selectedStoreId) return 0;
  const sla = store.slaMinutes;
  return typeof sla === 'number' && Number.isFinite(sla) && sla > 0 ? sla : 0;
}

/** Explicit board lanes. `ready` includes ASSIGNED until physical pickup; `picked` starts at PICKED_UP. */
export function laneOf(status: string): OrderLane | null {
  switch (bucketOf(status)) {
    case 'NEW':
      return 'new';
    case 'ACCEPTED':
      return 'accepted';
    case 'PREPARING':
      return 'preparing';
    case 'READY':
      return 'ready';
    case 'HANDED_OFF':
      return 'picked';
    case 'CANCELLED':
      return 'cancelled';
    default:
      return null;
  }
}

export function inLane(status: string, lane: OrderLane): boolean {
  return laneOf(status) === lane;
}

export interface PaymentSummary {
  /** Payment method / COD state the partner may see. Never a PSP claim. */
  label: string;
  detail: string;
  tone: 'info' | 'warning' | 'success' | 'error';
}

/**
 * Partner reads cannot call /payments/* (canViewPayment excludes partners).
 * Derive only from the order row: method, COD status and COD due.
 *
 * The server's `CodStatus` enum is the contract — every value below maps to
 * exactly one, and unknown values fall through to UNPAID rather than being
 * guessed as collected. Partner can never mark COD collected; the rider/ops
 * seam owns that (POST /orders/:id/cod/collect), so this is display-only.
 */
export function paymentSummary(o: {
  paymentMethod?: unknown;
  codStatus?: unknown;
  codDuePaisa?: unknown;
  codCollectedPaisa?: unknown;
}): PaymentSummary {
  const method = String(o.paymentMethod ?? 'PREPAID').toUpperCase();
  if (method !== 'COD') return { label: 'Prepaid', detail: '', tone: 'info' };
  const status = String(o.codStatus ?? 'UNPAID').toUpperCase();
  // `COLLECTED` is the older row wording for a fully-collected COD order; the
  // durable enum is PAID. Treat both as collected so old rows still render.
  const collectedStatus = status === 'COLLECTED' ? 'PAID' : status;
  const due = typeof o.codDuePaisa === 'number' && o.codDuePaisa > 0 ? Math.round(o.codDuePaisa) : 0;
  const collected =
    typeof o.codCollectedPaisa === 'number' && o.codCollectedPaisa > 0 ? Math.round(o.codCollectedPaisa) : 0;
  switch (collectedStatus) {
    case 'PAID':
      return { label: 'Cash collected', detail: '', tone: 'success' };
    case 'PARTIAL':
      return {
        label: 'Cash partially collected',
        detail: `${paisa(collected)} / ${paisa(due)}`,
        tone: 'warning',
      };
    case 'RECONCILIATION_REQUIRED':
      return { label: 'COD needs reconciliation', detail: '', tone: 'error' };
    case 'FAILED':
      return { label: 'COD collection failed', detail: '', tone: 'error' };
    case 'PENDING':
      return { label: 'Cash on delivery', detail: due > 0 ? paisa(due) : 'Collect cash', tone: 'warning' };
    case 'NONE':
      return method === 'COD'
        ? { label: 'Cash on delivery', detail: due > 0 ? paisa(due) : 'Collect cash', tone: 'warning' }
        : { label: 'Prepaid', detail: '', tone: 'info' };
    default:
      // UNPAID and any unknown status: cash is still owed, never assumed collected.
      return { label: 'Cash on delivery', detail: due > 0 ? paisa(due) : 'Collect cash', tone: 'warning' };
  }
}

/** Outstanding COD the partner can see but cannot mark collected. */
export function codOutstandingPaisa(o: {
  codDuePaisa?: unknown;
  codCollectedPaisa?: unknown;
}): number {
  const due = typeof o.codDuePaisa === 'number' ? Math.round(o.codDuePaisa) : 0;
  const collected = typeof o.codCollectedPaisa === 'number' ? Math.round(o.codCollectedPaisa) : 0;
  return Math.max(0, due - collected);
}

/**
 * Prep target from the server timer (`prepStartedAt + prepMinutes`). Empty
 * until preparation starts — a New order has an SLA, not a prep deadline.
 */
export function prepDeadline(
  o: { prepStartedAt?: unknown; prepMinutes?: unknown },
  now: number,
): { kind: 'ok' | 'over' | 'none'; label: string; minutes: number } {
  const start = typeof o.prepStartedAt === 'string' ? Date.parse(o.prepStartedAt) : NaN;
  const mins =
    typeof o.prepMinutes === 'number' && Number.isFinite(o.prepMinutes) && o.prepMinutes > 0
      ? Math.round(o.prepMinutes)
      : 0;
  if (!Number.isFinite(start) || mins <= 0) return { kind: 'none', label: '', minutes: 0 };
  const target = start + mins * 60_000;
  const lateMin = Math.max(1, Math.ceil((now - target) / 60_000));
  if (now >= target) return { kind: 'over', label: `Prep late ${lateMin}m`, minutes: lateMin };
  const left = Math.max(1, Math.ceil((target - now) / 60_000));
  return { kind: 'ok', label: `Prep in ${left}m`, minutes: left };
}

/** Settlement breakdown the API actually exposes. No invented line items. */
export function settlementLines(s: {
  grossPaisa?: unknown;
  deductionsPaisa?: unknown;
  netPaisa?: unknown;
}): { label: string; paisa: number }[] {
  const amount = (v: unknown): number =>
    typeof v === 'number' && Number.isFinite(v) ? Math.round(v) : 0;
  return [
    { label: 'Gross', paisa: amount(s.grossPaisa) },
    { label: 'Deductions', paisa: -Math.abs(amount(s.deductionsPaisa)) },
    { label: 'Net', paisa: amount(s.netPaisa) },
  ];
}

/** Prefill for a store support case; the partner still submits it. */
export function orderSupportDraft(o: {
  id: string | number;
  status?: unknown;
  totalPaisa?: unknown;
}): { subject: string; message: string } {
  const id = String(o.id);
  const shortId = id.slice(0, 8);
  const total = typeof o.totalPaisa === 'number' ? paisa(o.totalPaisa) : '—';
  return {
    subject: `Order ${shortId} — support`,
    message: `Please check order ${id}.\nStatus: ${String(o.status ?? 'unknown')}\nTotal: ${total}`,
  };
}

/**
 * Only http(s) or API-relative paths reach an Image. Rejects `javascript:`
 * and other schemes before the URL is saved or rendered.
 */
export function imagePreviewUri(value: string): string | null {
  const t = value.trim();
  if (!t) return null;
  if (/^https?:\/\//i.test(t)) return t;
  if (t.startsWith('/')) return t;
  return null;
}

/** Whether the store staff may issue a pickup handover code for this order.
 *  The server allows issuance only when `canTransition(status, 'PICKED_UP')`,
 *  i.e. the order must be ASSIGNED. PACKED orders must first be assigned. */
export function handoverEligible(status: unknown): boolean {
  const s = String(status ?? '').toUpperCase();
  return s === 'ASSIGNED';
}

/** Normalize a handover code for display — uppercase, no whitespace, never logged. */
export function handoverCodeDisplay(code: unknown): string {
  return String(code ?? '').trim().toUpperCase();
}

/** Server-issued handover proof stays in memory and is displayable only until expiry. */
export interface HandoverDisplayCode {
  code: string;
  expiresAt: string;
}

export function activeHandoverCode(value: HandoverDisplayCode | undefined, nowMs = Date.now()): boolean {
  if (!value || !/^[A-Z0-9]{6}$/.test(value.code)) return false;
  const expiry = Date.parse(value.expiresAt);
  return Number.isFinite(expiry) && expiry > nowMs;
}

/** Conservative client rollout gate: do not opt into context-targeted flags. */
export function restaurantHandoverFlagEnabled(flag: unknown): boolean {
  if (!flag || typeof flag !== 'object' || Array.isArray(flag)) return false;
  const f = flag as Record<string, unknown>;
  if (f['enabled'] !== true || f['killSwitch'] === true) return false;
  if (f['rolloutPercentage'] !== undefined && f['rolloutPercentage'] !== 100) return false;
  if (f['afterDate'] !== undefined && f['afterDate'] !== null) return false;
  return !['userIds', 'cohorts', 'devices', 'geoAreas'].some((key) => {
    const targets = f[key];
    return targets !== undefined && targets !== null && (!Array.isArray(targets) || targets.length > 0);
  });
}

/** Optional partner prep declaration on accept (server allows 1–180). */
export function parsePrepMinutes(raw: string): { minutes: number | null; error: string | null } {
  const t = raw.trim();
  if (!t) return { minutes: null, error: null };
  const n = Number(t);
  if (!Number.isInteger(n) || n < 1 || n > 180) {
    return { minutes: null, error: 'Prep time must be 1–180 minutes' };
  }
  return { minutes: n, error: null };
}
