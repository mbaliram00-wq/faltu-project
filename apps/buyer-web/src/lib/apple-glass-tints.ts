export type AppleAppearance = 'light' | 'dark' | 'hcLight' | 'hcDark';
export type AppleTintName = 'red' | 'orange' | 'yellow' | 'green' | 'mint' | 'teal' | 'cyan' | 'blue' | 'indigo' | 'purple' | 'pink' | 'brown';
export type AppleGrayName = 'gray' | 'gray2' | 'gray3' | 'gray4' | 'gray5' | 'gray6';
export type AppleOnGlassName = 'label' | 'secondaryLabel' | 'tertiaryLabel' | 'quaternaryLabel' | 'systemFill' | 'secondarySystemFill' | 'tertiarySystemFill' | 'quaternarySystemFill' | 'separator' | 'link';

export interface AppleAdaptiveColor {
  light: string;
  dark: string;
  hcLight: string;
  hcDark: string;
}

export const APPLE_TINTS: Record<AppleTintName, AppleAdaptiveColor> = {
  red: { light: '#FF3B30', dark: '#FF453A', hcLight: '#D70015', hcDark: '#FF6961' },
  orange: { light: '#FF9500', dark: '#FF9F0A', hcLight: '#C93400', hcDark: '#FFB340' },
  yellow: { light: '#FFCC00', dark: '#FFD60A', hcLight: '#B25000', hcDark: '#FFD426' },
  green: { light: '#34C759', dark: '#30D158', hcLight: '#248A3D', hcDark: '#30DB5B' },
  mint: { light: '#00C7BE', dark: '#63E6E2', hcLight: '#0C817B', hcDark: '#66D4CF' },
  teal: { light: '#30B0C7', dark: '#40C8E0', hcLight: '#008299', hcDark: '#70D7FF' },
  cyan: { light: '#32ADE6', dark: '#64D2FF', hcLight: '#0071A4', hcDark: '#70D7FF' },
  blue: { light: '#007AFF', dark: '#0A84FF', hcLight: '#0040DD', hcDark: '#409CFF' },
  indigo: { light: '#5856D6', dark: '#5E5CE6', hcLight: '#3634A3', hcDark: '#7D7AFF' },
  purple: { light: '#AF52DE', dark: '#BF5AF2', hcLight: '#8944AB', hcDark: '#DA8FFF' },
  pink: { light: '#FF2D55', dark: '#FF375F', hcLight: '#D30F45', hcDark: '#FF6482' },
  brown: { light: '#A2845E', dark: '#AC8E68', hcLight: '#7F6545', hcDark: '#B59469' },
};

export const APPLE_GRAYS: Record<AppleGrayName, AppleAdaptiveColor> = {
  gray: { light: '#8E8E93', dark: '#8E8E93', hcLight: '#6C6C70', hcDark: '#8E8E93' },
  gray2: { light: '#AEAEB2', dark: '#636366', hcLight: '#8E8E93', hcDark: '#7C7C80' },
  gray3: { light: '#C7C7CC', dark: '#48484A', hcLight: '#AEAEB2', hcDark: '#545456' },
  gray4: { light: '#D1D1D6', dark: '#3A3A3C', hcLight: '#BCBCC0', hcDark: '#48484A' },
  gray5: { light: '#E5E5EA', dark: '#2C2C2E', hcLight: '#D8D8DC', hcDark: '#363638' },
  gray6: { light: '#F2F2F7', dark: '#1C1C1E', hcLight: '#EBEBF0', hcDark: '#242426' },
};

export const APPLE_ON_GLASS: Record<AppleOnGlassName, AppleAdaptiveColor> = {
  label: { light: '#000000', dark: '#FFFFFF', hcLight: '#000000', hcDark: '#FFFFFF' },
  secondaryLabel: { light: 'rgba(60, 60, 67, 0.60)', dark: 'rgba(235, 235, 245, 0.60)', hcLight: 'rgba(60, 60, 67, 0.80)', hcDark: 'rgba(235, 235, 245, 0.80)' },
  tertiaryLabel: { light: 'rgba(60, 60, 67, 0.30)', dark: 'rgba(235, 235, 245, 0.30)', hcLight: 'rgba(60, 60, 67, 0.55)', hcDark: 'rgba(235, 235, 245, 0.55)' },
  quaternaryLabel: { light: 'rgba(60, 60, 67, 0.18)', dark: 'rgba(235, 235, 245, 0.16)', hcLight: 'rgba(60, 60, 67, 0.40)', hcDark: 'rgba(235, 235, 245, 0.40)' },
  systemFill: { light: 'rgba(120, 120, 128, 0.20)', dark: 'rgba(120, 120, 128, 0.36)', hcLight: 'rgba(120, 120, 128, 0.36)', hcDark: 'rgba(120, 120, 128, 0.50)' },
  secondarySystemFill: { light: 'rgba(120, 120, 128, 0.16)', dark: 'rgba(120, 120, 128, 0.32)', hcLight: 'rgba(120, 120, 128, 0.32)', hcDark: 'rgba(120, 120, 128, 0.46)' },
  tertiarySystemFill: { light: 'rgba(118, 118, 128, 0.12)', dark: 'rgba(118, 118, 128, 0.24)', hcLight: 'rgba(118, 118, 128, 0.24)', hcDark: 'rgba(118, 118, 128, 0.40)' },
  quaternarySystemFill: { light: 'rgba(116, 116, 128, 0.08)', dark: 'rgba(116, 116, 128, 0.18)', hcLight: 'rgba(116, 116, 128, 0.20)', hcDark: 'rgba(116, 116, 128, 0.32)' },
  separator: { light: 'rgba(60, 60, 67, 0.29)', dark: 'rgba(84, 84, 88, 0.60)', hcLight: 'rgba(60, 60, 67, 0.50)', hcDark: 'rgba(84, 84, 88, 0.80)' },
  link: { light: '#007AFF', dark: '#0A84FF', hcLight: '#0040DD', hcDark: '#409CFF' },
};

export const APPLE_APPEARANCES: AppleAppearance[] = ['light', 'dark', 'hcLight', 'hcDark'];

export function resolveAppleColor(color: AppleAdaptiveColor, appearance: AppleAppearance): string {
  return color[appearance];
}
