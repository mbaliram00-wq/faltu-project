export type ScreenId =
  | 'StoreBoard'
  | 'Staff'
  | 'SLA'
  | 'Inventory'
  | 'Reports';

export const SCREENS: readonly ScreenId[] = [
  'StoreBoard',
  'Staff',
  'SLA',
  'Inventory',
  'Reports',
] as const;
