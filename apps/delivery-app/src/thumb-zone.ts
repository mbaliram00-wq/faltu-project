/**
 * S1.6 — one-handed operation zone: interactive elements live in the bottom
 * third of the viewport; header is display-only; tap targets ≥ 48dp.
 * `insideThumbZone` takes an element's bottom edge in CSS pixels.
 */
export const THUMB_ZONE = { ratio: 1 / 3, edge: 'bottom' as const };
export const MIN_TAP_TARGET = 48;

export function insideThumbZone(bottomEdgeY: number, viewportHeight: number): boolean {
  return bottomEdgeY >= Math.round(viewportHeight * (1 - THUMB_ZONE.ratio));
}

/** CSS constraint string for the ops shell (header display-only). */
export function thumbZoneCss(): string {
  return `main{min-height:100vh}header{pointer-events:none}.thumb-zone{min-height:${THUMB_ZONE.ratio * 100}vh;display:flex;flex-direction:column;justify-content:flex-end}button,[role=button],a,input,select,textarea{min-height:${MIN_TAP_TARGET}px}`;
}