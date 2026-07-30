export type ScreenId =
  | 'TicketQueue'
  | 'OrderLookup'
  | 'RefundAssist'
  | 'Macros'
  | 'Profile';

export const SCREENS: readonly ScreenId[] = [
  'TicketQueue',
  'OrderLookup',
  'RefundAssist',
  'Macros',
  'Profile',
] as const;
