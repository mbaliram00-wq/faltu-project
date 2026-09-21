/**
 * ProductCard — grid/list row for a grocery product.
 * Shows: image, name, weight/pack, price (with unit price), stock badge, quick-add stepper.
 * Uses: stepperState (cart-stepper), perUnitPrice, stockBadge from @faltu/buyer-app.
 */
import React, { useCallback } from 'react';
import { Image } from 'expo-image';
import { Text, View, StyleSheet, TouchableOpacity } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useTheme } from '../theme/ThemeProvider';
import { CartStepper } from './CartStepper';
import { StockBadge } from './StockBadge';
import { formatPaisa } from './PriceText';
import { perUnitPrice } from '../utils/perUnitPrice';
import type { StoreProduct } from '@faltu/api-client';

import { apiBaseUrl } from '../config/apiBaseUrl';

interface ProductCardProps {
  product: StoreProduct;
  cartQty: number;
  isFavorite: boolean;
  onAdd: () => void;
  onDec: () => void;
  onInc: () => void;
  onToggleFavorite: () => void;
  onPress?: () => void;
  loading?: boolean;
}

export const ProductCard = React.memo(function ProductCard({
  product,
  cartQty,
  isFavorite,
  onAdd,
  onDec,
  onInc,
  onToggleFavorite,
  onPress,
  loading,
}: ProductCardProps) {
  const { colors } = useTheme();
  const unit = perUnitPrice(product.pricePaisa, product.weight ?? null, 1);
  const savings = product.savingsPaisa && product.savingsPaisa > 0;

  return (
    <TouchableOpacity
      onPress={onPress}
      activeOpacity={0.85}
      style={[styles.row, { borderBottomColor: colors.border }]}
      accessibilityRole="button"
      accessibilityLabel={`${product.name}, ${formatPaisa(product.pricePaisa)}`}
    >
      {/* Image */}
      {product.imageUrl ? (
        <Image
          source={{ uri: apiBaseUrl() + product.imageUrl }}
          style={[styles.image, { backgroundColor: colors.skeletonBase }]}
          contentFit="cover"
        />
      ) : (
        <View style={[styles.image, { backgroundColor: colors.skeletonBase, alignItems: 'center', justifyContent: 'center' }]}>
          <Feather name="image" size={20} color={colors.textMuted} />
        </View>
      )}

      {/* Info */}
      <View style={styles.info}>
        <View style={styles.nameRow}>
          <Text style={[styles.name, { color: colors.text }]} numberOfLines={2}>
            {product.name}
          </Text>
          <TouchableOpacity
            onPress={onToggleFavorite}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            accessibilityLabel={isFavorite ? `Unsave ${product.name}` : `Save ${product.name}`}
          >
            <Feather
              name="heart"
              size={16}
              color={isFavorite ? colors.danger : colors.textMuted}
            />
          </TouchableOpacity>
        </View>

        {product.weight ? (
          <Text style={[styles.meta, { color: colors.textMuted }]}>{product.weight}</Text>
        ) : product.category ? (
          <Text style={[styles.meta, { color: colors.textMuted }]}>{product.category}</Text>
        ) : null}

        <View style={styles.priceRow}>
          <Text style={[styles.price, { color: colors.price }]}>
            {formatPaisa(product.pricePaisa)}
          </Text>
          {unit ? (
            <Text style={[styles.unit, { color: colors.textMuted }]}>{unit.label}</Text>
          ) : null}
          {savings ? (
            <Text style={[styles.savings, { color: colors.priceSavings }]}>
              Save {formatPaisa(product.savingsPaisa!)}
            </Text>
          ) : null}
        </View>

        {product.available != null && (
          <StockBadge stock={product.available ?? 0} />
        )}
      </View>

      {/* Quick-add */}
      <View style={styles.addWrap}>
        <CartStepper
          cartQty={cartQty}
          available={product.available}
          onAdd={onAdd}
          onDec={onDec}
          onInc={onInc}
          disabled={loading}
        />
      </View>
    </TouchableOpacity>
  );
});

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  image: {
    width: 72,
    height: 72,
    borderRadius: 8,
    flexShrink: 0,
  },
  info: {
    flex: 1,
    gap: 3,
  },
  nameRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 4,
  },
  name: {
    fontWeight: '600',
    fontSize: 14,
    flex: 1,
    lineHeight: 18,
  },
  meta: {
    fontSize: 12,
  },
  priceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexWrap: 'wrap',
  },
  price: {
    fontWeight: '700',
    fontSize: 15,
  },
  unit: {
    fontSize: 11,
  },
  savings: {
    fontSize: 11,
    fontWeight: '600',
  },
  addWrap: {
    alignSelf: 'center',
    flexShrink: 0,
  },
});
