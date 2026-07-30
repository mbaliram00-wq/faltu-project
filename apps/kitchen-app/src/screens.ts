export type ScreenId =
  | 'TicketRail'
  | 'PrepTimers'
  | 'Expedite'
  | 'EightySix';

export const SCREENS: readonly ScreenId[] = [
  'TicketRail',
  'PrepTimers',
  'Expedite',
  'EightySix',
] as const;
