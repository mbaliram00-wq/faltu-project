/**
 * HomeScreen — thin render layer consuming HomeContext (P2-01).
 * Layout: location + service switch, hero carousel, category rail,
 * shelves (Nearby / Under ₹300 / Products / For you), sticky cart bar.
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
import { type } from '../theme/type';
import { useHome } from '../state/HomeContext';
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
import { useSafeAreaInsets } from 'react-native-safe-area-context';

const HOME_SKELETON_BLOCKS: SkeletonBlock[] = [
  { kind: 'heading', widthRatio: 0.5, heightPx: 28 },
  { kind: 'text', widthRatio: 0.7, heightPx: 16 },
  { kind: 'image', widthRatio: 1, heightPx: 140 },
  { kind: 'text', widthRatio: 0.9, heightPx: 16 },
  { kind: 'text', widthRatio: 0.5, heightPx: 16 },
];

export function HomeScreen() {
  const navigation = useNavigation();
  const {
    serviceMode, setServiceMode, loading, refreshing, query, setQuery,
    category, setCategory, storeId, favorites, feed, recentOrders,
    cart, cartCount, cartItems, colors, setLoading, setStatus, status,
    onRefresh, handleSetQty, toggleFavorite,
  } = useHome();
  const { products, categories, stores, loadProducts } = useCatalog();
  const { handleAddToCart: addWithConflict, dialog: conflictDialog } = useCartConflict(storeId);

  const { space } = useTheme();
  const insets = useSafeAreaInsets();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const bottomPad = useBottomChrome(cartCount > 0);
  const [recentSearches, setRecentSearches] = useState<string[]>([]);
  const [compactSwitch, setCompactSwitch] = useState(false);
  const { config } = useService();
  const { serviceable, serviceModes, loading: locLoading } = useLocation();
  const switcherAvailable = serviceable === false ? [] : (serviceModes.length ? [...serviceModes] : undefined);
  const under300 = products.filter((p: { pricePaisa?: number }) => (p.pricePaisa ?? 0) <= 30000);

  useEffect(() => {
    loadRecentSearches().then(setRecentSearches);
  }, []);

  const openSearch = (q?: string) => {
    if (q) setQuery(q);
    (navigation as any).navigate('search', { screen: 'searchMain', params: q ? { q } : undefined });
  };

  const heroSlides: HeroSlide[] = useMemo(() => {
    const slides: HeroSlide[] = [];
    const topStore = stores.find((s: any) => s.rating?.average) ?? stores[0];
    if (topStore) {
      slides.push({
        id: `store-${topStore.id}`,
        eyebrow: 'Delivering now',
        title: String(topStore.name),
        subtitle: [topStore.cuisine, topStore.slaMinutes ? `${topStore.slaMinutes} min` : null]
          .filter(Boolean)
          .join(' · ') || 'Fresh picks, delivered fast',
        cta: 'Order now',
        icon: 'shopping-bag',
      });
    }
    slides.push({
      id: 'promo-grocery',
      eyebrow: serviceMode === 'grocery' ? 'Grocery' : 'Food',
      title: serviceMode === 'grocery' ? 'Daily essentials in 10 minutes' : 'Hot meals, delivered fast',
      subtitle: 'Fresh stock, honest prices, no hidden fees.',
      cta: 'Browse now',
      icon: serviceMode === 'grocery' ? 'shopping-cart' : 'coffee',
    });
    slides.push({
      id: 'promo-savings',
      eyebrow: 'Offers',
      title: 'Up to 30% off on every order',
      subtitle: 'Savings applied automatically at checkout.',
      cta: 'See offers',
      icon: 'tag',
    });
    return slides.slice(0, 3);
  }, [stores, serviceMode]);

  const showEmpty =
    !loading && !refreshing && status === '' &&
    (serviceMode === 'food' ? stores.length === 0 : products.length === 0);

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
    onPress: () => (navigation as any).navigate('productDetail', { productId: String(item.id) }),
  });

  return (
    <View style={styles.screen}>
      <ScrollView
        style={styles.root}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
        contentContainerStyle={{ paddingBottom: bottomPad }}
        scrollEventThrottle={16}
        onScroll={(e: { nativeEvent: { contentOffset: { y: number } } }) => {
          const next = e.nativeEvent.contentOffset.y > 28;
          setCompactSwitch((prev) => (prev === next ? prev : next));
        }}
      >
        <LocationBar />
        <ServiceSwitcher available={switcherAvailable} loading={locLoading} />

        <TouchableOpacity
          style={[styles.searchRow, { borderColor: config.tint }]}
          onPress={() => openSearch()}
          accessibilityLabel={config.searchPlaceholder}
          accessibilityRole="button"
        >
          <Feather name="search" size={20} color={config.tint} style={{ marginRight: 10 }} />
          <Text style={[type.body, styles.searchPlaceholder, { color: colors.textMuted }]}>{config.searchPlaceholder}</Text>
          <View
            style={[styles.searchMic, { backgroundColor: config.tintSoft }]}
            importantForAccessibility="no-hide-descendants"
            accessibilityElementsHidden
          >
            <Feather name="mic" size={14} color={config.tint} />
          </View>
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

        {loading && products.length === 0 && stores.length === 0 ? <SkeletonView blocks={HOME_SKELETON_BLOCKS} count={3} /> : null}

        {status ? (
          <Text style={[type.caption, styles.status, { color: colors.textMuted }]} accessibilityLiveRegion="polite">
            {status}
          </Text>
        ) : null}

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

        {serviceMode === 'food' ? (
          <>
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
            {stores.length > 0 ? (
              <>
                <SectionHeader title="Nearby" subtitle={`${stores.length} ${stores.length === 1 ? 'store' : 'stores'} delivering`} />
                <FlatList
                  data={stores}
                  scrollEnabled={false}
                  keyExtractor={(s: any) => String(s.id)}
                  ItemSeparatorComponent={() => <View style={{ height: space.sm }} />}
                  renderItem={({ item }: { item: any }) => (
                    <RestaurantCard
                      store={item}
                      imageUrl={item.imageUrl}
                      onPress={() => (navigation as any).navigate('restaurant', { storeId: String(item.id) })}
                    />
                  )}
                />
              </>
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
                    setCategory(value);
                    if (storeId) {
                      setLoading(true);
                      void loadProducts(storeId, query, value)
                        .then(() => setStatus(`Category ${value}`))
                        .catch((e) => setStatus(String(e)))
                        .finally(() => setLoading(false));
                    }
                  }}
                />
              </>
            ) : null}

            {recentOrders.length > 0 ? (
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

        {feed && feed.sections?.some((s: any) => s.items?.length) ? (
          <>
            <SectionHeader title="For you" subtitle="Picked from your activity" />
            {(() => {
              const seen = new Set<string>();
              return feed.sections.filter((s: any) => s.items?.length).filter((section: any) => {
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
                  data={section.items}
                  keyExtractor={(item: any) => String(item.id)}
                  accessibilityRole="list"
                  accessibilityLabel={section.title}
                  contentContainerStyle={{ gap: space.sm, paddingRight: space.md }}
                  renderItem={({ item: item2 }: any) => (
                    <ProductTile
                      {...addProps(item2)}
                      product={{ ...item2, pricePaisa: item2.pricePaisa ?? 0 }}
                      width={140}
                    />
                  )}
                />
              </View>
            ))}
          </>
        ) : null}

        {showEmpty ? (
          <EmptyStateView kind="search" onCTA={onRefresh} />
        ) : null}
      </ScrollView>

      {compactSwitch ? (
        <View
          pointerEvents="box-none"
          style={[styles.floatSwitch, { top: Math.max(insets.top, 8) + 6 }]}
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
    searchMic: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
    floatSwitch: { position: 'absolute', left: 16, right: 16, alignItems: 'center', zIndex: 20 },
    seeAllRow: { marginTop: 12, minHeight: 44, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderRadius: 12 },
  });
}
