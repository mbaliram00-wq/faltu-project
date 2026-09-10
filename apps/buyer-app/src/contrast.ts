/**
 * WCAG 2.x contrast ratio — skill demands 4.5:1 for normal text, 3:1 for large
 * text. The helper computes the ratio between two #RRGGBB colors and exposes
 * a passing-AA boolean.
 */

const WCAG_AA_NORMAL = 4.5;
const WCAG_AA_LARGE = 3.0;

function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const m = /^#?([a-fA-F0-9]{6})$/.exec(hex);
  if (!m) throw new Error(`Invalid hex color: ${hex}`);
  const v = m[1]!;
  return {
    r: parseInt(v.slice(0, 2), 16),
    g: parseInt(v.slice(2, 4), 16),
    b: parseInt(v.slice(4, 6), 16),
  };
}

function srgbToLinear(c: number): number {
  const s = c / 255;
  return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
}

export function relativeLuminance(hex: string): number {
  const { r, g, b } = hexToRgb(hex);
  return 0.2126 * srgbToLinear(r) + 0.7152 * srgbToLinear(g) + 0.0722 * srgbToLinear(b);
}

export function contrastRatio(fg: string, bg: string): number {
  const l1 = relativeLuminance(fg);
  const l2 = relativeLuminance(bg);
  const [hi, lo] = l1 >= l2 ? [l1, l2] : [l2, l1];
  return (hi + 0.05) / (lo + 0.05);
}

export function passesAA(fg: string, bg: string, largeText = false): boolean {
  const r = contrastRatio(fg, bg);
  return r >= (largeText ? WCAG_AA_LARGE : WCAG_AA_NORMAL);
}
