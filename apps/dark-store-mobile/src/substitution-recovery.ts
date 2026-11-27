/** A recorded line is not a verified stock replay. */
export function recordedReplacement(error: unknown): 'same' | 'different' | null {
  if (!error || typeof error !== 'object') return null;
  const e = error as { status?: unknown; code?: unknown; details?: unknown };
  if (e.status !== 409 || e.code !== 'CONFLICT' || !e.details ||
      typeof e.details !== 'object' || Array.isArray(e.details)) return null;
  const d = e.details as { code?: unknown; refreshRequired?: unknown; sameTarget?: unknown };
  if (d.code !== 'ALREADY_SUBSTITUTED' || d.refreshRequired !== true ||
      typeof d.sameTarget !== 'boolean') return null;
  return d.sameTarget ? 'same' : 'different';
}
