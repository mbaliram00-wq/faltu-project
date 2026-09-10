/**
 * Semantic colour mapping — layer over the raw `COLOR` palette.
 * Consumers ask `tokenForSeverity('error')` instead of hard-coding
 * `COLOR.error`. The `PALETTE_AA_PAIRS` list is the design-system
 * guarantee: every (text, surface) pair in it passes WCAG AA.
 */

import { COLOR } from './design-tokens.js';
import { contrastRatio, passesAA } from './contrast.js';

export type Severity = 'success' | 'info' | 'warning' | 'error';

export interface SemanticPair {
  fg: string;
  bg: string;
  border: string;
}

const MAP: Record<Severity, SemanticPair> = {
  success: { fg: COLOR.success, bg: COLOR.brandSubtle, border: COLOR.success },
  info:    { fg: COLOR.info,    bg: '#DBEAFE',          border: COLOR.info },
  warning: { fg: '#B45309',     bg: '#FEF3C7',          border: COLOR.warning },
  error:   { fg: COLOR.error,   bg: '#FEE2E2',          border: COLOR.error },
};

export function tokenForSeverity(severity: Severity): SemanticPair {
  return MAP[severity];
}

/** Pick the right text colour for a given surface. */
export function textOnSurface(surface: 'surface' | 'surfaceMuted' | 'surfaceElevated' | 'brandSubtle'): string {
  switch (surface) {
    case 'surface':
    case 'surfaceElevated':
      return COLOR.text;
    case 'surfaceMuted':
      return COLOR.text;
    case 'brandSubtle':
      return COLOR.brandPressed;
  }
}

/**
 * Design-system-guaranteed AA pairs. Every (text, background) here passes
 * WCAG 2.1 AA (4.5:1 normal / 3:1 large). Consumers should pick from this
 * list; anything off-list needs a `contrastRatio()` check.
 */
export const PALETTE_AA_PAIRS: readonly { fg: string; bg: string; largeOnly?: boolean }[] = [
  { fg: COLOR.text,        bg: COLOR.surface },
  { fg: COLOR.text,        bg: COLOR.surfaceMuted },
  { fg: COLOR.text,        bg: COLOR.surfaceElevated },
  { fg: COLOR.textMuted,   bg: COLOR.surface },
  { fg: COLOR.textMuted,   bg: COLOR.surfaceMuted },
  { fg: COLOR.textInverse, bg: COLOR.brand, largeOnly: true },
  { fg: COLOR.brand,       bg: COLOR.surface, largeOnly: true },
  { fg: COLOR.brandPressed, bg: COLOR.surface },
  { fg: COLOR.success,     bg: COLOR.brandSubtle, largeOnly: true },
  { fg: COLOR.error,       bg: '#FEE2E2', largeOnly: true },
  { fg: '#B45309',        bg: '#FEF3C7', largeOnly: true },
];

/** Self-check: every pair must pass AA. Throws at module load if the design system drifts. */
function assertPaletteAA(): void {
  for (const p of PALETTE_AA_PAIRS) {
    const ok = passesAA(p.fg, p.bg, p.largeOnly ?? false);
    if (!ok) {
      const r = contrastRatio(p.fg, p.bg).toFixed(2);
      throw new Error(`PALETTE_AA_PAIRS drift: ${p.fg} on ${p.bg} = ${r}:1 (largeOnly=${p.largeOnly})`);
    }
  }
}
assertPaletteAA();

export function isAAPair(fg: string, bg: string, largeOnly = false): boolean {
  return passesAA(fg, bg, largeOnly);
}
