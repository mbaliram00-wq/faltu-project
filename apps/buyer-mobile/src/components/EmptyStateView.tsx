/**
 * EmptyStateView — renders a contextual empty state with icon, title, body, CTA.
 * Mirrors emptyState() from @faltu/buyer-app but renders with Feather icons.
 */
import React from 'react';
import { Text, TouchableOpacity, View, StyleSheet } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useTheme } from '../theme/ThemeProvider';
import { MIN_TAP_TARGET, type } from '../theme/type';

type EmptyKind = 'orders' | 'cart' | 'address' | 'offline' | 'search' | 'notifications';

interface EmptyStateViewProps {
  kind: EmptyKind;
  onCTA?: () => void;
}

const CONFIG: Record<
  EmptyKind,
  { icon: React.ComponentProps<typeof Feather>['name']; title: string; body: string; cta: string }
> = {
  orders: {
    icon: 'package',
    title: 'No orders yet',
    body: 'Your past orders will show up here. Reorder any of them with one tap.',
    cta: 'Browse stores',
  },
  cart: {
    icon: 'shopping-cart',
    title: 'Your cart is empty',
    body: 'Add items from any store to start an order.',
    cta: 'Start shopping',
  },
  address: {
    icon: 'map-pin',
    title: 'No saved addresses',
    body: 'Add a delivery address to checkout faster next time.',
    cta: 'Add address',
  },
  offline: {
    icon: 'wifi-off',
    title: "You're offline",
    body: 'Check your connection and try again. We saved your cart.',
    cta: 'Retry',
  },
  search: {
    icon: 'search',
    title: 'Nothing matched that',
    body: 'Try a different spelling or browse categories.',
    cta: 'Browse categories',
  },
  notifications: {
    icon: 'bell',
    title: 'No notifications yet',
    body: 'Order updates and offers will show up here.',
    cta: 'Browse stores',
  },
};

export function EmptyStateView({ kind, onCTA }: EmptyStateViewProps) {
  const { colors, radius, space } = useTheme();
  const c = CONFIG[kind];

  return (
    <View style={styles.wrap} accessibilityRole="text">
      <View style={[styles.halo, { borderColor: colors.borderSubtle }]}>
        <View style={[styles.iconWrap, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <Feather name={c.icon} size={30} color={colors.accent} />
        </View>
      </View>
      <Text style={[type.section, styles.title, { color: colors.text }]}>{c.title}</Text>
      <Text style={[type.body, styles.body, { color: colors.textMuted }]}>{c.body}</Text>
      {onCTA ? (
        <TouchableOpacity
          style={[styles.cta, { backgroundColor: colors.accent, borderRadius: radius.sm, paddingHorizontal: space.lg }]}
          activeOpacity={0.7}
          onPress={onCTA}
          accessibilityRole="button"
          accessibilityLabel={c.cta}
        >
          <Text style={[type.bodyStrong, { color: colors.textOnAccent }]}>{c.cta}</Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 40,
    paddingHorizontal: 24,
    gap: 8,
  },
  halo: {
    width: 96,
    height: 96,
    borderRadius: 48,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  iconWrap: {
    width: 68,
    height: 68,
    borderRadius: 34,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    textAlign: 'center',
  },
  body: {
    textAlign: 'center',
  },
  cta: {
    marginTop: 8,
    minHeight: MIN_TAP_TARGET,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
