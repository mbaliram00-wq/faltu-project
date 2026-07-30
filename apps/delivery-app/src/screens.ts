export type ScreenId =
  | 'AvailableJobs'
  | 'ActiveDelivery'
  | 'Navigation'
  | 'Earnings'
  | 'Profile';

export const SCREENS: readonly ScreenId[] = [
  'AvailableJobs',
  'ActiveDelivery',
  'Navigation',
  'Earnings',
  'Profile',
] as const;
