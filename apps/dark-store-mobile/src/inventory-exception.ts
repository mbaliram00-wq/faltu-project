import type { InventoryLevel } from '@faltu/api-client';

export interface ShortageCheckItem {
  productId: string;
  substituteOfProductId?: string | null;
}

/**
 * Return a quantity only when the inventory snapshot is confirmed and the
 * row contains a finite number. A missing row is zero only after a successful
 * complete inventory read; malformed or unavailable data remains unknown.
 */
export function confirmedAvailableForProduct(
  inventoryAvailable: boolean,
  productId: string,
  inventory: readonly InventoryLevel[],
): number | null {
  if (!inventoryAvailable) return null;
  const level = inventory.find((row) => String(row.productId) === String(productId));
  if (!level) return 0;
  return typeof level.available === 'number' && Number.isFinite(level.available)
    ? level.available
    : null;
}

/**
 * Only surface a picking shortage when the store inventory snapshot was
 * successfully loaded. Substituted lines do not create an original-SKU alert.
 */
/**
 * Reserved stock is also required when deriving an absolute physical-count
 * write. Do not silently assume zero reservations for a malformed row.
 */
export function confirmedReservedForProduct(
  inventoryAvailable: boolean,
  productId: string,
  inventory: readonly InventoryLevel[],
): number | null {
  if (!inventoryAvailable) return null;
  const level = inventory.find((row) => String(row.productId) === String(productId));
  if (!level) return 0;
  return typeof level.reserved === 'number' && Number.isFinite(level.reserved)
    ? level.reserved
    : null;
}

export function hasConfirmedInventoryShortage(
  inventoryAvailable: boolean,
  items: readonly ShortageCheckItem[],
  inventory: readonly InventoryLevel[],
): boolean {
  if (!inventoryAvailable) return false;
  return items.some((item) => {
    if (item.substituteOfProductId) return false;
    const available = confirmedAvailableForProduct(inventoryAvailable, item.productId, inventory);
    return available !== null && available <= 0;
  });
}
