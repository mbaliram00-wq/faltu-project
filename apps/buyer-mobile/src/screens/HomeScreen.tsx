/**
 * HomeScreen — thin render layer consuming HomeContext (P2-01).
 * Grocery: location → service switch → search → categories → hero →
 * buy-again → value shelf → products → sticky cart bar.
 * Food: same chrome with store shelves instead.
 */
import React, { useMemo, useState, useEffect } from 'react';
import {
  FlatList,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import { useTheme } from '../theme/ThemeProvider';
import { type, MIN_TAP_TARGET } from '../theme/type';
import { useHome } from '../state/HomeContext';
import { useSecureAuth } from '../state/SecureAuthProvider';
import { useService } from '../state/ServiceContext';
import { useLocation } from '../state/LocationContext';
import { useCatalog } from '../state/CatalogContext';
import { loadRecentSearches } from '../state/recentSearches';
import { ServiceSwitcher } from '../components/ServiceSwitcher';
import { LocationBar } from '../components/LocationBar';
import { HeroBanner, type HeroSlide } from '../components/HeroBanner';
import { CategoryRail } from '../components/CategoryRail';
import { SectionHeader } from '../components/SectionHeader';
import { maxContentWidth } from '../theme/adaptive';
import { ProductCard } from '../components/ProductCard';
import { ProductTile } from '../components/ProductTile';
import { RestaurantCard } from '../components/RestaurantCard';
import { StickyCartBar } from '../components/StickyCartBar';
import { SkeletonView } from '../components/SkeletonView';
import type { SkeletonBlock } from '../components/SkeletonView';
import { EmptyStateView } from '../components/EmptyStateView';
import { useCartConflict } from '../hooks/useCartConflict';
import { useBottomChrome } from '../hooks/useBottomChrome';
import { buyAgainProducts, valueShelf } from '../utils/groceryHome';
import { logEvent } from '../observability/logger';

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
 * Scroll offset (dp) past which the inline Food/Grocery switcher has fully
 * left the viewport and the floating compact twin may take over. The old 28dp
 * threshold armed the overlay while the inline switcher was still on screen,
 * so the two rendered on top of each other.
 */
const COMPACT_SWITCH_OFFSET = 120;

export function HomeScreen() {
  const navigation = useNavigation();
  const {
    serviceMode, setServiceMode, loading, refreshing,
    category, setCategory, storeId, favorites, feed, recentOrders,
    cart, cartCount, cartItems, colors, setLoading, setStatus, status,
    onRefresh, handleSetQty, toggleFavorite, loadFailed,
  } = useHome();
  const { products, categories, stores, loadProducts } = useCatalog();
  const { handleAddToCart: addWithConflict, dialog: conflictDialog } = useCartConflict(storeId);

  // Status is a transient action report ("Category Dairy"); leaving it across a
  // Food/Grocery switch shows a message about a shelf the new mode doesn't render.
  useEffect(() => {
    setStatus('');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [serviceMode]);

  const { space, radius } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const bottomPad = useBottomChrome(cartCount > 0);
  const [recentSearches, setRecentSearches] = useState<string[]>([]);
  const [compactSwitch, setCompactSwitch] = useState(false);
  const { config } = useService();
  const { token, loading: authLoading } = useSecureAuth();
  const { serviceable, serviceModes, loading: locLoading, delivery } = useLocation();
  const switcherAvailable = serviceable === false ? [] : (serviceModes.length ? [...serviceModes] : undefined);
  // Value shelf only when it narrows the catalog (see utils/groceryHome).
  const under300 = serviceMode === 'grocery' ? valueShelf(products) : [];
  // Repeat-buy rail: prior orders whose lines still exist in the live catalog.
  const buyAgain = serviceMode === 'grocery' ? buyAgainProducts(products, recentOrders) : [];
  // Food discovery = real restaurants (cuisine set); grocery dark stores are
  // not food content. ponytail: ETA/openNow are city-level, no per-store fee.
  const foodStores = useMemo(
    () => (serviceMode === 'food' ? stores.filter((s: any) => s.cuisine) : stores),
    [stores, serviceMode],
  );
  const cuisines = useMemo(
    () => [...new Set(foodStores.map((s: any) => s.cuisine).filter(Boolean))] as string[],
    [foodStores],
  );

  useEffect(() => {
    loadRecentSearches().then(setRecentSearches);
  }, []);

  const openSearch = (q?: string) => {
    // q is handed to the Search screen as a route param only — Home's catalog
    // shelf must never inherit it (it used to, with no visible way back).
    (navigation as any).navigate('search', { screen: 'searchMain', params: { focus: true, ...(q ? { q } : {}) } });
  };

  const heroSlides: HeroSlide[] = useMemo(() => {
    const slides: HeroSlide[] = [];
    const topStore = foodStores.find((s: any) => s.rating?.average) ?? foodStores[0];
    // Store slide is a restaurant surface (tap → restaurant menu); keep it food-only
    // like the Nearby shelf, otherwise grocery mode offers a dead-end navigation.
    if (topStore && serviceMode === 'food') {
      const eta = delivery?.etaMinutes ?? topStore.slaMinutes;
      slides.push({
        id: `store-${topStore.id}`,
        eyebrow: 'Delivering now',
        title: String(topStore.name),
        subtitle: [topStore.cuisine, eta ? `${eta} min` : null]
          .filter(Boolean)
          .join(' · ') || 'Fresh picks, delivered fast',
        cta: 'Order now',
        icon: 'shopping-bag',
      });
    }
    slides.push({
      id: 'promo-grocery',
      eyebrow: serviceMode === 'grocery' ? 'Grocery' : 'Food',
      title: serviceMode === 'grocery' ? 'Daily essentials' : 'Hot meals, delivered fast',
      subtitle: serviceMode === 'grocery' ? 'Fresh stock from stores near you.' : 'Fresh stock, honest prices, no hidden fees.',
      cta: 'Browse now',
      icon: serviceMode === 'grocery' ? 'shopping-cart' : 'coffee',
    });
    slides.push({
      id: 'promo-savings',
      eyebrow: 'Offers',
      // Codes exist (Offers screen lists them) but apply at checkout — never
      // a blanket "% off every order" the catalog can't honour.
      title: 'Offers & promo codes',
      subtitle: 'Apply a code at checkout.',
      cta: 'See offers',
      icon: 'tag',
    });
    return slides.slice(0, 3);
  }, [foodStores, serviceMode, delivery]);

  // Address sits outside every delivery zone (or it's past closing) → the shelf
  // behind this message could not be ordered anyway. Applies to both modes.
  // serviceable === null means "not checked yet" (E2E / cold start) — keep the
  // normal shelf so an unknown answer never blanks the screen.
  const notServiceable = serviceable === false;

  // authLoading: SecureStore hydration hasn't finished — signed-in users would
  // otherwise flash the empty/sign-in state for a beat on cold start.
  const showEmpty =
    !loading && !refreshing && !authLoading && status === '' && !notServiceable &&
    (serviceMode === 'food' ? foodStores.length === 0 : products.length === 0);

  // Cart lines are thin (id + qty); price them from the catalog so the sticky
  // bar never shows "3 items ₹0".
  const stickySubtotal = (cart?.items ?? []).reduce((sum: number, line: any) => {
    const p = products.find((x: any) => String(x.id) === String(line.productId));
    const unit = line.unitPricePaisa || line.pricePaisa || p?.pricePaisa || 0;
    return sum + unit * (line.quantity ?? 0);
  }, 0);

  const addProps = (item: any) => ({
    product: item,
    cartQty: cartItems[String(item.id)] ?? 0,
    isFavorite: favorites.some((f: any) => f.productId === item.id),
    onAdd: () => void addWithConflict(String(item.id)),
    onDec: () => void handleSetQty(String(item.id), Math.max(0, (cartItems[String(item.id)] ?? 0) - 1)),
    onInc: () => void handleSetQty(String(item.id), (cartItems[String(item.id)] ?? 0) + 1),
    onToggleFavorite: () => void toggleFavorite(String(item.id)),
    onPress: () =>
      (navigation as any).navigate('productDetail', {
        productId: String(item.id),
        product: item,
        storeId: String(item.storeId ?? ''),
      }),
  });

  // Hero is ~470dp of marketing; over the offline/empty/guest state it pushes
  // the state CTA under the floating TabBar (occluded tap → Cart tab), so it
  // disappears when there's no shelf to sell. Grocery renders it *below* the
  // shelves it used to bury: a shopper's first screenful must answer "what can
  // I buy", not carry a banner (food keeps it above its rails, unchanged).
  const hero = showEmpty || notServiceable ? null : (
    <HeroBanner
      slides={heroSlides}
      onPress={(slide) => {
        if (slide.id === 'promo-savings') {
          (navigation as any).navigate('offers');
        } else if (slide.id.startsWith('store-')) {
          (navigation as any).navigate('restaurant', { storeId: slide.id.replace('store-', '') });
        } else if (serviceMode === 'food') {
          (navigation as any).navigate('search', { screen: 'searchMain' });
        } else {
          openSearch();
        }
      }}
    />
  );

  return (
    <View style={styles.screen}>
      <ScrollView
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
          const next = e.nativeEvent.contentOffset.y > COMPACT_SWITCH_OFFSET;
          setCompactSwitch((prev) => (prev === next ? prev : next));
        }}
      >
        <LocationBar />
        <ServiceSwitcher available={switcherAvailable} loading={locLoading} />

        <TouchableOpacity
          style={[styles.searchRow, { borderColor: config.tint }]}
          onPress={() => openSearch()}
          testID="home-search-entry"
          accessibilityLabel={config.searchPlaceholder}
          accessibilityRole="button"
        >
          <Feather name="search" size={20} color={config.tint} style={{ marginRight: 10 }} />
          <Text style={[type.body, styles.searchPlaceholder, { color: colors.textMuted }]}>{config.searchPlaceholder}</Text>
        </TouchableOpacity>

        {recentSearches.length > 0 && (
          <View style={[styles.chipRow, { gap: space.xs }]}>
            {recentSearches.slice(0, 5).map((q) => (
              <TouchableOpacity
                key={q}
                style={[styles.chip, { backgroundColor: colors.surface, borderColor: colors.border }]}
                onPress={() => openSearch(q)}
                accessibilityRole="button"
                accessibilityLabel={`Search for ${q}`}
              >
                <Feather name="clock" size={12} color={colors.textMuted} />
                <Text style={[type.caption, { color: colors.text }]}>{q}</Text>
              </TouchableOpacity>
            ))}
          </View>
        )}

        {/* City-level delivery context — honest about provenance: this is the
            address zone's ETA/openNow, not a per-store promise. Both modes get
            it: a grocery shopper answers "how fast can it arrive?" from the
            same city SLA the food shelf quotes. */}
        {delivery && !notServiceable ? (
          <Text
            testID="home-delivery-context"
            style={[type.caption, styles.status, { color: colors.textMuted }]}
            accessibilityLiveRegion="polite"
          >
            {`Delivering in ${delivery.cityName}${delivery.etaMinutes != null ? ` · ${delivery.etaMinutes} min` : ''}`}
          </Text>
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

        {serviceMode === 'grocery' ? null : hero}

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
                <SectionHeader title="Cuisines" />
                <View style={[styles.chipRow, { gap: space.xs }]}>
                  {cuisines.map((c) => (
                    <TouchableOpacity
                      key={c}
                      testID={`home-cuisine-${c.replace(/\s+/g, '-')}`}
                      style={[styles.chip, { backgroundColor: colors.surface, borderColor: colors.border }]}
                      onPress={() => openSearch(c)}
                      accessibilityRole="button"
                      accessibilityLabel={`Search ${c}`}
                    >
                      <Feather name="coffee" size={12} color={colors.textMuted} />
                      <Text style={[type.caption, { color: colors.text }]}>{c}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </View>
            ) : null}
            {recentOrders.length > 0 ? (
              <TouchableOpacity
                style={[styles.searchRow, { marginTop: space.sm }]}
                onPress={() => (navigation as any).navigate('orders')}
                accessibilityRole="button"
                accessibilityLabel="Order again"
              >
                <Feather name="rotate-cw" size={16} color={colors.accent} style={{ marginRight: 8 }} />
                <Text style={[type.body, styles.searchPlaceholder, { color: colors.text }]}>Order again from your history</Text>
                <Feather name="chevron-right" size={16} color={colors.textMuted} />
              </TouchableOpacity>
            ) : null}
          </>
        ) : (
          <>
            {categories.length > 0 ? (
              <>
                <SectionHeader
                  title="Shop by category"
                  actionLabel="See all"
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
                        .then(() => setStatus(next ? `Category ${next}` : ''))
                        .catch((e) => setStatus(String(e)))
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
                  subtitle={`${buyAgain.length} from your orders`}
                  actionLabel="Orders"
                  onAction={() => (navigation as any).navigate('orders')}
                />
                <FlatList
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  data={buyAgain}
                  keyExtractor={(item: any) => `ba-${item.id}`}
                  contentContainerStyle={{ gap: space.sm, paddingRight: space.md }}
                  renderItem={({ item }: { item: any }) => <ProductTile {...addProps(item)} />}
                />
              </>
            ) : recentOrders.length > 0 ? (
              <TouchableOpacity
                style={[styles.searchRow, { marginTop: space.sm }]}
                onPress={() => (navigation as any).navigate('orders')}
                accessibilityRole="button"
                accessibilityLabel="Buy again"
              >
                <Feather name="rotate-cw" size={16} color={colors.accent} style={{ marginRight: 8 }} />
                <Text style={[type.body, styles.searchPlaceholder, { color: colors.text }]}>Buy again from your history</Text>
                <Feather name="chevron-right" size={16} color={colors.textMuted} />
              </TouchableOpacity>
            ) : null}

            {/* Promotions sit under the shoppable shelves, not over them. */}
            {hero}

            {under300.length >= 3 ? (
              <>
                <SectionHeader
                  title="Under ₹300"
                  subtitle="Everyday value picks"
                  actionLabel="See all"
                  onAction={() => openSearch('under 300')}
                />
                <FlatList
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  data={under300.slice(0, 12)}
                  keyExtractor={(item: any) => `u300-${item.id}`}
                  contentContainerStyle={{ gap: space.sm, paddingRight: space.md }}
                  renderItem={({ item }: { item: any }) => <ProductTile {...addProps(item)} />}
                />
              </>
            ) : null}

            {products.length > 0 ? (
              <>
                <SectionHeader
                  title="Products"
                  subtitle={`${products.length} items`}
                  actionLabel="See all"
                  onAction={() => openSearch()}
                />
                <FlatList
                  data={products.slice(0, 10)}
                  scrollEnabled={false}
                  keyExtractor={(item: any) => String(item.id)}
                  renderItem={({ item }: { item: any }) => <ProductCard {...addProps(item)} />}
                />
                {products.length > 10 ? (
                  <TouchableOpacity
                    style={[styles.seeAllRow, { borderColor: colors.border }]}
                    onPress={() => openSearch()}
                    accessibilityRole="button"
                    accessibilityLabel={`See all ${products.length} products`}
                  >
                    <Text style={[type.label, { color: colors.accent }]}>See all {products.length} products</Text>
                  </TouchableOpacity>
                ) : null}
              </>
            ) : null}
          </>
        )}

        {serviceMode === 'food' && feed && feed.sections?.some((s: any) => s.items?.length) ? (
          <View testID="home-feed">
            <SectionHeader title="For you" subtitle="Picked from your activity" />
            {(() => {
              const seen = new Set<string>();
              return feed.sections
                // Only restaurant items belong on the food home (cuisine set).
                .filter((s: any) => s.items?.some((i: any) => i.cuisine))
                .filter((section: any) => {
                  const key = (section.items as { id: string }[]).map((i) => i.id).join(',');
                  if (!key || seen.has(key)) return false;
                  seen.add(key);
                  return true;
                });
            })().map((section: any) => (
              <View key={section.id} style={{ marginBottom: 12 }}>
                <Text style={[type.label, { color: colors.textMuted, marginBottom: 6 }]}>{section.title}</Text>
                <FlatList
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  data={section.items.filter((i: any) => i.cuisine)}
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

        {/* Nearby last: discovery rails above, exhaustive list below. */}
        {!notServiceable && serviceMode === 'food' && foodStores.length > 0 ? (
          <>
            <SectionHeader
              title="Nearby"
              subtitle={`${foodStores.length} ${foodStores.length === 1 ? 'store' : 'stores'} delivering`}
            />
            <FlatList
              data={foodStores}
              scrollEnabled={false}
              keyExtractor={(s: any) => String(s.id)}
              ItemSeparatorComponent={() => <View style={{ height: space.sm }} />}
              renderItem={({ item }: { item: any }) => (
                <RestaurantCard
                  store={{
                    ...item,
                    // Address-zone ETA/openNow beats a store's own stale SLA.
                    slaMinutes: delivery?.etaMinutes ?? item.slaMinutes,
                    openNow: delivery?.openNow ?? item.openNow,
                  }}
                  imageUrl={item.imageUrl}
                  onPress={() => (navigation as any).navigate('restaurant', { storeId: String(item.id) })}
                />
              )}
            />
          </>
        ) : null}

        {showEmpty ? (
          !token ? (
            // Signed out: the search-empty copy ("Nothing matched that") was a
            // lie — nothing was searched. Send the guest to the auth screen via
            // the orders tab (AuthScreen when signed out), same as shared/auth.
            <View testID="home-signin" style={styles.signin}>
              <View style={[styles.signinHalo, { borderColor: colors.borderSubtle }]}>
                <View style={[styles.signinIcon, { backgroundColor: colors.surface, borderColor: colors.border }]}>
                  <Feather name="log-in" size={30} color={colors.accent} />
                </View>
              </View>
              <Text style={[type.section, styles.signinTitle, { color: colors.text }]}>Sign in to Faltu</Text>
              <Text style={[type.body, styles.signinBody, { color: colors.textMuted }]}>
                Sign in to see your orders, saved items and offers.
              </Text>
              <TouchableOpacity
                style={[styles.signinCta, { backgroundColor: colors.accent, borderRadius: radius.sm, paddingHorizontal: space.lg }]}
                activeOpacity={0.7}
                onPress={() => (navigation as any).navigate('orders')}
                accessibilityRole="button"
                accessibilityLabel="Sign in"
              >
                <Text style={[type.bodyStrong, { color: colors.textOnAccent }]}>Sign in</Text>
              </TouchableOpacity>
            </View>
          ) : (
            // Grocery's empty shelf is not "nothing matched": nothing was
            // searched. Say what happened (this address has no stock to show)
            // and offer the one action that can change it.
            <EmptyStateView
              kind={loadFailed ? 'offline' : serviceMode === 'grocery' ? 'catalog' : 'search'}
              onCTA={onRefresh}
            />
          )
        ) : null}
      </ScrollView>

      {compactSwitch ? (
        <View
          pointerEvents="box-none"
          testID="home-compact-switch"
          style={[styles.floatSwitch, { top: 8 }]}
        >
          <ServiceSwitcher compact available={switcherAvailable} loading={locLoading} />
        </View>
      ) : null}
      <StickyCartBar
        cartCount={cartCount}
        subtotalPaisa={stickySubtotal}
        onPress={() => { navigation.navigate('cart' as never); }}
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
    // guest sign-in prompt — mirrors EmptyStateView's shape (not owned there)
    signin: { alignItems: 'center', justifyContent: 'center', paddingVertical: 40, paddingHorizontal: 24, gap: 8 },
    signinHalo: { width: 96, height: 96, borderRadius: 48, borderWidth: 1, alignItems: 'center', justifyContent: 'center', marginBottom: 12 },
    signinIcon: { width: 68, height: 68, borderRadius: 34, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
    signinTitle: { textAlign: 'center' },
    signinBody: { textAlign: 'center' },
    signinCta: { marginTop: 8, minHeight: MIN_TAP_TARGET, alignItems: 'center', justifyContent: 'center' },
    chipRow: { flexDirection: 'row', flexWrap: 'wrap', marginTop: 8 },
    chip: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, minHeight: 36, borderRadius: 18, borderWidth: 1 },
    searchRow: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingHorizontal: 14,
      minHeight: 52,
      backgroundColor: colors.surface,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
      borderRadius: 14,
      marginTop: 12,
      shadowColor: colors.shadow,
      shadowOpacity: 0.05,
      shadowRadius: 6,
      shadowOffset: { width: 0, height: 2 },
      elevation: 1,
    },
    searchPlaceholder: { flex: 1 },
    floatSwitch: { position: 'absolute', left: 16, right: 16, alignItems: 'center', zIndex: 20 },
    seeAllRow: { marginTop: 12, minHeight: 44, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderRadius: 12 },
  });
}
