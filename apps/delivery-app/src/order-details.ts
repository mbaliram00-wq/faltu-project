/**
 * Order details helper — format order data for rider display.
 */
export interface OrderDetail {
  id: string;
  status: string;
  storeName: string;
  storeAddress: string;
  customerName: string;
  customerAddress: string;
  items: { name: string; quantity: number; pricePaisa: number }[];
  totalPaisa: number;
  deliveryFeePaisa: number;
  tipPaisa: number;
  distanceKm: number;
  etaMinutes: number;
}

export function formatOrderForRider(order: {
  id: string;
  status: string;
  storeId?: string;
  storeName?: string;
  storeAddress?: string;
  customerName?: string;
  customerAddress?: string;
  items?: { name?: string; quantity: number; unitPricePaisa?: number }[];
  totalPaisa?: number;
  deliveryFeePaisa?: number;
  tipPaisa?: number;
  distanceKm?: number;
  etaMinutes?: number;
}): OrderDetail {
  return {
    id: order.id,
    status: order.status,
    storeName: order.storeName ?? 'Store',
    storeAddress: order.storeAddress ?? '',
    customerName: order.customerName ?? 'Customer',
    customerAddress: order.customerAddress ?? '',
    items: (order.items ?? []).map((i) => ({
      name: i.name ?? 'Item',
      quantity: i.quantity,
      pricePaisa: i.unitPricePaisa ?? 0,
    })),
    totalPaisa: order.totalPaisa ?? 0,
    deliveryFeePaisa: order.deliveryFeePaisa ?? 0,
    tipPaisa: order.tipPaisa ?? 0,
    distanceKm: order.distanceKm ?? 0,
    etaMinutes: order.etaMinutes ?? 0,
  };
}

export function orderStatusText(status: string): string {
  const map: Record<string, string> = {
    ASSIGNED: 'Pickup ready',
    PICKED_UP: 'Picked up',
    IN_TRANSIT: 'On the way',
    DELIVERED: 'Delivered',
    FAILED_DELIVERY: 'Failed',
    RETURNED: 'Returned',
  };
  return map[status] ?? status;
}

export function orderTotalDisplay(totalPaisa: number): string {
  return `₹${(totalPaisa / 100).toFixed(0)}`;
}
