export type ScreenId =
  | 'Welcome'
  | 'BusinessKYC'
  | 'CatalogUpload'
  | 'Contract'
  | 'Status';

export const SCREENS: readonly ScreenId[] = [
  'Welcome',
  'BusinessKYC',
  'CatalogUpload',
  'Contract',
  'Status',
] as const;
