/**
 * Touch target size guard — the buyer app ships as a mobile shell. The skill
 * says "responsive: works at 320px" + implicit mobile-first. Every tappable
 * element must meet a minimum hit area. Apple HIG = 44pt, Material = 48dp.
 * Consumer checks `tappableSize(viewModel)` before rendering.
 */

export const MIN_TAP_PT = 44;

export interface TapTarget {
  widthPt: number;
  heightPt: number;
  gapPt: number;
}

export interface TapValidation {
  ok: boolean;
  issues: string[];
}

export function tapTarget(widthPt: number, heightPt: number, gapPt = 0): TapTarget {
  return { widthPt, heightPt, gapPt };
}

export function validateTapTarget(target: TapTarget, min: number = MIN_TAP_PT): TapValidation {
  const issues: string[] = [];
  if (target.widthPt < min) issues.push(`width ${target.widthPt}pt < ${min}pt minimum`);
  if (target.heightPt < min) issues.push(`height ${target.heightPt}pt < ${min}pt minimum`);
  if (target.gapPt < 0) issues.push('gap cannot be negative');
  return { ok: issues.length === 0, issues };
}

/** Hit area for an icon-only button is 44pt square; ship that as the default. */
export const ICON_BUTTON_TARGET: TapTarget = tapTarget(MIN_TAP_PT, MIN_TAP_PT);

/** Primary CTA hit area (taller for emphasis). */
export const PRIMARY_CTA_TARGET: TapTarget = tapTarget(280, 48);
