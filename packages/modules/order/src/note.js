/** Stage 20 lite: delivery notes — Redis `faltu:order:note:{orderId}` + memory fallback. */
const KEY = (orderId) => `faltu:order:note:${orderId}`;
const CANCEL_KEY = (orderId) => `faltu:order:cancel-reason:${orderId}`;
/** Merchant-agreed cancel request (Mode F) — PENDING until the kitchen answers. */
const MAC_KEY = (orderId) => `faltu:order:mac:${orderId}`;
const RETURN_KEY = (orderId) => `faltu:order:return-reason:${orderId}`;
const TIP_EXTRA_KEY = (orderId) => `faltu:order:tip-extra:${orderId}`;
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
];
/**
 * Merchant (restaurant) refusal of a live order. Distinct from buyer cancel
 * codes: an IOOS reject carries the item ids the kitchen cannot cook.
 */
export const MERCHANT_REJECT_CODES = ['IOOS', 'KITCHEN_CLOSED', 'TOO_BUSY', 'OTHER'];
export function isMerchantRejectCode(raw) {
    return MERCHANT_REJECT_CODES.includes(raw);
}
export function merchantRejectLabel(code) {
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
/** Stage 32: structured return codes. */
export const RETURN_REASON_CODES = [
    'DAMAGED',
    'WRONG_ITEM',
    'EXPIRED',
    'QUALITY',
    'OTHER',
    'UNDERWEIGHT',
    'MISSING',
];
/** Stage 38: structured delivery note types. */
export const DELIVERY_NOTE_CODES = [
    'LEAVE_AT_DOOR',
    'CALL_ON_ARRIVAL',
    'DO_NOT_RING',
    'OTHER',
];
const mem = new Map();
const cancelMem = new Map();
const returnMem = new Map();
/** Stage 40: post-delivery tip add-on (paisa). */
const tipExtraMem = new Map();
export function isDeliveryNoteCode(raw) {
    return DELIVERY_NOTE_CODES.includes(raw);
}
export function deliveryNoteLabel(code) {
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
export function formatDeliveryNote(meta) {
    if (!meta)
        return null;
    if (meta.note)
        return meta.note;
    return deliveryNoteLabel(meta.code);
}
export function normalizeDeliveryNoteMeta(input) {
    let code = null;
    if (input.code !== undefined && input.code !== null && String(input.code).trim()) {
        const c = String(input.code).trim().toUpperCase();
        if (!isDeliveryNoteCode(c)) {
            throw Object.assign(new Error(`invalid delivery note code: ${c}`), { statusCode: 400 });
        }
        code = c;
    }
    const note = normalizeDeliveryNote(input.note);
    if (!code && !note)
        return null;
    return { code, note };
}
function parseDeliveryNoteMeta(raw) {
    if (!raw)
        return null;
    try {
        if (raw.startsWith('{')) {
            const data = JSON.parse(raw);
            const code = data.code && isDeliveryNoteCode(String(data.code))
                ? String(data.code)
                : null;
            const note = data.note != null && String(data.note).trim()
                ? String(data.note).trim().slice(0, MAX_DELIVERY_NOTE_LEN)
                : null;
            if (!code && !note)
                return null;
            return { code, note };
        }
    }
    catch {
        /* plain text (Stage 20/33) */
    }
    return { code: null, note: raw };
}
export function isCancelReasonCode(raw) {
    return CANCEL_REASON_CODES.includes(raw);
}
export function cancelReasonLabel(code) {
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
export function formatCancelReason(meta) {
    if (!meta)
        return null;
    if (meta.reason)
        return meta.reason;
    return cancelReasonLabel(meta.code);
}
export function normalizeDeliveryNote(raw) {
    if (raw === undefined || raw === null)
        return null;
    const note = String(raw).trim();
    if (!note)
        return null;
    if (note.length > MAX_DELIVERY_NOTE_LEN) {
        throw Object.assign(new Error(`deliveryNote must be ≤ ${MAX_DELIVERY_NOTE_LEN} characters`), {
            statusCode: 400,
            // AppError shape picked up by tests via badRequest in service layer
        });
    }
    return note;
}
export async function readDeliveryNoteMeta(orderId, kv) {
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
        }
        catch {
            /* fall through */
        }
    }
    return mem.get(orderId) ?? null;
}
/** Display string (free-text or code label). Backward-compatible with Stage 20/33. */
export async function readDeliveryNote(orderId, kv) {
    return formatDeliveryNote(await readDeliveryNoteMeta(orderId, kv));
}
export async function saveDeliveryNoteMeta(orderId, meta, kv) {
    mem.set(orderId, meta);
    if (kv) {
        try {
            // Prefer JSON so Stage 38 codes survive; plain note-only still uses JSON for consistency.
            await kv.set(KEY(orderId), JSON.stringify(meta), TTL_SEC);
        }
        catch {
            /* memory still holds */
        }
    }
    return meta;
}
/** Stage 20/33: save free-text only (no code). */
export async function saveDeliveryNote(orderId, note, kv) {
    await saveDeliveryNoteMeta(orderId, { code: null, note }, kv);
    return note;
}
/** Stage 33: clear delivery note (empty PATCH body / clear action). */
export async function clearDeliveryNote(orderId, kv) {
    mem.delete(orderId);
    if (kv) {
        try {
            // Empty string → read path treats as missing
            await kv.set(KEY(orderId), '', TTL_SEC);
        }
        catch {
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
];
export function isNoteEditableStatus(status) {
    return NOTE_EDITABLE_STATUSES.includes(status);
}
export function normalizeCancelReason(raw) {
    if (raw === undefined || raw === null)
        return null;
    const note = String(raw).trim();
    if (!note)
        return null;
    if (note.length > MAX_CANCEL_REASON_LEN) {
        throw Object.assign(new Error(`cancel reason must be ≤ ${MAX_CANCEL_REASON_LEN} characters`), { statusCode: 400 });
    }
    return note;
}
export function normalizeCancelMeta(input) {
    let code = null;
    if (input.code !== undefined && input.code !== null && String(input.code).trim()) {
        const c = String(input.code).trim().toUpperCase();
        if (!isCancelReasonCode(c)) {
            throw Object.assign(new Error(`invalid cancel code: ${c}`), { statusCode: 400 });
        }
        code = c;
    }
    const reason = normalizeCancelReason(input.reason);
    if (!code && !reason)
        return null;
    return { code, reason };
}
function parseCancelMeta(raw) {
    if (!raw)
        return null;
    try {
        // Stage 31 JSON shape
        if (raw.startsWith('{')) {
            const data = JSON.parse(raw);
            const code = data.code && isCancelReasonCode(String(data.code))
                ? String(data.code)
                : null;
            const reason = data.reason != null && String(data.reason).trim()
                ? String(data.reason).trim().slice(0, MAX_CANCEL_REASON_LEN)
                : null;
            if (!code && !reason)
                return null;
            return { code, reason };
        }
    }
    catch {
        /* fall through to plain string (Stage 29) */
    }
    // Stage 29 plain text
    return { code: null, reason: raw };
}
export async function readCancelMeta(orderId, kv) {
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
        }
        catch {
            /* fall through */
        }
    }
    return cancelMem.get(orderId) ?? null;
}
/** @deprecated use readCancelMeta; returns display string for timeline. */
export async function readCancelReason(orderId, kv) {
    return formatCancelReason(await readCancelMeta(orderId, kv));
}
export async function saveCancelMeta(orderId, meta, kv) {
    cancelMem.set(orderId, meta);
    if (kv) {
        try {
            await kv.set(CANCEL_KEY(orderId), JSON.stringify(meta), TTL_SEC);
        }
        catch {
            /* memory still holds */
        }
    }
    return meta;
}
/** @deprecated use saveCancelMeta */
export async function saveCancelReason(orderId, reason, kv) {
    await saveCancelMeta(orderId, { code: null, reason }, kv);
    return reason;
}
// ── Merchant-agreed cancel (Mode F) ─────────────────────────────────
const macMem = new Map();
/**
 * Mark a cancel request as waiting on the merchant. Value is the buyer's reason
 * so the kitchen board can show it. Clearing the key resolves the request.
 */
export async function saveMacPending(orderId, reason, kv) {
    macMem.set(orderId, reason);
    if (kv) {
        try {
            await kv.set(MAC_KEY(orderId), reason, TTL_SEC);
        }
        catch {
            /* memory still holds */
        }
    }
}
/** The buyer's reason when a merchant-agreed cancel is pending, else null. */
export async function readMacPending(orderId, kv) {
    if (kv) {
        try {
            const raw = await kv.get(MAC_KEY(orderId));
            if (raw != null)
                return raw;
        }
        catch {
            /* fall through */
        }
    }
    return macMem.get(orderId) ?? null;
}
export async function clearMacPending(orderId, kv) {
    macMem.delete(orderId);
    if (kv?.del) {
        try {
            await kv.del(MAC_KEY(orderId));
        }
        catch {
            /* best-effort */
        }
    }
}
// ── Stage 32 return reason ──────────────────────────────────────────
export function isReturnReasonCode(raw) {
    return RETURN_REASON_CODES.includes(raw);
}
export function returnReasonLabel(code) {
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
export function formatReturnReason(meta) {
    if (!meta)
        return null;
    if (meta.reason)
        return meta.reason;
    return returnReasonLabel(meta.code);
}
export function normalizeReturnMeta(input) {
    let code = null;
    if (input.code !== undefined && input.code !== null && String(input.code).trim()) {
        const c = String(input.code).trim().toUpperCase();
        if (!isReturnReasonCode(c)) {
            throw Object.assign(new Error(`invalid return code: ${c}`), { statusCode: 400 });
        }
        code = c;
    }
    let reason = null;
    if (input.reason !== undefined && input.reason !== null) {
        const note = String(input.reason).trim();
        if (note) {
            if (note.length > MAX_RETURN_REASON_LEN) {
                throw Object.assign(new Error(`return reason must be ≤ ${MAX_RETURN_REASON_LEN} characters`), { statusCode: 400 });
            }
            reason = note;
        }
    }
    const photo = input.photoUrl !== undefined && input.photoUrl !== null ? String(input.photoUrl).trim().slice(0, MAX_RETURN_EVIDENCE_LEN) : '';
    const evidence = normalizeEvidence(photo ? [photo, ...(input.evidence ?? [])] : input.evidence);
    if (!code && !reason && evidence.length === 0)
        return null;
    return { code, reason, evidence };
}
/** Trim, drop empties, cap at MAX_RETURN_EVIDENCE_COUNT × MAX_RETURN_EVIDENCE_LEN. */
function normalizeEvidence(raw) {
    return (raw ?? [])
        .map((u) => String(u).trim())
        .filter((u) => u.length > 0)
        .slice(0, MAX_RETURN_EVIDENCE_COUNT)
        .map((u) => u.slice(0, MAX_RETURN_EVIDENCE_LEN));
}
function parseReturnMeta(raw) {
    if (!raw)
        return null;
    try {
        if (raw.startsWith('{')) {
            const data = JSON.parse(raw);
            const code = data.code && isReturnReasonCode(String(data.code))
                ? String(data.code)
                : null;
            const reason = data.reason != null && String(data.reason).trim()
                ? String(data.reason).trim().slice(0, MAX_RETURN_REASON_LEN)
                : null;
            const evidence = Array.isArray(data.evidence) ? normalizeEvidence(data.evidence) : [];
            if (!code && !reason && evidence.length === 0)
                return null;
            return { code, reason, evidence };
        }
    }
    catch {
        /* plain text */
    }
    return { code: null, reason: raw, evidence: [] };
}
export async function readReturnMeta(orderId, kv) {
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
        }
        catch {
            /* fall through */
        }
    }
    return returnMem.get(orderId) ?? null;
}
export async function saveReturnMeta(orderId, meta, kv) {
    returnMem.set(orderId, meta);
    if (kv) {
        try {
            await kv.set(RETURN_KEY(orderId), JSON.stringify(meta), TTL_SEC);
        }
        catch {
            /* memory still holds */
        }
    }
    return meta;
}
/** Stage 40: post-delivery tip add-on (ledger/ops only; not PSP recapture). */
export async function readTipExtra(orderId, kv) {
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
        }
        catch {
            /* fall through */
        }
    }
    return tipExtraMem.get(orderId) ?? null;
}
export async function saveTipExtra(orderId, tipPaisa, kv) {
    tipExtraMem.set(orderId, tipPaisa);
    if (kv) {
        try {
            await kv.set(TIP_EXTRA_KEY(orderId), String(tipPaisa), TTL_SEC);
        }
        catch {
            /* memory still holds */
        }
    }
    return tipPaisa;
}
/** Stage 56: remove post-delivery tip add-on. */
export async function clearTipExtra(orderId, kv) {
    tipExtraMem.delete(orderId);
    if (kv) {
        try {
            // Empty → read path treats as missing
            await kv.set(TIP_EXTRA_KEY(orderId), '', TTL_SEC);
        }
        catch {
            /* memory already cleared */
        }
    }
}
/** Test helper. */
export function clearMemoryNotes() {
    mem.clear();
    cancelMem.clear();
    returnMem.clear();
    tipExtraMem.clear();
}
//# sourceMappingURL=note.js.map