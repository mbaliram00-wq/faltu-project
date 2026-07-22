export interface StockSlot {
  id: string;
  productId: string;
  storeId: string;
  status: 'AVAILABLE' | 'SOFT' | 'HARD' | 'CONSUMED' | 'EXPIRED' | 'RELEASED';
  ttl?: number;
}

export interface InventoryLevel {
  productId: string;
  storeId: string;
  available: number;
  reserved: number;
}
