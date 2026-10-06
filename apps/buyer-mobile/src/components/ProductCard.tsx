/**
 * ProductCard — full-width row for lists (Home products, Search, menus, cart).
 * Image-first row with offer badge, veg mark, rating, MRP strike-through and a
 * compact add-to-cart stepper.
 */
import React from 'react';
import { Image } from 'expo-image';
import { Text, View, StyleSheet, TouchableOpacity } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useTheme } from '../theme/ThemeProvider';
import { type } from '../theme/type';
import { CartStepper, productStepTestIds } from './CartStepper';
import { StockBadge } from './StockBadge';
import { VegMark } from './VegMark';
import { formatPaisa } from './PriceText';
import { perUnitPrice, stockBadge } from '@faltu/buyer-app';
import { pdpDiscount } from '../utils/pdpState';
import { vegMark } from '../utils/veg';
import type { StoreProduct } from '@faltu/api-client';

import { apiBaseUrl } from '../config/apiBaseUrl';
import { isPlaceholderImage, mediaTint } from '../utils/mediaTint';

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
  /** false = store closed → ADD disabled (stepper dims). Default true. */
  orderable?: boolean;
  /**
   * false = hide the healthy "In stock" pill and only show the badge when it
   * carries news (Only N left / Back soon). Restaurant menus set it: a pill on
   * every single row is noise, and in-stock is the default expectation there.
   */
  showHealthyStock?: boolean;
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
  orderable = true,
  showHealthyStock = true,
}: ProductCardProps) {
  const { colors, radius, space, isDark } = useTheme();
  // Placeholder URLs have no photo behind them — fall through to the monogram
  // tile (see mediaTint.ts) instead of a grey-letterboxed SVG.
  const showImg = !isPlaceholderImage(product.imageUrl);
  // packSize is the catalogued field; weight is the legacy alias some feeds use.
  const pack = product.packSize ?? product.weight ?? null;
  const unit = perUnitPrice(product.pricePaisa, pack, 1);
  // Same discount truth as PDP (mrpPaisa wins, savingsPaisa fallback) so a
  // card and the product behind it never disagree about the offer.
  const discount = pdpDiscount(product.pricePaisa, product.mrpPaisa, product.savingsPaisa);
  const savings = discount?.savePaisa ?? 0;
  const mrp = discount?.mrpPaisa ?? product.pricePaisa;
  const offerPct = discount?.pct ?? 0;
  const outOfStock = product.available != null && product.available <= 0;
  const rating = product.rating;

  const pressable = Boolean(onPress);
  // One announcement for the whole row: what it is, which pack, what it costs,
  // whether you can have it. The stepper repeats name+price so its own
  // "Add to cart" is never a floating, unnamed action.
  const priceLabel = formatPaisa(product.pricePaisa);
  const a11yLabel =
    `${product.name}${pack ? `, ${pack}` : ''}, ${priceLabel}` +
    `${offerPct ? `, ${offerPct} percent off` : ''}${outOfStock ? ', out of stock' : ''}`;
  return (
    <TouchableOpacity
      onPress={onPress}
      testID="product-card"
      activeOpacity={0.85}
      disabled={!pressable}
      accessible={false}
      style={[styles.row, { borderBottomColor: colors.border, gap: space.sm }]}
      accessibilityRole={pressable ? 'button' : undefined}
      accessibilityLabel={a11yLabel}
    >
      {/* Image */}
      <View>
        {showImg ? (
          <Image
            source={{ uri: apiBaseUrl() + product.imageUrl }}
            style={[styles.image, { backgroundColor: colors.skeletonBase, borderRadius: radius.md }]}
            contentFit="cover"
            transition={200}
          />
        ) : (
          <View
            style={[
              styles.image,
              { backgroundColor: mediaTint(product.name, isDark), borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
            ]}
          >
            <Text style={[type.title, { color: colors.textMuted }]}>{product.name.slice(0, 1)}</Text>
          </View>
        )}
        {offerPct > 0 ? (
          <View style={[styles.offerBadge, { backgroundColor: colors.offer, borderBottomRightRadius: radius.sm }]}>
            <Text style={[styles.offerText, { color: colors.textOnAccent }]}>{offerPct}% OFF</Text>
          </View>
        ) : null}
        <TouchableOpacity
          onPress={onToggleFavorite}
          style={styles.favBtn}
          accessibilityRole="button"
          accessibilityLabel={isFavorite ? `Unsave ${product.name}` : `Save ${product.name}`}
          accessibilityState={{ selected: isFavorite }}
        >
          <View style={[styles.favDisc, { backgroundColor: colors.surface }]}>
            <Feather
              name="heart"
              size={15}
              color={isFavorite ? colors.danger : colors.textMuted}
            />
          </View>
        </TouchableOpacity>
      </View>

      {/* Info */}
      <View style={styles.info}>
        <View style={styles.badges}>
          <VegMark veg={vegMark(product)} />
          {rating != null && rating > 0 ? (
            <View style={[styles.ratingPill, { backgroundColor: colors.ratingSurface }]}>
              <Feather name="star" size={10} color={colors.rating} />
              <Text style={[styles.ratingText, { color: colors.textSecondary }]}>{rating.toFixed(1)}</Text>
            </View>
          ) : null}
        </View>
        <Text style={[type.bodyStrong, styles.name, { color: colors.text }]} numberOfLines={2}>
          {product.name}
        </Text>

        {pack ? (
          <Text style={[type.caption, { color: colors.textMuted }]}>{pack}</Text>
        ) : product.brand ? (
          <Text style={[type.caption, { color: colors.textMuted }]}>{product.brand}</Text>
        ) : null}

        <View style={styles.priceRow}>
          <Text style={[type.bodyStrong, { color: colors.price }]}>
            {formatPaisa(product.pricePaisa)}
          </Text>
          {savings > 0 ? (
            <Text style={[type.caption, styles.strike, { color: colors.textSecondary }]}>{formatPaisa(mrp)}</Text>
          ) : null}
          {unit ? (
            <Text style={[type.caption, { color: colors.textMuted }]}>{unit.label}</Text>
          ) : null}
        </View>

        {product.available != null && !outOfStock && (showHealthyStock || stockBadge(product.available).tone !== 'success') ? (
          <StockBadge stock={product.available} testID={`product-stock-${product.id}`} />
        ) : outOfStock ? (
          <Text style={[type.caption, { color: colors.stockUnavailable, fontWeight: '700' }]}>Out of stock</Text>
        ) : null}
      </View>

      {/* Quick-add */}
        <View style={styles.addWrap} onStartShouldSetResponder={() => true}>
          <CartStepper
          cartQty={cartQty}
          available={product.available}
          onAdd={onAdd}
          onDec={onDec}
          onInc={onInc}
          disabled={loading || outOfStock || !orderable}
          productLabel={`${product.name}${pack ? `, ${pack}` : ''}, ${priceLabel}`}
          testIds={productStepTestIds(String(product.id))}
        />
      </View>
    </TouchableOpacity>
  );
});

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  image: {
    width: 84,
    height: 84,
    flexShrink: 0,
  },
  offerBadge: {
    position: 'absolute',
    top: 0,
    left: 0,
    paddingHorizontal: 5,
    paddingVertical: 2,
  },
  offerText: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.3,
  },
  info: {
    flex: 1,
    gap: 3,
  },
  badges: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 16,
  },
  ratingPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: 4,
  },
  ratingText: {
    fontSize: 10,
    fontWeight: '700',
  },
  name: {
    flex: 1,
  },
  favBtn: {
    position: 'absolute',
    top: 0,
    right: 0,
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  favDisc: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  priceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexWrap: 'wrap',
  },
  strike: {
    textDecorationLine: 'line-through',
  },
  addWrap: {
    alignSelf: 'center',
    flexShrink: 0,
  },
});
