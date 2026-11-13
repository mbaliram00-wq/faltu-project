/**
 * StickyCartBar — bottom bar shown when cart has items.
 * Appears above the tab bar on Home/Search/Restaurant/Product screens.
 * Safe-area aware, does not cover content.
 */
import React from 'react';
import { Text, TouchableOpacity, View, StyleSheet } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useTheme } from '../theme/ThemeProvider';
import { maxContentWidth } from '../theme/adaptive';
import { type } from '../theme/type';
import { formatPaisa } from './PriceText';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { TAB_BAR_HEIGHT, TAB_BAR_FLOAT_GAP } from '../nav/TabBar';

interface StickyCartBarProps {
  cartCount: number;
  subtotalPaisa?: number;
  /** Real fee gap from city config. Never invent "free". */
  nudge?: string;
  /** 0–1 progress toward the nudge target (free-delivery bar). Omit when unknown. */
  progress?: number;
  onPress: () => void;
  aboveTab?: boolean;
}

export function StickyCartBar({ cartCount, subtotalPaisa, nudge, progress, onPress, aboveTab = true }: StickyCartBarProps) {
  const { colors, radius, space } = useTheme();
  const insets = useSafeAreaInsets();

  if (cartCount === 0) return null;

  return (
    <TouchableOpacity
      testID="sticky-cart-bar"
      style={[
        styles.bar,
        {
          backgroundColor: colors.accent,
          paddingBottom: space.xs + 2,
          marginBottom: (aboveTab ? TAB_BAR_HEIGHT + TAB_BAR_FLOAT_GAP : 0) + Math.max(insets.bottom, 8),
          maxWidth: maxContentWidth(),
          borderTopLeftRadius: radius.lg,
          borderTopRightRadius: radius.lg,
          shadowColor: colors.shadow,
        },
      ]}
      activeOpacity={0.85}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`View cart, ${cartCount} ${cartCount === 1 ? 'item' : 'items'}${subtotalPaisa != null ? `, ${formatPaisa(subtotalPaisa)}` : ''}`}
    >
      <View style={styles.info}>
        <View style={styles.infoRow}>
          <Feather name="shopping-cart" size={18} color={colors.textOnAccentPrimary} />
          <Text style={[type.label, { color: colors.textOnAccentPrimary }]} numberOfLines={1}>
            {cartCount} {cartCount === 1 ? 'item' : 'items'}
          </Text>
          {subtotalPaisa != null ? (
            <Text style={[type.caption, { color: colors.textOnAccentPrimaryMutedPrimary }]} numberOfLines={1}>
              {formatPaisa(subtotalPaisa)}
            </Text>
          ) : null}
        </View>
        {nudge ? (
          <Text style={[type.caption, { color: colors.textOnAccentPrimaryMutedPrimary }]} numberOfLines={1}>
            {nudge}
          </Text>
        ) : null}
        {progress != null ? (
          <View style={styles.progressTrack} testID="sticky-cart-progress">
            <View
              style={[
                styles.progressFill,
                {
                  backgroundColor: colors.textOnAccentPrimary,
                  width: `${Math.round(Math.min(1, Math.max(0, progress)) * 100)}%`,
                },
              ]}
            />
          </View>
        ) : null}
      </View>
      <View style={styles.cta}>
        <Text style={[type.bodyStrong, { color: colors.textOnAccentPrimary }]}>View Cart</Text>
        <Feather name="chevron-right" size={16} color={colors.textOnAccentPrimary} />
      </View>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  bar: {
    alignSelf: 'center',
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingTop: 10,
    elevation: 8,
    shadowOpacity: 0.18,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: -3 },
  },
  info: {
    flexShrink: 1,
    gap: 2,
  },
  progressTrack: {
    height: 3,
    borderRadius: 2,
    marginTop: 3,
    alignSelf: 'stretch',
    overflow: 'hidden',
    // Translucent white over the accent bar — reads in both themes; no on-accent track token exists.
    backgroundColor: 'rgba(255, 255, 255, 0.28)',
  },
  progressFill: {
    height: '100%',
    borderRadius: 2,
  },
  infoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  cta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    flexShrink: 0,
  },
});
