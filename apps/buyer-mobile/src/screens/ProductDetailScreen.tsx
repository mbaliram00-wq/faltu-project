/**
 * ProductDetail — grocery product / restaurant dish detail.
 *
 * Single source of truth: `selectedId → product` object. Route params seed
 * the screen instantly; `GET /products/:productId` revalidates on mount,
 * on AppState foreground, and on variant change. CTA truth lives in the
 * pure pdpState machine (loading/error/offline/unserviceable/price_unknown/
 * oos/stepper/add) — this file only feeds it inputs and renders outcomes.
 *
 * Never faked (backend has no such data): nutrition, ingredients, allergens,
 * specs, shelf-life, product-level offers, FBT, substitution, store switch,
 * multi-image photography. Images render only when `images[]` (or the
 * legacy imageUrl fallback) actually provides them.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Feather } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { useTheme } from '../theme/ThemeProvider';
import { type, MIN_TAP_TARGET } from '../theme/type';
import { useNavigation, useRoute } from '@react-navigation/native';
import { useCart } from '../state/CartProvider';
import { useCatalog } from '../state/CatalogContext';
import { useFavorites } from '../state/FavoritesContext';
import { useLocation } from '../state/LocationContext';
import { useCartConflict } from '../hooks/useCartConflict';
import { CartStepper } from '../components/CartStepper';
import { StockBadge } from '../components/StockBadge';
import { VegMark } from '../components/VegMark';
import { EmptyStateView } from '../components/EmptyStateView';
import { SkeletonView } from '../components/SkeletonView';
import { useNetworkStatus } from '../components/NetworkBanner';
import { SectionHeader } from '../components/SectionHeader';
import { ProductTile } from '../components/ProductTile';
import { ProductGallery, productImageUri } from '../components/ProductGallery';
import { formatPaisa } from '../components/PriceText';
import { toast } from '../components/ToastContainer';
import { perUnitPrice } from '@faltu/buyer-app';
import { pdpCtaState, pdpDiscount, splitProductName } from '../utils/pdpState';
import { vegMark } from '../utils/veg';
import { isPlaceholderImage, mediaTint } from '../utils/mediaTint';
import { maxContentWidth } from '../theme/adaptive';
import { getApiClient } from '../infrastructure/apiClient';
import { logEvent, logError } from '../observability/logger';
import type { Addon, Store, StoreProduct } from '@faltu/api-client';
import { useLocale } from '../i18n/LocaleProvider';
import { resolveSearchOutletAvailability, type SearchOutletAvailability } from '../utils/searchOutletAvailability';

export function ProductDetailScreen() {
  const route = useRoute<any>();
  const productId = String(route.params?.productId ?? '');
  return <ProductDetailContent key={productId} productId={productId} />;
}

function ProductDetailContent({ productId }: { productId: string }) {
  const { colors, radius, space, isDark } = useTheme();
  const { t } = useLocale();
  const navigation = useNavigation();
  const route = useRoute<any>();
  const insets = useSafeAreaInsets();
  const network = useNetworkStatus();

  const routeProduct = (route.params?.product ?? null) as StoreProduct | null;
  const routeStoreId = String(route.params?.storeId ?? '');

  const { products } = useCatalog();
  const catalogRef = useRef(products);
  catalogRef.current = products;

  const { cart, setQty, adjustQty } = useCart();
  const { favorites, toggleFavorite } = useFavorites();
  const { serviceable, delivery, lat, lng } = useLocation();
  const hasDeliveryPin = lat != null && lng != null;

  const [product, setProduct] = useState<StoreProduct | null>(routeProduct && String(routeProduct.id) === productId ? routeProduct : null);
  const [fetching, setFetching] = useState(true);
  const [fetchFailed, setFetchFailed] = useState(false);
  const [siblings, setSiblings] = useState<StoreProduct[]>([]);
  const [related, setRelated] = useState<StoreProduct[]>([]);
  const [imageFailed, setImageFailed] = useState(false);
  const [store, setStore] = useState<Store | null>(null);
  const openedRef = useRef<string | null>(null);
  const productRequestId = useRef(0);

  // Cross-store adds must go through the conflict dialog — direct addToCart
  // silently wipes the other store's cart server-side. storeId comes from the
  // product itself (source of truth), never the route alone.
  const storeId: string = product?.storeId ?? routeStoreId ?? '';
  const outletProbeKey = storeId + ':' + (hasDeliveryPin ? String(lat) + ':' + String(lng) : 'no-pin');
  const [deliveryRetry, setDeliveryRetry] = useState(0);
  const [outletProbe, setOutletProbe] = useState<{ key: string; state: SearchOutletAvailability }>({ key: '', state: 'unknown' });
  const outletDeliveryState = outletProbe.key === outletProbeKey
    ? outletProbe.state
    : hasDeliveryPin ? 'checking' : 'unknown';
  const outletDeliveryLabel = outletDeliveryState === 'available'
    ? t('search.deliveryAvailable')
    : outletDeliveryState === 'unavailable'
      ? t('search.deliveryUnavailable')
      : outletDeliveryState === 'checking'
        ? t('search.deliveryChecking')
        : hasDeliveryPin ? t('search.deliveryUnknown') : t('search.deliverySetAddress');
  const outletCanAdd = outletDeliveryState === 'available';
  const currentStore = store?.id === storeId ? store : null;
  const isFoodProduct = Boolean(currentStore?.cuisine?.trim());
  const { handleAddToCart, dialog } = useCartConflict(storeId);

  /** Authoritative fetch: mount, foreground, variant change (via productId). */
  const refresh = useCallback(async () => {
    // Foreground refreshes and variant changes can overlap. Only the newest
    // request may publish product/price/stock state or clear the busy flag.
    const requestId = ++productRequestId.current;
    if (!productId) {
      setFetching(false);
      return;
    }
    setFetching(true);
    try {
      const p = await getApiClient().getProduct(productId);
      if (requestId !== productRequestId.current) return;
      setProduct(p);
      setFetchFailed(false);
      if (openedRef.current !== productId) {
        openedRef.current = productId;
        logEvent('pdp.open', {
          productId,
          storeId: p.storeId,
          pricePaisa: p.pricePaisa,
          available: p.available ?? null,
          variant: Boolean(p.variantGroupId),
        });
      }
    } catch (e) {
      if (requestId !== productRequestId.current) return;
      setFetchFailed(true);
      logError('pdp.fetch_fail', e, { productId });
    } finally {
      if (requestId === productRequestId.current) setFetching(false);
    }
  }, [productId]);

  // Ignore any request still resolving after this screen leaves the stack.
  useEffect(() => () => {
    productRequestId.current += 1;
  }, []);

  // Seed from params/catalog for instant paint, then revalidate.
  useEffect(() => {
    const seed =
      routeProduct && String(routeProduct.id) === productId
        ? routeProduct
        : (catalogRef.current.find((p: any) => String(p.id) === productId) ?? null);
    setProduct(seed);
    setImageFailed(false);
    setSiblings([]);
    setRelated([]);
    void refresh();
  }, [productId, refresh]);

  // Revalidate when app returns to foreground (prices/stock drift).
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') void refresh();
    });
    return () => sub.remove();
  }, [refresh]);

  const variantGroupId = product?.variantGroupId ?? null;
  useEffect(() => {
    if (!variantGroupId || !storeId) {
      setSiblings([]);
      return;
    }
    let cancelled = false;
    getApiClient()
      .listStoreProducts(storeId, { variantGroupId, limit: 20 })
      .then((rows) => {
        if (!cancelled) setSiblings(rows.filter((row) => String(row.storeId) === storeId && row.variantGroupId === variantGroupId));
      })
      .catch(() => {
        /* chips degrade to single-pack display */
      });
    return () => {
      cancelled = true;
    };
  }, [variantGroupId, storeId]);

  // Zomato parity: add-on chips for the dish (EXTRA cheese style). Selection
  // rides on top of the base price; the add call carries customizations.
  const [addons, setAddons] = useState<Addon[]>([]);
  const [selectedAddonIds, setSelectedAddonIds] = useState<Set<string>>(new Set());
  useEffect(() => {
    // Dish add-ons are a food-store capability. Avoid an unnecessary request
    // for every grocery PDP and clear any previous dish selection on context change.
    if (!storeId || !productId || !isFoodProduct) {
      setAddons([]);
      setSelectedAddonIds(new Set());
      return;
    }
    let cancelled = false;
    // Clear the previous dish's extras before the new request resolves.
    setAddons([]);
    setSelectedAddonIds(new Set());
    getApiClient()
      .listProductAddons(storeId, productId)
      .then((rows) => {
        if (!cancelled) setAddons(rows.filter((a) => a.active));
      })
      .catch(() => {
        /* add-ons are optional in the current API contract; base dish remains orderable */
      });
    return () => {
      cancelled = true;
    };
  }, [productId, storeId, isFoodProduct]);

  const addonTotalPaisa = addons
    .filter((a) => selectedAddonIds.has(String(a.id)))
    .reduce((sum, a) => sum + a.pricePaisa, 0);
  const stickyPricePaisa = (product?.pricePaisa ?? 0) + addonTotalPaisa;

  const currentId = product ? String(product.id) : '';
  useEffect(() => {
    if (!currentId || !storeId) {
      setRelated([]);
      return;
    }
    let cancelled = false;
    getApiClient()
      .listStoreRecommendations(storeId, { productId: currentId, limit: 8 })
      .then((rows) => {
        if (!cancelled) setRelated(rows.filter((r) => String(r.storeId) === storeId && String(r.id) !== currentId));
      })
      .catch(() => {
        /* best-effort rail */
      });
    return () => {
      cancelled = true;
    };
  }, [currentId, storeId]);

  // Store name for the same-store rail header (best-effort; header degrades).
  useEffect(() => {
    setStore(null);
    if (!storeId) return;
    let cancelled = false;
    getApiClient()
      .getStore(storeId)
      .then((s) => {
        if (!cancelled) setStore(s);
      })
      .catch(() => {
        /* header falls back to "this store" */
      });
    return () => {
      cancelled = true;
    };
  }, [storeId]);

  // A city-level delivery hit does not prove that this exact outlet can
  // serve the selected pin. Probe the product's store, and keep failures unknown.
  useEffect(() => {
    if (!storeId || !hasDeliveryPin) {
      setOutletProbe({ key: outletProbeKey, state: 'unknown' });
      return;
    }
    let cancelled = false;
    setOutletProbe({ key: outletProbeKey, state: 'checking' });
    void getApiClient().checkServiceability({ lat: Number(lat), lng: Number(lng), storeId })
      .then((result) => {
        if (!cancelled) {
          setOutletProbe({
            key: outletProbeKey,
            state: resolveSearchOutletAvailability(result, storeId),
          });
        }
      })
      .catch(() => {
        if (!cancelled) setOutletProbe({ key: outletProbeKey, state: 'unknown' });
      });
    return () => {
      cancelled = true;
    };
  }, [storeId, lat, lng, hasDeliveryPin, outletProbeKey, deliveryRetry]);

  const cartItems = useMemo(() => {
    const map: Record<string, number> = {};
    if (String(cart?.storeId ?? '') === storeId) {
      for (const item of cart?.items ?? []) map[item.productId] = item.quantity ?? 0;
    }
    return map;
  }, [cart, storeId]);

  const cartQty = currentId ? cartItems[currentId] ?? 0 : 0;
  const serviceableForOutlet = outletDeliveryState === 'available'
    ? true
    : outletDeliveryState === 'unavailable'
      ? false
      : serviceable;

  const cta = pdpCtaState({
    hasProduct: Boolean(product),
    refreshing: fetching,
    fetchFailed,
    online: network !== 'api_unreachable',
    serviceable: serviceableForOutlet,
    pricePaisa: product?.pricePaisa ?? null,
    available: product?.available ?? null,
    cartQty,
  });

  const disc = product ? pdpDiscount(product.pricePaisa, product.mrpPaisa ?? null, product.savingsPaisa ?? null) : null;
  const split = product
    ? splitProductName(product.name, product.packSize ?? product.weight ?? product.variantLabel ?? null)
    : { title: '', pack: null as string | null };
  const unit = product ? perUnitPrice(product.pricePaisa, product.packSize ?? product.weight ?? null, 1) : null;

  const images: string[] = (product
    ? (product.images?.length
        ? product.images
        : product.imageUrl
          ? [product.imageUrl]
          : [])
    : []
  )
    // Placeholder URLs are the generated SVG, which expo-image letterboxes —
    // drop them so the hero falls back to the tinted tile (mediaTint.ts).
    .filter((u) => !isPlaceholderImage(u));

  const isFav = currentId ? favorites.has(currentId) : false;

  const canAdd = cta.enabled && outletCanAdd;
  const handleAdd = () => {
    if (!product || !canAdd) return;
    const chosen = addons.filter((a) => selectedAddonIds.has(String(a.id)));
    void handleAddToCart(
      String(product.id),
      (ok) => {
        if (!ok) logEvent('pdp.add_fail', { productId: String(product.id), reason: 'api' });
        else setSelectedAddonIds(new Set());
      },
      undefined,
      chosen.map((a) => ({ name: a.name, value: '', pricePaisa: a.pricePaisa })),
    );
  };

  const handleDec = async () => {
    if (!product) return;
    const next = Math.max(0, cartQty - 1);
    try {
      await adjustQty(String(product.id), -1);
      logEvent('pdp.qty_change', { productId: String(product.id), qty: next });
    } catch {
      logEvent('pdp.add_fail', { productId: String(product.id), reason: 'qty' });
      toast('error', t('product.couldNotUpdate'));
    }
  };

  const handleInc = async () => {
    if (!product || !canAdd) return;
    const next = cartQty + 1;
    try {
      await adjustQty(String(product.id), 1);
      logEvent('pdp.qty_change', { productId: String(product.id), qty: next });
    } catch {
      logEvent('pdp.add_fail', { productId: String(product.id), reason: 'qty' });
      toast('error', t('product.couldNotUpdate'));
    }
  };

  const selectVariant = (sibling: StoreProduct) => {
    if (String(sibling.id) === productId) return;
    logEvent('pdp.variant_select', { from: productId, to: String(sibling.id) });
    setImageFailed(false);
    (navigation as any).setParams({ productId: String(sibling.id), product: sibling });
  };

  const styles = useMemo(() => makeStyles(colors), [colors]);

  const backBtn = (
    <TouchableOpacity
      onPress={() => navigation.goBack()}
      style={styles.backBtn}
      testID="product-detail-back"
      accessibilityRole="button"
      accessibilityLabel={t('detail.back')}
    >
      <Feather name="arrow-left" size={20} color={colors.text}  importantForAccessibility="no" />
    </TouchableOpacity>
  );

  const favBtn = product ? (
    <TouchableOpacity
      onPress={() => void toggleFavorite(String(product.storeId), String(product.id))}
      style={styles.backBtn}
      testID="product-favorite"
      accessibilityRole="button"
      accessibilityLabel={t(isFav ? 'product.unsaveName' : 'product.saveName').replace('{name}', product.name)}
      accessibilityState={{ selected: isFav }}
    >
      <Feather name="heart" size={18} color={isFav ? colors.danger : colors.text}  importantForAccessibility="no" />
    </TouchableOpacity>
  ) : null;

  const header = (
    <View style={[styles.header, { flexDirection: 'row', alignItems: 'center' }]}>
      {backBtn}
      <View style={{ flex: 1 }} />
      {favBtn}
    </View>
  );

  if (!product) {
    if (fetching) {
      return (
        <View style={styles.root}>
          {header}
          <View style={{ padding: space.md }}>
            <SkeletonView
              blocks={[
                { kind: 'image', widthRatio: 1, heightPx: 240 },
                { kind: 'heading', widthRatio: 0.7, heightPx: 24 },
                { kind: 'text', widthRatio: 0.5, heightPx: 16 },
                { kind: 'button', widthRatio: 0.9, heightPx: 48 },
              ]}
            />
          </View>
        </View>
      );
    }
    return (
      <View style={styles.root}>
        {header}
        <EmptyStateView
          kind={network === 'api_unreachable' ? 'offline' : 'error'}
          onCTA={() => void refresh()}
          title={t('aux.loadFailed')}
          body={t('aux.loadFailedBody')}
          ctaLabel={t('product.retry')}
        />
      </View>
    );
  }

  const a11yTitle = `${split.title}${split.pack ? `, ${split.pack}` : ''}`;

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <ScrollView style={styles.root} contentContainerStyle={[styles.scrollContent, { paddingBottom: 120 }]}>
        {header}

        {images.length > 1 ? (
          <ProductGallery images={images} title={product.name} />
        ) : images.length === 1 && !imageFailed ? (
          <Image
            source={{ uri: productImageUri(images[0]) }}
            style={[styles.hero, { backgroundColor: colors.skeletonBase, borderRadius: radius.lg }]}
            contentFit="cover"
            onError={() => setImageFailed(true)}
            accessibilityLabel={product.name}
          />
        ) : (
          <View
            style={[
              styles.hero,
              styles.heroPlaceholder,
              { backgroundColor: mediaTint(product.name, isDark), borderRadius: radius.lg },
            ]}
          >
            <Text style={[styles.heroMonogram, { color: colors.textMuted }]}>{product.name.slice(0, 1)}</Text>
          </View>
        )}

        <View style={[styles.info, { padding: space.md, gap: space.xs }]}>
          <Text style={[type.title, { color: colors.text }]} accessibilityLabel={a11yTitle} accessibilityRole="header">
            {split.title}
          </Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs, flexWrap: 'wrap' }}>
            <VegMark veg={vegMark(product)} />
            {isFoodProduct && currentStore?.name ? (
              <Text style={[type.caption, { color: colors.textMuted }]}>{t('product.from').replace('{store}', currentStore.name)}</Text>
            ) : null}
            {!isFoodProduct && product.brand ? <Text style={[type.caption, { color: colors.textMuted }]}>{product.brand}</Text> : null}
            {split.pack ? <Text style={[type.caption, { color: colors.textMuted }]}>{split.pack}</Text> : null}
            {product.rating != null && product.rating > 0 ? (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3 }}>
                <Feather name="star" size={11} color={colors.rating}  importantForAccessibility="no" />
                <Text style={[type.caption, { color: colors.textSecondary }]}>{product.rating.toFixed(1)}</Text>
              </View>
            ) : null}
          </View>

          <View style={styles.priceRow}>
            <Text
              style={[type.display, { color: colors.price }]}
              accessibilityLabel={t('product.priceLabel').replace('{amount}', formatPaisa(product.pricePaisa))}
            >
              {formatPaisa(product.pricePaisa)}
            </Text>
            {disc ? (
              <Text style={[type.caption, styles.strike, { color: colors.textSecondary }]}>
                {t('product.mrp')} {formatPaisa(disc.mrpPaisa)}
              </Text>
            ) : null}
            {disc ? (
              <Text style={[type.caption, { color: colors.priceSavings }]}>
                {t('product.saveAmount').replace('{amount}', formatPaisa(disc.savePaisa)).replace('{percent}', String(disc.pct))}
              </Text>
            ) : null}
          </View>
          {unit ? <Text style={[type.caption, { color: colors.textMuted }]}>{unit.label}</Text> : null}

          {product.available != null ? <StockBadge stock={product.available} testID="product-detail-stock" /> : null}

          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap', marginTop: 4 }}>
            <Text
              testID="product-outlet-delivery"
              style={[type.caption, { color: outletDeliveryState === 'unavailable' ? colors.statusWarning : colors.textMuted }]}
              accessibilityLiveRegion="polite"
            >
              {outletDeliveryLabel}
            </Text>
            {outletDeliveryState === 'unavailable' ? (
              <>
                <Feather name="truck" size={12} color={colors.statusWarning}  importantForAccessibility="no" />
                <Text style={[type.caption, { color: colors.statusWarning }]}>{t('product.notDeliverable')}</Text>
              </>
            ) : outletDeliveryState === 'available' && delivery?.etaMinutes != null ? (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: colors.accentPale, paddingHorizontal: 8, minHeight: 28, borderRadius: 14 }}>
                <Feather name="clock" size={12} color={colors.accent}  importantForAccessibility="no" />
                <Text style={[type.caption, { color: colors.accent, fontWeight: '700' }]}>{delivery.etaMinutes} {t('tracking.minutes')}</Text>
              </View>
            ) : (
              <>
                <Feather name="truck" size={12} color={colors.textMuted}  importantForAccessibility="no" />
                <Text style={[type.caption, { color: colors.textMuted }]}>{t('product.deliveryAtCheckout')}</Text>
              </>
            )}
          </View>

          {hasDeliveryPin && outletDeliveryState === 'unknown' ? (
            <TouchableOpacity
              onPress={() => setDeliveryRetry((n) => n + 1)}
              style={styles.recoveryAction}
              accessibilityRole="button"
              testID="product-retry-delivery"
            >
              <Text style={[type.label, { color: colors.accent }]}>{t('search.retryDeliveryCheck')}</Text>
            </TouchableOpacity>
          ) : !hasDeliveryPin || outletDeliveryState === 'unavailable' ? (
            <TouchableOpacity
              onPress={() => (navigation as any).navigate('addressPicker')}
              style={styles.recoveryAction}
              accessibilityRole="button"
              testID="product-change-address"
            >
              <Text style={[type.label, { color: colors.accent }]}>{t('detail.changeAddress')}</Text>
            </TouchableOpacity>
          ) : null}
          {fetchFailed && !fetching ? (
            <View style={{ gap: space.xs }} testID="product-refresh-failed">
              <Text style={[type.body, { color: colors.statusWarning }]} accessibilityLiveRegion="polite">{t('product.refreshFailed')}</Text>
              <TouchableOpacity onPress={() => void refresh()} style={styles.recoveryAction} accessibilityRole="button" testID="product-refresh-retry">
                <Text style={[type.label, { color: colors.accent }]}>{t('product.refreshDetails')}</Text>
              </TouchableOpacity>
            </View>
          ) : null}

          {siblings.length > 1 ? (
            <View style={{ marginTop: space.sm }}>
              <Text style={[type.label, { color: colors.text, marginBottom: space.xs }]}>
                {isFoodProduct ? t('product.servingSize') : t('product.packSize')}
              </Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.xs }}>
                {siblings.map((s) => {
                  const sSplit = splitProductName(s.name, s.packSize ?? s.weight ?? s.variantLabel ?? null);
                  const label = s.variantLabel ?? sSplit.pack ?? s.name;
                  const selected = String(s.id) === productId;
                  return (
                    <TouchableOpacity
                      key={String(s.id)}
                      onPress={() => selectVariant(s)}
                      testID={`product-variant-${String(s.id)}`}
                      accessibilityRole="button"
                      accessibilityState={{ selected }}
                      accessibilityLabel={t('product.pack').replace('{label}', label) + (s.available === 0 ? `, ${t('product.outOfStock')}` : '')}
                      style={[
                        styles.chip,
                        {
                          borderColor: selected ? colors.accent : colors.border,
                          backgroundColor: selected ? colors.surfaceLow : colors.surface,
                          borderRadius: radius.lg,
                          opacity: s.available === 0 ? 0.55 : 1,
                        },
                      ]}
                    >
                      <Text style={[type.label, { color: selected ? colors.accent : colors.text }]}>{label}</Text>
                      {s.available === 0 ? <Text style={[type.caption, { color: colors.textSecondary }]}>{t('product.outOfStock')}</Text> : null}
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
            </View>
          ) : null}

          {isFoodProduct && product.servingInfo ? (
            <Text style={[type.caption, { color: colors.textSecondary }]}>
              {t('product.serving').replace('{value}', product.servingInfo)}
            </Text>
          ) : null}
          {isFoodProduct && (product.spiceLevel || product.meatType) ? (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs }}>
              {product.spiceLevel ? (
                <Text style={[type.caption, { color: colors.textSecondary }]}>
                  {t('product.spice').replace('{value}', product.spiceLevel)}
                </Text>
              ) : null}
              {product.meatType ? (
                <Text style={[type.caption, { color: colors.textSecondary }]}>
                  {t('product.meatType').replace('{value}', product.meatType)}
                </Text>
              ) : null}
            </View>
          ) : null}
          {product.description ? (
            <Text style={[type.body, { color: colors.textSecondary, marginTop: space.xs }]}>{product.description}</Text>
          ) : null}

          {addons.length > 0 ? (
            <View style={{ marginTop: space.sm }}>
              <Text style={[type.label, { color: colors.text, marginBottom: space.xs }]}>
                {isFoodProduct ? t('product.optionalExtras') : t('product.addons')}
              </Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.xs }}>
                {addons.map((a) => {
                  const aid = String(a.id);
                  const selected = selectedAddonIds.has(aid);
                  return (
                    <TouchableOpacity
                      key={aid}
                      onPress={() =>
                        setSelectedAddonIds((prev) => {
                          const next = new Set(prev);
                          if (next.has(aid)) next.delete(aid);
                          else next.add(aid);
                          return next;
                        })
                      }
                      testID={`product-addon-${aid}`}
                      accessibilityRole="button"
                      accessibilityState={{ selected }}
                      accessibilityLabel={`${a.name} ${formatPaisa(a.pricePaisa)}`}
                      style={[
                        styles.chip,
                        {
                          borderColor: selected ? colors.accent : colors.border,
                          backgroundColor: selected ? colors.surfaceLow : colors.surface,
                          borderRadius: radius.lg,
                        },
                      ]}
                    >
                      <Text style={[type.label, { color: selected ? colors.accent : colors.text }]}>
                        {a.name} · {formatPaisa(a.pricePaisa)}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
            </View>
          ) : null}
        </View>

        {related.length > 0 ? (
          <View>
            <SectionHeader
              title={currentStore?.name ? t('product.moreFrom').replace('{store}', currentStore.name) : t('product.moreFromStore')}
              actionLabel={t('product.viewStore')}
              onAction={() =>
                (navigation as any).navigate('storeDetail', { storeId, store: currentStore })
              }
            />
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.sm, paddingHorizontal: space.md }}>
              {related.map((r) => {
                const rid = String(r.id);
                return (
                  <ProductTile
                    key={rid}
                    product={r}
                    cartQty={cartItems[rid] ?? 0}
                    isFavorite={favorites.has(rid)}
                    onAdd={() =>
                      void handleAddToCart(rid, (ok) => {
                        if (!ok) logEvent('pdp.add_fail', { productId: rid, reason: 'api' });
                      })
                    }
                    onDec={() => {
                      void (async () => {
                        try {
                          await adjustQty(rid, -1);
                          logEvent('pdp.qty_change', { productId: rid, qty: Math.max(0, (cartItems[rid] ?? 0) - 1) });
                        } catch {
                          toast('error', t('product.couldNotUpdate'));
                        }
                      })();
                    }}
                    onInc={() => {
                      void (async () => {
                        try {
                          await adjustQty(rid, 1);
                          logEvent('pdp.qty_change', { productId: rid, qty: (cartItems[rid] ?? 0) + 1 });
                        } catch {
                          toast('error', t('product.couldNotUpdate'));
                        }
                      })();
                    }}
                    onToggleFavorite={() => void toggleFavorite(String(r.storeId), rid)}
                    onPress={() =>
                      (navigation as any).push('productDetail', {
                        productId: rid,
                        product: r,
                        storeId: String(r.storeId),
                      })
                    }
                  />
                );
              })}
            </ScrollView>
          </View>
        ) : null}
      </ScrollView>

      <View
        style={[
          styles.stickyBar,
          {
            backgroundColor: colors.surface,
            borderTopColor: colors.border,
            paddingBottom: Math.max(insets.bottom, 8),
            maxWidth: maxContentWidth(),
          },
        ]}
      >
        <View style={{ flex: 1 }}>
          <Text
            style={[type.section, { color: colors.price }]}
            accessibilityLabel={t(addonTotalPaisa ? 'product.priceWithExtras' : 'product.priceLabel').replace('{amount}', formatPaisa(stickyPricePaisa))}
          >
            {formatPaisa(stickyPricePaisa)}
          </Text>
          {cta.hint || !outletCanAdd ? (
            <Text
              style={[type.caption, { color: colors.statusWarning }]}
              accessibilityLiveRegion="polite"
              testID="product-cta-hint"
            >
              {outletDeliveryState !== 'available' ? outletDeliveryLabel : cta.hint}
            </Text>
          ) : null}
        </View>
        <CartStepper
          cartQty={cartQty}
          available={product.available}
          onAdd={handleAdd}
          onDec={() => void handleDec()}
          onInc={() => void handleInc()}
          disabled={!cta.enabled}
          canAdd={outletCanAdd}
          addDisabledReason={outletDeliveryLabel}
          productLabel={`${a11yTitle}, ${formatPaisa(stickyPricePaisa)}`}
          testIds={{
            add: 'product-add-to-cart',
            inc: 'product-quantity-increase',
            dec: 'product-quantity-decrease',
            qty: 'product-quantity-value',
          }}
        />
      </View>
      {dialog}
    </View>
  );
}

function makeStyles(colors: ReturnType<typeof useTheme>['colors']) {
  return StyleSheet.create({
    root: { flex: 1, backgroundColor: colors.bg, maxWidth: maxContentWidth(), alignSelf: 'center', width: '100%' },
    header: { paddingHorizontal: 4 },
    backBtn: { width: MIN_TAP_TARGET, height: MIN_TAP_TARGET, alignItems: 'center', justifyContent: 'center' },
    hero: { width: '100%', height: 240 },
    info: {},
    priceRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 4, flexWrap: 'wrap' },
    strike: { textDecorationLine: 'line-through' },
    scrollContent: {},
    heroPlaceholder: { alignItems: 'center', justifyContent: 'center' },
    heroMonogram: { fontSize: 72, fontWeight: '800' },
    chip: { borderWidth: 1, paddingHorizontal: 12, paddingVertical: 8, minHeight: MIN_TAP_TARGET, justifyContent: 'center' },
    recoveryAction: { alignSelf: 'flex-start', minHeight: MIN_TAP_TARGET, minWidth: MIN_TAP_TARGET, justifyContent: 'center' },
    stickyBar: {
      alignSelf: 'center',
      width: '100%',
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      paddingHorizontal: 16,
      paddingTop: 10,
      borderTopWidth: 1,
    },
  });
}
