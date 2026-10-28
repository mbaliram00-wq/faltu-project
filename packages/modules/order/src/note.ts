/** Stage 20 lite: delivery notes — Redis `faltu:order:note:{orderId}` + memory fallback. */

import type { TtlStringKv } from '@faltu/utils/kv';

/**
 * Note/cancel/reason store. `del` is optional (rating-shaped adapters omit it):
 * MAC resolution is the only writer that removes a key, and its in-memory
 * entry is cleared regardless — Redis keeps the flag until the TTL laps.
 */
export type NoteKv = TtlStringKv & { del?: (key: string) => Promise<void> };

const KEY = (orderId: string) => `faltu:order:note:${orderId}`;
const CANCEL_KEY = (orderId: string) => `faltu:order:cancel-reason:${orderId}`;
/** Merchant-agreed cancel request (Mode F) — PENDING until the kitchen answers. */
const MAC_KEY = (orderId: string) => `faltu:order:mac:${orderId}`;
const RETURN_KEY = (orderId: string) => `faltu:order:return-reason:${orderId}`;
const TIP_EXTRA_KEY = (orderId: string) => `faltu:order:tip-extra:${orderId}`;
/** Keep notes for ~30 days (long enough for returns window + disputes). */
const TTL_SEC = 30 * 24 * 60 * 60;

export const MAX_DELIVERY_NOTE_LEN = 200;
/** Stage 29: cancel reason max length. */
export const MAX_CANCEL_REASON_LEN = 200;
/** Stage 32: return reason max length. */
export const MAX_RETURN_REASON_LEN = 500;
export const MAX_RETURN_EVIDENCE_COUNT = 4;
export const MAX_RETURN_EVIDENCE_LEN = 500;

/** Stage 31: structured cancel codes. */
export const CANCEL_REASON_CODES = [
  'CHANGED_MIND',
  'FOUND_CHEAPER',
  'TOO_SLOW',
  'DUPLICATE',
  'OTHER',
] as const;

export type CancelReasonCode = (typeof CANCEL_REASON_CODES)[number];

/**
 * Merchant (restaurant) refusal of a live order. Distinct from buyer cancel
 * codes: an IOOS reject carries the item ids the kitchen cannot cook.
 */
export const MERCHANT_REJECT_CODES = ['IOOS', 'KITCHEN_CLOSED', 'TOO_BUSY', 'OTHER'] as const;

export type MerchantRejectCode = (typeof MERCHANT_REJECT_CODES)[number];

export function isMerchantRejectCode(raw: string): raw is MerchantRejectCode {
  return (MERCHANT_REJECT_CODES as readonly string[]).includes(raw);
}

export function merchantRejectLabel(code: MerchantRejectCode): string {
  switch (code) {
    case 'IOOS':
      return 'Item unavailable';
    case 'KITCHEN_CLOSED':
      return 'Kitchen closed';
    case 'TOO_BUSY':
      return 'Too busy';
    case 'OTHER':
      return 'Other';
  }
}

export interface CancelReasonMeta {
  code: CancelReasonCode | null;
  reason: string | null;
}

/** Stage 32: structured return codes. */
export const RETURN_REASON_CODES = [
  'DAMAGED',
  'WRONG_ITEM',
  'EXPIRED',
  'QUALITY',
  'OTHER',
  'UNDERWEIGHT',
  'MISSING',
] as const;

export type ReturnReasonCode = (typeof RETURN_REASON_CODES)[number];

export interface ReturnReasonMeta {
  code: ReturnReasonCode | null;
  reason: string | null;
  /** Buyer-supplied evidence (image URLs) attached to the return request. */
  evidence: string[];
}

/** Stage 38: structured delivery note types. */
export const DELIVERY_NOTE_CODES = [
  'LEAVE_AT_DOOR',
  'CALL_ON_ARRIVAL',
  'DO_NOT_RING',
  'OTHER',
] as const;

export type DeliveryNoteCode = (typeof DELIVERY_NOTE_CODES)[number];

export interface DeliveryNoteMeta {
  code: DeliveryNoteCode | null;
  note: string | null;
}

const mem = new Map<string, DeliveryNoteMeta>();
const cancelMem = new Map<string, CancelReasonMeta>();
const returnMem = new Map<string, ReturnReasonMeta>();
/** Stage 40: post-delivery tip add-on (paisa). */
// shortcut: tip extras live in memory/Redis only — not charged via PSP or
// persisted to Postgres; lost on Redis restart. Upgrade to a durable column
// on Order when tips become billable revenue.
const tipExtraMem = new Map<string, number>();

export function isDeliveryNoteCode(raw: string): raw is DeliveryNoteCode {
  return (DELIVERY_NOTE_CODES as readonly string[]).includes(raw);
}

export function deliveryNoteLabel(code: DeliveryNoteCode | null): string | null {
  switch (code) {
    case 'LEAVE_AT_DOOR':
      return 'Leave at door';
    case 'CALL_ON_ARRIVAL':
      return 'Call on arrival';
    case 'DO_NOT_RING':
      return 'Do not ring';
    case 'OTHER':
      return 'Other';
    default:
      return null;
  }
}

/** Display: free-text wins, else code label. */
export function formatDeliveryNote(meta: DeliveryNoteMeta | null): string | null {
  if (!meta) return null;
  if (meta.note) return meta.note;
  return deliveryNoteLabel(meta.code);
}

export function normalizeDeliveryNoteMeta(input: {
  note?: string | null;
  code?: string | null;
}): DeliveryNoteMeta | null {
  let code: DeliveryNoteCode | null = null;
  if (input.code !== undefined && input.code !== null && String(input.code).trim()) {
    const c = String(input.code).trim().toUpperCase();
    if (!isDeliveryNoteCode(c)) {
      throw Object.assign(new Error(`invalid delivery note code: ${c}`), { statusCode: 400 });
    }
    code = c;
  }
  const note = normalizeDeliveryNote(input.note);
  if (!code && !note) return null;
  return { code, note };
}

function parseDeliveryNoteMeta(raw: string | null): DeliveryNoteMeta | null {
  if (!raw) return null;
  try {
    if (raw.startsWith('{')) {
      const data = JSON.parse(raw) as { code?: string; note?: string };
      const code =
        data.code && isDeliveryNoteCode(String(data.code))
          ? (String(data.code) as DeliveryNoteCode)
          : null;
      const note =
        data.note != null && String(data.note).trim()
          ? String(data.note).trim().slice(0, MAX_DELIVERY_NOTE_LEN)
          : null;
      if (!code && !note) return null;
      return { code, note };
    }
  } catch {
    /* plain text (Stage 20/33) */
  }
  return { code: null, note: raw };
}

export function isCancelReasonCode(raw: string): raw is CancelReasonCode {
  return (CANCEL_REASON_CODES as readonly string[]).includes(raw);
}

export function cancelReasonLabel(code: CancelReasonCode | null): string | null {
  switch (code) {
    case 'CHANGED_MIND':
      return 'Changed mind';
    case 'FOUND_CHEAPER':
      return 'Found cheaper';
    case 'TOO_SLOW':
      return 'Taking too long';
    case 'DUPLICATE':
      return 'Duplicate order';
    case 'OTHER':
      return 'Other';
    default:
      return null;
  }
}

/** Human display: free-text wins, else code label. */
export function formatCancelReason(meta: CancelReasonMeta | null): string | null {
  if (!meta) return null;
  if (meta.reason) return meta.reason;
  return cancelReasonLabel(meta.code);
}

export function normalizeDeliveryNote(raw: string | undefined | null): string | null {
  if (raw === undefined || raw === null) return null;
  const note = String(raw).trim();
  if (!note) return null;
  if (note.length > MAX_DELIVERY_NOTE_LEN) {
    throw Object.assign(new Error(`deliveryNote must be ≤ ${MAX_DELIVERY_NOTE_LEN} characters`), {
      statusCode: 400,
      // AppError shape picked up by tests via badRequest in service layer
    });
  }
  return note;
}

export async function readDeliveryNoteMeta(
  orderId: string,
  kv?: NoteKv,
): Promise<DeliveryNoteMeta | null> {
  if (kv) {
    try {
      const raw = await kv.get(KEY(orderId));
      if (raw != null && raw !== '') {
        const meta = parseDeliveryNoteMeta(raw);
        if (meta) {
          mem.set(orderId, meta);
          return meta;
        }
      }
    } catch {
      /* fall through */
    }
  }
  return mem.get(orderId) ?? null;
}

/** Display string (free-text or code label). Backward-compatible with Stage 20/33. */
export async function readDeliveryNote(
  orderId: string,
  kv?: NoteKv,
): Promise<string | null> {
  return formatDeliveryNote(await readDeliveryNoteMeta(orderId, kv));
}

export async function saveDeliveryNoteMeta(
  orderId: string,
  meta: DeliveryNoteMeta,
  kv?: NoteKv,
): Promise<DeliveryNoteMeta> {
  mem.set(orderId, meta);
  if (kv) {
    try {
      // Prefer JSON so Stage 38 codes survive; plain note-only still uses JSON for consistency.
      await kv.set(KEY(orderId), JSON.stringify(meta), TTL_SEC);
    } catch {
      /* memory still holds */
    }
  }
  return meta;
}

/** Stage 20/33: save free-text only (no code). */
export async function saveDeliveryNote(
  orderId: string,
  note: string,
  kv?: NoteKv,
): Promise<string> {
  await saveDeliveryNoteMeta(orderId, { code: null, note }, kv);
  return note;
}

/** Stage 33: clear delivery note (empty PATCH body / clear action). */
export async function clearDeliveryNote(orderId: string, kv?: NoteKv): Promise<void> {
  mem.delete(orderId);
  if (kv) {
    try {
      // Empty string → read path treats as missing
      await kv.set(KEY(orderId), '', TTL_SEC);
    } catch {
      /* memory already cleared */
    }
  }
}

/**
 * Stage 33: statuses where buyer may still edit the delivery note
 * (pre-rider-dispatch — up through PACKED).
 */
export const NOTE_EDITABLE_STATUSES = [
  'CREATED',
  'PENDING_PAYMENT',
  'PAYMENT_CONFIRMED',
  'STORE_ACCEPTED',
  'PICKING',
  'PACKED',
] as const;

export function isNoteEditableStatus(status: string): boolean {
  return (NOTE_EDITABLE_STATUSES as readonly string[]).includes(status);
}

export function normalizeCancelReason(raw: string | undefined | null): string | null {
  if (raw === undefined || raw === null) return null;
  const note = String(raw).trim();
  if (!note) return null;
  if (note.length > MAX_CANCEL_REASON_LEN) {
    throw Object.assign(
      new Error(`cancel reason must be ≤ ${MAX_CANCEL_REASON_LEN} characters`),
      { statusCode: 400 },
    );
  }
  return note;
}

export function normalizeCancelMeta(input: {
  reason?: string | null;
  code?: string | null;
}): CancelReasonMeta | null {
  let code: CancelReasonCode | null = null;
  if (input.code !== undefined && input.code !== null && String(input.code).trim()) {
    const c = String(input.code).trim().toUpperCase();
    if (!isCancelReasonCode(c)) {
      throw Object.assign(new Error(`invalid cancel code: ${c}`), { statusCode: 400 });
    }
    code = c;
  }
  const reason = normalizeCancelReason(input.reason);
  if (!code && !reason) return null;
  return { code, reason };
}

function parseCancelMeta(raw: string | null): CancelReasonMeta | null {
  if (!raw) return null;
  try {
    // Stage 31 JSON shape
    if (raw.startsWith('{')) {
      const data = JSON.parse(raw) as { code?: string; reason?: string };
      const code =
        data.code && isCancelReasonCode(String(data.code))
          ? (String(data.code) as CancelReasonCode)
          : null;
      const reason =
        data.reason != null && String(data.reason).trim()
          ? String(data.reason).trim().slice(0, MAX_CANCEL_REASON_LEN)
          : null;
      if (!code && !reason) return null;
      return { code, reason };
    }
  } catch {
    /* fall through to plain string (Stage 29) */
  }
  // Stage 29 plain text
  return { code: null, reason: raw };
}

export async function readCancelMeta(
  orderId: string,
  kv?: NoteKv,
): Promise<CancelReasonMeta | null> {
  if (kv) {
    try {
      const raw = await kv.get(CANCEL_KEY(orderId));
      if (raw != null && raw !== '') {
        const meta = parseCancelMeta(raw);
        if (meta) {
          cancelMem.set(orderId, meta);
          return meta;
        }
      }
    } catch {
      /* fall through */
    }
  }
  return cancelMem.get(orderId) ?? null;
}

/** @deprecated use readCancelMeta; returns display string for timeline. */
export async function readCancelReason(
  orderId: string,
  kv?: NoteKv,
): Promise<string | null> {
  return formatCancelReason(await readCancelMeta(orderId, kv));
}

export async function saveCancelMeta(
  orderId: string,
  meta: CancelReasonMeta,
  kv?: NoteKv,
): Promise<CancelReasonMeta> {
  cancelMem.set(orderId, meta);
  if (kv) {
    try {
      await kv.set(CANCEL_KEY(orderId), JSON.stringify(meta), TTL_SEC);
    } catch {
      /* memory still holds */
    }
  }
  return meta;
}

/** @deprecated use saveCancelMeta */
export async function saveCancelReason(
  orderId: string,
  reason: string,
  kv?: NoteKv,
): Promise<string> {
  await saveCancelMeta(orderId, { code: null, reason }, kv);
  return reason;
}

// ── Merchant-agreed cancel (Mode F) ─────────────────────────────────

const macMem = new Map<string, string>();

/**
 * Mark a cancel request as waiting on the merchant. Value is the buyer's reason
 * so the kitchen board can show it. Clearing the key resolves the request.
 */
export async function saveMacPending(
  orderId: string,
  reason: string,
  kv?: NoteKv,
): Promise<void> {
  macMem.set(orderId, reason);
  if (kv) {
    try {
      await kv.set(MAC_KEY(orderId), reason, TTL_SEC);
    } catch {
      /* memory still holds */
    }
  }
}

/** The buyer's reason when a merchant-agreed cancel is pending, else null. */
export async function readMacPending(orderId: string, kv?: NoteKv): Promise<string | null> {
  if (kv) {
    try {
      const raw = await kv.get(MAC_KEY(orderId));
      if (raw != null) return raw;
    } catch {
      /* fall through */
    }
  }
  return macMem.get(orderId) ?? null;
}

export async function clearMacPending(orderId: string, kv?: NoteKv): Promise<void> {
  macMem.delete(orderId);
  if (kv?.del) {
    try {
      await kv.del(MAC_KEY(orderId));
    } catch {
      /* best-effort */
    }
  }
}

// ── Stage 32 return reason ──────────────────────────────────────────

export function isReturnReasonCode(raw: string): raw is ReturnReasonCode {
  return (RETURN_REASON_CODES as readonly string[]).includes(raw);
}

export function returnReasonLabel(code: ReturnReasonCode | null): string | null {
  switch (code) {
    case 'DAMAGED':
      return 'Damaged';
    case 'WRONG_ITEM':
      return 'Wrong item';
    case 'EXPIRED':
      return 'Expired / spoilt';
    case 'QUALITY':
      return 'Quality issue';
    case 'UNDERWEIGHT':
      return 'Underweight';
    case 'MISSING':
      return 'Missing item';
    case 'OTHER':
      return 'Other';
    default:
      return null;
  }
}

export function formatReturnReason(meta: ReturnReasonMeta | null): string | null {
  if (!meta) return null;
  if (meta.reason) return meta.reason;
  return returnReasonLabel(meta.code);
}

export function normalizeReturnMeta(input: {
  reason?: string | null;
  code?: string | null;
  evidence?: string[];
  /** D.1: forensics photo URL — persisted as the leading evidence entry. */
  photoUrl?: string;
}): ReturnReasonMeta | null {
  let code: ReturnReasonCode | null = null;
  if (input.code !== undefined && input.code !== null && String(input.code).trim()) {
    const c = String(input.code).trim().toUpperCase();
    if (!isReturnReasonCode(c)) {
      throw Object.assign(new Error(`invalid return code: ${c}`), { statusCode: 400 });
    }
    code = c;
  }
  let reason: string | null = null;
  if (input.reason !== undefined && input.reason !== null) {
    const note = String(input.reason).trim();
    if (note) {
      if (note.length > MAX_RETURN_REASON_LEN) {
        throw Object.assign(
          new Error(`return reason must be ≤ ${MAX_RETURN_REASON_LEN} characters`),
          { statusCode: 400 },
        );
      }
      reason = note;
    }
  }
  const photo = input.photoUrl !== undefined && input.photoUrl !== null ? String(input.photoUrl).trim().slice(0, MAX_RETURN_EVIDENCE_LEN) : '';
  const evidence = normalizeEvidence(photo ? [photo, ...(input.evidence ?? [])] : input.evidence);
  if (!code && !reason && evidence.length === 0) return null;
  return { code, reason, evidence };
}

/** Trim, drop empties, cap at MAX_RETURN_EVIDENCE_COUNT × MAX_RETURN_EVIDENCE_LEN. */
function normalizeEvidence(raw: unknown[] | undefined): string[] {
  return (raw ?? [])
    .map((u) => String(u).trim())
    .filter((u) => u.length > 0)
    .slice(0, MAX_RETURN_EVIDENCE_COUNT)
    .map((u) => u.slice(0, MAX_RETURN_EVIDENCE_LEN));
}

function parseReturnMeta(raw: string | null): ReturnReasonMeta | null {
  if (!raw) return null;
  try {
    if (raw.startsWith('{')) {
      const data = JSON.parse(raw) as { code?: string; reason?: string; evidence?: string[] };
      const code =
        data.code && isReturnReasonCode(String(data.code))
          ? (String(data.code) as ReturnReasonCode)
          : null;
      const reason =
        data.reason != null && String(data.reason).trim()
          ? String(data.reason).trim().slice(0, MAX_RETURN_REASON_LEN)
          : null;
      const evidence = Array.isArray(data.evidence) ? normalizeEvidence(data.evidence) : [];
      if (!code && !reason && evidence.length === 0) return null;
      return { code, reason, evidence };
    }
  } catch {
    /* plain text */
  }
  return { code: null, reason: raw, evidence: [] };
}

export async function readReturnMeta(
  orderId: string,
  kv?: NoteKv,
): Promise<ReturnReasonMeta | null> {
  if (kv) {
    try {
      const raw = await kv.get(RETURN_KEY(orderId));
      if (raw != null && raw !== '') {
        const meta = parseReturnMeta(raw);
        if (meta) {
          returnMem.set(orderId, meta);
          return meta;
        }
      }
    } catch {
      /* fall through */
    }
  }
  return returnMem.get(orderId) ?? null;
}

export async function saveReturnMeta(
  orderId: string,
  meta: ReturnReasonMeta,
  kv?: NoteKv,
): Promise<ReturnReasonMeta> {
  returnMem.set(orderId, meta);
  if (kv) {
    try {
      await kv.set(RETURN_KEY(orderId), JSON.stringify(meta), TTL_SEC);
    } catch {
      /* memory still holds */
    }
  }
  return meta;
}

/** Stage 40: post-delivery tip add-on (ledger/ops only; not PSP recapture). */
export async function readTipExtra(
  orderId: string,
  kv?: NoteKv,
): Promise<number | null> {
  if (kv) {
    try {
      const raw = await kv.get(TIP_EXTRA_KEY(orderId));
      if (raw != null && raw !== '') {
        const n = Number(raw);
        if (Number.isInteger(n) && n > 0) {
          tipExtraMem.set(orderId, n);
          return n;
        }
      }
    } catch {
      /* fall through */
    }
  }
  return tipExtraMem.get(orderId) ?? null;
}

export async function saveTipExtra(
  orderId: string,
  tipPaisa: number,
  kv?: NoteKv,
): Promise<number> {
  tipExtraMem.set(orderId, tipPaisa);
  if (kv) {
    try {
      await kv.set(TIP_EXTRA_KEY(orderId), String(tipPaisa), TTL_SEC);
    } catch {
      /* memory still holds */
    }
  }
  return tipPaisa;
}

/** Stage 56: remove post-delivery tip add-on. */
export async function clearTipExtra(
  orderId: string,
  kv?: NoteKv,
): Promise<void> {
  tipExtraMem.delete(orderId);
  if (kv) {
    try {
      // Empty → read path treats as missing
      await kv.set(TIP_EXTRA_KEY(orderId), '', TTL_SEC);
    } catch {
      /* memory already cleared */
    }
  }
}

/** Test helper. */
export function clearMemoryNotes(): void {
  mem.clear();
  cancelMem.clear();
  returnMem.clear();
  tipExtraMem.clear();
}
