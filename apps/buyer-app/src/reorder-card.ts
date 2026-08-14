/**
 * S1.2 — reorder-first home: a card above the catalog that rebuilds the cart
 * from the buyer's last order with saved defaults. One tap → checkout.
 */
export interface ReorderCard {
  kind: 'reorder';
  storeId: string;
  storeName: string;
  itemCount: number;
  totalPaisa: number;
  items: { productId: string; quantity: number }[];
}

export interface LastOrderInput {
  storeId: string;
  storeName?: string;
  totalPaisa: number;
  items: { productId: string; quantity: number }[];
}

export function buildReorderCard(last: LastOrderInput): ReorderCard {
  if (last.items.length === 0) throw new Error('Reorder card requires items');
  return {
    kind: 'reorder',
    storeId: last.storeId,
    storeName: last.storeName ?? 'Last store',
    itemCount: last.items.reduce((n, i) => n + i.quantity, 0),
    totalPaisa: last.totalPaisa,
    items: last.items.map((i) => ({ productId: i.productId, quantity: i.quantity })),
  };
}
