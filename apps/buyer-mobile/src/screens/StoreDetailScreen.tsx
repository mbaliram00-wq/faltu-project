/**
 * StoreDetailScreen — full-screen grocery/quick-commerce store browser.
 * Shares the RestaurantDetailScreen primitives (sectioned menu, synced
 * category rail, ADD flow, sticky cart bar) but takes its honesty from the
 * store payload: ETA/hours/fee come from the city-anchor fulfillment fields
 * on `GET /stores/:id`, and address fit is a store-scoped
 * `GET /config/serviceability?storeId=` check — never a city-wide guess.
 * RestaurantDetailScreen stays food-only (FOOD_HOME).
 */
import React, { useState, useCallback, useEffect, useMemo, useRef } from 'react';
import {
  AppState,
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
import { ProductTile } from '../components/ProductTile';
import { EmptyStateView } from '../components/EmptyStateView';
import { ScreenHeader } from '../components/ScreenHeader';
import { SkeletonView } from '../components/SkeletonView';
import type { SkeletonBlock } from '../components/SkeletonView';
import { formatPaisa } from '../components/PriceText';
import { StickyCartBar } from '../components/StickyCartBar';
import { toast } from '../components/ToastContainer';
import { useBottomChrome } from '../hooks/useBottomChrome';
import { maxContentWidth, productTileWidth } from '../theme/adaptive';
import { apiBaseUrl } from '../config/apiBaseUrl';
import { isPlaceholderImage } from '../utils/mediaTint';
import { useLocation } from '../state/LocationContext';
import { storeStatus, storeClosed, offerChipLabel } from '../utils/storeDetail';
import { pricedSubtotalPaisa } from '../utils/cartPricing';
import { buildMenuSections, type MenuSection } from '../utils/menuSections';
import type { PromoCode, Store, StoreProduct } from '@faltu/api-client';
import { logEvent } from '../observability/logger';
import { useLocale } from '../i18n/LocaleProvider';
import { resolveSearchOutletAvailability, type SearchOutletAvailability } from '../utils/searchOutletAvailability';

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

export function StoreDetailScreen() {
  const route = useRoute<any>();
  const storeId = String(route.params?.storeId ?? '');
  const seed = route.params?.store as Store | null | undefined;
  return <StoreDetailContent key={storeId} storeId={storeId} seed={seed && String(seed.id) === storeId ? seed : null} />;
}

function StoreDetailContent({ storeId, seed }: { storeId: string; seed: Store | null }) {
  const { colors, radius, space } = useTheme();
  const { t } = useLocale();
  const navigation = useNavigation();
  const api = useBuyerApi();
  const { cart, setQty, adjustQty } = useCart();
  const { favorites, toggleFavorite } = useFavorites();
  const { handleAddToCart, dialog } = useCartConflict(storeId);
  const { lat, lng } = useLocation();
  const cartCount = cart?.items?.reduce((n, i) => n + (i.quantity ?? 0), 0) ?? 0;
  const bottomPad = useBottomChrome(cartCount > 0);
  const tileW = productTileWidth();

  const [store, setStore] = useState<Store | null>(seed);
  const [products, setProducts] = useState<StoreProduct[]>([]);
  const [categories, setCategories] = useState<{ value: string; count: number }[]>([]);
  const [activeCategory, setActiveCategory] = useState('');
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [storeError, setStoreError] = useState('');
  const [menuError, setMenuError] = useState('');
  const [menuRefreshing, setMenuRefreshing] = useState(false);
  const menuRequestIdRef = useRef(0);
  const storeRequestIdRef = useRef(0);
  const serviceRequestIdRef = useRef(0);
  const promoRequestIdRef = useRef(0);
  const screenRequestIdRef = useRef(0);
  const refreshRequestIdRef = useRef(0);
  const [aboutOpen, setAboutOpen] = useState(false);
  const [railVisible, setRailVisible] = useState(false);
  const [promos, setPromos] = useState<PromoCode[]>([]);
  const hasPin = lat != null && lng != null;
  const deliveryScope = useMemo(() => ({}), [api, storeId, lat, lng]);
  const [serviceabilityResult, setServiceabilityResult] = useState<{ scope: object; state: SearchOutletAvailability }>({ scope: {}, state: 'unknown' });
  const deliveryState = serviceabilityResult.scope === deliveryScope
    ? serviceabilityResult.state : hasPin ? 'checking' : 'unknown';

  const loadStore = useCallback(async () => {
    if (!storeId) return;
    const requestId = ++storeRequestIdRef.current;
    try {
      const s = await api.getStore(storeId);
      if (requestId !== storeRequestIdRef.current) return;
      setStore(s);
      setStoreError('');
    } catch (e) {
      if (requestId === storeRequestIdRef.current) setStoreError(errorMessage(e));
    }
  }, [api, storeId]);

  // Address-dependent truth (per-store radius override) — the store payload's
  // openNow/ETA are city-clock only and cannot know the buyer's pin.
  const loadServiceability = useCallback(async () => {
    const requestId = ++serviceRequestIdRef.current;
    if (!storeId || lat == null || lng == null) {
      setServiceabilityResult({ scope: deliveryScope, state: 'unknown' });
      return;
    }
    setServiceabilityResult({ scope: deliveryScope, state: 'checking' });
    try {
      const r = await api.raw.checkServiceability({ lat, lng, storeId });
      if (requestId !== serviceRequestIdRef.current) return;
      setServiceabilityResult({ scope: deliveryScope, state: resolveSearchOutletAvailability(r, storeId) });
    } catch {
      if (requestId === serviceRequestIdRef.current) setServiceabilityResult({ scope: deliveryScope, state: 'unknown' });
    }
  }, [api, storeId, lat, lng, deliveryScope]);

  const loadMenu = useCallback(async (q?: string) => {
    if (!storeId) return;
    // A slower earlier query or previous store must never overwrite the latest
    // buyer intent. Restaurant Detail already uses the same request fence.
    const requestId = ++menuRequestIdRef.current;
    setMenuRefreshing(true);
    try {
      const r = await api.searchCatalog(storeId, { q: q?.trim() || undefined });
      if (requestId !== menuRequestIdRef.current) return;
      setProducts(r.products ?? []);
      setCategories(r.categories ?? []);
      setMenuError('');
    } catch (e) {
      if (requestId === menuRequestIdRef.current) setMenuError(errorMessage(e));
    } finally {
      if (requestId === menuRequestIdRef.current) setMenuRefreshing(false);
    }
  }, [api, storeId]);

  const retryMenu = useCallback(() => { void loadMenu(query.trim() || undefined); }, [loadMenu, query]);

  const loadPromos = useCallback(async () => {
    const requestId = ++promoRequestIdRef.current;
    try {
      const rows = await api.raw.listPromos({ limit: 6 });
      if (requestId === promoRequestIdRef.current) setPromos(rows.filter((p) => p.enabled));
    } catch {
      if (requestId === promoRequestIdRef.current) setPromos([]);
    }
  }, [api]);

  const load = useCallback(async () => {
    const requestId = ++screenRequestIdRef.current;
    setLoading(true);
    await Promise.all([loadStore(), loadMenu(), loadPromos()]);
    if (requestId === screenRequestIdRef.current) setLoading(false);
  }, [loadStore, loadMenu, loadPromos]);

  useEffect(() => {
    void load();
    return () => {
      storeRequestIdRef.current += 1;
      menuRequestIdRef.current += 1;
      promoRequestIdRef.current += 1;
      screenRequestIdRef.current += 1;
      refreshRequestIdRef.current += 1;
    };
  }, [load]);

  // Address changes revalidate only the outlet probe, not the entire menu.
  useEffect(() => {
    void loadServiceability();
    return () => { serviceRequestIdRef.current += 1; };
  }, [loadServiceability]);

  // Revalidate on foreground — hours flip and ETA/fee drift with city config.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        void loadStore();
        void loadServiceability();
      }
    });
    return () => sub.remove();
  }, [loadStore, loadServiceability]);

  const onRefresh = useCallback(() => {
    const requestId = ++refreshRequestIdRef.current;
    setRefreshing(true);
    void Promise.all([load(), loadServiceability()]).finally(() => {
      if (requestId === refreshRequestIdRef.current) setRefreshing(false);
    });
  }, [load, loadServiceability]);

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

  const status = useMemo(() => storeStatus(store), [store]);
  const closed = storeClosed(store);
  const canAddItems = Boolean(store) && !closed && !storeError && !menuError && !menuRefreshing && !loading && deliveryState === 'available';
  const orderabilityLabel = deliveryState === 'checking' ? t('search.deliveryChecking')
    : deliveryState === 'unknown' ? t(hasPin ? 'search.deliveryUnknown' : 'search.deliverySetAddress')
    : closed ? t('store.closed') : menuError ? t('detail.staleStore') : !canAddItems ? t('detail.updatingStore') : undefined;

  const cartItems = useMemo(() => {
    const map: Record<string, number> = {};
    if (String(cart?.storeId ?? '') === storeId) {
      for (const item of cart?.items ?? []) map[item.productId] = item.quantity ?? 0;
    }
    return map;
  }, [cart, storeId]);

  const { sections, originalCount } = useMemo(
    () => buildMenuSections(products, categories, query),
    [products, categories, query],
  );
  const gridSections = useMemo(
    () =>
      sections.map((s) => {
        const data: { key: string; left: StoreProduct; right?: StoreProduct }[] = [];
        for (let i = 0; i < s.data.length; i += 2) {
          data.push({ key: String(s.data[i]!.id), left: s.data[i]!, right: s.data[i + 1] });
        }
        return { key: s.key, title: s.title, data };
      }),
    [sections],
  );

  const listRef = useRef<{
    scrollToLocation: (opts: Record<string, unknown>) => void;
    scrollTo: (opts: { y: number; animated?: boolean }) => void;
  } | null>(null);

  const onViewRef = useRef((info: { viewableItems: { section?: { key: string } }[] }) => {
    const key = info.viewableItems?.[0]?.section?.key;
    if (key) setActiveCategory(key);
  });

  const jumpToSection = useCallback((key: string) => {
    setActiveCategory(key);
    const sectionIndex = gridSections.findIndex((s) => s.key === key);
    if (sectionIndex < 0) return;
    try {
      listRef.current?.scrollToLocation({ sectionIndex, itemIndex: 0, animated: true });
    } catch {
      // empty/filtered section — harmless
    }
  }, [gridSections]);

  const onShare = useCallback(async () => {
    try {
      await Share.share({
        message: `${store?.name ?? t('detail.storeTitle')} on Faltu — https://faltu.com/store/${storeId}`,
      });
    } catch {
      // share sheet dismissed / unavailable — silent
    }
  }, [store?.name, storeId]);

  const styles = useMemo(() => makeStyles(colors), [colors]);

  if (loading && !store) {
    return (
      <View style={styles.root}>
        <ScreenHeader title={t('detail.storeTitle')} onBack={() => navigation.goBack()} />
        <SkeletonView blocks={STORE_SKELETON} />
      </View>
    );
  }

  if (storeError && !store) {
    return (
      <View style={styles.root}>
        <ScreenHeader title={t('detail.storeTitle')} onBack={() => navigation.goBack()} />
        <EmptyStateView kind="error" title={t('aux.loadFailed')} body={t('aux.loadFailedBody')} onCTA={() => void load()} />
      </View>
    );
  }

  if (deliveryState === 'unavailable') {
    return (
      <View style={styles.root}>
        <ScreenHeader title={t('detail.storeTitle')} onBack={() => navigation.goBack()} />
        <EmptyStateView
          kind="serviceable"
          onCTA={() => (navigation as any).navigate('addressPicker')}
        />
      </View>
    );
  }

  const header = (
    <>
      <View style={[styles.hero, styles.heroPlaceholder, { backgroundColor: colors.skeletonBase, borderRadius: radius.lg }]}>
        {store && !isPlaceholderImage(store.imageUrl) ? (
          <Image source={{ uri: apiBaseUrl() + store.imageUrl }} style={styles.heroImage} contentFit="cover" />

        ) : (
          <Feather name="shopping-bag" size={40} color={colors.textMuted}  importantForAccessibility="no" />
        )}
        <TouchableOpacity
          onPress={() => navigation.goBack()}
          style={[styles.backBtn, { backgroundColor: colors.cardOverlay }]}
          testID="store-back"
          accessibilityRole="button"
          accessibilityLabel={t('detail.back')}
        >
          <Feather name="arrow-left" size={20} color={colors.textOnAccent}  importantForAccessibility="no" />
        </TouchableOpacity>
        <TouchableOpacity
          onPress={() => void onShare()}
          style={[styles.backBtn, styles.shareBtn, { backgroundColor: colors.cardOverlay }]}
          testID="store-share"
          accessibilityRole="button"
          accessibilityLabel={t('detail.shareStore')}
        >
          <Feather name="share-2" size={18} color={colors.textOnAccent}  importantForAccessibility="no" />
        </TouchableOpacity>
      </View>

      <View style={styles.headerInfo}>
        <Text
          style={[type.title, { color: colors.text }]}
          testID="store-name"
          accessibilityRole="header"
        >
          {store?.name ?? t('store.fallbackName')}
        </Text>
        {store?.location ? (
          <Text style={[type.caption, { color: colors.textMuted, marginTop: 2 }]}>
            {store.location}
          </Text>
        ) : null}
        <View style={styles.metaRow}>
          {store?.rating?.average != null ? (
            <View style={styles.rating}>
              <Feather name="star" size={14} color={colors.rating}  importantForAccessibility="no" />
              <Text style={[type.label, { color: colors.text }]}>{store.rating.average.toFixed(1)}</Text>
              {store.rating?.count != null ? (
                <Text style={[type.caption, { color: colors.textMuted }]}>({store.rating.count})</Text>
              ) : null}
            </View>
          ) : null}
          {status.etaMinutes != null ? (
            <Text style={[type.caption, { color: colors.textMuted }]} testID="store-eta">
              · {t('common.minutes').replace('{minutes}', String(status.etaMinutes))}
            </Text>
          ) : null}
          {status.deliveryFeePaisa != null ? (
            <Text style={[type.caption, { color: colors.textMuted }]} testID="store-fee">
              · {t('store.deliveryFee').replace('{amount}', formatPaisa(status.deliveryFeePaisa))}
            </Text>
          ) : null}
        </View>
        {status.freeAbovePaisa != null && status.deliveryFeePaisa != null ? (
          <Text style={[type.caption, { color: colors.accent, marginTop: 2 }]} testID="store-free-above">
            {t('store.freeDeliveryAbove').replace('{amount}', formatPaisa(status.freeAbovePaisa))}
          </Text>
        ) : null}
        {/* Unknown hours render no pill — a guess is worse than silence. */}
        {status.isOpen != null ? (
          <View
            style={[styles.statusPill, { backgroundColor: status.isOpen ? colors.accent : colors.danger }]}
            testID="store-status"
          >
            <Text style={[type.label, { color: status.isOpen ? colors.textOnAccentPrimary : colors.textOnError }]}>
              {status.isOpen
                ? t('store.openNow')
                : status.opensAt
                  ? t('store.closedOpens').replace('{time}', status.opensAt)
                  : t('store.closed')}
            </Text>
          </View>
        ) : null}
      </View>

      {deliveryState !== 'available' ? (
        <View style={styles.menuNotice}>
          <Text style={[type.caption, { color: colors.textSecondary, flex: 1 }]} accessibilityLiveRegion="polite">
            {orderabilityLabel}
          </Text>
          {deliveryState === 'unknown' ? (
            <TouchableOpacity testID="store-retry-delivery" style={styles.retryAction} accessibilityRole="button"
              onPress={() => hasPin ? void loadServiceability() : (navigation as any).navigate('addressPicker')}>
              <Text style={[type.label, { color: colors.accent }]}>{t(hasPin ? 'search.retryDeliveryCheck' : 'checkout.chooseAddress')}</Text>
            </TouchableOpacity>
          ) : null}
        </View>
      ) : null}
      {promos.length > 0 ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ gap: space.xs, marginBottom: space.sm }}
          accessibilityRole="list"
          accessibilityLabel={t('detail.offers')}
        >
          {promos.map((p) => (
            <View
              key={p.code}
              testID={`store-offer-${p.code}`}
              style={[styles.offerChip, { backgroundColor: colors.surface, borderColor: colors.border, borderRadius: radius.sm }]}
            >
              <Feather name="tag" size={12} color={colors.accent}  importantForAccessibility="no" />
              <Text style={[type.caption, { color: colors.text }]} numberOfLines={1}>
                {offerChipLabel(p)}
              </Text>
            </View>
          ))}
        </ScrollView>
      ) : null}

      <View style={[styles.searchRow, { borderColor: colors.borderStrong, backgroundColor: colors.surface, borderRadius: radius.md }]}>
        <Feather name="search" size={16} color={colors.textMuted}  importantForAccessibility="no" />
        <TextInput
          style={[styles.searchInput, { color: colors.text }]}
          value={query}
          onChangeText={setQuery}
          placeholder={t('detail.searchStore')}
          placeholderTextColor={colors.textMuted}
          onSubmitEditing={() => { if (products.length >= 200) void loadMenu(query); }}
          returnKeyType="search"
          testID="store-search"
          accessibilityRole="search"
          accessibilityLabel={t('detail.searchStore')}
        />
        {query ? (
          <TouchableOpacity
            onPress={() => { setQuery(''); void loadMenu(''); }}
            accessibilityRole="button"
            accessibilityLabel={t('detail.clearMenu')}
            testID="store-search-clear"
            style={styles.clearBtn}
          >
            <Feather name="x" size={18} color={colors.textMuted}  importantForAccessibility="no" />
          </TouchableOpacity>
        ) : null}
      </View>
      {menuRefreshing ? (
        <View style={styles.menuNotice} testID="store-menu-refreshing">
          <ActivityIndicator size="small" color={colors.accent} />
          <Text style={[type.caption, { color: colors.textSecondary, flex: 1 }]} accessibilityLiveRegion="polite">{t('detail.updatingStore')}</Text>
        </View>
      ) : menuError && products.length > 0 ? (
        <View style={[styles.menuNotice, { backgroundColor: colors.statusWarningSurface }]} testID="store-menu-stale-warning">
          <Text style={[type.body, { color: colors.statusWarning, flex: 1 }]} accessibilityLiveRegion="polite">{t('detail.staleStore')}</Text>
          <TouchableOpacity onPress={retryMenu} style={styles.retryAction} accessibilityRole="button" testID="store-menu-retry">
            <Text style={[type.label, { color: colors.statusWarning }]}>{t('detail.retryMenu')}</Text>
          </TouchableOpacity>
        </View>
      ) : null}
    </>
  );

  const about = (
    <View style={styles.aboutWrap}>
      <TouchableOpacity
        onPress={() => setAboutOpen((v) => !v)}
        style={styles.aboutRow}
        testID="store-about"
        accessibilityRole="button"
        accessibilityState={{ expanded: aboutOpen }}
        accessibilityLabel={t('detail.aboutStore')}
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
            {status.hoursLabel ? t('store.hours').replace('{hours}', status.hoursLabel) : t('store.hoursVary')}
          </Text>
          {status.etaMinutes != null ? (
            <Text style={[type.body, { color: colors.textSecondary }]}>{t('detail.deliveryIn').replace('{eta}', `~${status.etaMinutes} ${t('tracking.minutes')}`)}</Text>
          ) : null}
          {status.deliveryFeePaisa != null ? (
            <Text style={[type.body, { color: colors.textSecondary }]}>
              {t('store.deliveryFee').replace('{amount}', formatPaisa(status.deliveryFeePaisa))}
            </Text>
          ) : null}
          {status.freeAbovePaisa != null ? (
            <Text style={[type.body, { color: colors.textSecondary }]}>
              {t('store.freeDeliveryAbove').replace('{amount}', formatPaisa(status.freeAbovePaisa))}
            </Text>
          ) : null}
          {store?.rating?.average != null ? (
            <Text style={[type.body, { color: colors.textSecondary }]}>
              {t('store.rated').replace('{rating}', store.rating.average.toFixed(1))}
              {store.rating?.count != null ? ` (${store.rating.count})` : ''}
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
      {railVisible && categories.length > 0 ? (
        <View style={[styles.railWrap, { backgroundColor: colors.bgRaised, borderColor: colors.border }]}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={[styles.catContent, { gap: space.xs }]}>
            <TouchableOpacity
              style={[styles.catTab, { backgroundColor: !activeCategory ? colors.accent : colors.surface, borderColor: colors.border }]}
              onPress={() => { setActiveCategory(''); listRef.current?.scrollTo({ y: 0, animated: true }); }}
              testID="store-category-all"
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
                testID={`store-category-${c.value}`}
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
        sections={gridSections}
        keyExtractor={(row: { key: string }) => row.key}
        ListHeaderComponent={header}
        ListFooterComponent={footer}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
        contentContainerStyle={{ paddingBottom: bottomPad }}
        renderSectionHeader={({ section }: { section: MenuSection }) => (
          <View style={[styles.sectionHeader, { backgroundColor: colors.bgRaised }]}>
            <Text style={[type.section, { color: colors.text }]}>{section.title}</Text>
          </View>
        )}
        renderItem={({ item: row }: { item: { left: StoreProduct; right?: StoreProduct } }) => {
          const tile = (p: StoreProduct) => (
            <View testID={`store-item-${String(p.id)}`}>
              <ProductTile
                width={tileW}
                product={p}
                cartQty={cartItems[String(p.id)] ?? 0}
                isFavorite={favorites.has(String(p.id))}
                onAdd={() => {
                  logEvent('cart.quick_add', { productId: String(p.id), source: 'store' });
                  void handleAddToCart(String(p.id));
                }}
                onDec={() => void handleAdjustQty(String(p.id), -1)}
                onInc={() => void handleAdjustQty(String(p.id), 1)}
                onToggleFavorite={() => void handleToggleFavorite(String(p.id))}
                orderable={canAddItems}
                orderabilityLabel={orderabilityLabel}
                onPress={() => (navigation as any).navigate('productDetail', { productId: String(p.id), storeId, product: p })}
              />
            </View>
          );
          return (
            <View style={{ flexDirection: 'row', gap: 8, marginBottom: 8 }}>
              {tile(row.left)}
              {row.right ? tile(row.right) : <View style={{ width: tileW }} />}
            </View>
          );
        }}
        onViewableItemsChanged={onViewRef.current}
        viewabilityConfig={VIEWABILITY_CONFIG}
        onScroll={(e: { nativeEvent: { contentOffset: { y: number } } }) => {
          const show = e.nativeEvent.contentOffset.y > RAIL_AFTER_Y;
          if (show !== railVisible) setRailVisible(show);
        }}
        scrollEventThrottle={120}
        onScrollToIndexFailed={() => { /* section jump beyond loaded range — sticky headers cover it */ }}
        ListEmptyComponent={
          // First load: store came from route params so no skeleton shows —
          // don't claim "Nothing matched" while searchCatalog is still in flight.
          loading || menuRefreshing || refreshing ? (
            <SkeletonView blocks={STORE_SKELETON} />
          ) : menuError ? (
            <EmptyStateView kind="error" title={t('aux.loadFailed')} body={t('aux.loadFailedBody')} ctaLabel={t('detail.retryMenu')} onCTA={retryMenu} />
          ) : query.trim() ? (
            <EmptyStateView kind="search" ctaLabel={t('detail.clearSearch')} onCTA={() => { setQuery(''); void loadMenu(''); }} />
          ) : (
            <EmptyStateView kind="catalog" onCTA={retryMenu} />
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
    offerChip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      borderWidth: StyleSheet.hairlineWidth,
      paddingHorizontal: 10,
      paddingVertical: 6,
      maxWidth: 260,
    },
    searchRow: { flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1, padding: 8, marginBottom: 8, minHeight: MIN_TAP_TARGET },
    searchInput: { flex: 1, fontSize: 15 },
    menuNotice: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 8, marginBottom: 8, borderRadius: 8 },
    retryAction: { minHeight: MIN_TAP_TARGET, minWidth: MIN_TAP_TARGET, justifyContent: 'center', paddingHorizontal: 8 },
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
  });
}
