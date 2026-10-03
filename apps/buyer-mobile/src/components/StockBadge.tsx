/**
 * StockBadge — renders stock state with appropriate tone color.
 * Uses the stockBadge() pure function from @faltu/buyer-app.
 */
import React from 'react';
import { Text, View, StyleSheet } from 'react-native';
import { stockBadge } from '../utils/stockBadge';
import { useTheme } from '../theme/ThemeProvider';

interface StockBadgeProps {
  stock: number;
  restockEta?: string | null;
  testID?: string;
}

export function StockBadge({ stock, restockEta, testID }: StockBadgeProps) {
  const { colors, radius, space } = useTheme();
  const badge = stockBadge(stock, restockEta ?? null);

  const toneColor =
    badge.tone === 'success' ? colors.statusSuccess
    : badge.tone === 'warning' ? colors.statusWarning
    : badge.tone === 'danger' ? colors.statusError
    : colors.statusInfo;

  const bgColor =
    badge.tone === 'success' ? colors.statusSuccessSurface
    : badge.tone === 'warning' ? colors.statusWarningSurface
    : badge.tone === 'danger' ? colors.statusErrorSurface
    : colors.statusInfoSurface;

  return (
    <View
      style={[styles.badge, { backgroundColor: bgColor, borderRadius: radius.xs, paddingHorizontal: space['2xs'] + 2 }]}
      testID={testID}
      accessible
      accessibilityRole="text"
      accessibilityLabel={badge.label}
    >
      <Text style={[styles.text, { color: toneColor }]}>{badge.label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    alignSelf: 'flex-start',
    paddingVertical: 2,
  },
  text: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '600',
  },
});
