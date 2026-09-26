/**
 * RestaurantDetail — full-screen restaurant/menu browser.
 * Shows store header, category tabs, menu items with add-to-cart.
 * Food flow is broken without this (HomeScreen only shows a BottomSheet preview).
 */
import React, { useState, useCallback, useEffect, useMemo } from 'react';
import {
  FlatList,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
  ActivityIndicator,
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
import { EmptyStateView } from '../components/EmptyStateView';
import { SkeletonView } from '../components/SkeletonView';
import type { SkeletonBlock } from '../components/SkeletonView';
import { formatPaisa } from '../components/PriceText';
import { StickyCartBar } from '../components/StickyCartBar';
import { toast } from '../components/ToastContainer';
import { useBottomChrome } from '../hooks/useBottomChrome';
import { maxContentWidth } from '../theme/adaptive';
import { apiBaseUrl } from '../config/apiBaseUrl';
import type { Store, StoreProduct } from '@faltu/api-client';

const STORE_SKELETON: SkeletonBlock[] = [
  { kind: 'image', widthRatio: 1, heightPx: 160 },
  { kind: 'heading', widthRatio: 0.6, heightPx: 24 },
  { kind: 'text', widthRatio: 0.4, heightPx: 14 },
  { kind: 'divider', widthRatio: 1, heightPx: 1 },
];

export function RestaurantDetailScreen() {
  const { colors, radius, space } = useTheme();
  const navigation = useNavigation();
  const route = useRoute<any>();
  const storeId: string = route.params?.storeId ?? '';
  const api = useBuyerApi();
  const { cart, setQty } = useCart();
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
  const [menuLoading, setMenuLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');

  const loadStore = useCallback(async () => {
    if (!storeId) return;
    try {
      const s = await api.getStore(storeId);
      setStore(s);
    } catch (e) {
      setError(errorMessage(e));
    }
  }, [api, storeId]);

  const loadMenu = useCallback(async (cat?: string) => {
    if (!storeId) return;
    setMenuLoading(true);
    try {
      const r = await api.searchCatalog(storeId, { q: query || undefined, category: cat || activeCategory || undefined });
      setProducts(r.products ?? []);
      setCategories(r.categories ?? []);
      setError('');
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setMenuLoading(false);
    }
  }, [api, storeId, query, activeCategory]);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    await Promise.all([loadStore(), loadMenu()]);
    setLoading(false);
  }, [loadStore, loadMenu]);

  useEffect(() => { void load(); }, [storeId]);

  const onRefresh = useCallback(() => {
    setRefreshing(true);
    void load().finally(() => setRefreshing(false));
  }, [load]);

  const handleSetQty = useCallback(async (productId: string, next: number) => {
    try {
      await setQty(productId, Math.max(0, next));
      if (next === 0) toast('info', 'Removed from cart');
    } catch {
      toast('error', 'Failed to update quantity');
    }
  }, [setQty]);

  const handleToggleFavorite = useCallback(async (productId: string) => {
    if (!storeId) return;
    await toggleFavorite(storeId, productId);
  }, [storeId, toggleFavorite]);

  const cartItems = useMemo(() => {
    const map: Record<string, number> = {};
    for (const item of cart?.items ?? []) map[item.productId] = item.quantity ?? 0;
    return map;
  }, [cart]);

  const styles = useMemo(() => makeStyles(colors), [colors]);

  if (loading && !store) {
    return (
      <View style={styles.root}>
        <SkeletonView blocks={STORE_SKELETON} />
      </View>
    );
  }

  if (error && !store) {
    return (
      <View style={styles.root}>
        <EmptyStateView kind="offline" onCTA={() => void load()} />
      </View>
    );
  }

  return (
    <View style={styles.root}>
      <ScrollView
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
        contentContainerStyle={{ paddingBottom: bottomPad }}
      >
        {/* Header */}
        <View style={[styles.hero, styles.heroPlaceholder, { backgroundColor: colors.skeletonBase, borderRadius: radius.lg }]}>
          {store?.imageUrl ? (
            <Image source={{ uri: apiBaseUrl() + store.imageUrl }} style={styles.heroImage} contentFit="cover" />
          ) : (
            <Feather name="map-pin" size={40} color={colors.textMuted} />
          )}
          <TouchableOpacity
            onPress={() => navigation.goBack()}
            style={[styles.backBtn, { backgroundColor: colors.cardOverlay }]}
            accessibilityRole="button"
            accessibilityLabel="Go back"
          >
            <Feather name="arrow-left" size={20} color={colors.textOnAccent} />
          </TouchableOpacity>
        </View>

        <View style={styles.headerInfo}>
          <Text style={[type.title, { color: colors.text }]}>{store?.name ?? 'Restaurant'}</Text>
          {store?.cuisine ? <Text style={[type.caption, { color: colors.textMuted, marginTop: 2 }]}>{store.cuisine}</Text> : null}
          <View style={styles.metaRow}>
            {store?.rating?.average != null ? (
              <View style={styles.rating}>
                <Feather name="star" size={14} color={colors.rating} />
                <Text style={[type.label, { color: colors.text }]}>{store.rating.average.toFixed(1)}</Text>
                {store.rating?.count != null ? <Text style={[type.caption, { color: colors.textMuted }]}>({store.rating.count})</Text> : null}
              </View>
            ) : null}
            {store?.slaMinutes ? <Text style={[type.caption, { color: colors.textMuted }]}>· {store.slaMinutes} min</Text> : null}
            {store?.deliveryFeePaisa != null && store.deliveryFeePaisa > 0 ? <Text style={[type.caption, { color: colors.textMuted }]}>· {formatPaisa(store.deliveryFeePaisa)} delivery</Text> : null}
          </View>
        </View>

        {/* Search */}
        <View style={[styles.searchRow, { borderColor: colors.borderStrong, backgroundColor: colors.surface, borderRadius: radius.md }]}>
          <Feather name="search" size={16} color={colors.textMuted} />
          <TextInput
            style={[styles.searchInput, { color: colors.text }]}
            value={query}
            onChangeText={setQuery}
            placeholder="Search menu…"
            placeholderTextColor={colors.textMuted}
            onSubmitEditing={() => void loadMenu()}
            returnKeyType="search"
            accessibilityRole="search"
            accessibilityLabel="Search this menu"
          />
          {query ? (
            <TouchableOpacity
              onPress={() => { setQuery(''); void loadMenu(''); }}
              accessibilityRole="button"
              accessibilityLabel="Clear menu search"
              style={styles.clearBtn}
            >
              <Feather name="x" size={18} color={colors.textMuted} />
            </TouchableOpacity>
          ) : null}
        </View>

        {/* Category tabs */}
        {categories.length > 0 ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.catScroll} contentContainerStyle={[styles.catContent, { gap: space.xs }]}>
            <TouchableOpacity
              style={[styles.catTab, { backgroundColor: !activeCategory ? colors.accent : colors.surface, borderColor: colors.border }]}
              onPress={() => { setActiveCategory(''); void loadMenu(''); }}
              accessibilityRole="tab"
              accessibilityState={{ selected: !activeCategory }}
            >
              <Text style={[type.label, { color: !activeCategory ? colors.textOnAccent : colors.text }]}>All</Text>
            </TouchableOpacity>
            {categories.map((c) => (
              <TouchableOpacity
                key={c.value}
                style={[styles.catTab, { backgroundColor: activeCategory === c.value ? colors.accent : colors.surface, borderColor: colors.border }]}
                onPress={() => { setActiveCategory(c.value); void loadMenu(c.value); }}
                accessibilityRole="tab"
                accessibilityState={{ selected: activeCategory === c.value }}
              >
                <Text style={[type.label, { color: activeCategory === c.value ? colors.textOnAccent : colors.text }]}>{c.value} ({c.count})</Text>
              </TouchableOpacity>
            ))}
          </ScrollView>
        ) : null}

        {/* Menu items */}
        {menuLoading && products.length === 0 ? (
          <SkeletonView blocks={[{ kind: 'text', widthRatio: 0.9, heightPx: 16 }, { kind: 'text', widthRatio: 0.6, heightPx: 16 }]} count={4} />
        ) : error && products.length === 0 ? (
          <EmptyStateView kind="offline" onCTA={() => void loadMenu()} />
        ) : products.length === 0 ? (
          <EmptyStateView kind="search" onCTA={() => { setQuery(''); setActiveCategory(''); void loadMenu(''); }} />
        ) : (
          <FlatList
            data={products}
            scrollEnabled={false}
            keyExtractor={(p: StoreProduct) => String(p.id)}
            renderItem={({ item }: { item: StoreProduct }) => (
              <ProductCard
                product={item}
                cartQty={cartItems[String(item.id)] ?? 0}
                isFavorite={favorites.has(String(item.id))}
                onAdd={() => void handleAddToCart(String(item.id))}
                onDec={() => void handleSetQty(String(item.id), (cartItems[String(item.id)] ?? 0) - 1)}
                onInc={() => void handleSetQty(String(item.id), (cartItems[String(item.id)] ?? 0) + 1)}
                onToggleFavorite={() => void handleToggleFavorite(String(item.id))}
                onPress={() => (navigation as any).navigate('productDetail', { productId: String(item.id) })}
              />
            )}
          />
        )}
      </ScrollView>
      <StickyCartBar
        cartCount={cart?.items?.reduce((n, i) => n + (i.quantity ?? 0), 0) ?? 0}
        subtotalPaisa={cart?.items?.reduce((s, i) => s + (i.unitPricePaisa ?? 0) * (i.quantity ?? 0), 0)}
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
    headerInfo: { marginBottom: 12 },
    metaRow: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 4 },
    rating: { flexDirection: 'row', alignItems: 'center', gap: 3 },
    searchRow: { flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1, padding: 8, marginBottom: 8, minHeight: 44 },
    searchInput: { flex: 1, fontSize: 15 },
    clearBtn: { width: MIN_TAP_TARGET, height: MIN_TAP_TARGET, alignItems: 'center', justifyContent: 'center', marginRight: -8 },
    catScroll: { marginBottom: 8 },
    catContent: { alignItems: 'center' },
    catTab: { paddingHorizontal: 12, paddingVertical: 8, minHeight: 44, justifyContent: 'center', borderRadius: 22, borderWidth: StyleSheet.hairlineWidth },
    heroPlaceholder: { alignItems: 'center', justifyContent: 'center' },
  });
}
