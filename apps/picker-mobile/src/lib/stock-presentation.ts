export type PickerStockBand = 'OUT' | 'LOW' | 'OK';

export type PickerStockPresentation =
  | { known: false; available: null; band: null }
  | { known: true; available: number; band: PickerStockBand };

/**
 * A failed/unread inventory endpoint is not zero stock. Return an explicit
 * unknown state until at least one successful inventory read has confirmed
 * the store's stock levels.
 */
export function presentPickerStockLevel(
  inventoryLoaded: boolean,
  available: number,
  lowStockAt = 5,
): PickerStockPresentation {
  if (!inventoryLoaded) return { known: false, available: null, band: null };
  const quantity = Number.isFinite(available) ? Math.max(0, available) : 0;
  const band: PickerStockBand =
    quantity <= 0 ? 'OUT' : quantity <= lowStockAt ? 'LOW' : 'OK';
  return { known: true, available: quantity, band };
}
