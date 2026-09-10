export type StockState = 'in-stock' | 'low' | 'oos' | 'back-soon';
export interface StockBadge {
  state: StockState;
  label: string;
  ariaLabel: string;
  tone: 'success' | 'warning' | 'danger' | 'info';
}
export function stockBadge(stock: number, restockEta: string | null = null): StockBadge {
  if (stock <= 0) {
    if (restockEta) return { state: 'back-soon', label: 'Back soon', ariaLabel: `Temporarily unavailable. Back ${restockEta}.`, tone: 'info' };
    return { state: 'oos', label: 'Unavailable', ariaLabel: 'Currently out of stock', tone: 'danger' };
  }
  if (stock <= 3) return { state: 'low', label: `Only ${stock} left`, ariaLabel: `Only ${stock} left in stock. Order soon.`, tone: 'warning' };
  return { state: 'in-stock', label: 'In stock', ariaLabel: 'In stock', tone: 'success' };
}
