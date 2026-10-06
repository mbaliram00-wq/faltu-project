/**
 * RestaurantCard — horizontal card for food discovery.
 * Shows: image, name, rating, cuisine, ETA, price range, offer.
 */
import React from 'react';
import { Image } from 'expo-image';
import { Text, TouchableOpacity, View, StyleSheet } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useTheme } from '../theme/ThemeProvider';
import { formatPaisa } from './PriceText';
import { apiBaseUrl } from '../config/apiBaseUrl';
import { isPlaceholderImage, mediaTint } from '../utils/mediaTint';
import type { Store } from '@faltu/api-client';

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
}

export const RestaurantCard = React.memo(function RestaurantCard({ store, onPress, imageUrl, testID = 'restaurant-card', layout = 'card' }: RestaurantCardProps) {
  const { colors, radius, isDark } = useTheme();

  const isOpen = store.openNow ?? true;
  const rating = store.rating?.average;
  const ratingCount = store.rating?.count;
  const etaMin = store.slaMinutes ?? store.etaMinutes ?? null;
  const isRow = layout === 'row';
  // Placeholder URLs render as a tinted monogram tile — see mediaTint.ts.
  const hasPhoto = !isPlaceholderImage(imageUrl);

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
      accessibilityLabel={`${store.name}${rating != null && rating > 0 ? `, rated ${rating.toFixed(1)}` : ''}${etaMin ? `, ${etaMin} min` : ''}${!isOpen ? ', currently closed' : ''}`}
      accessibilityState={{ disabled: !isOpen }}
    >
      <View style={isRow ? styles.mediaRow : undefined}>
        {hasPhoto ? (
          <Image
            source={{ uri: apiBaseUrl() + imageUrl }}
            style={[styles.image, isRow && styles.imageRow, { backgroundColor: colors.skeletonBase }]}
            contentFit="cover"
          />
        ) : (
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
        )}
        {!isOpen ? <View style={styles.closedDim} pointerEvents="none" /> : null}
        {etaMin ? (
          <View style={[styles.etaBadge, { backgroundColor: colors.accentPale }]}>
            <Feather name="clock" size={10} color={colors.accent} />
            <Text style={[styles.pillText, { color: colors.accent }]}>{etaMin} min</Text>
          </View>
        ) : null}
      </View>

      <View style={[styles.info, isRow && styles.infoRow]}>
        <Text style={[styles.name, { color: colors.text }]} numberOfLines={1}>
          {store.name}
        </Text>

        {store.cuisine ? (
          <Text style={[styles.cuisine, { color: colors.textMuted }]} numberOfLines={1}>
            {store.cuisine}
          </Text>
        ) : null}

        <View style={styles.metaRow}>
          {rating != null && rating > 0 ? (
            <View style={styles.rating}>
              <Feather name="star" size={12} color={colors.rating} />
              <Text style={[styles.ratingText, { color: colors.text }]}>
                {rating.toFixed(1)}
              </Text>
              {ratingCount != null ? (
                <Text style={[styles.ratingCount, { color: colors.textMuted }]}>
                  ({ratingCount})
                </Text>
              ) : null}
            </View>
          ) : (
            <Text style={[styles.eta, { color: colors.textMuted }]}>NEW</Text>
          )}

          {store.minOrderPaisa != null && store.minOrderPaisa > 0 ? (
            <Text style={[styles.price, { color: colors.textMuted }]}>
              · Min order {formatPaisa(store.minOrderPaisa)}
            </Text>
          ) : null}
        </View>

        <View style={styles.badges}>
          {!isOpen ? (
            <View style={[styles.pill, { backgroundColor: colors.statusErrorSurface, borderRadius: radius.xs }]}>
              <Text style={[styles.pillText, { color: colors.statusError }]}>Closed</Text>
            </View>
          ) : store.deliveryFeePaisa != null && store.deliveryFeePaisa > 0 ? (
            <View style={[styles.pill, { backgroundColor: colors.statusInfoSurface, borderRadius: radius.xs }]}>
              <Text style={[styles.pillText, { color: colors.statusInfo }]}>
                Delivery {formatPaisa(store.deliveryFeePaisa)}
              </Text>
            </View>
          ) : null}
          {isOpen && store.freeDeliveryAbovePaisa ? (
            <View style={[styles.pill, { backgroundColor: colors.statusSuccessSurface, borderRadius: radius.xs }]}>
              <Text style={[styles.pillText, { color: colors.statusSuccess }]}>
                Free above {formatPaisa(store.freeDeliveryAbovePaisa)}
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
    height: 108,
  },
  mediaRow: {
    width: 108,
  },
  image: {
    width: '100%',
    height: 140,
  },
  imageRow: {
    height: '100%',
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
    left: 8,
    bottom: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 12,
  },
  info: {
    padding: 10,
    gap: 3,
  },
  infoRow: {
    flex: 1,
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
