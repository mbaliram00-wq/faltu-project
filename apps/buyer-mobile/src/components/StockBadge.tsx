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
}

export function StockBadge({ stock, restockEta }: StockBadgeProps) {
  const { colors } = useTheme();
  const badge = stockBadge(stock, restockEta ?? null);

  const toneColor =
    badge.tone === 'success' ? colors.textOnSuccess
    : badge.tone === 'warning' ? colors.textOnWarning
    : badge.tone === 'danger' ? colors.textOnError
    : colors.textOnInfo;

  const bgColor =
    badge.tone === 'success' ? colors.statusSuccessSurface
    : badge.tone === 'warning' ? colors.statusWarningSurface
    : badge.tone === 'danger' ? colors.statusErrorSurface
    : colors.statusInfoSurface;

  return (
    <View style={[styles.badge, { backgroundColor: bgColor }]} accessibilityLabel={badge.label}>
      <Text style={[styles.text, { color: toneColor }]}>{badge.label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    alignSelf: 'flex-start',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  text: {
    fontSize: 11,
    fontWeight: '600',
  },
});
