/**
 * cartControls — pure visibility rules for the cart's action row.
 * Unit-tested because the screen itself needs the full RN tree to render.
 */

/** "Clear cart" only makes sense when there is something to clear. */
export function showCartClear(lineCount: number): boolean {
  return lineCount > 0;
}
