/**
 * Focus ring — single source of truth for the keyboard-focus outline.
 * WCAG 2.4.7: focus indicator must be visible. The skill says
 * "All interactive elements are keyboard accessible" + "No accessibility
 * warnings in dev tools". Consumers spread `focusRing().style` onto the
 * element's inline style or apply via className.
 */

import { COLOR } from './design-tokens.js';

export interface FocusRingStyle {
  outline: string;
  outlineOffset: string;
  borderRadius: string;
}

export interface FocusRingOptions {
  /** Outline width in px. Default 2. WCAG suggests ≥2px. */
  widthPx?: number;
  /** Outline offset in px. Default 2 so the ring sits outside the element. */
  offsetPx?: number;
  /** Override the colour; defaults to COLOR.focus. */
  color?: string;
}

const DEFAULT_WIDTH = 2;
const DEFAULT_OFFSET = 2;

export function focusRing(opts: FocusRingOptions = {}): { style: FocusRingStyle } {
  const width = opts.widthPx ?? DEFAULT_WIDTH;
  const offset = opts.offsetPx ?? DEFAULT_OFFSET;
  const color = opts.color ?? COLOR.focus;
  return {
    style: {
      outline: `${width}px solid ${color}`,
      outlineOffset: `${offset}px`,
      borderRadius: 'inherit',
    },
  };
}

/** Returns the CSS className suffix the consumer adds to a Tailwind / UnoCSS
 *  element when focused. For Tailwind, the consumer composes
 *  `focus-visible:outline-2 focus-visible:outline-[#0EA5E9]`; this helper
 *  returns the colour so they don't hard-code it. */
export function focusRingColor(): string {
  return COLOR.focus;
}
