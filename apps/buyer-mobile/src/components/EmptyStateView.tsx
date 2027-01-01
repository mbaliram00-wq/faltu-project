/**
 * EmptyStateView — renders a contextual empty state with icon, title, body, CTA.
 * Mobile-specific view: Feather icons + RN primitives (no @faltu/buyer-app export).
 */
import React from 'react';
import { Text, TouchableOpacity, View, StyleSheet } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useTheme } from '../theme/ThemeProvider';
import { MIN_TAP_TARGET, type } from '../theme/type';
import { useLocale } from '../i18n/LocaleProvider';

type EmptyKind = 'orders' | 'cart' | 'address' | 'offline' | 'error' | 'search' | 'notifications' | 'favorites' | 'offers' | 'browse' | 'serviceable' | 'catalog' | 'returns';

interface EmptyStateViewProps {
  kind: EmptyKind;
  onCTA?: () => void;
  /** Override the CTA copy (e.g. "Browse Grocery" vs "Browse Food"). */
  ctaLabel?: string;
  /** Override the body copy when the caller knows more context than the kind
   * (e.g. no delivery location is set at all, so "this address" is wrong). */
  body?: string;
  /** Optional localized title override. */
  title?: string;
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
  error: {
    icon: 'alert-circle',
    title: 'Something went wrong',
    body: "We couldn't load this right now. Check your connection and try again.",
    cta: 'Try again',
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
  favorites: {
    icon: 'heart',
    title: 'Nothing saved yet',
    body: 'Tap the heart on a product to find it here later.',
    cta: 'Start shopping',
  },
  offers: {
    icon: 'tag',
    title: 'No offers right now',
    body: 'New codes show up here. You can still check out without one.',
    cta: 'Back to shopping',
  },
  browse: {
    icon: 'grid',
    title: 'Nothing in this aisle',
    body: 'Try another category or pull to refresh.',
    cta: 'Retry',
  },
  // Grocery/serviceability: the selected address is outside every delivery
  // zone, so nothing on the shelf behind this card could be ordered anyway.
  serviceable: {
    icon: 'map-pin',
    title: 'Not delivering to this address yet',
    body: 'Pick another address and we will show the products you can order right now.',
    cta: 'Change address',
  },
  // Grocery catalog loaded cleanly and came back empty — different from
  // "serviceable=no" (covered above) and from a search miss (nothing searched).
  catalog: {
    icon: 'shopping-bag',
    title: 'No products here yet',
    body: 'No products are available here right now. Refresh, or try another address.',
    cta: 'Retry',
  },
  returns: {
    icon: 'rotate-ccw',
    title: 'No returns yet',
    body: 'Request a return from an order in Orders. Refunds land in your original payment method.',
    cta: 'View orders',
  },
};

const EMPTY_COPY_KEYS: Record<EmptyKind, { title: string; body: string; cta: string }> = {
  orders: { title: 'empty.ordersTitle', body: 'empty.ordersBody', cta: 'empty.ordersCTA' },
  cart: { title: 'empty.cartTitle', body: 'empty.cartBody', cta: 'empty.cartCTA' },
  address: { title: 'empty.addressTitle', body: 'empty.addressBody', cta: 'empty.addressCTA' },
  offline: { title: 'empty.offlineTitle', body: 'empty.offlineBody', cta: 'empty.offlineCTA' },
  error: { title: 'empty.errorTitle', body: 'empty.errorBody', cta: 'empty.errorCTA' },
  search: { title: 'empty.searchTitle', body: 'empty.searchBody', cta: 'empty.searchCTA' },
  notifications: { title: 'empty.notificationsTitle', body: 'empty.notificationsBody', cta: 'empty.notificationsCTA' },
  favorites: { title: 'empty.favoritesTitle', body: 'empty.favoritesBody', cta: 'empty.favoritesCTA' },
  offers: { title: 'empty.offersTitle', body: 'empty.offersBody', cta: 'empty.offersCTA' },
  browse: { title: 'empty.browseTitle', body: 'empty.browseBody', cta: 'empty.browseCTA' },
  serviceable: { title: 'empty.serviceableTitle', body: 'empty.serviceableBody', cta: 'empty.serviceableCTA' },
  catalog: { title: 'empty.catalogTitle', body: 'empty.catalogBody', cta: 'empty.catalogCTA' },
  returns: { title: 'empty.returnsTitle', body: 'empty.returnsBody', cta: 'empty.returnsCTA' },
};

export function EmptyStateView({ kind, onCTA, ctaLabel, body, title }: EmptyStateViewProps) {
  const { colors, radius, space } = useTheme();
  const { t } = useLocale();
  const c = CONFIG[kind];
  const keys = EMPTY_COPY_KEYS[kind];
  const titleText = title ?? t(keys.title);
  const bodyText = body ?? t(keys.body);
  const cta = ctaLabel ?? t(keys.cta);

  return (
    <View style={styles.wrap} accessibilityRole="text" testID={`empty-state-${kind}`}>
      <View style={[styles.halo, { borderColor: colors.borderSubtle }]}>
        <View style={[styles.iconWrap, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <Feather name={c.icon} size={30} color={colors.accent} importantForAccessibility="no" />
        </View>
      </View>
      {/* Android release-build-only paint defect (px-proven on device): without a
          line limit, this Text truncates its final word in release while the a11y
          tree keeps the full string. Empty-state titles are single-line headings;
          numberOfLines+tail makes the intended presentation explicit. */}
      <Text
        testID={`empty-state-title-${kind}`}
        style={[type.section, styles.title, { color: colors.text }]}
        numberOfLines={1}
        ellipsizeMode="tail"
      >
        {titleText}
      </Text>
      <Text style={[type.body, styles.body, { color: colors.textMuted }]}>{bodyText}</Text>
      {onCTA ? (
        <TouchableOpacity
          style={[styles.cta, { backgroundColor: colors.accent, borderRadius: radius.sm, paddingHorizontal: space.lg }]}
          activeOpacity={0.7}
          onPress={onCTA}
          accessibilityRole="button"
          accessibilityLabel={cta}
          testID="empty-state-cta"
        >
          <Text style={[type.bodyStrong, { color: colors.textOnAccentPrimary }]}>{cta}</Text>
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
