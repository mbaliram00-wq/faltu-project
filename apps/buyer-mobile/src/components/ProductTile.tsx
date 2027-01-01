/**
 * ProductTile — compact vertical card for horizontal shelves.
 * Image-first with offer badge, veg mark, rating, MRP strike-through and an
 * ADD button that morphs into a stepper once in cart.
 */
import React from 'react';
import { CatalogPhoto } from './CatalogPhoto';
import { Text, View, StyleSheet, TouchableOpacity } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useTheme } from '../theme/ThemeProvider';
import { type, MIN_TAP_TARGET } from '../theme/type';
import { useLocale } from '../i18n/LocaleProvider';
import { elevation } from '../theme/elevation';
import { CartStepper, productStepTestIds } from './CartStepper';
import { StockBadge } from './StockBadge';
import { VegMark } from './VegMark';
import { formatPaisa } from './PriceText';
import { perUnitPrice } from '@faltu/buyer-app';
import { pdpDiscount } from '../utils/pdpState';
import { apiBaseUrl } from '../config/apiBaseUrl';
import { isPlaceholderImage, mediaTint } from '../utils/mediaTint';
import type { StoreProduct } from '@faltu/api-client';

interface ProductTileProps {
  product: StoreProduct;
  cartQty: number;
  isFavorite: boolean;
  onAdd: () => void;
  onDec: () => void;
  onInc: () => void;
  onToggleFavorite: () => void;
  onPress?: () => void;
  width?: number;
  /** City ETA, e.g. "8 min" — wins over catalog deliveryTime. */
  etaLabel?: string;
  orderable?: boolean;
  orderabilityLabel?: string;
}

export function ProductTile({
  product,
  cartQty,
  isFavorite,
  onAdd,
  onDec,
  onInc,
  onToggleFavorite,
  onPress,
  width = 156,
  etaLabel,
  orderable = true,
  orderabilityLabel,
}: ProductTileProps) {
  const { colors, radius, space, isDark } = useTheme();
  const { t } = useLocale();
  // Placeholder URLs have no photo — monogram tile instead of a letterboxed
  // SVG (see mediaTint.ts).
  const showImg = !isPlaceholderImage(product.imageUrl);
  const photoFallback = (
    <View
            style={[
              styles.image,
              { backgroundColor: mediaTint(product.name, isDark), borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
            ]}
          >
            <Text style={[type.title, { color: colors.textMuted }]}>{product.name.slice(0, 1)}</Text>
          </View>
  );
  // packSize is the catalogued field; weight is the legacy alias some feeds use.
  const pack = product.packSize ?? product.weight ?? null;
  // Same discount truth as PDP so a shelf tile never disagrees with the product.
  const discount = pdpDiscount(product.pricePaisa, product.mrpPaisa, product.savingsPaisa);
  const savings = discount?.savePaisa ?? 0;
  const mrp = discount?.mrpPaisa ?? product.pricePaisa;
  const offerPct = discount?.pct ?? 0;
  const unit = perUnitPrice(product.pricePaisa, pack, 1);
  const outOfStock = product.available != null && product.available <= 0;
  const rating = product.rating;
  const priceLabel = formatPaisa(product.pricePaisa);
  const a11yLabel =
    `${product.name}${pack ? `, ${pack}` : ''}, ${priceLabel}` +
    `${offerPct ? `, ${t('product.percentOffA11y').replace('{percent}', String(offerPct))}` : ''}${outOfStock ? `, ${t('product.outOfStock')}` : ''}${!orderable && orderabilityLabel ? `, ${orderabilityLabel}` : ''}`;

  return (
    <TouchableOpacity
      testID="product-tile"
      style={[
        styles.tile,
        elevation(colors.shadow, 'card'),
        {
          width,
          backgroundColor: colors.surface,
          borderColor: colors.border,
          borderRadius: radius.lg,
          padding: space.xs,
          gap: space['2xs'],
        },
      ]}
      activeOpacity={0.85}
      onPress={onPress}
      disabled={!onPress}
      accessibilityRole={onPress ? 'button' : undefined}
      accessibilityLabel={a11yLabel}
    >
      <View>
        {showImg ? (
          <CatalogPhoto
            uri={apiBaseUrl() + product.imageUrl}
            style={[styles.image, { backgroundColor: colors.skeletonBase, borderRadius: radius.md }]}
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
          style={styles.favBtn}
          onPress={onToggleFavorite}
          accessibilityRole="button"
          accessibilityLabel={t(isFavorite ? 'product.unsaveName' : 'product.saveName').replace('{name}', product.name)}
          accessibilityState={{ selected: isFavorite }}
          hitSlop={{ top: 4, bottom: 4, left: 4, right: 4 }}
        >
          <View style={[styles.favDisc, { backgroundColor: colors.surface }]}>
            <Feather name="heart" size={15} color={isFavorite ? colors.danger : colors.textMuted} importantForAccessibility="no" />
          </View>
        </TouchableOpacity>

        {outOfStock ? (
          <View pointerEvents="none" style={[styles.soldOut, { backgroundColor: colors.imageScrim, borderRadius: radius.md }]}>
            <Text style={[styles.soldOutText, { color: colors.textOnAccent }]}>{t('product.soldOut')}</Text>
          </View>
        ) : null}

        {/* Blinkit-card anatomy: quick-add rides the image, not a row below it. */}
        <View style={styles.addOverlay} onStartShouldSetResponder={() => true}>
          <CartStepper
            cartQty={cartQty}
            available={product.available}
            onAdd={onAdd}
            onDec={onDec}
            onInc={onInc}
            disabled={outOfStock}
            canAdd={orderable}
            addDisabledReason={orderabilityLabel}
            productLabel={`${product.name}${pack ? `, ${pack}` : ''}, ${priceLabel}`}
            testIds={productStepTestIds(String(product.id))}
          />
        </View>
      </View>

      <View style={styles.metaRow}>
        {etaLabel || product.deliveryTime ? (
          <View style={[styles.etaPill, { backgroundColor: colors.accentPale }]}>
            <Feather name="clock" size={10} color={colors.accent} importantForAccessibility="no" />
            <Text style={[styles.etaText, { color: colors.accent }]}>{etaLabel ?? product.deliveryTime}</Text>
          </View>
        ) : rating != null && rating > 0 ? (
          <View style={[styles.etaPill, { backgroundColor: colors.ratingSurface }]}>
            <Feather name="star" size={10} color={colors.rating} importantForAccessibility="no" />
            <Text style={[styles.etaText, { color: colors.textSecondary }]}>{rating.toFixed(1)}</Text>
          </View>
        ) : null}
        <VegMark veg={typeof product.veg === 'boolean' ? product.veg : undefined} />
      </View>

      <Text style={[type.label, { color: colors.text, minHeight: 34 }]} numberOfLines={2}>
        {product.name}
      </Text>
      {pack ? (
        <Text style={[type.caption, { color: colors.textMuted }]} numberOfLines={1}>
          {pack}
        </Text>
      ) : (
        // ponytail: reserve the pack line so tiles in a grid row share one height
        <View style={styles.packSlot} />
      )}

      <View style={styles.priceRow}>
        <Text style={[type.bodyStrong, { color: colors.price }]}>{formatPaisa(product.pricePaisa)}</Text>
        {savings > 0 ? (
            <Text style={[type.caption, styles.strike, { color: colors.textSecondary }]}>{formatPaisa(mrp)}</Text>
        ) : null}
        {unit ? <Text style={[type.caption, { color: colors.textMuted }]}>{unit.label}</Text> : null}
      </View>

      {product.available != null && !outOfStock ? (
        <StockBadge stock={product.available} testID={`product-stock-${product.id}`} />
      ) : (
        <View style={styles.stockSlot} />
      )}
      {!orderable && orderabilityLabel ? (
        <Text style={[type.caption, { color: colors.textMuted }]} numberOfLines={2} accessibilityRole="text">
          {orderabilityLabel}
        </Text>
      ) : null}
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  tile: {
    borderWidth: StyleSheet.hairlineWidth,
    justifyContent: 'space-between',
  },
  image: {
    width: '100%',
    height: 120,
  },
  offerBadge: {
    position: 'absolute',
    top: 0,
    left: 0,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  offerText: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.3,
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
  soldOut: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  soldOutText: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 1,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 18,
  },
  packSlot: {
    height: 16,
  },
  stockSlot: {
    height: 20,
  },
  etaPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: 4,
  },
  etaText: {
    fontSize: 10,
    fontWeight: '700',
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
  addOverlay: {
    position: 'absolute',
    bottom: 4,
    right: 4,
  },
});
