/**
 * RestaurantDetail — full-screen restaurant/menu browser.
 * Shows store header, store-backed open/closed state, city-level ETA/fee,
 * sectioned menu with a sticky synced category rail, fast ADD flow, About
 * section and Share.
 * Food flow is broken without this (HomeScreen only shows a BottomSheet preview).
 */
import React, { useState, useCallback, useEffect, useMemo, useRef } from 'react';
import {
  ActivityIndicator,
  RefreshControl,
  ScrollView,
  SectionList,
  Share,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { useTheme } from '../theme/ThemeProvider';
import { type, MIN_TAP_TARGET } from '../theme/type';
import { useNavigation, useRoute } from '@react-navigation/native';
import { useBuyerApi, errorMessage } from '../hooks/useBuyerApi';
import { useCart } from '../state/CartProvider';
import { useFavorites } from '../state/FavoritesContext';
import { useCartConflict } from '../hooks/useCartConflict';
import { ProductCard } from '../components/ProductCard';
import { VegMark } from '../components/VegMark';
import { EmptyStateView } from '../components/EmptyStateView';
import { ScreenHeader } from '../components/ScreenHeader';
import { SkeletonView } from '../components/SkeletonView';
import type { SkeletonBlock } from '../components/SkeletonView';
import { formatPaisa } from '../components/PriceText';
import { StickyCartBar } from '../components/StickyCartBar';
import { toast } from '../components/ToastContainer';
import { useBottomChrome } from '../hooks/useBottomChrome';
import { maxContentWidth } from '../theme/adaptive';
import { apiBaseUrl } from '../config/apiBaseUrl';
import { useLocation } from '../state/LocationContext';
import { isVegItem } from '../utils/veg';
import { useCityDelivery } from '../hooks/useCityDelivery';
import { restaurantStatus } from '../utils/restaurantStatus';
import { restaurantAvailability } from '../utils/restaurantAvailability';
import { outletDeliveryEligibility } from '../utils/outletDeliveryEligibility';
import { isPlaceholderImage, mediaTint } from '../utils/mediaTint';
import { pricedSubtotalPaisa } from '../utils/cartPricing';
import { buildMenuSections, type MenuSection } from '../utils/menuSections';
import type { Store, StoreProduct } from '@faltu/api-client';
import { useLocale } from '../i18n/LocaleProvider';

const STORE_SKELETON: SkeletonBlock[] = [
  { kind: 'image', widthRatio: 1, heightPx: 160 },
  { kind: 'heading', widthRatio: 0.6, heightPx: 24 },
  { kind: 'text', widthRatio: 0.4, heightPx: 14 },
  { kind: 'divider', widthRatio: 1, heightPx: 1 },
];

/** Scroll offset (px) past which the category rail appears. */
const RAIL_AFTER_Y = 140;

/** Stable identity required by SectionList — recreated config/ callbacks crash it. */
const VIEWABILITY_CONFIG = { itemVisiblePercentThreshold: 5 };

export function RestaurantDetailScreen() {
  const route = useRoute<any>();
  const storeId = String(route.params?.storeId ?? '');
  return <RestaurantDetailContent key={storeId} storeId={storeId} />;
}

function RestaurantDetailContent({ storeId }: { storeId: string }) {
  const { colors, radius, space, isDark } = useTheme();
  const { t } = useLocale();
  const navigation = useNavigation();
  const api = useBuyerApi();
  const { cart, setQty, adjustQty } = useCart();
  const { favorites, toggleFavorite } = useFavorites();
  const { handleAddToCart, dialog } = useCartConflict(storeId);
  const cartCount = cart?.items?.reduce((n, i) => n + (i.quantity ?? 0), 0) ?? 0;
  const bottomPad = useBottomChrome(cartCount > 0);

  const [store, setStore] = useState<Store | null>(null);
  const [products, setProducts] = useState<StoreProduct[]>([]);
  const [categories, setCategories] = useState<{ value: string; count: number }[]>([]);
  const [activeCategory, setActiveCategory] = useState('');
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [menuRefreshing, setMenuRefreshing] = useState(false);
  // Each read owns its result. A slower response for an old outlet/query must
  // never replace the current store's data or clear its loading state.
  const storeRequestIdRef = useRef(0);
  const menuRequestIdRef = useRef(0);
  const screenRequestIdRef = useRef(0);
  const refreshRequestIdRef = useRef(0);
  const [storeError, setStoreError] = useState('');
  const [menuError, setMenuError] = useState('');
  const [aboutOpen, setAboutOpen] = useState(false);
  const [railVisible, setRailVisible] = useState(false);
  const [vegOnly, setVegOnly] = useState(false);

  const loadStore = useCallback(async () => {
    if (!storeId) return;
    const requestId = ++storeRequestIdRef.current;
    try {
      const nextStore = await api.getStore(storeId);
      if (requestId !== storeRequestIdRef.current) return;
      setStore(nextStore);
      setStoreError('');
    } catch (e) {
      if (requestId === storeRequestIdRef.current) setStoreError(errorMessage(e));
    }
  }, [api, storeId]);

  const loadMenu = useCallback(async (q?: string) => {
    if (!storeId) return;
    const requestId = ++menuRequestIdRef.current;
    setMenuRefreshing(true);
    try {
      const result = await api.searchCatalog(storeId, { q: q?.trim() || undefined });
      if (requestId !== menuRequestIdRef.current) return;
      setProducts(result.products ?? []);
      setCategories(result.categories ?? []);
      setMenuError('');
    } catch (e) {
      // Keep the last successful snapshot visible, but mark it stale and pause
      // quick-add until a fresh read succeeds.
      if (requestId === menuRequestIdRef.current) setMenuError(errorMessage(e));
    } finally {
      if (requestId === menuRequestIdRef.current) setMenuRefreshing(false);
    }
  }, [api, storeId]);

  const load = useCallback(async () => {
    const requestId = ++screenRequestIdRef.current;
    setLoading(true);
    setStoreError('');
    setMenuError('');
    try {
      await Promise.all([loadStore(), loadMenu()]);
    } finally {
      if (requestId === screenRequestIdRef.current) setLoading(false);
    }
  }, [loadStore, loadMenu]);

  useEffect(() => {
    // A route can be reused for another restaurant. Do not flash the prior
    // outlet's name, menu, category, or search query while the new one loads.
    setStore(null);
    setProducts([]);
    setCategories([]);
    setActiveCategory('');
    setQuery('');
    setVegOnly(false);
    setRailVisible(false);
    setStoreError('');
    setMenuError('');
    setMenuRefreshing(false);
    setRefreshing(false);
    void load();

    return () => {
      screenRequestIdRef.current += 1;
      storeRequestIdRef.current += 1;
      menuRequestIdRef.current += 1;
      refreshRequestIdRef.current += 1;
    };
    // load is intentionally keyed by the route's storeId; provider identity
    // changes must not restart the full screen load on every render.
  }, [storeId]);

  const onRefresh = useCallback(() => {
    const requestId = ++refreshRequestIdRef.current;
    setRefreshing(true);
    void load().finally(() => {
      if (requestId === refreshRequestIdRef.current) setRefreshing(false);
    });
  }, [load]);

  const retryMenu = useCallback(() => {
    void loadMenu(query.trim() || undefined);
  }, [loadMenu, query]);

  const handleSetQty = useCallback(async (productId: string, next: number) => {
    try {
      await setQty(productId, Math.max(0, next));
      if (next === 0) toast('info', t('cart.removed'));
    } catch {
      toast('error', t('cart.qtyUpdateFailed'));
    }
  }, [setQty, t]);
  const handleAdjustQty = useCallback(async (productId: string, delta: number) => {
    try {
      await adjustQty(productId, delta);
    } catch {
      toast('error', t('cart.qtyUpdateFailed'));
    }
  }, [adjustQty, t]);

  const handleToggleFavorite = useCallback(async (productId: string) => {
    if (!storeId) return;
    await toggleFavorite(storeId, productId);
  }, [storeId, toggleFavorite]);

  const { delivery, serviceable, lat, lng } = useLocation();
  const { city: cityConfig } = useCityDelivery();
  const hasDeliveryPin = lat != null && lng != null;
  const deliveryProbeKey = `${storeId}:${lat ?? 'no-pin'}:${lng ?? 'no-pin'}`;
  const [outletDeliveryResult, setOutletDeliveryResult] = useState<{
    key: string;
    state: 'checking' | 'available' | 'unavailable' | 'unknown';
  }>({ key: '', state: 'unknown' });
  // A changed store/pin is treated as checking immediately, before the effect
  // for the new identity runs. This prevents one-frame reuse of old approval.
  const outletDeliveryState = outletDeliveryResult.key === deliveryProbeKey
    ? outletDeliveryResult.state
    : hasDeliveryPin ? 'checking' : 'unknown';

  // One store-specific probe per restaurant screen, not one request per menu
  // row. An API failure stays unknown so the buyer can still browse; the
  // server repeats the authoritative check during quote and checkout.
  useEffect(() => {
    if (!storeId || lat == null || lng == null) {
      setOutletDeliveryResult({ key: deliveryProbeKey, state: 'unknown' });
      return;
    }
    let cancelled = false;
    setOutletDeliveryResult({ key: deliveryProbeKey, state: 'checking' });
    void api.raw.checkServiceability({ lat, lng, storeId })
      .then((result) => {
        if (!cancelled) {
          setOutletDeliveryResult({
            key: deliveryProbeKey,
            state: outletDeliveryEligibility(result, storeId),
          });
        }
      })
      .catch(() => {
        if (!cancelled) setOutletDeliveryResult({ key: deliveryProbeKey, state: 'unknown' });
      });
    return () => {
      cancelled = true;
    };
  }, [api, deliveryProbeKey, lat, lng, storeId]);

  const status = useMemo(() => restaurantStatus({
    deliveryInfo: delivery
      ? { openNow: delivery.openNow, etaMinutes: delivery.etaMinutes, openLocal: delivery.openLocal, closeLocal: delivery.closeLocal }
      : null,
    cityConfig: cityConfig
      ? { deliveryFeePaisa: cityConfig.deliveryFeePaisa, freeDeliveryAbovePaisa: cityConfig.freeDeliveryAbovePaisa }
      : null,
    serviceable,
  }), [delivery, cityConfig, serviceable]);

  // Store.openNow is the server-clock, per-store value and includes the
  // merchant's manual intake switch. The generic location hit is city-level
  // and must not override a restaurant-specific closed state.
  const availability = restaurantAvailability(store?.openNow);
  const closed = availability === 'closed';
  const canAddItems =
    !closed &&
    outletDeliveryState !== 'checking' &&
    outletDeliveryState !== 'unavailable';

  const cartItems = useMemo(() => {
    const map: Record<string, number> = {};
    if (String(cart?.storeId ?? '') === storeId) {
      for (const item of cart?.items ?? []) map[item.productId] = item.quantity ?? 0;
    }
    return map;
  }, [cart, storeId]);

  const { sections, originalCount } = useMemo(
    () => buildMenuSections(vegOnly ? products.filter(isVegItem) : products, categories, query),
    [products, categories, query, vegOnly],
  );
  // Shown next to the veg toggle: reflects query AND the toggle, so the count
  // always equals what the list is about to render.
  const visibleCount = sections.reduce((n, s) => n + s.data.length, 0);
  const hasVeg = useMemo(() => products.some(isVegItem), [products]);

  const listRef = useRef<{
    scrollToLocation: (opts: Record<string, unknown>) => void;
    scrollTo: (opts: { y: number; animated?: boolean }) => void;
  } | null>(null);

  // Rail sync: first viewable item's section → active chip.
  // Callback identity must be stable for SectionList (RN requirement).
  const onViewRef = useRef((info: { viewableItems: { section?: { key: string } }[] }) => {
    const key = info.viewableItems?.[0]?.section?.key;
    if (key) setActiveCategory(key);
  });

  const jumpToSection = useCallback((key: string) => {
    setActiveCategory(key);
    const sectionIndex = sections.findIndex((s) => s.key === key);
    if (sectionIndex < 0) return;
    try {
      listRef.current?.scrollToLocation({ sectionIndex, itemIndex: 0, animated: true });
    } catch {
      // empty/filtered section — harmless
    }
  }, [sections]);

  const onShare = useCallback(async () => {
    try {
      await Share.share({
        message: t('store.shareMessage')
          .replace('{name}', store?.name ?? t('store.fallbackRestaurant'))
          .replace('{url}', `https://faltu.com/restaurant/${storeId}`),
      });
    } catch {
      // share sheet dismissed / unavailable — silent
    }
  }, [store?.name, storeId, t]);

  const styles = useMemo(() => makeStyles(colors), [colors]);
  const storeMatchesRoute = Boolean(store && String(store.id) === String(storeId));

  if (loading && !storeMatchesRoute) {
    return (
      <View style={styles.root}>
        <ScreenHeader title={t('detail.restaurantTitle')} onBack={() => navigation.goBack()} />
        <SkeletonView blocks={STORE_SKELETON} />
      </View>
    );
  }

  if (storeError && !storeMatchesRoute) {
    return (
      <View style={styles.root}>
        <ScreenHeader title={t('detail.restaurantTitle')} onBack={() => navigation.goBack()} />
        <EmptyStateView kind="error" title={t('aux.loadFailed')} body={t('aux.loadFailedBody')} onCTA={() => void load()} />
      </View>
    );
  }

  if (serviceable === false) {
    return (
      <View style={styles.root}>
        <ScreenHeader title={t('detail.restaurantTitle')} onBack={() => navigation.goBack()} />
        <EmptyStateView
          kind="serviceable"
          onCTA={() => (navigation as any).navigate('addressPicker')}
        />
      </View>
    );
  }

  const header = (
    <>
      {/* Header */}
      <View
        style={[
          styles.hero,
          styles.heroPlaceholder,
          { backgroundColor: mediaTint(`${store?.name ?? ''}${store?.cuisine ?? ''}`, isDark), borderRadius: radius.lg },
        ]}
      >
        {store && !isPlaceholderImage(store.imageUrl) ? (
          <Image source={{ uri: apiBaseUrl() + store.imageUrl }} style={styles.heroImage} contentFit="cover" />
        ) : (
          <Text style={[styles.heroMonogram, { color: colors.textMuted }]}>
            {(store?.name ?? 'R').charAt(0).toUpperCase()}
          </Text>
        )}
        <TouchableOpacity
          onPress={() => navigation.goBack()}
          style={[styles.backBtn, { backgroundColor: colors.cardOverlay }]}
          testID="restaurant-back"
          accessibilityRole="button"
          accessibilityLabel={t('detail.back')}
        >
          <Feather name="arrow-left" size={20} color={colors.textOnAccent}  importantForAccessibility="no" />
        </TouchableOpacity>
        <TouchableOpacity
          onPress={() => void onShare()}
          style={[styles.backBtn, styles.shareBtn, { backgroundColor: colors.cardOverlay }]}
          testID="restaurant-share"
          accessibilityRole="button"
          accessibilityLabel={t('detail.shareRestaurant')}
        >
          <Feather name="share-2" size={18} color={colors.textOnAccent}  importantForAccessibility="no" />
        </TouchableOpacity>
      </View>

      <View style={styles.headerInfo}>
        <Text style={[type.title, { color: colors.text }]} accessibilityRole="header">{store?.name ?? t('detail.restaurantTitle')}</Text>
        {store?.cuisine ? <Text style={[type.caption, { color: colors.textMuted, marginTop: 2 }]}>{store.cuisine}</Text> : null}
        <View style={styles.metaRow}>
          {store?.rating?.average != null ? (
            <View style={styles.rating}>
              <Feather name="star" size={14} color={colors.rating}  importantForAccessibility="no" />
              <Text style={[type.label, { color: colors.text }]}>{store.rating.average.toFixed(1)}</Text>
              {store.rating?.count != null ? <Text style={[type.caption, { color: colors.textMuted }]}>({store.rating.count})</Text> : null}
            </View>
          ) : null}
          {status.etaLabel ? (
            <Text style={[type.caption, { color: colors.textMuted }]} testID="restaurant-eta">· {status.etaLabel}</Text>
          ) : null}
          {status.feeLabel ? (
            <Text style={[type.caption, { color: colors.textMuted }]} testID="restaurant-fee">· {status.feeLabel}</Text>
          ) : null}
        </View>
        {status.freeAboveLabel && status.deliveryFeePaisa ? (
          <Text style={[type.caption, { color: colors.accent, marginTop: 2 }]} testID="restaurant-free-above">{status.freeAboveLabel}</Text>
        ) : null}
        <View
          style={[
            styles.statusPill,
            {
              backgroundColor:
                availability === 'closed'
                  ? colors.danger
                  : availability === 'open'
                    ? colors.accent
                    : colors.surface,
              borderWidth: availability === 'unknown' ? StyleSheet.hairlineWidth : 0,
              borderColor: colors.border,
            },
          ]}
          testID="restaurant-status"
        >
          <Text
            style={[
              type.label,
              { color: availability === 'unknown' ? colors.textSecondary : availability === 'closed' ? colors.textOnError : colors.textOnAccentPrimary },
            ]}
          >
            {availability === 'closed'
              ? store?.openLocal
                ? t('store.closedOpens').replace('{time}', store.openLocal)
                : t('store.closed')
              : availability === 'open'
                ? t('store.openNow')
                : t('store.availabilityNotConfirmed')}
          </Text>
        </View>
        {hasDeliveryPin && outletDeliveryState === 'checking' ? (
          <Text
            style={[type.caption, { color: colors.textMuted, marginTop: 6 }]}
            testID="restaurant-delivery-checking"
            accessibilityLiveRegion="polite"
          >
            {t('search.deliveryChecking')}
          </Text>
        ) : null}
        {hasDeliveryPin && outletDeliveryState === 'unavailable' ? (
          <Text
            style={[type.caption, { color: colors.statusError, marginTop: 6 }]}
            testID="restaurant-delivery-unavailable"
            accessibilityLiveRegion="polite"
          >
            This restaurant cannot deliver to this address.
          </Text>
        ) : null}
        {hasDeliveryPin && outletDeliveryState === 'unknown' ? (
          <Text
            style={[type.caption, { color: colors.textMuted, marginTop: 6 }]}
            testID="restaurant-delivery-unverified"
            accessibilityLiveRegion="polite"
          >
            Delivery could not be verified. Checkout will check again.
          </Text>
        ) : null}
      </View>

      {/* Search */}
      <View style={[styles.searchRow, { borderColor: colors.borderStrong, backgroundColor: colors.surface, borderRadius: radius.md }]}>
        <Feather name="search" size={16} color={colors.textMuted}  importantForAccessibility="no" />
        <TextInput
          style={[styles.searchInput, { color: colors.text }]}
          value={query}
          onChangeText={setQuery}
          placeholder={t('detail.searchMenu')}
          placeholderTextColor={colors.textMuted}
          // Local filter is instant; server q only when the menu hit the 200 cap.
          onSubmitEditing={() => { if (products.length >= 200) void loadMenu(query); }}
          returnKeyType="search"
          testID="restaurant-menu-search"
          accessibilityRole="search"
          accessibilityLabel={t('detail.searchMenu')}
        />
        {query ? (
          <TouchableOpacity
            onPress={() => { setQuery(''); void loadMenu(''); }}
            accessibilityRole="button"
            accessibilityLabel={t('detail.clearMenu')}
            testID="restaurant-menu-clear"
            style={styles.clearBtn}
          >
            <Feather name="x" size={18} color={colors.textMuted}  importantForAccessibility="no" />
          </TouchableOpacity>
        ) : null}
      </View>

      {menuRefreshing ? (
        <View style={[styles.menuNotice, { borderColor: colors.border, backgroundColor: colors.surface }]} testID="restaurant-menu-refreshing">
          <ActivityIndicator size="small" color={colors.accent} />
          <Text style={[type.caption, styles.menuNoticeText, { color: colors.textSecondary }]} accessibilityLiveRegion="polite">
            {t('detail.updatingMenu')}
          </Text>
        </View>
      ) : null}
      {menuError && products.length > 0 ? (
        <View
          style={[styles.menuNotice, { borderColor: colors.statusWarning, backgroundColor: colors.statusWarningSurface }]}
          testID="restaurant-menu-stale-warning"
          accessibilityRole="alert"
        >
          <Text style={[type.caption, styles.menuNoticeText, { color: colors.statusWarning }]}>
            {t('detail.staleMenu')}
          </Text>
          <TouchableOpacity
            onPress={retryMenu}
            disabled={menuRefreshing}
            testID="restaurant-menu-retry"
            accessibilityRole="button"
            accessibilityLabel={t('detail.retryMenu')}
            accessibilityState={{ disabled: menuRefreshing, busy: menuRefreshing }}
            style={styles.menuNoticeAction}
          >
            <Text style={[type.label, { color: colors.statusWarning }]}>{t('detail.retryMenu')}</Text>
          </TouchableOpacity>
        </View>
      ) : null}

      {/* Veg toggle sits in the header (not the sticky rail): it must be
          reachable before any scrolling, and it changes what the rail can jump
          to. Hidden when the menu has no vegetarian items at all. */}
      {hasVeg ? (
        <View style={styles.filterRow}>
          <TouchableOpacity
            testID="restaurant-veg-only"
            style={[
              styles.vegChip,
              { borderColor: colors.border, backgroundColor: colors.surface },
              vegOnly && { borderColor: colors.statusSuccess, backgroundColor: colors.statusSuccessSurface },
            ]}
            onPress={() => setVegOnly((v) => !v)}
            accessibilityRole="switch"
            accessibilityState={{ checked: vegOnly }}
            accessibilityLabel={t('detail.vegOnly')}
          >
            <VegMark veg />
            <Text style={[type.label, { color: vegOnly ? colors.statusSuccess : colors.text }]}>{t('detail.veg')}</Text>
          </TouchableOpacity>
          <Text style={[type.caption, { color: colors.textMuted }]} testID="restaurant-item-count">
            {visibleCount} {t(visibleCount === 1 ? 'category.item' : 'category.items')}
          </Text>
        </View>
      ) : null}
    </>
  );

  const about = (
    <View style={styles.aboutWrap}>
      <TouchableOpacity
        onPress={() => setAboutOpen((v) => !v)}
        style={styles.aboutRow}
        testID="restaurant-about"
        accessibilityRole="button"
        accessibilityState={{ expanded: aboutOpen }}
        accessibilityLabel={t('detail.aboutRestaurant')}
      >
        <Text style={[type.section, { color: colors.text }]}>{t('detail.about')}</Text>
        <Feather name={aboutOpen ? 'chevron-up' : 'chevron-down'} size={18} color={colors.textMuted}  importantForAccessibility="no" />
      </TouchableOpacity>
      {aboutOpen ? (
        <View style={styles.aboutBody}>
          {store?.location ? (
            <Text style={[type.body, { color: colors.textSecondary }]}>{store.location}</Text>
          ) : null}
          <Text style={[type.body, { color: colors.textSecondary }]}>
            {store?.openLocal && store?.closeLocal
              ? t('store.hours').replace('{hours}', `${store.openLocal} – ${store.closeLocal}`)
              : t('store.hoursVary')}
          </Text>
          {status.etaLabel ? <Text style={[type.body, { color: colors.textSecondary }]}>{t('detail.deliveryIn').replace('{eta}', status.etaLabel)}</Text> : null}
          {status.feeLabel ? <Text style={[type.body, { color: colors.textSecondary }]}>{status.feeLabel}</Text> : null}
          {status.freeAboveLabel ? <Text style={[type.body, { color: colors.textSecondary }]}>{status.freeAboveLabel}</Text> : null}
          {store?.rating?.average != null ? (
            <Text style={[type.body, { color: colors.textSecondary }]}>
              {t('store.rated').replace('{rating}', store.rating.average.toFixed(1))}{store.rating?.count != null ? ` (${store.rating.count})` : ''}
            </Text>
          ) : null}
        </View>
      ) : null}
    </View>
  );

  const footer = (
    <>
      {originalCount >= 200 ? (
        <Text style={[type.caption, { color: colors.textMuted, textAlign: 'center', paddingVertical: 8 }]}>
          Showing first 200 items — search to see the rest.
        </Text>
      ) : null}
      {about}
    </>
  );

  return (
    <View style={styles.root}>
      {/* Sticky category rail — appears once the hero scrolls away */}
      {railVisible && categories.length > 0 ? (
        <View style={[styles.railWrap, { backgroundColor: colors.bgRaised, borderColor: colors.border }]}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={[styles.catContent, { gap: space.xs }]}>
            <TouchableOpacity
              style={[styles.catTab, { backgroundColor: !activeCategory ? colors.accent : colors.surface, borderColor: colors.border }]}
              onPress={() => { setActiveCategory(''); listRef.current?.scrollTo({ y: 0, animated: true }); }}
              testID="restaurant-category-all"
              accessibilityRole="tab"
              accessibilityState={{ selected: !activeCategory }}
            >
              <Text style={[type.label, { color: !activeCategory ? colors.textOnAccentPrimary : colors.text }]}>{t('detail.all')}</Text>
            </TouchableOpacity>
            {categories.map((c) => (
              <TouchableOpacity
                key={c.value}
                style={[styles.catTab, { backgroundColor: activeCategory === c.value ? colors.accent : colors.surface, borderColor: colors.border }]}
                onPress={() => jumpToSection(c.value)}
                testID={`restaurant-category-${c.value}`}
                accessibilityRole="tab"
                accessibilityState={{ selected: activeCategory === c.value }}
              >
                <Text style={[type.label, { color: activeCategory === c.value ? colors.textOnAccentPrimary : colors.text }]}>{c.value}</Text>
              </TouchableOpacity>
            ))}
          </ScrollView>
        </View>
      ) : null}

      <SectionList
        ref={listRef}
        sections={sections}
        keyExtractor={(p: StoreProduct) => String(p.id)}
        ListHeaderComponent={header}
        ListFooterComponent={footer}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
        contentContainerStyle={{ paddingBottom: bottomPad }}
        renderSectionHeader={({ section }: { section: MenuSection }) => (
          <View style={[styles.sectionHeader, { backgroundColor: colors.bgRaised }]}>
            <Text style={[type.section, { color: colors.text }]}>{section.title}</Text>
          </View>
        )}
        renderItem={({ item }: { item: StoreProduct }) => (
          <View testID={`menu-item-${String(item.id)}`}>
            <ProductCard
              product={item}
              variant="menu"
              cartQty={cartItems[String(item.id)] ?? 0}
              isFavorite={favorites.has(String(item.id))}
              orderable={canAddItems && !menuError && !menuRefreshing}
              showHealthyStock={false}
              onAdd={() => void handleAddToCart(String(item.id))}
              onDec={() => void handleAdjustQty(String(item.id), -1)}
              onInc={() => void handleAdjustQty(String(item.id), 1)}
              onToggleFavorite={() => void handleToggleFavorite(String(item.id))}
              onPress={() => (navigation as any).navigate('productDetail', { productId: String(item.id), storeId, product: item })}
            />
          </View>
        )}
        onViewableItemsChanged={onViewRef.current}
        viewabilityConfig={VIEWABILITY_CONFIG}
        onScroll={(e: { nativeEvent: { contentOffset: { y: number } } }) => {
          const show = e.nativeEvent.contentOffset.y > RAIL_AFTER_Y;
          if (show !== railVisible) setRailVisible(show);
        }}
        scrollEventThrottle={120}
        onScrollToIndexFailed={() => { /* section jump beyond loaded range — sticky headers cover it */ }}
        ListEmptyComponent={
          loading || menuRefreshing || refreshing ? (
            <SkeletonView blocks={STORE_SKELETON} />
          ) : menuError ? (
            <EmptyStateView kind="error" title={t('aux.loadFailed')} body={t('aux.loadFailedBody')} ctaLabel={t('detail.retryMenu')} onCTA={retryMenu} />
          ) : query.trim() || vegOnly ? (
            <EmptyStateView kind="search" ctaLabel={t(query.trim() ? 'detail.clearSearch' : 'category.clearFilters')}
              onCTA={() => { setQuery(''); setVegOnly(false); void loadMenu(''); }} />
          ) : (
            <EmptyStateView kind="catalog" title={t('detail.noDishesTitle')} body={t('detail.noDishesBody')} ctaLabel={t('detail.retryMenu')} onCTA={retryMenu} />
          )
        }
      />
      <StickyCartBar
        cartCount={cartCount}
        subtotalPaisa={pricedSubtotalPaisa(cart?.items, products)}
        onPress={() => navigation.navigate('cart' as never)}
        aboveTab={false}
      />
      {dialog}
    </View>
  );
}

function makeStyles(colors: ReturnType<typeof useTheme>['colors']) {
  return StyleSheet.create({
    root: { flex: 1, backgroundColor: colors.bgRaised, padding: 16, maxWidth: maxContentWidth(), alignSelf: 'center', width: '100%' },
    hero: { height: 160, marginBottom: 12, overflow: 'hidden' },
    heroImage: { width: '100%', height: '100%' },
    backBtn: { position: 'absolute', top: 12, left: 12, zIndex: 1, width: MIN_TAP_TARGET, height: MIN_TAP_TARGET, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
    shareBtn: { left: undefined, right: 12 },
    headerInfo: { marginBottom: 12 },
    metaRow: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 4, flexWrap: 'wrap' },
    rating: { flexDirection: 'row', alignItems: 'center', gap: 3 },
    statusPill: { alignSelf: 'flex-start', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 14, marginTop: 8 },
    searchRow: { flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1, padding: 8, marginBottom: 8, minHeight: MIN_TAP_TARGET },
    searchInput: { flex: 1, fontSize: 15 },
    menuNotice: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      paddingHorizontal: 10,
      paddingVertical: 6,
      marginBottom: 8,
      borderWidth: 1,
      borderRadius: 8,
    },
    menuNoticeText: { flex: 1, lineHeight: 18 },
    menuNoticeAction: {
      minHeight: MIN_TAP_TARGET,
      minWidth: MIN_TAP_TARGET,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: 8,
    },
    filterRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 8 },
    vegChip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      borderWidth: 1,
      paddingHorizontal: 12,
      minHeight: MIN_TAP_TARGET,
      borderRadius: 22,
    },
    clearBtn: { width: MIN_TAP_TARGET, height: MIN_TAP_TARGET, alignItems: 'center', justifyContent: 'center', marginRight: -8 },
    railWrap: {
      position: 'absolute',
      left: 16,
      right: 16,
      top: 0,
      zIndex: 2,
      borderBottomWidth: StyleSheet.hairlineWidth,
      paddingVertical: 8,
    },
    catContent: { alignItems: 'center' },
    catTab: { paddingHorizontal: 12, paddingVertical: 8, minHeight: MIN_TAP_TARGET, justifyContent: 'center', borderRadius: 22, borderWidth: StyleSheet.hairlineWidth },
    sectionHeader: { paddingVertical: 8, paddingHorizontal: 2 },
    aboutWrap: { marginTop: 8, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border, paddingTop: 12 },
    aboutRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: MIN_TAP_TARGET },
    aboutBody: { gap: 6, paddingBottom: 12 },
    heroPlaceholder: { alignItems: 'center', justifyContent: 'center' },
    heroMonogram: { fontSize: 64, fontWeight: '800' },
  });
}
