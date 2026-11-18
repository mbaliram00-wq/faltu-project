import type { InventoryLevel } from '@faltu/api-client';

export interface ShortageCheckItem {
  productId: string;
  substituteOfProductId?: string | null;
}

/**
 * Only surface a picking shortage when the store inventory snapshot was
 * successfully loaded. A missing row means zero only after a successful
 * complete inventory read; a failed/stale read is unknown, never zero.
 */
export function hasConfirmedInventoryShortage(
  inventoryAvailable: boolean,
  items: readonly ShortageCheckItem[],
  inventory: readonly InventoryLevel[],
): boolean {
  if (!inventoryAvailable) return false;
  return items.some((item) => {
    if (item.substituteOfProductId) return false;
    const level = inventory.find((row) => String(row.productId) === String(item.productId));
    const available = level ? Number(level.available) : 0;
    return Number.isFinite(available) && available <= 0;
  });
}
