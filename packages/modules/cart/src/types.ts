export interface CartLine {
  productId: string;
  quantity: number;
}

export interface Cart {
  userId: string;
  storeId: string | null;
  items: CartLine[];
  updatedAt: string;
}
