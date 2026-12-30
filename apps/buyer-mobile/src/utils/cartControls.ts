/**
 * cartControls — pure visibility rules for the cart's action row.
 * Unit-tested because the screen itself needs the full RN tree to render.
 */

/** "Clear cart" only makes sense when there is something to clear. */
export function showCartClear(lineCount: number): boolean {
  return lineCount > 0;
}

export interface MenuWithdrawal { userId: string; storeId: string; productId: string }

/** A quantity change invalidates numeric stock, but cannot relist a dish. */
export function currentWithdrawal(
  cart: { userId: string; storeId: string | null; items: readonly { productId: string }[] } | null,
  withdrawal?: MenuWithdrawal,
): MenuWithdrawal | undefined {
  if (!cart || !withdrawal || cart.userId !== withdrawal.userId || cart.storeId !== withdrawal.storeId) return;
  return cart.items.some(item => item.productId === withdrawal.productId) ? withdrawal : undefined;
}
