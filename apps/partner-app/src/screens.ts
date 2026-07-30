export type ScreenId =
  | 'Dashboard'
  | 'IncomingOrders'
  | 'MenuStock'
  | 'Hours'
  | 'Profile';

export const SCREENS: readonly ScreenId[] = [
  'Dashboard',
  'IncomingOrders',
  'MenuStock',
  'Hours',
  'Profile',
] as const;
