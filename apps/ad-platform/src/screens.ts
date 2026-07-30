export type ScreenId =
  | 'Campaigns'
  | 'Creatives'
  | 'Billing'
  | 'Reports';

export const SCREENS: readonly ScreenId[] = [
  'Campaigns',
  'Creatives',
  'Billing',
  'Reports',
] as const;
