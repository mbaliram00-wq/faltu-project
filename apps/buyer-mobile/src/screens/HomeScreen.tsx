/**
 * HomeScreen — thin render layer consuming HomeContext (P2-01).
 * Grocery: location + ETA → labeled service switch → search → categories
 * → buy-again → stores → compact hero → popular grid → value shelf → products.
 * Food: same chrome with store shelves instead.
 */
import React, { useMemo, useState, useEffect, useRef } from 'react';
import {
  AppState,
  FlatList,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useIsFocused, useNavigation } from '@react-navigation/native';
import { useTheme } from '../theme/ThemeProvider';
import { type, MIN_TAP_TARGET } from '../theme/type';
import { useHome } from '../state/HomeContext';
import { errorMessage } from '../hooks/useBuyerApi';
import { useSecureAuth } from '../state/SecureAuthProvider';
import { useService } from '../state/ServiceContext';
import { useLocation } from '../state/LocationContext';
import { useCatalog } from '../state/CatalogContext';
import { useFavorites } from '../state/FavoritesContext';
import { useLocale } from '../i18n/LocaleProvider';
import { useRecentSearchChips } from '../state/SearchContext';
import { ServiceSwitcher } from '../components/ServiceSwitcher';
import { LocationBar } from '../components/LocationBar';
import { HeroBanner, type HeroSlide } from '../components/HeroBanner';
import { CategoryRail } from '../components/CategoryRail';
import { SectionHeader } from '../components/SectionHeader';
import { maxContentWidth, productGridColumns } from '../theme/adaptive';
import { ProductTile } from '../components/ProductTile';
import { RestaurantCard } from '../components/RestaurantCard';
import { applyFoodFilters, DEFAULT_FOOD_FILTERS, type FoodFilters, type FoodSortKey } from '../utils/foodFilters';
import { StickyCartBar } from '../components/StickyCartBar';
import { SkeletonView } from '../components/SkeletonView';
import type { SkeletonBlock } from '../components/SkeletonView';
import { EmptyStateView } from '../components/EmptyStateView';
import { DialogModal } from '../components/DialogModal';
import { useCartConflict } from '../hooks/useCartConflict';
import { useInbox } from '../state/InboxProvider';
import { formatPaisa } from '../components/PriceText';
import { useBottomChrome } from '../hooks/useBottomChrome';
import { buyAgainProducts, valueShelf, popularShelf, promoHeroCopy, promoChipTitle, showContextualChips } from '../utils/groceryHome';
import { selectRecentDeliveredFoodOrders } from '../utils/foodHome';
import { liveOrderStripLabel } from '../utils/liveOrderStrip';
import { anchorCountdown, formatCountdown, remainingSeconds, type CountdownAnchor } from '../utils/etaCountdown';
import { completeHomeSubtotalPaisa } from '../utils/cartPricing';
import { logEvent } from '../observability/logger';
import { contextualChips } from '@faltu/buyer-app';
import type { OrderTimeline } from '@faltu/api-client';

/**
 * Layout-matched skeletons — one screenful of the shelf each mode is about to
 * render (search row → chips → category strip → hero → product rows), instead
 * of generic bars that reflow when the real content lands.
 */
const GROCERY_SKELETON_BLOCKS: SkeletonBlock[] = [
  { kind: 'button', widthRatio: 1, heightPx: 52 },
  { kind: 'text', widthRatio: 0.3, heightPx: 32 },
  { kind: 'heading', widthRatio: 0.45, heightPx: 24 },
  { kind: 'image', widthRatio: 1, heightPx: 64 },
  { kind: 'heading', widthRatio: 0.5, heightPx: 24 },
  { kind: 'image', widthRatio: 1, heightPx: 150 },
  { kind: 'text', widthRatio: 0.9, heightPx: 16 },
  { kind: 'text', widthRatio: 0.6, heightPx: 16 },
];

const FOOD_SKELETON_BLOCKS: SkeletonBlock[] = [
  { kind: 'button', widthRatio: 1, heightPx: 52 },
  { kind: 'text', widthRatio: 0.3, heightPx: 32 },
  { kind: 'image', widthRatio: 1, heightPx: 148 },
  { kind: 'heading', widthRatio: 0.4, heightPx: 24 },
  { kind: 'text', widthRatio: 0.9, heightPx: 16 },
  { kind: 'text', widthRatio: 0.7, heightPx: 16 },
];


/**
 * Trending queries per mode — shown only when the shopper has no recent
 * searches of their own, so the chip row under search is never empty
 * (Blinkit/Zepto always answer "what can I search for?").
 */
const TRENDING: Record<'grocery' | 'food', string[]> = {
  grocery: ['Milk', 'Bread', 'Eggs', 'Butter', 'Rice', 'Atta'],
  food: ['Biryani', 'Pizza', 'Burger', 'Dosa', 'Thali', 'Chinese'],
};

/** Keep the clock in a leaf: a one-second tick must not rerender discovery shelves. */
function HomeLiveOrderText({ orderId, status, addItemsWindowMsRemaining, api }: {
  orderId: string;
  status: string;
  addItemsWindowMsRemaining?: number;
  api: ReturnType<typeof useHome>['api'];
}) {
  const { t } = useLocale();
  const { colors } = useTheme();
  const { token, loading: authLoading } = useSecureAuth();
  const focused = useIsFocused();
  const [foreground, setForeground] = useState(AppState.currentState === 'active' || AppState.currentState == null);
  const visible = focused && foreground;
  const scope = useMemo(() => ({}), [token, authLoading, orderId, status, api]);
  const [snapshot, setSnapshot] = useState<{ scope: object; anchor: CountdownAnchor | null } | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => setForeground(state === 'active'));
    return () => sub.remove();
  }, []);

  useEffect(() => {
    if (!visible || !token || authLoading) return;
    let active = true;
    void api.track(orderId).then((timeline: OrderTimeline) => {
      if (!active || String(timeline.orderId) !== orderId) return;
      const eta = timeline.etaMinutes;
      const phase = timeline.phase;
      const eligible = status !== 'PAYMENT_CONFIRMED' && eta != null &&
        Number.isFinite(eta) && eta >= 0 &&
        (phase === 'preparing' || phase === 'out_for_delivery');
      const now = Date.now();
      setNowMs(now);
      setSnapshot((prev) => ({
        scope,
        anchor: eligible && eta != null
          ? anchorCountdown(prev?.scope === scope ? prev.anchor : null, JSON.stringify([orderId, timeline.status, eta]), eta, now)
          : null,
      }));
    }).catch(() => { if (active) setSnapshot(null); });
    return () => { active = false; };
  }, [visible, token, authLoading, orderId, status, api, scope]);

  const anchor = snapshot?.scope === scope ? snapshot.anchor : null;
  useEffect(() => {
    if (!visible || !anchor) return;
    const now = Date.now();
    setNowMs(now);
    if (remainingSeconds(anchor.targetMs, now) === 0) return;
    const timer = setInterval(() => {
      const time = Date.now();
      setNowMs(time);
      if (remainingSeconds(anchor.targetMs, time) === 0) clearInterval(timer);
    }, 1000);
    return () => clearInterval(timer);
  }, [anchor, visible]);

  const seconds = anchor ? remainingSeconds(anchor.targetMs, nowMs) : null;
  const label = liveOrderStripLabel({
    status,
    addItemsWindowMsRemaining: status === 'PAYMENT_CONFIRMED' ? addItemsWindowMsRemaining : undefined,
    countdown: seconds != null && seconds > 0 ? formatCountdown(seconds) : null,
    overdue: seconds === 0,
  }, t);
  return <Text style={[type.label, { color: colors.accent, flex: 1 }]} numberOfLines={2}>{label}</Text>;
}

export function HomeScreen() {
  const navigation = useNavigation();
  const { t } = useLocale();
  const {
    serviceMode, setServiceMode, loading, refreshing,
    category, setCategory, storeId, feed, recentOrders,
    popularIds, promos, api,
    cart, cartCount, cartItems, colors, setLoading, setStatus, status,
    onRefresh, handleSetQty, handleAdjustQty, loadFailed, addOrderItems, handleReorder,
  } = useHome();
  const { favorites: favIds, toggleFavorite: toggleFav } = useFavorites();
  const { products, categories, stores, loadProducts } = useCatalog();
  const { handleAddToCart: addWithConflict, dialog: conflictDialog } = useCartConflict(storeId);

  // Status is a transient action report ("Category Dairy"); leaving it across a
  // Food/Grocery switch shows a message about a shelf the new mode doesn't render.
  const scrollRef = useRef<{ scrollTo: (opts: { y: number; animated?: boolean }) => void } | null>(null);
  const inlineSwitcherBottom = useRef<number | null>(null);
  const scrollOffset = useRef(0);
  const compactVisible = useRef(false);
  const updateCompactSwitch = (offset: number) => {
    const boundary = inlineSwitcherBottom.current;
    const next = boundary != null && offset >= boundary;
    if (compactVisible.current === next) return;
    compactVisible.current = next;
    setCompactSwitch(next);
  };
  const [restaurantsExpanded, setRestaurantsExpanded] = useState(false);
  const [groceryStoresExpanded, setGroceryStoresExpanded] = useState(false);
  useEffect(() => {
    setStatus('');
    setRestaurantsExpanded(false);
    setGroceryStoresExpanded(false);
    scrollOffset.current = 0;
    compactVisible.current = false;
    setCompactSwitch(false);
    setReorderOpen(false);
    setReorderTargetOrderId(null);
    // A Food/Grocery switch replaces the entire feed below. Preserving the old
    // offset opens the new mode mid-shelf with the location bar and search
    // hidden — top is where the new mode actually begins.
    scrollRef.current?.scrollTo({ y: 0, animated: false });
  }, [serviceMode]);

  const { space, radius } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const bottomPad = useBottomChrome(cartCount > 0);
  const recentSearches = useRecentSearchChips();
  // Recents win; trending fills the row for a first-run shopper.
  const searchChips = recentSearches.length > 0 ? recentSearches : TRENDING[serviceMode];
  // Coupon chips under search — a promo is a code the shopper applies at
  // checkout, so the chip names the code + condition, never a bare benefit.
  const promoChips = useMemo(
    () => promos.filter((p) => p.enabled !== false && p.code)
      .map((p) => ({ code: p.code, title: promoChipTitle(p) })),
    [promos],
  );
  // Reorder replaces the cart — the same confirm CartScreen asks for.
  const [reorderOpen, setReorderOpen] = useState(false);
  const [reorderTargetOrderId, setReorderTargetOrderId] = useState<string | null>(null);
  const [compactSwitch, setCompactSwitch] = useState(false);
  const { config } = useService();
  const { token, loading: authLoading } = useSecureAuth();
  const { serviceable, serviceModes, serviceableStoreIds, loading: locLoading, delivery, serviceError, label: locationLabel, citySlug, lat: locationLat } = useLocation();
  const { unreadCount } = useInbox();
  // App.tsx already renders the one global NetworkBanner above the tab tree —
  // a second one here made the same offline event paint twice on Home.
  const switcherAvailable = serviceable === false ? [] : (serviceModes.length ? [...serviceModes] : undefined);
  // Catalog-empty card must not talk about "this address" when no address
  // (label/citySlug/coords) exists at all — mirror LocationBar's display rule.
  const locationUnset = locationLabel == null && citySlug == null && locationLat == null;
  const catalogEmptyBody = locationUnset
    ? t('home.setLocationBody')
    : undefined;
  // Value shelf only when it narrows the catalog (see utils/groceryHome).
  const under300 = useMemo(() => serviceMode === 'grocery' ? valueShelf(products) : [], [serviceMode, products]);
  // Repeat-buy rail: prior orders whose lines still exist in the live catalog.
  const buyAgain = useMemo(() => serviceMode === 'grocery' ? buyAgainProducts(products, recentOrders) : [], [serviceMode, products, recentOrders]);
  // Store popularity (units sold server-side), minus anything Buy Again shows.
  const popular = useMemo(() => serviceMode === 'grocery' ? popularShelf(products, popularIds, buyAgain) : [], [serviceMode, products, popularIds, buyAgain]);
  // Restaurant directory becomes delivery-aware when outlet-level geodata is
  // available. City fallback intentionally keeps the historical directory:
  // a city anchor is not proof that every restaurant in that city can deliver.
  const foodStores = useMemo(
    () => (serviceMode === 'food'
      ? stores.filter((s: any) =>
          Boolean(s.cuisine) &&
          (serviceableStoreIds === null || serviceableStoreIds.includes(String(s.id))),
        )
      : stores),
    [stores, serviceMode, serviceableStoreIds],
  );
  // Grocery shelf = dark stores (no cuisine) — entry into the full store page.
  const groceryStores = useMemo(
    () => (serviceMode === 'grocery'
      ? stores.filter((s: any) =>
          !s.cuisine &&
          (serviceableStoreIds === null || serviceableStoreIds.includes(String(s.id))),
        )
      : []),
    [stores, serviceMode, serviceableStoreIds],
  );
  // Food repeat ordering is scoped by the store's persisted cuisine marker,
  // not the current serviceability-filtered directory. Only completed orders
  // are offered; the order-specific reorder API and cart quote re-check stock
  // and current outlet availability before checkout.
  const foodReorderOrders = useMemo(
    () => selectRecentDeliveredFoodOrders(recentOrders, stores, serviceableStoreIds),
    [recentOrders, stores, serviceableStoreIds],
  );
  const cuisines = useMemo(
    () => [...new Set(foodStores.map((s: any) => s.cuisine).filter(Boolean))] as string[],
    [foodStores],
  );
  // Zomato quick filters: rating floor, delivery speed, fee — client-side over
  // the loaded list (server sends no restaurant filter vocabulary).
  const [foodFilters, setFoodFilters] = useState<FoodFilters>(DEFAULT_FOOD_FILTERS);
  const visibleFoodStores = useMemo(
    () => (serviceMode === 'food' ? applyFoodFilters(foodStores, foodFilters) : foodStores),
    [foodStores, foodFilters, serviceMode],
  );

  // `source` is the conversion signal `screen.view` can't carry — it knows
  // Search opened, not that the hero CTA or a recent-query chip opened it.
  const searchLabel = serviceMode === 'grocery' ? t('home.searchWhatNeed') : config.searchPlaceholder;
  const { width: viewportWidth } = useWindowDimensions();
  const popularCols = useMemo(() => productGridColumns(), [viewportWidth]);
  const popularTileW = Math.floor((Math.min(viewportWidth, 960) - 32 - 8 * (popularCols - 1)) / popularCols);

  const openSearch = (q?: string, source = 'home_search_row') => {
    logEvent('search.opened', { source, q: q?.trim() || null, mode: serviceMode });
    // q is handed to the Search screen as a route param only — Home's catalog
    // shelf must never inherit it (it used to, with no visible way back).
    (navigation as any).navigate('search', { screen: 'searchMain', params: { focus: true, ...(q ? { q } : {}) } });
  };

  // Spec Surface 1: mic on home + search bar. Nonce param — SearchScreen's
  // auto-start effect keys off it, so every tap starts (re-fires while mounted).
  const openVoiceSearch = () => {
    logEvent('search.opened', { source: 'home_voice', q: null, mode: serviceMode });
    (navigation as any).navigate('search', { screen: 'searchMain', params: { voice: Date.now() } });
  };

  const heroSlides: HeroSlide[] = useMemo(() => {
    const slides: HeroSlide[] = [];
    const topStore = foodStores.find((s: any) => s.rating?.average) ?? foodStores[0];
    // The /stores directory is not geo-scoped. Spotlight the restaurant without
    // promising it is nearby, open or deliverable to the selected address.
    if (topStore && serviceMode === 'food') {
      const eta = topStore.slaMinutes ?? topStore.etaMinutes ?? null;
      slides.push({
        id: `store-${topStore.id}`,
        eyebrow: t('home.heroSpotlight'),
        title: String(topStore.name),
        subtitle: [topStore.cuisine, eta ? `${eta} ${t('tracking.minutes')}` : null]
          .filter(Boolean)
          .join(' · ') || t('home.heroExploreMenu'),
        cta: t('home.heroViewMenu'),
        icon: 'shopping-bag',
      });
    }
    slides.push({
      id: 'promo-grocery',
      eyebrow: t(serviceMode === 'grocery' ? 'service.grocery' : 'service.food'),
      title: serviceMode === 'grocery' ? t('home.heroGroceryTitle') : t('home.heroFoodTitle'),
      subtitle: serviceMode === 'grocery' ? t('home.heroGrocerySubtitle') : t('home.heroFoodSubtitle'),
      cta: t('home.heroBrowseNow'),
      icon: serviceMode === 'grocery' ? 'shopping-cart' : 'coffee',
    });
    // Codes exist and are listed on the Offers screen, but they apply at
    // checkout — so the slide quotes the real record when one is live and
    // keeps the honest static copy when it isn't. Same id either way: every
    // deep link and E2E anchor that targets promo-savings still lands.
    const livePromo = promoHeroCopy(promos.find((p) => p.enabled !== false));
    slides.push({
      id: 'promo-savings',
      eyebrow: t('home.heroOffers'),
      title: livePromo?.title ?? t('home.heroOffersTitle'),
      subtitle: livePromo?.subtitle ?? t('home.heroOffersSubtitle'),
      cta: t('home.seeOffers'),
      icon: 'tag',
    });
    return slides.slice(0, 3);
  }, [foodStores, serviceMode, promos, t]);

  // Address sits outside every delivery zone (or it's past closing) → the shelf
  // behind this message could not be ordered anyway. Applies to both modes.
  // serviceable === null means "not checked yet" (E2E / cold start) — keep the
  // normal shelf so an unknown answer never blanks the screen.
  const notServiceable = serviceable === false;

  // Filter optional personalized rails before rendering their heading. Unknown
  // outlet eligibility retains discovery, but a confirmed unavailable pin does not.
  const eligibleFeedSections = useMemo(() => {
    if (notServiceable || serviceMode !== 'food' || !Array.isArray(feed?.sections)) return [];
    const seen = new Set<string>();
    const shown = new Set<string>();
    return feed.sections.flatMap((section: any) => {
      const items = (Array.isArray(section.items) ? section.items : []).filter((item: any) =>
        Boolean(item?.cuisine) && item?.id != null &&
        (serviceableStoreIds === null || serviceableStoreIds.includes(String(item.id))),
      );
      const ids = items.map((item: any) => String(item.id));
      if (!ids.length) return [];
      const key = [...new Set(ids)].sort().join(',');
      if (seen.has(key) || !ids.some((id: string) => !shown.has(id))) return [];
      seen.add(key);
      ids.forEach((id: string) => shown.add(id));
      return [{ ...section, items }];
    });
  }, [feed, notServiceable, serviceMode, serviceableStoreIds]);

  // authLoading: SecureStore hydration hasn't finished — signed-in users would
  // otherwise flash the empty/sign-in state for a beat on cold start.
  const showEmpty =
    !loading && !refreshing && !authLoading && status === '' && !notServiceable && !loadFailed &&
    (serviceMode === 'food' ? foodStores.length === 0 && eligibleFeedSections.length === 0 : products.length === 0 && groceryStores.length === 0);

  // A Home shelf can be incomplete or belong to a different outlet. Keep
  // the basket CTA visible, but omit prices that cannot be fully resolved.
  // Fee and savings claims belong to the actual basket/checkout quote.
  const stickySubtotal = useMemo(() => completeHomeSubtotalPaisa(cart, products), [cart, products]);
  const contextLine = delivery && !notServiceable && !serviceError
    ? t('home.deliveringIn').replace('{city}', delivery.cityName)
    : '';

  const etaLabel = delivery?.openNow === false || delivery?.etaMinutes == null ? undefined : `${delivery.etaMinutes} ${t('tracking.minutes')}`;
  const LIVE = new Set(['PAYMENT_CONFIRMED', 'STORE_ACCEPTED', 'PICKING', 'PACKED', 'ASSIGNED', 'PICKED_UP', 'IN_TRANSIT']);
  const liveOrder = recentOrders.find((o: { status?: string }) => LIVE.has(String(o.status)));
  const packingOrder = recentOrders.find(
    (o: { status?: string; addItemsWindowMsRemaining?: number }) =>
      String(o.status) === 'PAYMENT_CONFIRMED' && (o.addItemsWindowMsRemaining ?? 0) > 0,
  );
  const addProps = (item: any, source: string) => ({
    product: item,
    etaLabel,
    cartQty: cartItems[String(item.id)] ?? 0,
    isFavorite: favIds.has(String(item.id)),
    onAdd: () => {
      if (packingOrder) {
        logEvent('order.add_item', { productId: String(item.id), orderId: String((packingOrder as { id: string }).id), source });
        void addOrderItems(String(item.id));
        return;
      }
      logEvent('cart.quick_add', { productId: String(item.id), source, mode: serviceMode });
      void addWithConflict(String(item.id));
    },
    onDec: () => void handleAdjustQty(String(item.id), -1),
    onInc: () => void handleAdjustQty(String(item.id), 1),
    onToggleFavorite: () => void toggleFav(String(item.storeId ?? storeId), String(item.id)),
    onPress: () => {
      if (source === 'buy_again') {
        logEvent('buy_again_opened', { source: 'tile', productId: String(item.id) });
      }
      (navigation as any).navigate('productDetail', {
        productId: String(item.id),
        product: item,
        storeId: String(item.storeId ?? ''),
      });
    },
  });

  const requestFoodReorder = (orderId: string) => {
    logEvent('cart.reorder', { source: 'home_food_history', orderId, cartCount });
    if (cartCount > 0) {
      setReorderTargetOrderId(orderId);
      setReorderOpen(true);
      return;
    }
    void handleReorder(orderId);
  };
  const confirmFoodReorder = () => {
    const orderId = reorderTargetOrderId;
    setReorderOpen(false);
    setReorderTargetOrderId(null);
    if (orderId) void handleReorder(orderId);
  };

  // Hero is ~470dp of marketing; over the offline/empty/guest state it pushes
  // the state CTA under the floating TabBar (occluded tap → Cart tab), so it
  // disappears when there's no shelf to sell. Grocery renders it *below* the
  // shelves it used to bury: a shopper's first screenful must answer "what can
  // I buy", not carry a banner (food keeps it above its rails, unchanged).
  const hero = showEmpty || notServiceable ? null : (
    <HeroBanner
      key={serviceMode}
      slides={heroSlides}
      onPress={(slide) => {
        if (slide.id === 'promo-savings') {
          logEvent('promo.opened', { source: 'home_hero', slideId: slide.id, mode: serviceMode });
          (navigation as any).navigate('offers');
        } else if (slide.id.startsWith('store-')) {
          (navigation as any).navigate('restaurant', { storeId: slide.id.replace('store-', '') });
        } else if (serviceMode === 'food') {
          (navigation as any).navigate('search', { screen: 'searchMain' });
        } else {
          openSearch(undefined, 'home_hero');
        }
      }}
    />
  );

  return (
    <View style={styles.screen}>
      <ScrollView
        ref={scrollRef}
        style={styles.root}
        refreshControl={
          // The RefreshControl container stays mounted (full-bleed) whenever Home
          // is rendered, so a constant id can't distinguish "spinner engaged"
          // from "idle" in E2E — flip the id with the state: idle =
          // home-refresh-spinner, refreshing = home-refresh-spinner-active.
          <RefreshControl
            testID={refreshing ? 'home-refresh-spinner-active' : 'home-refresh-spinner'}
            refreshing={refreshing}
            onRefresh={onRefresh}
          />
        }
        contentContainerStyle={{ paddingBottom: bottomPad }}
        scrollEventThrottle={16}
        onScroll={(e: { nativeEvent: { contentOffset: { y: number } } }) => {
          scrollOffset.current = e.nativeEvent.contentOffset.y;
          updateCompactSwitch(scrollOffset.current);
        }}
      >
        <View style={styles.headerRow}>
          <View style={styles.headerLoc}>
            <LocationBar />
          </View>
          <TouchableOpacity
            onPress={() => (navigation as any).navigate('notifications')}
            testID="home-inbox"
            accessibilityRole="button"
            accessibilityLabel={unreadCount > 0 ? t('home.unreadNotifications').replace('{count}', String(unreadCount)) : t('home.notifications')}
            style={styles.inboxBtn}
          >
            <Feather name="bell" size={20} color={colors.text} accessible={false}  importantForAccessibility="no" />
            {unreadCount > 0 ? <View style={[styles.inboxDot, { backgroundColor: colors.danger }]} /> : null}
          </TouchableOpacity>
        </View>
        {contextLine ? (
          <Text
            testID="home-delivery-context"
            style={[type.caption, styles.eta, { color: colors.textSecondary }]}
            accessibilityLiveRegion="polite"
          >
            {contextLine}
          </Text>
        ) : null}

        {/* Service is the primary browsing context: choose Food/Grocery before search and its suggestions. */}
        <View onLayout={(e: { nativeEvent: { layout: { y: number; height: number } } }) => {
          const { y, height } = e.nativeEvent.layout;
          inlineSwitcherBottom.current = y + height;
          updateCompactSwitch(scrollOffset.current);
        }}>
          <ServiceSwitcher available={switcherAvailable} loading={locLoading} />
        </View>

        <View style={[styles.searchRow, { borderColor: colors.border, backgroundColor: colors.surfaceLow }]}>
          <TouchableOpacity
            style={styles.searchRowMain}
            onPress={() => openSearch()}
            testID="home-search-entry"
            accessibilityLabel={searchLabel}
            accessibilityHint={t('home.searchHint')}
            accessibilityRole="button"
          >
            <Feather name="search" size={20} color={config.tint} style={{ marginRight: 10 }} accessible={false}  importantForAccessibility="no" />
            <Text style={[type.body, styles.searchPlaceholder, { color: colors.textMuted }]} maxFontSizeMultiplier={1.4}>{searchLabel}</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.rowVoiceBtn}
            onPress={openVoiceSearch}
            testID="home-voice"
            accessibilityLabel={t('home.voiceSearch')}
            accessibilityRole="button"
          >
            <Feather name="mic" size={20} color={config.tint} accessible={false}  importantForAccessibility="no" />
          </TouchableOpacity>
        </View>
        {promoChips.length > 0 ? (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={{ marginTop: space.xs }}
            contentContainerStyle={{ gap: space.xs, paddingRight: space.md }}
          >
            {promoChips.map((p) => (
              <TouchableOpacity
                key={p.code}
                testID={`home-offer-${p.code}`}
                style={[styles.chip, { backgroundColor: colors.surface, borderColor: colors.border }]}
                onPress={() => {
                  logEvent('promo.opened', { source: 'home_chip', code: p.code, mode: serviceMode });
                  (navigation as any).navigate('offers');
                }}
                accessibilityRole="button"
                accessibilityLabel={t('home.offerA11y').replace('{title}', p.title)}
              >
                <Feather name="tag" size={12} color={colors.offer}  importantForAccessibility="no" />
                <Text style={[type.caption, { color: colors.text }]} numberOfLines={1}>{p.title}</Text>
              </TouchableOpacity>
            ))}
          </ScrollView>
        ) : null}
        {showContextualChips(serviceMode) ? (
          <View style={[styles.chipRow, { gap: space.xs, marginTop: space.xs }]}>
            {contextualChips(new Date().getHours(), new Date().getDay()).map((c) => (
              <TouchableOpacity
                key={c.id}
                testID={`home-context-${c.id}`}
                style={[styles.chip, { backgroundColor: colors.accentPale, borderColor: colors.accent }]}
                onPress={() => openSearch(c.label, 'home_contextual')}
                accessibilityRole="button"
                accessibilityLabel={t('home.shopA11y').replace('{label}', c.label)}
              >
                <Feather name="clock" size={12} color={colors.accent} accessible={false}  importantForAccessibility="no" />
                <Text style={[type.caption, { color: colors.accent }]}>{c.label}</Text>
              </TouchableOpacity>
            ))}
          </View>
        ) : null}
        {token && !authLoading && liveOrder ? (
          <TouchableOpacity
            testID="home-live-order"
            onPress={() => (navigation as any).navigate('orders', { screen: 'orderTracking', params: { orderId: String((liveOrder as { id: string }).id) } })}
            accessibilityRole="button"
            accessibilityLabel={t('home.trackOrder')}
            style={[styles.liveOrder, { backgroundColor: colors.accentPale, borderColor: colors.accent }]}
          >
            <Feather name="navigation" size={16} color={colors.accent} accessible={false}  importantForAccessibility="no" />
            <HomeLiveOrderText
              orderId={String(liveOrder.id)}
              status={String(liveOrder.status)}
              addItemsWindowMsRemaining={liveOrder.addItemsWindowMsRemaining}
              api={api}
            />
            <Text style={[type.caption, { color: colors.accent }]}>{t('home.track')}</Text>
          </TouchableOpacity>
        ) : null}

        {searchChips.length > 0 ? (
          <View style={[styles.chipRow, { gap: space.xs }]}>
            {searchChips.slice(0, 5).map((q) => (
              <TouchableOpacity
                key={q}
                style={[styles.chip, { backgroundColor: colors.surface, borderColor: colors.border }]}
                onPress={() => openSearch(q, recentSearches.length > 0 ? 'home_recent' : 'home_trending')}
                accessibilityRole="button"
                accessibilityLabel={t('search.forTerm').replace('{term}', q)}
              >
                <Feather name="clock" size={12} color={colors.textMuted}  importantForAccessibility="no" />
                <Text style={[type.caption, { color: colors.text }]}>{q}</Text>
              </TouchableOpacity>
            ))}
          </View>
        ) : null}

        {loading && products.length === 0 && stores.length === 0 ? (
          <SkeletonView
            blocks={serviceMode === 'grocery' ? GROCERY_SKELETON_BLOCKS : FOOD_SKELETON_BLOCKS}
            count={1}
          />
        ) : null}

        {status ? (
          <Text style={[type.caption, styles.status, { color: colors.textMuted }]} accessibilityLiveRegion="polite">
            {status}
          </Text>
        ) : null}

        {loadFailed && !loading && !refreshing && !notServiceable ? (
          <EmptyStateView kind="error" title={t('aux.loadFailed')} body={t('aux.loadFailedBody')} onCTA={onRefresh} />
        ) : null}

        {notServiceable ? (
          <EmptyStateView
            kind="serviceable"
            onCTA={() => (navigation as any).navigate('addressPicker')}
          />
        ) : serviceMode === 'food' ? (
          <>
            {/* Cuisines → Search (store names/categories match the query). */}
            {cuisines.length > 1 ? (
              <View testID="home-cuisine-rail">
                <SectionHeader title={t('home.cuisines')} />
                <View style={[styles.chipRow, { gap: space.xs }]}>
                  {cuisines.map((c) => (
                    <TouchableOpacity
                      key={c}
                      testID={`home-cuisine-${c.replace(/\s+/g, '-')}`}
                      style={[styles.chip, { backgroundColor: colors.surface, borderColor: colors.border }]}
                      onPress={() => openSearch(c, 'home_cuisine')}
                      accessibilityRole="button"
                      accessibilityLabel={t('search.forTerm').replace('{term}', c)}
                    >
                      <View style={[styles.cuisineAvatar, { backgroundColor: config.tintSoft }]}>
                        <Text style={[type.caption, styles.cuisineAvatarText, { color: config.tint }]}>{c.charAt(0).toUpperCase()}</Text>
                      </View>
                      <Text style={[type.caption, { color: colors.text }]}>{c}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </View>
            ) : null}
            {foodReorderOrders.length > 0 ? (
              <View testID="home-food-reorder">
                <SectionHeader
                  title={t('home.orderAgain')}
                  subtitle={t('home.fromOrders').replace('{count}', String(foodReorderOrders.length))}
                  actionLabel={t('home.seeAll')}
                  onAction={() => (navigation as any).navigate('orders')}
                />
                <FlatList
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  data={foodReorderOrders}
                  keyExtractor={(order: any) => `food-reorder-${order.id}`}
                  initialNumToRender={3}
                  windowSize={3}
                  accessibilityRole="list"
                  accessibilityLabel={t('home.orderAgain')}
                  contentContainerStyle={{ gap: space.sm, paddingRight: space.md }}
                  renderItem={({ item: order }: { item: any }) => {
                    const orderId = String(order.id);
                    const storeName = String(
                      order.store?.name ??
                      stores.find((store: any) => String(store.id) === String(order.storeId))?.name ??
                      t('home.orderAgainHistory'),
                    );
                    const firstItemName = String(order.items?.[0]?.name ?? t('orders.items'));
                    return (
                      <View style={styles.foodReorderCard} testID={`home-food-reorder-card-${orderId}`}>
                        <View style={styles.foodReorderCopy}>
                          <Text style={[type.bodyStrong, { color: colors.text }]} numberOfLines={1}>
                            {storeName}
                          </Text>
                          <Text style={[type.caption, { color: colors.textSecondary }]} numberOfLines={1}>
                            {firstItemName}{order.items.length > 1 ? ` +${order.items.length - 1}` : ''}
                          </Text>
                          <Text style={[type.label, { color: colors.text }]}>
                            {formatPaisa(order.totalPaisa ?? 0)}
                          </Text>
                        </View>
                        <TouchableOpacity
                          testID={`home-reorder-${orderId}`}
                          style={[styles.foodReorderAction, { backgroundColor: colors.accent }]}
                          onPress={() => requestFoodReorder(orderId)}
                          disabled={loading}
                          accessibilityRole="button"
                          accessibilityLabel={`${t('home.orderAgain')} ${storeName}`}
                        >
                          <Feather name="rotate-cw" size={14} color={colors.textOnAccentPrimary}  importantForAccessibility="no" />
                          <Text style={[type.label, { color: colors.textOnAccentPrimary }]}>
                            {t('home.orderAgain')}
                          </Text>
                        </TouchableOpacity>
                      </View>
                    );
                  }}
                />
                <DialogModal
                  visible={reorderOpen}
                  title={t('cart.replaceTitle')}
                  body={t('cart.replaceBody')}
                  onClose={() => {
                    setReorderOpen(false);
                    setReorderTargetOrderId(null);
                  }}
                  actions={[
                    {
                      label: t('orders.keepIt'),
                      kind: 'secondary',
                      onPress: () => {
                        setReorderOpen(false);
                        setReorderTargetOrderId(null);
                      },
                    },
                    { label: t('cart.replace'), kind: 'destructive', onPress: confirmFoodReorder },
                  ]}
                />
              </View>
            ) : null}
          </>
        ) : (
          <>
            {categories.length > 0 ? (
              <>
                <SectionHeader
                  title={t('home.shopByCategory')}
                  actionLabel={t('home.seeAll')}
                  onAction={() => (navigation as any).navigate('categories', { storeId })}
                />
                <CategoryRail
                  categories={categories}
                  active={category}
                  onPress={(value) => {
                    // Tapping the active category clears the filter — otherwise
                    // the rail has no "back to everything" affordance.
                    const next = category === value ? '' : value;
                    setCategory(next);
                    logEvent('home.category', { category: next || 'all', mode: serviceMode });
                    if (storeId) {
                      setLoading(true);
                      void loadProducts(storeId, '', next)
                        .then(() => setStatus(next ? t('home.categoryStatus').replace('{name}', next) : ''))
                        .catch((e) => setStatus(errorMessage(e)))
                        .finally(() => setLoading(false));
                    }
                  }}
                />
              </>
            ) : null}

            {/* Repeat-buy rail — only order lines that still exist in the live
                catalog can be re-added. When nothing is reorderable, fall back
                to the plain history link rather than an empty rail. */}
            {buyAgain.length > 0 ? (
              <>
                <SectionHeader
                  title={config.homeSections.primary}
                  subtitle={t('home.fromOrders').replace('{count}', String(buyAgain.length))}
                  actionLabel={t('home.addAll')}
                  onAction={() => {
                    logEvent('cart.add_all', { count: buyAgain.length, source: 'usuals' });
                    for (const item of buyAgain) {
                      const id = String(item.id);
                      if ((cartItems[id] ?? 0) > 0) continue;
                      void addWithConflict(id);
                    }
                  }}
                />
                <FlatList
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  data={buyAgain}
                  keyExtractor={(item: any) => `ba-${item.id}`}
                  contentContainerStyle={{ gap: space.sm, paddingRight: space.md }}
                  renderItem={({ item }: { item: any }) => <ProductTile {...addProps(item, 'buy_again')} />}
                />
              </>
            ) : recentOrders.length > 0 ? (
              <TouchableOpacity
                style={[styles.searchRow, { marginTop: space.sm }]}
                onPress={() => {
                  logEvent('buy_again_opened', { source: 'cta' });
                  (navigation as any).navigate('orders');
                }}
                accessibilityRole="button"
                accessibilityLabel={t('home.buyAgain')}
              >
                <Feather name="rotate-cw" size={16} color={colors.accent} style={{ marginRight: 8 }}  importantForAccessibility="no" />
                <Text style={[type.body, styles.searchPlaceholder, { color: colors.text }]}>{t('home.buyAgainHistory')}</Text>
                <Feather name="chevron-right" size={16} color={colors.textMuted}  importantForAccessibility="no" />
              </TouchableOpacity>
            ) : null}

            {/* Store shelf — tap-through to the full store page (search,
                offers, hours). ETA/fee/closed come from each store's own
                city-anchor fulfillment fields, never a city-wide guess.
                Sits under Buy Again: the first screenful must answer "what can
                I buy", not lead with a 200dp navigational rail. */}
            {/* Curated discovery before the value rail and the full list, so a
                shopper meets three *different* shelves: what you reorder, what
                this store sells most, then everything. Own fetch, own failure:
                an empty popularIds hides this rail and nothing else. */}
            {popular.length >= 2 ? (
              <View testID="home-popular-rail">
                <SectionHeader
                  title={t('home.popularInStore')}
                  subtitle={t('home.mostBoughtHere')}
                  actionLabel={t('home.seeAll')}
                  onAction={() => openSearch(undefined, 'home_see_all')}
                />
                <View
                  accessibilityRole="list"
                  accessibilityLabel={t('home.popularInStore')}
                  style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}
                >
                  {popular.map((item: any) => (
                    <ProductTile key={`pop-${item.id}`} width={popularTileW} {...addProps(item, 'popular')} />
                  ))}
                </View>
              </View>
            ) : null}

            {under300.length >= 3 ? (
              <>
                <SectionHeader
                  title={t('home.under300')}
                  subtitle={t('home.everydayValue')}
                  actionLabel={t('home.seeAll')}
                  onAction={() => openSearch('under 300', 'home_see_all')}
                />
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                  {under300.slice(0, 12).map((item: any) => (
                    <ProductTile key={`u300-${item.id}`} width={popularTileW} {...addProps(item, 'under300')} />
                  ))}
                </View>
              </>
            ) : null}

            {products.length > 0 ? (
              <>
                <SectionHeader
                  title={category || t('home.inYourStore')}
                  subtitle={t('home.productCount').replace('{count}', String(products.length))}
                  actionLabel={t('home.seeAll')}
                  onAction={() => openSearch(undefined, 'home_see_all')}
                />
                <View
                  accessibilityRole="list"
                  accessibilityLabel={category || t('home.inYourStore')}
                  style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}
                >
                  {products.slice(0, 10).map((item: any) => (
                    <ProductTile key={String(item.id)} width={popularTileW} {...addProps(item, 'products')} />
                  ))}
                </View>
                {products.length > 10 ? (
                  <TouchableOpacity
                    style={[styles.seeAllRow, { borderColor: colors.border }]}
                    onPress={() => openSearch(undefined, 'home_see_all')}
                    accessibilityRole="button"
                    accessibilityLabel={t('home.allProducts').replace('{count}', String(products.length))}
                  >
                    <Text style={[type.label, { color: colors.accent }]}>{t('home.seeAll')} {products.length}</Text>
                  </TouchableOpacity>
                ) : null}
              </>
            ) : null}

            {groceryStores.length >= 1 ? (
              <>
                <SectionHeader
                  title={t('home.groceryStores')}
                  subtitle={t('home.listed').replace('{count}', String(groceryStores.length))}
                />
                <View accessibilityRole="list" accessibilityLabel={t('home.groceryStores')} style={{ gap: space.sm }}>
                  {(groceryStoresExpanded ? groceryStores : groceryStores.slice(0, 8)).map((item: any) => (
                    <RestaurantCard
                      key={`gs-${item.id}`}
                      layout="row"
                      store={item}
                      imageUrl={item.imageUrl}
                      testID="store-card"
                      onPress={() =>
                        (navigation as any).navigate('storeDetail', { storeId: String(item.id), store: item })
                      }
                    />
                  ))}
                </View>
                {groceryStores.length > 8 ? (
                  <TouchableOpacity
                    style={[styles.seeAllRow, { borderColor: colors.border, marginTop: space.sm }]}
                    onPress={() => setGroceryStoresExpanded((expanded) => !expanded)}
                    accessibilityRole="button"
                    accessibilityState={{ expanded: groceryStoresExpanded }}
                    accessibilityLabel={groceryStoresExpanded
                      ? t('home.showFewerGroceryStores')
                      : t('home.showAllGroceryStores').replace('{count}', String(groceryStores.length))}
                    testID="home-grocery-stores-expand"
                  >
                    <Text style={[type.label, { color: colors.accent }]}>
                      {groceryStoresExpanded
                        ? t('home.showFewerGroceryStores')
                        : t('home.showAllGroceryStores').replace('{count}', String(groceryStores.length))}
                    </Text>
                  </TouchableOpacity>
                ) : null}
              </>
            ) : null}

            {/* Promotions sit after shoppable content, not over it. */}
            {hero}
          </>
        )}

        {/* Full restaurant directory last: discovery rails above, exhaustive list below. */}
        {!notServiceable && serviceMode === 'food' && foodStores.length > 0 ? (
          <>
            <SectionHeader
              title={serviceableStoreIds === null ? t('home.restaurantsOnFaltu') : t('home.restaurantsDelivering')}
              subtitle={
                visibleFoodStores.length === foodStores.length
                  ? serviceableStoreIds === null
                    ? t('home.listed').replace('{count}', String(foodStores.length))
                    : t('home.availableHere').replace('{count}', String(foodStores.length))
                  : t('home.matchFilters').replace('{visible}', String(visibleFoodStores.length)).replace('{total}', String(foodStores.length))
              }
              actionLabel={t('home.sortBy').replace('{sort}', t(foodFilters.sort === 'rating' ? 'home.sortRating' : foodFilters.sort === 'eta' ? 'home.sortFastest' : 'filters.relevance'))}
              onAction={() => {
                const order: FoodSortKey[] = ['relevance', 'rating', 'eta'];
                const next = order[(order.indexOf(foodFilters.sort) + 1) % order.length];
                setFoodFilters((f) => ({ ...f, sort: next }));
                logEvent('home.food_sorted', { sort: next, mode: serviceMode });
              }}
            />
            <View style={[styles.chipRow, { gap: space.xs, marginBottom: space.sm }]}>
              {(
                [
                  ['rating4', t('home.rating4Plus'), 'minRating4'],
                  ['fast', t('home.fastDelivery'), 'fastDelivery'],
                  ['free', t('home.freeDelivery'), 'freeDelivery'],
                ] as const
              ).map(([key, label, field]) => (
                <TouchableOpacity
                  key={key}
                  testID={`home-filter-${key}`}
                  style={[
                    styles.chip,
                    {
                      backgroundColor: foodFilters[field] ? colors.accent : colors.surface,
                      borderColor: foodFilters[field] ? colors.accent : colors.border,
                    },
                  ]}
                  activeOpacity={0.7}
                  onPress={() => {
                    setFoodFilters((f) => ({ ...f, [field]: !f[field] }));
                    logEvent('home.food_filtered', { filter: field, on: !foodFilters[field], mode: serviceMode });
                  }}
                  accessibilityRole="button"
                  accessibilityState={{ selected: foodFilters[field] }}
                  accessibilityLabel={label}
                >
                  <Text style={[type.caption, { color: foodFilters[field] ? colors.textOnAccentPrimary : colors.text }]}>{label}</Text>
                </TouchableOpacity>
              ))}
            </View>
            {visibleFoodStores.length === 0 ? (
              <View style={{ gap: space.sm, paddingVertical: space.lg }} testID="home-filter-empty">
                <Text style={[type.body, { color: colors.textMuted, textAlign: 'center' }]}>{t('home.noRestaurantsFilters')}</Text>
                <TouchableOpacity
                  testID="home-filter-reset"
                  style={[styles.seeAllRow, { borderColor: colors.border }]}
                  onPress={() => setFoodFilters(DEFAULT_FOOD_FILTERS)}
                  accessibilityRole="button"
                  accessibilityLabel={t('category.clearFilters')}
                >
                  <Text style={[type.label, { color: colors.accent }]}>{t('category.clearFilters')}</Text>
                </TouchableOpacity>
              </View>
            ) : (
              <FlatList
                data={restaurantsExpanded ? visibleFoodStores : visibleFoodStores.slice(0, 8)}
                initialNumToRender={8}
                maxToRenderPerBatch={8}
                windowSize={3}
                scrollEnabled={false}
                keyExtractor={(s: any) => String(s.id)}
                ItemSeparatorComponent={() => <View style={{ height: space.sm }} />}
                renderItem={({ item }: { item: any }) => (
                  <RestaurantCard
                    layout="row"
                    store={item}
                    imageUrl={item.imageUrl}
                    onPress={() => (navigation as any).navigate('restaurant', { storeId: String(item.id) })}
                  />
                )}
              />
            )}
            {visibleFoodStores.length > 8 ? (
              <TouchableOpacity
                style={[styles.seeAllRow, { borderColor: colors.border, marginTop: space.sm }]}
                onPress={() => setRestaurantsExpanded((expanded) => !expanded)}
                accessibilityRole="button"
                accessibilityState={{ expanded: restaurantsExpanded }}
                accessibilityLabel={restaurantsExpanded
                  ? t('home.showFewerRestaurants')
                  : t('home.showAllRestaurants').replace('{count}', String(visibleFoodStores.length))}
                testID="home-restaurants-expand"
              >
                <Text style={[type.label, { color: colors.accent }]}>
                  {restaurantsExpanded
                    ? t('home.showFewerRestaurants')
                    : t('home.showAllRestaurants').replace('{count}', String(visibleFoodStores.length))}
                </Text>
              </TouchableOpacity>
            ) : null}
          </>
        ) : null}


        {serviceMode === 'food' ? hero : null}

        {!notServiceable && serviceMode === 'food' && eligibleFeedSections.length > 0 ? (
          <View testID="home-feed">
            <SectionHeader title={t('home.forYou')} subtitle={t('home.pickedFromActivity')} />
            {eligibleFeedSections.map((section: any) => (
              <View key={section.id} style={{ marginBottom: 12 }}>
                <Text style={[type.label, { color: colors.textMuted, marginBottom: 6 }]}>{section.title}</Text>
                <FlatList
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  data={section.items}
                  keyExtractor={(item: any) => String(item.id)}
                  accessibilityRole="list"
                  accessibilityLabel={section.title}
                  contentContainerStyle={{ gap: space.sm, paddingRight: space.md }}
                  renderItem={({ item: item2 }: any) => {
                    // Feed items are stores (no pricePaisa) — a ProductTile here
                    // rendered ₹0 + ADD posting the store id as productId.
                    const feedStore = {
                      id: item2.id,
                      name: item2.name,
                      imageUrl: item2.imageUrl ?? undefined,
                      cuisine: item2.cuisine,
                      slaMinutes: item2.etaMinutes,
                      rating: item2.rating > 0 ? { average: item2.rating, count: item2.ratingCount } : null,
                    } as any;
                    return (
                      <View style={{ width: 160 }}>
                        <RestaurantCard
                          store={feedStore}
                          imageUrl={item2.imageUrl}
                          onPress={() => (navigation as any).navigate('restaurant', { storeId: String(item2.id) })}
                        />
                      </View>
                    );
                  }}
                />
              </View>
            ))}
          </View>
        ) : null}

        {showEmpty ? (
          !token ? (
            // Signed out: the search-empty copy ("Nothing matched that") was a
            // lie — nothing was searched. Send the guest to the auth screen via
            // the orders tab (AuthScreen when signed out), same as shared/auth.
            <View testID="home-signin" style={styles.signin}>
              <View style={[styles.signinHalo, { borderColor: colors.borderSubtle }]}>
                <View style={[styles.signinIcon, { backgroundColor: colors.surface, borderColor: colors.border }]}>
                  <Feather name="log-in" size={30} color={colors.accent}  importantForAccessibility="no" />
                </View>
              </View>
              <Text style={[type.section, styles.signinTitle, { color: colors.text }]}>{t('home.signInTitle')}</Text>
              <Text style={[type.body, styles.signinBody, { color: colors.textMuted }]}>
                {t('home.signInBody')}
              </Text>
              <TouchableOpacity
                style={[styles.signinCta, { backgroundColor: colors.accent, borderRadius: radius.sm, paddingHorizontal: space.lg }]}
                activeOpacity={0.7}
                onPress={() => (navigation as any).navigate('orders')}
                accessibilityRole="button"
                accessibilityLabel={t('home.signIn')}
              >
                <Text style={[type.bodyStrong, { color: colors.textOnAccentPrimary }]}>{t('home.signIn')}</Text>
              </TouchableOpacity>
            </View>
          ) : (
            // Grocery's empty shelf is not "nothing matched": nothing was
            // searched. Say what happened (this address has no stock to show)
            // and offer the one action that can change it.
            <EmptyStateView
              kind={serviceMode === 'grocery' ? 'catalog' : 'search'}
              onCTA={onRefresh}
              body={catalogEmptyBody}
            />
          )
        ) : null}
      </ScrollView>

      {compactSwitch ? (
        <View
          pointerEvents="box-none"
          testID="home-compact-switch"
          style={styles.floatSwitch}
        >
          <View style={styles.floatRow} pointerEvents="box-none">
            <ServiceSwitcher compact bare available={switcherAvailable} loading={locLoading} />
            <TouchableOpacity
              onPress={() => openSearch(undefined, 'home_compact_search')}
              testID="home-search-recover"
              accessibilityRole="button"
              accessibilityLabel={searchLabel}
              style={styles.floatSearch}
            >
              <Feather name="search" size={18} color={config.tint} accessible={false}  importantForAccessibility="no" />
            </TouchableOpacity>
          </View>
        </View>
      ) : null}
      <StickyCartBar
        cartCount={cartCount}
        subtotalPaisa={stickySubtotal}
        onPress={() => {
          logEvent('cart.opened', { source: 'home_sticky_bar', cartCount, ...(stickySubtotal != null ? { subtotalPaisa: stickySubtotal } : {}) });
          navigation.navigate('cart' as never);
        }}
      />
      {conflictDialog}
    </View>
  );
}

function makeStyles(colors: ReturnType<typeof useTheme>['colors']) {
  return StyleSheet.create({
    screen: { flex: 1 },
    root: { flex: 1, padding: 16, backgroundColor: colors.bg, maxWidth: maxContentWidth(), alignSelf: 'center', width: '100%' },
    status: { marginTop: 8, marginBottom: 4 },
    eta: { marginTop: 0, marginBottom: 2 },
    headerRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
    headerLoc: { flex: 1 },
    inboxBtn: {
      width: MIN_TAP_TARGET,
      height: MIN_TAP_TARGET,
      alignItems: 'center',
      justifyContent: 'center',
    },
    inboxDot: {
      position: 'absolute',
      top: 10,
      right: 10,
      width: 8,
      height: 8,
      borderRadius: 4,
    },
    // guest sign-in prompt — mirrors EmptyStateView's shape (not owned there)
    signin: { alignItems: 'center', justifyContent: 'center', paddingVertical: 40, paddingHorizontal: 24, gap: 8 },
    signinHalo: { width: 96, height: 96, borderRadius: 48, borderWidth: 1, alignItems: 'center', justifyContent: 'center', marginBottom: 12 },
    signinIcon: { width: 68, height: 68, borderRadius: 34, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
    signinTitle: { textAlign: 'center' },
    signinBody: { textAlign: 'center' },
    signinCta: { marginTop: 8, minHeight: MIN_TAP_TARGET, alignItems: 'center', justifyContent: 'center' },
    chipRow: { flexDirection: 'row', flexWrap: 'wrap', marginTop: 8 },
    // 44dp minimum: the 36dp pill was a sub-target for touch (and for TalkBack's
    // double-tap, which lands on the nearest ~44dp box).
    chip: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, minHeight: MIN_TAP_TARGET, borderRadius: 22, borderWidth: 1 },
    cuisineAvatar: {
      width: 22,
      height: 22,
      borderRadius: 11,
      alignItems: 'center',
      justifyContent: 'center',
    },
    cuisineAvatarText: {
      fontWeight: '700',
    },
    liveOrder: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      marginTop: 10,
      minHeight: MIN_TAP_TARGET,
      paddingHorizontal: 12,
      borderRadius: 12,
      borderWidth: StyleSheet.hairlineWidth,
    },
    searchRow: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingHorizontal: 16,
      minHeight: 60,
      backgroundColor: colors.surface,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
      borderRadius: 16,
      marginTop: 12,
      shadowColor: colors.shadow,
      shadowOpacity: 0.06,
      shadowRadius: 8,
      shadowOffset: { width: 0, height: 2 },
      elevation: 2,
    },
    searchRowMain: { flex: 1, flexDirection: 'row', alignItems: 'center', alignSelf: 'stretch' },
    // 44dp mic target inside the row (hitSlop alone would be 36dp).
    rowVoiceBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', minHeight: MIN_TAP_TARGET, minWidth: MIN_TAP_TARGET, marginLeft: 4 },
    searchPlaceholder: { flex: 1 },
    // Floating compact header: ONE content-width capsule holding the bare
    // switcher and the search button. A full-bleed bar covered every section
    // it floated over; hugging content keeps the rail underneath readable.
    floatSwitch: {
      position: 'absolute',
      left: 0,
      right: 0,
      top: 8,
      alignItems: 'center',
      zIndex: 20,
    },
    floatRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 2,
      paddingVertical: 4,
      paddingHorizontal: 4,
      backgroundColor: colors.surface,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
      borderRadius: 999,
      shadowColor: colors.shadow,
      shadowOpacity: 0.1,
      shadowRadius: 10,
      shadowOffset: { width: 0, height: 3 },
      elevation: 3,
    },
    floatSearch: {
      width: MIN_TAP_TARGET,
      height: MIN_TAP_TARGET,
      borderRadius: 22,
      alignItems: 'center',
      justifyContent: 'center',
    },
    seeAllRow: { marginTop: 12, minHeight: MIN_TAP_TARGET, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderRadius: 12 },
    foodReorderCard: {
      width: 252,
      minHeight: 142,
      padding: 12,
      borderRadius: 16,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
      backgroundColor: colors.surface,
      justifyContent: 'space-between',
      gap: 10,
    },
    foodReorderCopy: { gap: 5 },
    foodReorderAction: {
      minHeight: MIN_TAP_TARGET,
      paddingHorizontal: 12,
      borderRadius: 12,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
      alignSelf: 'flex-start',
    },
    reorderBtn: { minHeight: MIN_TAP_TARGET, paddingHorizontal: 14, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  });
}
