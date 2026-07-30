export type ScreenId =
  | 'Welcome'
  | 'KYC'
  | 'Documents'
  | 'Training'
  | 'Status';

export const SCREENS: readonly ScreenId[] = [
  'Welcome',
  'KYC',
  'Documents',
  'Training',
  'Status',
] as const;
