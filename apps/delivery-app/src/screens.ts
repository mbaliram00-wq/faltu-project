export type ScreenId =
  | 'AvailableJobs'
  | 'ActiveDelivery'
  | 'OrderDetails'
  | 'Navigation'
  | 'Shift'
  | 'Earnings'
  | 'Inbox'
  | 'Profile'
  | 'Help'
  | 'Settings';

export const SCREENS: readonly ScreenId[] = [
  'AvailableJobs',
  'ActiveDelivery',
  'OrderDetails',
  'Navigation',
  'Shift',
  'Earnings',
  'Inbox',
  'Profile',
  'Help',
  'Settings',
] as const;
