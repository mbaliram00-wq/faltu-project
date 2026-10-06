/**
 * Ponytail: Explicit `veg` wins when the API sends it; otherwise fall
 * back to the same keyword exclusion the backend deterministic path uses
 * (/assistant/plan NON_VEG_RE — keep the two regexes identical). Ceiling:
 * non-veg dish with an unusual name slips through — same trade-off as the
 * backend.
 */

const NON_VEG_RE = /\b(chicken|mutton|fish|egg|prawn|shrimp|meat|keema|kebab|bacon|salami|meatball|pork|beef|sausage|ham)\b/i;

/** Explicit vegetarian flag, or null when the API gives no signal. */
export function vegFlag(p: { veg?: boolean | string }): boolean | null {
  if (p.veg == null || p.veg === '') return null;
  return p.veg === true || p.veg === 'true';
}

/** What to draw in a VegMark: explicit flag, else false on non-veg keyword, else null (no mark). */
export function vegMark(p: { veg?: boolean | string; name?: string | null; description?: string | null }): boolean | null {
  const flag = vegFlag(p);
  if (flag != null) return flag;
  if (NON_VEG_RE.test(`${p.name ?? ''} ${p.description ?? ''}`)) return false;
  return null;
}

/** True when the item can be shown as vegetarian (explicit veg, or no non-veg signal). */
export function isVegItem(p: { veg?: boolean | string; name?: string | null; description?: string | null }): boolean {
  const flag = vegFlag(p);
  if (flag != null) return flag;
  return !NON_VEG_RE.test(`${p.name ?? ''} ${p.description ?? ''}`);
}
