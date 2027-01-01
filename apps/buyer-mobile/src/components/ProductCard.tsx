/**
 * ProductCard — full-width row for lists (Home products, Search, menus, cart).
 * Image-first row with offer badge, veg mark, rating, MRP strike-through and a
 * compact add-to-cart stepper.
 */
import React from 'react';
import { CatalogPhoto } from './CatalogPhoto';
import { Text, View, StyleSheet, TouchableOpacity } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useTheme } from '../theme/ThemeProvider';
import { type, MIN_TAP_TARGET } from '../theme/type';
import { useLocale } from '../i18n/LocaleProvider';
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
  /**
   * `row` = list row with the stepper at the trailing edge (grocery shelves,
   * search). `menu` = restaurant-menu anatomy: larger image and the stepper
   * overlapping the image's bottom edge, so action and photo stay together
   * (Zomato menu card, V17).
   */
  variant?: 'row' | 'menu';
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
  variant = 'row',
}: ProductCardProps) {
  const { colors, radius, space, isDark } = useTheme();
  const { t } = useLocale();
  // Placeholder URLs have no photo behind them — fall through to the monogram
  // tile (see mediaTint.ts) instead of a grey-letterboxed SVG.
  const showImg = !isPlaceholderImage(product.imageUrl);
  const photoFallback = (
    <View
            style={[
              styles.image,
              variant === 'menu' && styles.imageMenu,
              { backgroundColor: mediaTint(product.name, isDark), borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
            ]}
          >
            <Text style={[type.title, { color: colors.textMuted }]}>{product.name.slice(0, 1)}</Text>
          </View>
  );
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
    `${offerPct ? `, ${t('product.percentOffA11y').replace('{percent}', String(offerPct))}` : ''}${outOfStock ? `, ${t('product.outOfStock')}` : ''}`;
  const stepper = (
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
  );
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
          <CatalogPhoto
            uri={apiBaseUrl() + product.imageUrl}
            style={[
              styles.image,
              variant === 'menu' && styles.imageMenu,
              { backgroundColor: colors.skeletonBase, borderRadius: radius.md },
            ]}
            fallback={photoFallback}
            transition={200}
          />
        ) : photoFallback}
        {offerPct > 0 ? (
          <View style={[styles.offerBadge, { backgroundColor: colors.offer, borderBottomRightRadius: radius.sm }]}>
            <Text style={[styles.offerText, { color: colors.textOnOffer }]}>{t('product.percentOffBadge').replace('{percent}', String(offerPct))}</Text>
          </View>
        ) : null}
        <TouchableOpacity
          onPress={onToggleFavorite}
          style={styles.favBtn}
          accessibilityRole="button"
          accessibilityLabel={t(isFavorite ? 'product.unsaveName' : 'product.saveName').replace('{name}', product.name)}
          accessibilityState={{ selected: isFavorite }}
          hitSlop={{ top: 4, bottom: 4, left: 4, right: 4 }}
        >
          <View style={[styles.favDisc, { backgroundColor: colors.surface }]}>
            <Feather
              name="heart"
              size={15}
              color={isFavorite ? colors.danger : colors.textMuted}
             importantForAccessibility="no" />
          </View>
        </TouchableOpacity>
        {/* Menu anatomy: the stepper rides the image's bottom edge. */}
        {variant === 'menu' ? (
          <View style={styles.menuAdd} onStartShouldSetResponder={() => true}>
            {stepper}
          </View>
        ) : null}
      </View>

      {/* Info */}
      <View style={styles.info}>
        <View style={styles.badges}>
          <VegMark veg={vegMark(product)} />
          {rating != null && rating > 0 ? (
            <View style={[styles.ratingPill, { backgroundColor: colors.ratingSurface }]}>
              <Feather name="star" size={10} color={colors.rating}  importantForAccessibility="no" />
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

        {variant === 'menu' && product.description ? (
          <Text style={[type.caption, { color: colors.textMuted }]} numberOfLines={1}>
            {product.description}
          </Text>
        ) : null}

        <View style={styles.priceRow}>
          <Text style={[type.section, { color: colors.price }]}>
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
          <Text style={[type.caption, { color: colors.stockUnavailable, fontWeight: '700' }]}>{t('product.outOfStockTitle')}</Text>
        ) : null}
      </View>

      {/* Quick-add — row variant keeps it at the trailing edge; the menu
          variant renders it on the image instead. */}
      {variant === 'row' ? (
        <View style={styles.addWrap} onStartShouldSetResponder={() => true}>
          {stepper}
        </View>
      ) : null}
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
    width: 96,
    height: 96,
    flexShrink: 0,
  },
  imageMenu: {
    width: 112,
    height: 112,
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
    width: MIN_TAP_TARGET,
    height: MIN_TAP_TARGET,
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
  menuAdd: {
    position: 'absolute',
    bottom: -8,
    right: 0,
  },
});
