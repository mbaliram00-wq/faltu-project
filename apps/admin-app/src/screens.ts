export type ScreenId =
  | 'OpsDashboard'
  | 'Orders'
  | 'Users'
  | 'Stores'
  | 'Config';

export const SCREENS: readonly ScreenId[] = [
  'OpsDashboard',
  'Orders',
  'Users',
  'Stores',
  'Config',
] as const;
