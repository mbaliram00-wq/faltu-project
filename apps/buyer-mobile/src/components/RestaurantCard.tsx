/**
 * RestaurantCard — horizontal card for food discovery.
 * Shows: image, name, rating, cuisine, ETA, price range, offer.
 */
import React from 'react';
import { CatalogPhoto } from './CatalogPhoto';
import { Text, TouchableOpacity, View, StyleSheet, useWindowDimensions } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useTheme } from '../theme/ThemeProvider';
import { formatPaisa } from './PriceText';
import { useLocale } from '../i18n/LocaleProvider';
import { apiBaseUrl } from '../config/apiBaseUrl';
import { isPlaceholderImage, mediaTint } from '../utils/mediaTint';
import type { Store } from '@faltu/api-client';
import { restaurantAvailability } from '../utils/restaurantAvailability';

interface RestaurantCardProps {
  store: Store;
  onPress: () => void;
  imageUrl?: string | null;
  /** Defaults to `restaurant-card`; grocery shelf passes `store-card`. */
  testID?: string;
  /**
   * `card` = media-on-top tile for horizontal rails. `row` = media-left
   * compact row for vertical lists (Nearby): four-plus restaurants per screen
   * instead of one-and-a-half.
   */
  layout?: 'card' | 'row';
  /** Exact-pin availability supplied by global search; absent on general shelves. */
  deliveryState?: 'available' | 'unavailable' | 'unknown' | 'checking';
  deliveryLabel?: string;
}

export const RestaurantCard = React.memo(function RestaurantCard({ store, onPress, imageUrl, testID = 'restaurant-card', layout = 'card', deliveryState, deliveryLabel }: RestaurantCardProps) {
  const { colors, radius, isDark } = useTheme();
  const { t } = useLocale();
  const { fontScale } = useWindowDimensions();
  const largeText = fontScale >= 1.3;

  const availability = restaurantAvailability(store.openNow);
  const isOpen = availability === 'open';
  const isClosed = availability === 'closed';
  const availabilityCopy =
    availability === 'closed'
      ? t('store.currentlyClosed')
      : availability === 'unknown'
        ? t('store.availabilityUnknown')
        : t('store.open');
  const rating = store.rating?.average;
  const ratingCount = store.rating?.count;
  const etaMin = store.slaMinutes ?? store.etaMinutes ?? null;
  const isRow = layout === 'row';
  // Placeholder URLs render as a tinted monogram tile — see mediaTint.ts.
  const hasPhoto = !isPlaceholderImage(imageUrl);
  const photoFallback = (
    <View
            style={[
              styles.image,
              isRow && styles.imageRow,
              styles.monogram,
              { backgroundColor: mediaTint(`${store.name}${store.cuisine ?? ''}`, isDark) },
            ]}
          >
            <Text style={[styles.monogramText, isRow && styles.monogramTextRow, { color: colors.textMuted }]}>
              {store.name.charAt(0).toUpperCase()}
            </Text>
          </View>
  );

  return (
    <TouchableOpacity
      style={[
        styles.card,
        isRow && styles.cardRow,
        { backgroundColor: colors.surface, borderColor: colors.border, borderRadius: radius.lg },
      ]}
      activeOpacity={0.7}
      onPress={onPress}
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={`${store.name}${rating != null && rating > 0 ? `, ${t('store.rated').replace('{rating}', rating.toFixed(1))}` : ''}${etaMin ? `, ${t('store.etaMinutes').replace('{minutes}', String(etaMin))}` : ''}, ${availabilityCopy}${deliveryLabel ? `, ${deliveryLabel}` : ''}`}
    >
      <View style={isRow ? styles.mediaRow : undefined}>
        {hasPhoto ? (
          <CatalogPhoto
            uri={apiBaseUrl() + imageUrl}
            style={[styles.image, isRow && styles.imageRow, { backgroundColor: colors.skeletonBase }]}
            fallback={photoFallback}
          />
        ) : photoFallback}
        {isClosed ? <View style={styles.closedDim} pointerEvents="none" /> : null}
        {!isRow && store.freeDeliveryAbovePaisa ? (
          <View style={[styles.offerRibbon, { backgroundColor: colors.offer }]} pointerEvents="none">
            <Text style={[styles.ribbonText, { color: colors.textOnOffer }]} numberOfLines={1}>
              {t('store.freeAbove').replace('{amount}', formatPaisa(store.freeDeliveryAbovePaisa))}
            </Text>
          </View>
        ) : null}
        {etaMin ? (
          <View
            style={[
              styles.etaBadge,
              !isRow && store.freeDeliveryAbovePaisa ? styles.etaBadgeRight : styles.etaBadgeLeft,
              { backgroundColor: colors.accentPale },
            ]}
            pointerEvents="none"
          >
            <Feather name="clock" size={10} color={colors.accent} importantForAccessibility="no" />
            <Text style={[styles.pillText, { color: colors.accent }]}>{t('store.etaMinutes').replace('{minutes}', String(etaMin))}</Text>
          </View>
        ) : null}
      </View>

      <View style={[styles.info, isRow && styles.infoRow]}>
        <Text style={[styles.name, { color: colors.text }]} numberOfLines={largeText ? undefined : 2}>
          {store.name}
        </Text>

        {store.cuisine ? (
          <Text style={[styles.cuisine, { color: colors.textMuted }]} numberOfLines={largeText ? undefined : 2}>
            {store.cuisine}
          </Text>
        ) : null}

        <View style={styles.metaRow}>
          {rating != null && rating > 0 ? (
            <View
              style={[
                styles.rating,
                rating >= 4 && styles.ratingHigh,
                rating >= 4 && { backgroundColor: colors.statusSuccess },
              ]}
            >
              <Feather name="star" size={12} color={rating >= 4 ? colors.textOnSuccessFill : colors.rating} importantForAccessibility="no" />
              <Text
                style={[
                  styles.ratingText,
                  { color: rating >= 4 ? colors.textOnSuccessFill : colors.text },
                ]}
              >
                {rating.toFixed(1)}
              </Text>
              {ratingCount != null ? (
                <Text
                  style={[
                    styles.ratingCount,
                    { color: rating >= 4 ? colors.textOnSuccessFill : colors.textMuted },
                  ]}
                >
                  ({ratingCount})
                </Text>
              ) : null}
            </View>
          ) : null}

          {store.minOrderPaisa != null && store.minOrderPaisa > 0 ? (
            <Text style={[styles.price, { color: colors.textMuted }]}>
              · {t('store.minOrder').replace('{amount}', formatPaisa(store.minOrderPaisa))}
            </Text>
          ) : null}
        </View>

        <View style={styles.badges}>
          {isClosed ? (
            <View style={[styles.pill, { backgroundColor: colors.statusErrorSurface, borderRadius: radius.xs }]}>
              <Text style={[styles.pillText, { color: colors.statusError }]}>{t('store.closed')}</Text>
            </View>
          ) : availability === 'unknown' ? (
            <View
              style={[
                styles.pill,
                { backgroundColor: colors.surface, borderColor: colors.border, borderWidth: StyleSheet.hairlineWidth, borderRadius: radius.xs },
              ]}
            >
              <Text style={[styles.pillText, { color: colors.textSecondary }]}>{t('store.availabilityUnconfirmed')}</Text>
            </View>
          ) : store.deliveryFeePaisa != null && store.deliveryFeePaisa > 0 ? (
            <View style={[styles.pill, { backgroundColor: colors.statusInfoSurface, borderRadius: radius.xs }]}>
              <Text style={[styles.pillText, { color: colors.statusInfo }]}>
                {t('store.deliveryFee').replace('{amount}', formatPaisa(store.deliveryFeePaisa))}
              </Text>
            </View>
          ) : null}
          {/* Card layout carries free delivery as the image ribbon — don't
              stack the same fact twice on one card. */}
          {isRow && isOpen && store.freeDeliveryAbovePaisa ? (
            <View style={[styles.pill, { backgroundColor: colors.statusSuccessSurface, borderRadius: radius.xs }]}>
              <Text style={[styles.pillText, { color: colors.statusSuccess }]}>
                {t('store.freeAbove').replace('{amount}', formatPaisa(store.freeDeliveryAbovePaisa))}
              </Text>
            </View>
          ) : null}
          {deliveryState && deliveryLabel ? (
            <View
              testID="restaurant-delivery-eligibility"
              style={[
                styles.pill,
                {
                  backgroundColor: deliveryState === 'available'
                    ? colors.statusSuccessSurface
                    : deliveryState === 'unavailable'
                      ? colors.statusErrorSurface
                      : colors.surface,
                  borderColor: colors.border,
                  borderWidth: deliveryState === 'checking' || deliveryState === 'unknown' ? StyleSheet.hairlineWidth : 0,
                  borderRadius: radius.xs,
                },
              ]}
            >
              <Text
                style={[
                  styles.pillText,
                  { color: deliveryState === 'available' ? colors.statusSuccess : deliveryState === 'unavailable' ? colors.statusError : colors.textSecondary },
                ]}
                numberOfLines={largeText ? undefined : 2}
              >
                {deliveryLabel}
              </Text>
            </View>
          ) : null}
        </View>
      </View>
    </TouchableOpacity>
  );
});

const styles = StyleSheet.create({
  card: {
    width: '100%',
    minWidth: 160,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  // Media-left compact row: fixed frame keeps the ETA chip and the closed dim
  // aligned while the info column takes whatever height the text needs.
  cardRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
    minHeight: 108,
  },
  mediaRow: {
    width: 108,
    alignSelf: 'flex-start',
  },
  image: {
    width: '100%',
    height: 160,
  },
  imageRow: {
    height: 108,
  },
  closedDim: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: 'rgba(17, 17, 17, 0.42)',
  },
  monogram: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  monogramText: {
    fontSize: 44,
    fontWeight: '800',
  },
  monogramTextRow: {
    fontSize: 34,
  },
  etaBadge: {
    position: 'absolute',
    bottom: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 12,
  },
  // Zomato card anatomy: offer ribbon bottom-left, ETA bottom-right.
  etaBadgeLeft: { left: 8 },
  etaBadgeRight: { right: 8 },
  offerRibbon: {
    position: 'absolute',
    left: 8,
    bottom: 8,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
  },
  ribbonText: {
    fontSize: 10,
    fontWeight: '700',
  },
  info: {
    padding: 10,
    gap: 3,
  },
  infoRow: {
    flex: 1,
    minWidth: 0,
    justifyContent: 'center',
  },
  name: {
    fontWeight: '700',
    fontSize: 15,
    lineHeight: 20,
  },
  cuisine: {
    fontSize: 12,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    flexWrap: 'wrap',
  },
  rating: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
  },
  ratingHigh: {
    paddingHorizontal: 5,
    paddingVertical: 2,
    borderRadius: 6,
  },
  ratingText: {
    fontWeight: '600',
    fontSize: 12,
  },
  ratingCount: {
    fontSize: 11,
  },
  eta: {
    fontSize: 12,
  },
  price: {
    fontSize: 12,
  },
  badges: {
    flexDirection: 'row',
    gap: 4,
    marginTop: 2,
    flexWrap: 'wrap',
  },
  pill: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  pillText: {
    fontSize: 10,
    fontWeight: '600',
  },
});
