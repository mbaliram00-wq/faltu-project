/**
 * D.1 — AI image forensics for returns (ai-integration-plan.md D.1):
 * classify a buyer-supplied return photo as genuine / used_damaged /
 * fake_claim via an optional LLM-vision seam. No seam or parse failure
 * degrades deterministically to `unverifiable` (same degrade pattern as
 * cx.ts rules-first + optional LLM).
 */

import type { NoteKv } from './note.js';

export type ReturnPhotoVerdictValue = 'genuine' | 'used_damaged' | 'fake_claim' | 'unverifiable';

export interface ReturnPhotoVerdict {
  verdict: ReturnPhotoVerdictValue;
  /** 0..1 model confidence; 0 when unverifiable. */
  confidence: number;
  reason: string;
}

export interface ReturnPhotoDeps {
  /** LLM-vision seam: prompt + image URL → raw model text. */
  vision?: (prompt: string, imageUrl: string) => Promise<string>;
}

export const UNVERIFIABLE: ReturnPhotoVerdict = {
  verdict: 'unverifiable',
  confidence: 0,
  reason: 'no vision model',
};

const VERDICTS: readonly ReturnPhotoVerdictValue[] = [
  'genuine',
  'used_damaged',
  'fake_claim',
  'unverifiable',
];

/** Model prompt: ask for the verdict as a single JSON object. */
export const RETURN_PHOTO_PROMPT =
  'You are an image forensics classifier for e-commerce return claims. ' +
  'Inspect the attached photo. Reply with ONLY a JSON object: ' +
  '{"verdict":"genuine|used_damaged|fake_claim","confidence":0.0-1.0,"reason":"short why"}. ' +
  '"genuine" = item as described, claim valid. "used_damaged" = item used or damaged by the buyer. ' +
  '"fake_claim" = evidence of manipulation, staged damage, or the photo does not show the item.';

/** Tolerant JSON-object extraction (mirrors note.ts parse patterns). */
export function parseReturnVerdict(raw: string): ReturnPhotoVerdict | null {
  if (!raw) return null;
  const start = raw.indexOf('{');
  const end = raw.lastIndexOf('}');
  if (start === -1 || end <= start) return null;
  let data: { verdict?: unknown; confidence?: unknown; reason?: unknown };
  try {
    data = JSON.parse(raw.slice(start, end + 1)) as typeof data;
  } catch {
    return null;
  }
  if (!VERDICTS.includes(data.verdict as ReturnPhotoVerdictValue)) return null;
  const confidence = Number(data.confidence);
  if (!Number.isFinite(confidence) || confidence < 0 || confidence > 1) return null;
  const reason = typeof data.reason === 'string' && data.reason.trim() ? data.reason.trim().slice(0, 300) : '';
  if (!reason) return null;
  return { verdict: data.verdict as ReturnPhotoVerdictValue, confidence, reason };
}

/** Verdict for one photo; vision seam absent / throws / unparsable → unverifiable. */
export async function returnsPhotoVerdict(
  photoUrl: string,
  deps: ReturnPhotoDeps = {},
): Promise<ReturnPhotoVerdict> {
  if (!deps.vision) return UNVERIFIABLE;
  try {
    return parseReturnVerdict(await deps.vision(RETURN_PHOTO_PROMPT, photoUrl)) ?? UNVERIFIABLE;
  } catch {
    return UNVERIFIABLE;
  }
}

const KEY = (orderId: string) => `werone:returnphoto:${orderId}`;
/** Keep verdicts for the returns window + disputes (~30 days, same as note.ts). */
const TTL_SEC = 30 * 24 * 60 * 60;

const mem = new Map<string, ReturnPhotoVerdict>();

/** Persist verdict per return (order is 1:1 with its return request). KV absent → memory only. */
export async function saveReturnPhotoVerdict(
  orderId: string,
  verdict: ReturnPhotoVerdict,
  kv?: NoteKv,
): Promise<ReturnPhotoVerdict> {
  mem.set(orderId, verdict);
  if (kv) {
    try {
      await kv.set(KEY(orderId), JSON.stringify(verdict), TTL_SEC);
    } catch {
      /* memory still holds */
    }
  }
  return verdict;
}

/** Test helper. */
export function clearReturnPhotoMemory(): void {
  mem.clear();
}
