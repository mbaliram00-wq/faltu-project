/**
 * StickyCartBar — bottom bar shown when cart has items.
 * Appears above the tab bar on Home/Search/Restaurant/Product screens.
 * Safe-area aware, does not cover content.
 */
import React from 'react';
import { Text, TouchableOpacity, View, StyleSheet } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../theme/ThemeProvider';
import { formatPaisa } from './PriceText';

interface StickyCartBarProps {
  cartCount: number;
  subtotalPaisa?: number;
  onPress: () => void;
}

export function StickyCartBar({ cartCount, subtotalPaisa, onPress }: StickyCartBarProps) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();

  if (cartCount === 0) return null;

  // ponytail: tab bar is ~56px; safe-area padding goes inside the bar, not for positioning
  const bottomOffset = Math.max(insets.bottom, 0) + 56;

  return (
    <View
      style={[
        styles.bar,
        {
          backgroundColor: colors.accent,
          paddingBottom: Math.max(insets.bottom, 8),
          bottom: bottomOffset,
        },
      ]}
    >
      <View style={styles.info}>
        <Feather name="shopping-cart" size={18} color={colors.textOnAccent} />
        <Text style={[styles.count, { color: colors.textOnAccent }]}>{cartCount} {cartCount === 1 ? 'item' : 'items'}</Text>
        {subtotalPaisa != null ? (
        <Text style={[styles.price, { color: 'rgba(255, 255, 255, 0.78)' }]}>{formatPaisa(subtotalPaisa)}</Text>
        ) : null}
      </View>
      <TouchableOpacity
        style={styles.cta}
        activeOpacity={0.8}
        onPress={onPress}
        accessibilityLabel={`View cart, ${cartCount} items`}
      >
        <Text style={[styles.ctaText, { color: colors.textOnAccent }]}>View Cart</Text>
        <Feather name="chevron-right" size={16} color={colors.textOnAccent} />
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    position: 'absolute',
    left: 0,
    right: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingTop: 10,
    borderTopLeftRadius: 12,
    borderTopRightRadius: 12,
  },
  info: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  count: {
    fontWeight: '600',
    fontSize: 14,
  },
  price: {
    fontSize: 13,
  },
  cta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  ctaText: {
    fontWeight: '700',
    fontSize: 14,
  },
});
