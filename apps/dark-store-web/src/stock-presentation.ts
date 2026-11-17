export interface StockLevelLike {
  available: number;
  reserved: number;
  consumed?: number;
}

export type StockLevelPresentation =
  | {
      state: 'ready';
      available: number;
      reserved: number;
      consumed: number;
      onHand: number;
      tone: 'error' | 'warning' | 'success';
      label: 'out of stock' | 'low stock' | 'in stock';
    }
  | {
      state: 'unavailable';
      available: null;
      reserved: null;
      consumed: null;
      onHand: null;
      tone: 'warning';
      label: 'stock levels unavailable';
    };

/**
 * A missing row means zero only after the inventory endpoint succeeded.
 * A failed/unloaded endpoint must never be rendered as a stockout.
 */
export function presentStockLevel(
  level: StockLevelLike | undefined,
  loaded: boolean,
  lowThreshold: number,
): StockLevelPresentation {
  if (!loaded) {
    return {
      state: 'unavailable',
      available: null,
      reserved: null,
      consumed: null,
      onHand: null,
      tone: 'warning',
      label: 'stock levels unavailable',
    };
  }

  const available = level?.available ?? 0;
  const reserved = level?.reserved ?? 0;
  const consumed = level?.consumed ?? 0;
  const tone = available <= 0 ? 'error' : available <= lowThreshold ? 'warning' : 'success';
  return {
    state: 'ready',
    available,
    reserved,
    consumed,
    onHand: available + reserved,
    tone,
    label: available <= 0 ? 'out of stock' : available <= lowThreshold ? 'low stock' : 'in stock',
  };
}
