/**
 * CartScreen — Phase 2.
 * Full cart with ProductCard rows, quantity steppers, checkout.
 */
import React, { useState, useCallback, useMemo, useRef, useEffect } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { cartStockForLines } from '@faltu/buyer-app';
import { ApiError, type StoreProduct } from '@faltu/api-client';
import { DISABLED_OPACITY } from '@faltu/web-tokens/rn';
import { useTheme } from '../theme/ThemeProvider';
import { type, MIN_TAP_TARGET } from '../theme/type';
import { useCart } from '../state/CartProvider';
import { useBuyerApi, errorMessage } from '../hooks/useBuyerApi';
import { useCartMenu } from '../hooks/useCartMenu';
import { CartItemRow } from '../components/CartItemRow';
import { BillSummary } from '../components/BillSummary';
import { EmptyStateView } from '../components/EmptyStateView';
import { SkeletonView } from '../components/SkeletonView';
import { ProductTile } from '../components/ProductTile';
import { SectionHeader } from '../components/SectionHeader';
import { useFavorites } from '../state/FavoritesContext';
import { formatPaisa } from '../components/PriceText';
import { toast } from '../components/ToastContainer';
import { DialogModal } from '../components/DialogModal';
import { useSecureAuth } from '../state/SecureAuthProvider';
import { CommonActions, useNavigation } from '@react-navigation/native';
import { useCatalog } from '../state/CatalogContext';
import { maxContentWidth } from '../theme/adaptive';
import { useBottomChrome } from '../hooks/useBottomChrome';
import { reconcilePriceChanges, type PriceSnapshot, type PriceChange } from '../utils/priceWatch';
import { pdpDiscount } from '../utils/pdpState';
import { useCityDelivery } from '../hooks/useCityDelivery';
import { usePromoPreview } from '../hooks/usePromoPreview';
import { useService } from '../state/ServiceContext';
import { useLocale } from '../i18n/LocaleProvider';
import { currentWithdrawal, showCartClear, type MenuWithdrawal } from '../utils/cartControls';
import { cityFee, effectiveDeliveryFeePaisa, freeDeliveryGapPaisa } from '../utils/deliveryFee';



export function CartScreen() {
  const { colors } = useTheme();
  const { width, fontScale } = useWindowDimensions();
  const compactFooter = width <= 360 || fontScale >= 1.3;
  const [promoCode, setPromoCode] = useState('');
  const [status, setStatus] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [priceChanges, setPriceChanges] = useState<PriceChange[]>([]);
  const [stockResult, setStockResult] = useState<{
    key: string;
    state: 'idle' | 'checking' | 'verified' | 'error';
    available: (number | null)[];
    withdrawal?: MenuWithdrawal;
  }>({ key: '', state: 'idle', available: [] });
  const [stockRetry, setStockRetry] = useState(0);
  const { cart, setQty, adjustQty, removeFromCart, clearCart, reorder, loadCart, checkoutState, loadError, hydrated, loading, addToCart, cartItems } = useCart();
  const { favorites: favIds, toggleFavorite } = useFavorites();
  const [reorderOpen, setReorderOpen] = useState(false);
  const [clearOpen, setClearOpen] = useState(false);
  // P2-05: merged-line price snapshot for change detection (see priceWatch)
  const priceSnapshotRef = useRef<PriceSnapshot>({ storeId: null, prices: {} });

  const api = useBuyerApi();
  const { token } = useSecureAuth();
  const navigation = useNavigation();
  const { stores, products } = useCatalog();
  const { mode } = useService();
  const { t } = useLocale();
  // Bind each stock result to the exact store and item quantities in this cart.
  const stockKey = String(cart?.storeId ?? '') + '|' + String(cart?.userId ?? '') + '|' + (cart?.items ?? [])
    .map((item: any) => String(item.productId) + ':' + Number(item.quantity ?? 0))
    .join(',');
  const stockCheckState = (cart?.items?.length ?? 0) === 0
    ? 'idle'
    : stockResult.key === stockKey ? stockResult.state : 'checking';
  const stockAvailability = stockResult.key === stockKey ? stockResult.available : [];

  const unavailableId = currentWithdrawal(cart, stockResult.withdrawal)?.productId;

  // Home feed only carries grocery products, so restaurant cart lines have no
  // name/price match there. Fetch the cart's store menu once and merge it.
  const menuProducts = useCartMenu(cart, products, api.searchCatalog, api.raw.getProduct);
  // Store-level recommendations do not depend on the quantity of each item.
  // Filter against the live basket at render time, and never reuse another
  // buyer/outlet's response even for the render before effect cleanup.
  const recommendationStoreId = cart?.items.length && cart.storeId ? String(cart.storeId) : null;
  const recommendationScope = useMemo(() => ({}), [token, cart?.userId, recommendationStoreId]);
  const [recommendationResult, setRecommendationResult] = useState<{ scope: object; rows: StoreProduct[] } | null>(null);
  const cartProductIds = new Set((cart?.items ?? []).map((item) => String(item.productId)));
  const recs = token && recommendationStoreId && recommendationResult?.scope === recommendationScope
    ? recommendationResult.rows.filter((row) => !cartProductIds.has(String(row.id)))
    : [];

  useEffect(() => {
    setRecommendationResult(null);
    if (!token || !recommendationStoreId) return;
    let cancelled = false;
    void api.raw
      .listStoreRecommendations(recommendationStoreId, { limit: 8 })
      .then((rows) => {
        if (!cancelled) setRecommendationResult({ scope: recommendationScope,
          rows: (rows ?? []).filter((row) => String(row.storeId) === recommendationStoreId),
        });
      })
      .catch(() => {
        if (!cancelled) setRecommendationResult(null);
      });
    return () => {
      cancelled = true;
    };
  }, [api, recommendationScope, recommendationStoreId, token]);

  // Authoritative per-line stock: catalog availability is not a stock check.
  // Preserve checking/verified/error states and reject stale responses for a
  // previous cart identity.
  useEffect(() => {
    const items = cart?.items ?? [];
    if (items.length === 0) {
      setStockResult({ key: stockKey, state: 'idle', available: [] });
      return;
    }
    let cancelled = false;
    // A retry alone cannot make a withdrawn dish orderable again.
    setStockResult(previous => ({
      key: stockKey, state: 'checking', available: [],
      withdrawal: currentWithdrawal(cart, previous.withdrawal),
    }));
    api.raw.checkCartStock()
      .then((res) => {
        if (cancelled) return;
        const checked = cartStockForLines(cart, res);
        if (!checked) {
          setStockResult(previous => ({ ...previous, state: 'error' }));
          return;
        }
        setStockResult({ key: stockKey, state: 'verified', available: checked.lines.map(line => line.available) });
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        const details = error instanceof ApiError && error.status === 409
          ? error.details as { code?: string; storeId?: string; productId?: string } | undefined
          : undefined;
        const withdrawal = details?.code === 'PRODUCT_NOT_AVAILABLE' && details.productId && details.storeId && cart
          ? currentWithdrawal(cart, { userId: cart.userId, storeId: details.storeId, productId: details.productId })
          : undefined;
        setStockResult(previous => ({
          ...previous, state: 'error', withdrawal: withdrawal ?? previous.withdrawal,
        }));
      });
    return () => {
      cancelled = true;
    };
  }, [api, stockKey, stockRetry]);

  const onRefresh = useCallback(() => {
    setRefreshing(true);
    void loadCart().finally(() => {
      setStockRetry(current => current + 1);
      setRefreshing(false);
    });
  }, [loadCart]);

  const handleSetQty = useCallback(
    async (productId: string, next: number) => {
      // P2-04: client-side stock cap — max 99 per item
      if (next > 99) {
        toast('info', t('cart.maxPerItem'));
        return;
      }
      try {
        await setQty(productId, Math.min(Math.max(next, 0), 99));
        setStatus(next === 0 ? t('cart.removed') : t('cart.qtyUpdated'));
      } catch (e) {
        setStatus(errorMessage(e));
      }
    },
    [setQty, t],
  );
  const handleAdjustQty = useCallback(
    async (productId: string, delta: number) => {
      try {
        await adjustQty(productId, delta);
        setStatus(delta === 0 ? t('cart.qtyUpdated') : delta > 0 ? t('cart.qtyIncreased') : t('cart.qtyDecreased'));
      } catch (e) {
        setStatus(errorMessage(e));
      }
    },
    [adjustQty, t],
  );

  const handleRemove = useCallback(
    async (productId: string) => {
      try {
        await removeFromCart(productId);
        setStatus(t('cart.removed'));
      } catch (e) {
        setStatus(errorMessage(e));
      }
    },
    [removeFromCart, t],
  );

  const handleClearCart = useCallback(async () => {
    try {
      await clearCart();
      toast('info', t('cart.clearSuccess'));
    } catch (e) {
      toast('error', t('cart.clearFailed'));
      setStatus(errorMessage(e));
    }
  }, [clearCart, t]);

  const handleReorder = useCallback(
    async (orderId?: string) => {
      try {
        await reorder(orderId);
        toast('success', t('cart.reordered'));
      } catch (e) {
        toast('error', t('cart.reorderFailed'));
        setStatus(errorMessage(e));
      }
    },
    [reorder, t],
  );

  // Guard against double navigation on rapid taps (second tap must be a no-op).
  const navGuardRef = useRef(false);
  const goCheckout = useCallback(() => {
    if (navGuardRef.current) return;
    if (!token) {
      navGuardRef.current = true;
      // Keep auth inside CartStack so OTP success can return to this checkout
      // instead of dropping the buyer on the Orders tab.
      (navigation as any).navigate('auth', { returnTo: 'checkout', promoCode });
      setTimeout(() => {
        navGuardRef.current = false;
      }, 600);
      return;
    }
    navGuardRef.current = true;
    (navigation as any).navigate('checkout', { promoCode });
    setTimeout(() => {
      navGuardRef.current = false;
    }, 600);
  }, [token, navigation, promoCode]);

  // Cart API returns thin lines (id + qty); merge catalog data so rows show
  // name, price and image instead of "Item 33333333 · ₹0".
  const cartLines = useMemo(
    () =>
      (cart?.items ?? []).map((line: any, index: number) => {
        const p =
          products.find((x: any) => String(x.storeId) === String(cart?.storeId) && String(x.id) === String(line.productId)) ??
          menuProducts.find((x: any) => String(x.id) === String(line.productId));
        const unitPrice = line.unitPricePaisa ?? line.pricePaisa ?? p?.pricePaisa;
        // Catalog lines carry no savings field — derive it from MRP with the
        // same rule the PDP uses, off the price the bill actually charges.
        const discount = p && unitPrice != null ? pdpDiscount(unitPrice, p.mrpPaisa, p.savingsPaisa) : null;
        return {
          ...line,
          name: line.name ?? p?.name,
          pricePaisa: line.pricePaisa ?? p?.pricePaisa,
          unitPricePaisa: unitPrice,
          imageUrl: line.imageUrl ?? p?.imageUrl,
          weight: line.weight ?? p?.packSize ?? p?.weight ?? null,
          // Catalog stock can be stale. Only a fresh cart stock response
          // may mark this line available; unknown remains unknown.
          available: stockCheckState === 'verified' ? stockAvailability[index] ?? null : null,
          savingsPaisa: line.savingsPaisa ?? discount?.savePaisa ?? 0,
        };
      }),
    [cart, products, menuProducts, stockAvailability, stockCheckState],
  );
  const pricesReady = cartLines.every(line => line.unitPricePaisa != null);
  const subtotalPaisa = cartLines.reduce((sum, line) => {
    const extras = (line.customizations ?? []).reduce((n: number, c: { pricePaisa?: number }) => n + (c.pricePaisa ?? 0), 0);
    return sum + ((line.unitPricePaisa ?? 0) + extras) * line.quantity;
  }, 0);
  const savingsPaisa = cartLines.reduce((s: number, i: any) => s + (i.savingsPaisa ?? 0) * (i.quantity ?? 0), 0);
  // ponytail: index once instead of O(n) per render — the cart store lookup
  // re-ran on every cart mutation and grew with catalog size.
  const storeById = useMemo(() => {
    const m = new Map<string, any>();
    for (const s of stores as any[]) m.set(String(s.id), s);
    return m;
  }, [stores]);
  const cartStore = storeById.get(String(cart?.storeId ?? ''));
  const minOrderPaisa = cartStore?.minOrderPaisa ?? 0;
  const minOrderGapPaisa = minOrderPaisa > 0 ? Math.max(0, minOrderPaisa - subtotalPaisa) : 0;

  // Delivery fee is the city's real fee (the same record the server charges);
  // null until the config loads — never rendered as FREE on a guess.
  const promo = usePromoPreview(pricesReady && !unavailableId ? promoCode : '', subtotalPaisa);
  const { city } = useCityDelivery();
  const fee = cityFee(city);
  const configFeePaisa = effectiveDeliveryFeePaisa(subtotalPaisa, fee);
  const deliveryPaisa = promo.freeDelivery && configFeePaisa != null ? 0 : configFeePaisa;
  // Unknown city pricing must not be shown as a payable total with a guessed
  // zero delivery fee. The server checkout quote is the final authority.
  const toPayPaisa = deliveryPaisa === null || !pricesReady || unavailableId
    ? null
    : Math.max(0, subtotalPaisa + deliveryPaisa - promo.discountPaisa);
  const toPayLabel = toPayPaisa === null ? t('checkout.waitingTotal') : formatPaisa(toPayPaisa);
  const freeDeliveryGap = freeDeliveryGapPaisa(subtotalPaisa, fee);
  // Goal-gradient progress toward the free-delivery threshold (Blinkit-style
  // track under the bill hint). null when there is no gap to close.
  const freeDeliveryProgress =
    fee && fee.freeDeliveryAbovePaisa > 0 && freeDeliveryGap > 0
      ? subtotalPaisa / fee.freeDeliveryAbovePaisa
      : null;
  // Promo minimum is a real gate too (server 409 PROMO_MIN_SUBTOTAL).
  const needMorePaisa = pricesReady && !unavailableId ? Math.max(minOrderGapPaisa, promo.missingPaisa) : 0;

  // Lines the server will refuse at checkout: out of stock, or more in the
  // cart than stock allows. Listed dishes have no stock cap.
  const blockers = cartLines.filter((i: any) => {
    const avail = i.available;
    if (avail == null) return false;
    const qty = i.quantity ?? 0;
    return avail <= 0 || qty > avail;
  });
  const blockedReason = (() => {
    const i = blockers[0];
    if (!i) return '';
    const name = String(i.name ?? t('cart.thisItem'));
    if ((i.available ?? 0) <= 0) return t('cart.itemOutOfStock').replace('{name}', name);
    return t('cart.itemLowStock').replace('{count}', String(i.available ?? 0)).replace('{name}', name);
  })();

  // P2-05: diff merged-line prices against the last snapshot; alert once per change
  useEffect(() => {
    const r = reconcilePriceChanges(priceSnapshotRef.current, cart?.storeId ?? null, cartLines);
    priceSnapshotRef.current = r.snapshot;
    if (r.changes !== null) {
      const next = r.changes;
      setPriceChanges((prev) => (prev.length === 0 && next.length === 0 ? prev : next));
    }
  }, [cartLines, cart]);

  const priceAlertText = (() => {
    if (priceChanges.length === 0) return '';
    const names = priceChanges.slice(0, 2).map((c) => {
      const line = cartLines.find((l: any) => String(l.productId) === c.productId);
      const label = line?.name ?? t('cart.anItem');
      return `${label} ${formatPaisa(c.beforePaisa)} → ${formatPaisa(c.afterPaisa)}`;
    });
    const more = priceChanges.length > 2 ? t('cart.priceMore').replace('{count}', String(priceChanges.length - 2)) : '';
    return t('cart.priceUpdated').replace('{items}', names.join(', ')).replace('{more}', more);
  })();

  const styles = useMemo(() => makeStyles(colors), [colors]);
  const bottomPad = useBottomChrome(false);
  const placing = checkoutState.phase === 'CHECKING_OUT' || checkoutState.phase === 'PAYMENT_PENDING';
  // One disabled state, one stated reason — the CTA never silently refuses.
  const hasUnavailableItems = Boolean(unavailableId) || blockers.length > 0;
  const ctaDisabled = placing || needMorePaisa > 0 || hasUnavailableItems;
  const ctaLabel = placing
    ? t('checkout.placing')
    : hasUnavailableItems
      ? t('cart.unavailableItems')
      : needMorePaisa > 0
        ? t('cart.addMore').replace('{amount}', formatPaisa(needMorePaisa))
        : t('cart.proceed');

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
    <ScrollView
      style={styles.root}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} testID={refreshing ? 'cart-refresh-spinner-active' : 'cart-refresh-spinner'} />}
      contentContainerStyle={{ paddingBottom: bottomPad }}
      keyboardShouldPersistTaps="handled"
    >
      <Text style={styles.title} accessibilityRole="header">{t('cart.title').replace('{count}', String(cartLines.length))}</Text>
      {cartStore ? (
        <Text
          style={styles.storeLine}
          testID="cart-store-context"
          accessibilityLabel={t('cart.orderingFrom').replace('{store}', cartStore.name).replace('{cuisine}', cartStore.cuisine ?? t('service.grocery'))}
        >
          {cartStore.name} · {cartStore.cuisine ?? t('service.grocery')}
        </Text>
      ) : null}

      {checkoutState.phase === 'UNKNOWN' || checkoutState.phase === 'PAYMENT_PENDING' ? (
        <TouchableOpacity accessibilityRole="button" onPress={() => navigation.dispatch(CommonActions.navigate('orders'))}>
          <Text accessibilityLiveRegion="polite" style={styles.status}>
            {checkoutState.phase === 'UNKNOWN' ? t('checkout.orderUnconfirmed') : t('checkout.payment.upiPending')}
          </Text>
          <Text style={styles.status}>{t('orders.title')}</Text>
        </TouchableOpacity>
      ) : checkoutState.phase === 'FAILED' ? (
        <Text style={styles.status}>{t('cart.paymentFailed')}</Text>
      ) : checkoutState.phase === 'CHECKING_OUT' || checkoutState.phase === 'CONFIRMING' ? (
        <Text style={styles.status}>{t('cart.placingOrder')}</Text>
      ) : null}
      {stockCheckState === 'checking' ? (
        <Text style={styles.status} testID="cart-stock-checking" accessibilityLiveRegion="polite">
          {t('cart.stockChecking')}
        </Text>
      ) : null}
      {stockCheckState === 'error' ? (
        <View style={styles.priceAlert} testID="cart-stock-unknown" accessibilityLiveRegion="polite">
          <Feather name="alert-circle" size={14} color={colors.statusWarning}  importantForAccessibility="no" />
          <Text style={[type.caption, { color: colors.statusWarning, flex: 1 }]}>{unavailableId ? t('cart.unavailableItems') : t('cart.stockUnknown')}</Text>
          <TouchableOpacity
            onPress={() => setStockRetry((current) => current + 1)}
            accessibilityRole="button"
            accessibilityLabel={t('cart.stockRetry')}
            style={styles.alertAction}
          >
            <Feather name="rotate-cw" size={14} color={colors.statusWarning}  importantForAccessibility="no" />
          </TouchableOpacity>
        </View>
      ) : null}
      {needMorePaisa > 0 ? (
        <Text style={styles.status}>{t('cart.minimum').replace('{amount}', formatPaisa(needMorePaisa))}</Text>
      ) : null}
      {status ? (
        <Text style={styles.status} accessibilityLiveRegion="polite">{status}</Text>
      ) : null}
      {priceAlertText ? (
        <View style={styles.priceAlert} testID="cart-price-changed" accessibilityLiveRegion="polite">
          <Feather name="alert-triangle" size={14} color={colors.statusWarning}  importantForAccessibility="no" />
          <Text style={[type.caption, { color: colors.statusWarning, flex: 1 }]}>{priceAlertText}</Text>
          <TouchableOpacity
            onPress={() => setPriceChanges([])}
            accessibilityRole="button"
            accessibilityLabel={t('cart.dismissPrice')}
            style={styles.alertAction}
          >
            <Feather name="x" size={14} color={colors.statusWarning}  importantForAccessibility="no" />
          </TouchableOpacity>
        </View>
      ) : null}
      {loadError && cart ? (
        <View style={styles.priceAlert} testID="cart-load-error" accessibilityLiveRegion="polite">
          <Feather name="refresh-cw" size={14} color={colors.statusWarning}  importantForAccessibility="no" />
          <Text style={[type.caption, { color: colors.statusWarning, flex: 1 }]}>
            {t('cart.loadError')}
          </Text>
          <TouchableOpacity
            onPress={() => void loadCart()}
            accessibilityRole="button"
            accessibilityLabel={t('cart.retryLoad')}
            style={styles.alertAction}
          >
            <Feather name="rotate-cw" size={14} color={colors.statusWarning}  importantForAccessibility="no" />
          </TouchableOpacity>
        </View>
      ) : null}
      {blockers.length > 0 ? (
        <Text style={styles.status} testID="cart-blocker" accessibilityRole="alert">
          {blockedReason}
        </Text>
      ) : null}

      {!hydrated || (loading && !cart && !loadError) ? (
        <SkeletonView
          count={3}
          blocks={[
            { kind: 'heading', widthRatio: 0.5, heightPx: 16 },
            { kind: 'text', widthRatio: 0.8, heightPx: 12 },
            { kind: 'text', widthRatio: 0.35, heightPx: 12 },
          ]}
        />
      ) : cartLines.length === 0 ? (
        loadError ? (
          <EmptyStateView kind="error" title={t('aux.loadFailed')} body={t('aux.loadFailedBody')} onCTA={() => void loadCart()} />
        ) : (
          <EmptyStateView
            kind="cart"
            ctaLabel={mode === 'grocery' ? t('cart.browseGrocery') : t('cart.browseFood')}
            onCTA={() => (navigation as any).navigate('home')}
          />
        )
      ) : (
        <View accessibilityRole="list" accessibilityLabel={t('cart.listLabel').replace('{count}', String(cartLines.length))}>
          {cartLines.map((item: any, index: number) => (
            <CartItemRow
              key={String(item.productId) + '-' + index}
              item={item}
              withdrawn={unavailableId === item.productId}
              onPress={() => (navigation as any).navigate('productDetail', { productId: String(item.productId) })}
              onDec={() => void handleAdjustQty(String(item.productId), -1)}
              onInc={() => void handleAdjustQty(String(item.productId), 1)}
              onRemove={() => void handleRemove(String(item.productId))}
            />
          ))}
        </View>
      )}

      {cartLines.length > 0 && recs.length > 0 ? (
        <View testID="cart-recs" style={{ marginTop: 8 }}>
          <SectionHeader title={t('cart.completeBasket')} subtitle={t('cart.oftenBought')} />
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingRight: 8 }}>
            {recs.map((item: any) => {
              const id = String(item.id);
              const storeId = String(item.storeId ?? cart?.storeId ?? '');
              return (
                <ProductTile
                  key={`rec-${id}`}
                  width={140}
                  product={item}
                  cartQty={cartItems[id] ?? 0}
                  isFavorite={favIds.has(id)}
                  onAdd={() => void addToCart(storeId, id)}
                  onDec={() => void adjustQty(id, -1)}
                  onInc={() => void adjustQty(id, 1)}
                  onToggleFavorite={() => void toggleFavorite(storeId, id)}
                  onPress={() => (navigation as any).navigate('productDetail', { productId: id, product: item, storeId })}
                />
              );
            })}
          </ScrollView>
        </View>
      ) : null}

      {cartLines.length > 0 ? (
        <>
      {pricesReady && !unavailableId ? (
        <BillSummary
          subtotalPaisa={subtotalPaisa}
          savingsPaisa={savingsPaisa}
          deliveryPaisa={deliveryPaisa}
          unknownTotalLabel={t('checkout.waitingTotal')}
          discountPaisa={promo.discountPaisa}
          discountLabel={promoCode.trim() ? t('cart.promoLabel').replace('{code}', promoCode.trim()) : undefined}
          deliveryHint={
            deliveryPaisa != null && freeDeliveryGap > 0
              ? t('cart.freeDelivery').replace('{amount}', formatPaisa(freeDeliveryGap))
              : null
          }
          freeDeliveryProgress={freeDeliveryProgress}
        />
      ) : !unavailableId ? (
        <Text style={styles.status} accessibilityLiveRegion="polite">{t('checkout.priceUpdating')}</Text>
      ) : null}

      <Text style={[type.caption, { color: colors.textMuted, marginTop: 4 }]}>{t('cart.estimateNote')}</Text>
      <View style={styles.row}>
      <TextInput
        style={[styles.input, { flex: 1 }]}
        placeholder={t('cart.promoCode')}
        value={promoCode}
        onChangeText={setPromoCode}
        autoCapitalize="characters"
        placeholderTextColor={colors.textMuted}
        accessibilityLabel={t('cart.promoCode')}
        testID="cart-promo"
        autoCorrect={false}
      />
      {promoCode.length > 0 ? (
        <TouchableOpacity onPress={() => setPromoCode('')} style={styles.clearPromo} accessibilityRole="button" accessibilityLabel={t('cart.clearPromo')} testID="cart-promo-clear">
          <Feather name="x" size={18} color={colors.textMuted}  importantForAccessibility="no" />
        </TouchableOpacity>
      ) : null}
      </View>
      {pricesReady && !unavailableId && promoCode.trim() ? (
        <Text
          style={[
            type.caption,
            {
              marginTop: 4,
              color: promo.error
                ? colors.statusError
                : promo.checking
                  ? colors.textMuted
                  : colors.textMuted,
            },
          ]}
          testID="cart-promo-status"
          accessibilityLiveRegion="polite"
        >
          {promo.checking
            ? t('cart.promoChecking')
            : promo.error
              ? promo.error
              : promo.missingPaisa > 0
                ? t('cart.promoMissing').replace('{amount}', formatPaisa(promo.missingPaisa))
                : t('cart.promoReview')}
        </Text>
      ) : null}
        </>
      ) : null}

      <View style={styles.row}>
        <TouchableOpacity
          style={styles.textBtn}
          accessibilityRole="button"
          accessibilityLabel={t('cart.orderAgain')}
          onPress={() => {
            if (cartLines.length) setReorderOpen(true);
            else void handleReorder();
          }}
        >
          <Text style={[type.label, { color: colors.textMuted }]}>{t('cart.orderAgain')}</Text>
        </TouchableOpacity>
        {showCartClear(cartLines.length) ? (
          <TouchableOpacity
            style={styles.textBtn}
            testID="cart-clear"
            accessibilityRole="button"
            accessibilityLabel={t('cart.clear')}
            onPress={() => setClearOpen(true)}
          >
            <Text style={[type.label, { color: colors.danger }]}>{t('cart.clear')}</Text>
          </TouchableOpacity>
        ) : null}
      </View>
      <DialogModal
        visible={reorderOpen}
        title={t('cart.replaceTitle')}
        body={t('cart.replaceBody')}
        onClose={() => setReorderOpen(false)}
        actions={[
          { label: t('orders.keepIt'), kind: 'secondary', onPress: () => undefined },
          { label: t('cart.replace'), kind: 'destructive', onPress: () => { void handleReorder(); } },
        ]}
      />
      <DialogModal
        visible={clearOpen}
        title={t('cart.clearTitle')}
        body={t('cart.clearBody')}
        onClose={() => setClearOpen(false)}
        actions={[
          { label: t('cart.keepItems'), kind: 'secondary', onPress: () => undefined },
          { label: t('cart.clear'), kind: 'destructive', onPress: () => { void handleClearCart(); } },
        ]}
      />
    </ScrollView>

    {cartLines.length > 0 ? (
      <View
        style={[
          styles.checkoutBar,
          compactFooter && styles.footerStack,
          {
            backgroundColor: colors.surface,
            borderTopColor: colors.border,
            // clear the floating TabBar dock, otherwise it covers this CTA
            paddingBottom: bottomPad,
            maxWidth: maxContentWidth(),
          },
        ]}
      >
        <View style={{ flex: compactFooter ? 0 : 1, minWidth: 0 }}>
          <Text style={[type.caption, { color: colors.textMuted }]}>{t('cart.estimatedTotal')}</Text>
          <Text style={[type.section, { color: colors.price }]} testID="cart-to-pay" accessibilityLiveRegion="polite">
            {toPayLabel}
          </Text>
        </View>
        <TouchableOpacity
          style={[
            styles.checkoutBtn,
            compactFooter && styles.footerActionStack,
            {
              backgroundColor: colors.accent,
              opacity: ctaDisabled ? DISABLED_OPACITY : 1,
            },
          ]}
          testID="cart-checkout"
          disabled={ctaDisabled}
          accessibilityRole="button"
          accessibilityState={{ disabled: ctaDisabled, busy: placing }}
          accessibilityLabel={
            ctaDisabled ? `${ctaLabel}, ${toPayLabel}` : `${t('cart.proceed')}, ${toPayLabel}`
          }
          onPress={goCheckout}
        >
          <Text style={[type.bodyStrong, { color: colors.textOnAccentPrimary, flexShrink: 1, textAlign: 'center' }]}>{ctaLabel}</Text>
          {!placing ? <Feather name="arrow-right" size={16} color={colors.textOnAccentPrimary}  importantForAccessibility="no" /> : null}
        </TouchableOpacity>
      </View>
    ) : null}
    </KeyboardAvoidingView>
  );
}

function makeStyles(colors: ReturnType<typeof useTheme>['colors']) {
  return StyleSheet.create({
    root: { flex: 1, padding: 16, backgroundColor: colors.bg, maxWidth: maxContentWidth(), alignSelf: 'center', width: '100%' },
    title: { fontSize: 22, fontWeight: '700', color: colors.text, marginBottom: 12 },
    storeLine: { fontSize: 13, color: colors.textMuted, marginTop: -6, marginBottom: 4 },
    input: {
      borderWidth: 1, borderColor: colors.borderStrong, borderRadius: 8, padding: 8,
      minHeight: MIN_TAP_TARGET, marginTop: 4, backgroundColor: colors.surface, color: colors.text, fontSize: 12,
    },
    row: { marginTop: 8, flexDirection: 'row', gap: 8, alignItems: 'center' },
    status: { marginTop: 8, color: colors.statusInfo, fontSize: 12 },
    priceAlert: {
      marginTop: 8, flexDirection: 'row', alignItems: 'center', gap: 8,
      borderWidth: 1, borderColor: colors.statusWarning, borderRadius: 8,
      paddingVertical: 6, paddingHorizontal: 10,
    },
    clearPromo: { minHeight: MIN_TAP_TARGET, minWidth: MIN_TAP_TARGET, alignItems: 'center', justifyContent: 'center' },
    textBtn: { minHeight: MIN_TAP_TARGET, justifyContent: 'center', paddingHorizontal: 4 },
    alertAction: { minHeight: MIN_TAP_TARGET, minWidth: MIN_TAP_TARGET, alignItems: 'center', justifyContent: 'center' },
    footerStack: { flexDirection: 'column', alignItems: 'stretch' },
    footerActionStack: { alignSelf: 'stretch' },
    checkoutBar: {
      alignSelf: 'center',
      width: '100%',
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      paddingHorizontal: 16,
      paddingTop: 10,
      borderTopWidth: 1,
    },
    checkoutBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      minHeight: MIN_TAP_TARGET + 4,
      paddingHorizontal: 16,
      paddingVertical: 8,
      flexShrink: 1,
      borderRadius: 12,
    },
  });
}
