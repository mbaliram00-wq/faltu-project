import type { OrderStatus } from '@faltu/types';

export type { OrderStatus };

export interface Order {
  id: string;
  buyerId: string;
  storeId: string;
  items: OrderItem[];
  status: OrderStatus;
  totalPaisa: number;
  createdAt: string;
  updatedAt: string;
}

export interface OrderItem {
  productId: string;
  quantity: number;
  unitPricePaisa: number;
}

export interface CreateOrderInput {
  buyerId: string;
  storeId: string;
  items: { productId: string; quantity: number }[];
}
