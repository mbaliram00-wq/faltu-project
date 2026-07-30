export type ScreenId =
  | 'Catalog'
  | 'PurchaseOrders'
  | 'Shipments'
  | 'Invoices'
  | 'Profile';

export const SCREENS: readonly ScreenId[] = [
  'Catalog',
  'PurchaseOrders',
  'Shipments',
  'Invoices',
  'Profile',
] as const;
