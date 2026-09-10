export interface CartItemCustomization {
  name: string;
  value: string;
  pricePaisa?: number;
}

export interface CartLine {
  productId: string;
  quantity: number;
  customizations?: CartItemCustomization[];
}

export interface Cart {
  userId: string;
  storeId: string | null;
  items: CartLine[];
  updatedAt: string;
}
