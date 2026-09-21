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
import type { Store } from '@faltu/api-client';

interface RestaurantCardProps {
  store: Store;
  onPress: () => void;
  imageUrl?: string | null;
}

export const RestaurantCard = React.memo(function RestaurantCard({ store, onPress, imageUrl }: RestaurantCardProps) {
  const { colors } = useTheme();

  const isOpen = store.openNow ?? true;
  const rating = store.rating?.average;
  const ratingCount = store.rating?.count;

  return (
    <TouchableOpacity
      style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}
      activeOpacity={0.7}
      onPress={onPress}
      accessibilityLabel={`${store.name}${!isOpen ? ', currently closed' : ''}`}
    >
      {imageUrl ? (
        <Image
          source={{ uri: apiBaseUrl() + imageUrl }}
          style={[styles.image, { backgroundColor: colors.skeletonBase }]}
          contentFit="cover"
        />
      ) : (
        <View style={[styles.image, { backgroundColor: colors.skeletonBase, alignItems: 'center', justifyContent: 'center' }]}>
          <Feather name="map-pin" size={24} color={colors.textMuted} />
        </View>
      )}

      <View style={styles.info}>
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

          {store.slaMinutes ? (
            <Text style={[styles.eta, { color: colors.textMuted }]}>
              · {store.slaMinutes} min
            </Text>
          ) : null}

          {store.minOrderPaisa != null ? (
            <Text style={[styles.price, { color: colors.textMuted }]}>
              · {formatPaisa(store.minOrderPaisa)} min
            </Text>
          ) : null}
        </View>

        <View style={styles.badges}>
          {!isOpen ? (
            <View style={[styles.pill, { backgroundColor: colors.statusErrorSurface }]}>
              <Text style={[styles.pillText, { color: colors.textOnError }]}>Closed</Text>
            </View>
          ) : store.deliveryFeePaisa != null && store.deliveryFeePaisa > 0 ? (
            <View style={[styles.pill, { backgroundColor: colors.statusInfoSurface }]}>
              <Text style={[styles.pillText, { color: colors.textOnInfo }]}>
                Delivery {formatPaisa(store.deliveryFeePaisa)}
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
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
    marginRight: 10,
  },
  image: {
    width: '100%',
    height: 100,
    borderTopLeftRadius: 12,
    borderTopRightRadius: 12,
  },
  info: {
    padding: 10,
    gap: 3,
  },
  name: {
    fontWeight: '700',
    fontSize: 14,
    lineHeight: 18,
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
