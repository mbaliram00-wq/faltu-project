export type ScreenId =
  | 'PickQueue'
  | 'Picklist'
  | 'PackStation'
  | 'Handoff'
  | 'Profile';

export const SCREENS: readonly ScreenId[] = [
  'PickQueue',
  'Picklist',
  'PackStation',
  'Handoff',
  'Profile',
] as const;
