export type CartLine = {
  productId: string;
  quantity: number;
};

export type Cart = {
  userId: string;
  storeId: string | null;
  items: CartLine[];
  updatedAt: string;
};
