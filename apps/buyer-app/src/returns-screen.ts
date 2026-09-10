/**
 * Returns / RMA screen view-model. `canReturnOrder(status)` lives in
 * order-actions.ts; this module owns the policy + form for filing one.
 */

export type ReturnReason =
  | 'damaged'
  | 'wrong_item'
  | 'missing_item'
  | 'late'
  | 'quality'
  | 'other';

export interface ReturnDraft {
  orderId: string;
  reason: ReturnReason;
  itemIds: string[];
  note: string;
  /** Photo URLs (consumer uploads; this module validates count + MIME prefix). */
  photoUrls: string[];
}

export interface ReturnValidation {
  ok: boolean;
  errors: string[];
}

const MAX_NOTE = 500;
const MAX_PHOTOS = 3;
const ALLOWED_PREFIX = ['data:image/jpeg', 'data:image/png', 'data:image/webp'];

export function validateReturn(draft: ReturnDraft): ReturnValidation {
  const errors: string[] = [];
  if (draft.itemIds.length === 0) errors.push('Select at least one item');
  if (draft.note.length > MAX_NOTE) errors.push(`Note too long (max ${MAX_NOTE} chars)`);
  if (draft.photoUrls.length > MAX_PHOTOS) errors.push(`Too many photos (max ${MAX_PHOTOS})`);
  for (const url of draft.photoUrls) {
    if (!ALLOWED_PREFIX.some((p) => url.startsWith(p))) errors.push('Photo must be JPEG, PNG, or WebP');
  }
  return { ok: errors.length === 0, errors };
}

export interface ReturnWindow {
  /** Days from delivery the buyer can still file a return. */
  daysRemaining: number;
  /** True if the window has closed; consumer must disable the form. */
  expired: boolean;
}

export function returnWindow(deliveredAt: string, now: number = Date.now(), windowDays = 7): ReturnWindow {
  const elapsedDays = (now - new Date(deliveredAt).getTime()) / 86_400_000;
  const daysRemaining = Math.max(0, Math.floor(windowDays - elapsedDays));
  return { daysRemaining, expired: elapsedDays > windowDays };
}
