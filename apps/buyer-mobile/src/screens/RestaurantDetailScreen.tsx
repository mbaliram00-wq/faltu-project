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
import { useNavigation, useRoute } from '@react-navigation/native';
import { useBuyerApi } from '../hooks/useBuyerApi';
import { useCart } from '../state/CartProvider';
import { useCartConflict } from '../hooks/useCartConflict';
import { ProductCard } from '../components/ProductCard';
import { EmptyStateView } from '../components/EmptyStateView';
import { SkeletonView } from '../components/SkeletonView';
import type { SkeletonBlock } from '../components/SkeletonView';
import { formatPaisa } from '../components/PriceText';
import { StickyCartBar } from '../components/StickyCartBar';
import { toast } from '../components/ToastContainer';
import { useBottomChrome } from '../hooks/useBottomChrome';
import { apiBaseUrl } from '../config/apiBaseUrl';
import type { Store, StoreProduct } from '@faltu/api-client';

const STORE_SKELETON: SkeletonBlock[] = [
  { kind: 'image', widthRatio: 1, heightPx: 160 },
  { kind: 'heading', widthRatio: 0.6, heightPx: 24 },
  { kind: 'text', widthRatio: 0.4, heightPx: 14 },
  { kind: 'divider', widthRatio: 1, heightPx: 1 },
];

const MENU_ITEM_HEIGHT = 88;

export function RestaurantDetailScreen() {
  const { colors } = useTheme();
  const navigation = useNavigation();
  const route = useRoute<any>();
  const storeId: string = route.params?.storeId ?? '';
  const api = useBuyerApi();
  const { cart, setQty } = useCart();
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
  const [error, setError] = useState('');

  const loadStore = useCallback(async () => {
    if (!storeId) return;
    try {
      const s = await api.getStore(storeId);
      setStore(s);
    } catch { /* ignore */ }
  }, [api, storeId]);

  const loadMenu = useCallback(async (cat?: string) => {
    if (!storeId) return;
    try {
      const r = await api.searchCatalog(storeId, { q: query || undefined, category: cat || activeCategory || undefined });
      setProducts(r.products ?? []);
      setCategories(r.categories ?? []);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load menu');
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
        <EmptyStateView kind="search" />
        <TouchableOpacity style={[styles.retryBtn, { backgroundColor: colors.accent }]} onPress={() => void load()}>
          <Text style={styles.retryText}>Retry</Text>
        </TouchableOpacity>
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
        {store?.imageUrl ? (
          <View style={[styles.hero, { backgroundColor: colors.skeletonBase }]}>
            <Image source={{ uri: apiBaseUrl() + store.imageUrl }} style={styles.heroImage} contentFit="cover" />
            <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backBtn} accessibilityRole="button" accessibilityLabel="Go back">
              <Feather name="arrow-left" size={20} color={colors.text} />
            </TouchableOpacity>
          </View>
        ) : (
          <View style={[styles.hero, styles.heroPlaceholder, { backgroundColor: colors.skeletonBase }]}>
            <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backBtn} accessibilityRole="button" accessibilityLabel="Go back">
              <Feather name="arrow-left" size={20} color={colors.text} />
            </TouchableOpacity>
            <Feather name="map-pin" size={40} color={colors.textMuted} />
          </View>
        )}

        <View style={styles.headerInfo}>
          <Text style={styles.storeName}>{store?.name ?? 'Restaurant'}</Text>
          {store?.cuisine ? <Text style={styles.cuisine}>{store.cuisine}</Text> : null}
          <View style={styles.metaRow}>
            {store?.rating?.average != null ? (
              <View style={styles.rating}>
                <Feather name="star" size={14} color={colors.rating} />
                <Text style={styles.ratingText}>{store.rating.average.toFixed(1)}</Text>
                {store.rating?.count != null ? <Text style={styles.ratingCount}>({store.rating.count})</Text> : null}
              </View>
            ) : null}
            {store?.slaMinutes ? <Text style={styles.meta}>· {store.slaMinutes} min</Text> : null}
            {store?.deliveryFeePaisa != null ? <Text style={styles.meta}>· {formatPaisa(store.deliveryFeePaisa)} delivery</Text> : null}
          </View>
        </View>

        {/* Search */}
        <View style={styles.searchRow}>
          <Feather name="search" size={16} color={colors.textMuted} />
          <TextInput
            style={styles.searchInput}
            value={query}
            onChangeText={setQuery}
            placeholder="Search menu…"
            placeholderTextColor={colors.textMuted}
            onSubmitEditing={() => void loadMenu()}
            returnKeyType="search"
            accessibilityRole="search"
          />
        </View>

        {/* Category tabs */}
        {categories.length > 0 ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.catScroll} contentContainerStyle={styles.catContent}>
            <TouchableOpacity
              style={[styles.catTab, !activeCategory && { backgroundColor: colors.accent }]}
              onPress={() => { setActiveCategory(''); void loadMenu(''); }}
              accessibilityRole="tab"
              accessibilityState={{ selected: !activeCategory }}
            >
              <Text style={[styles.catText, !activeCategory && { color: colors.textOnAccent }]}>All</Text>
            </TouchableOpacity>
            {categories.map((c) => (
              <TouchableOpacity
                key={c.value}
                style={[styles.catTab, activeCategory === c.value && { backgroundColor: colors.accent }]}
                onPress={() => { setActiveCategory(c.value); void loadMenu(c.value); }}
                accessibilityRole="tab"
                accessibilityState={{ selected: activeCategory === c.value }}
              >
                <Text style={[styles.catText, activeCategory === c.value && { color: colors.textOnAccent }]}>{c.value} ({c.count})</Text>
              </TouchableOpacity>
            ))}
          </ScrollView>
        ) : null}

        {/* Menu items */}
        {loading && products.length === 0 ? (
          <SkeletonView blocks={[{ kind: 'text', widthRatio: 0.9, heightPx: 16 }, { kind: 'text', widthRatio: 0.6, heightPx: 16 }]} count={4} />
        ) : products.length === 0 ? (
          <EmptyStateView kind="search" />
        ) : (
          <FlatList
            data={products}
            scrollEnabled={false}
            keyExtractor={(p: StoreProduct) => String(p.id)}
            getItemLayout={(_: any, index: number) => ({ length: MENU_ITEM_HEIGHT, offset: MENU_ITEM_HEIGHT * index, index })}
            renderItem={({ item }: { item: StoreProduct }) => (
              <ProductCard
                product={item}
                cartQty={cartItems[String(item.id)] ?? 0}
                isFavorite={false}
                onAdd={() => void handleAddToCart(String(item.id))}
                onDec={() => void handleSetQty(String(item.id), (cartItems[String(item.id)] ?? 0) - 1)}
                onInc={() => void handleSetQty(String(item.id), (cartItems[String(item.id)] ?? 0) + 1)}
                onToggleFavorite={() => {}}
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
    root: { flex: 1, backgroundColor: colors.bgRaised, padding: 16 },
    hero: { height: 160, borderRadius: 12, marginBottom: 12, overflow: 'hidden' },
    heroImage: { width: '100%', height: '100%' },
    backBtn: { position: 'absolute', top: 12, left: 12, zIndex: 1 },
    headerInfo: { marginBottom: 12 },
    storeName: { fontSize: 20, fontWeight: '700', color: colors.text },
    cuisine: { fontSize: 13, color: colors.textMuted, marginTop: 2 },
    metaRow: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 4 },
    rating: { flexDirection: 'row', alignItems: 'center', gap: 3 },
    ratingText: { fontWeight: '600', fontSize: 13, color: colors.text },
    ratingCount: { fontSize: 12, color: colors.textMuted },
    meta: { fontSize: 13, color: colors.textMuted },
    searchRow: { flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1, borderColor: colors.borderStrong, borderRadius: 8, padding: 8, marginBottom: 8, backgroundColor: colors.surface },
    searchInput: { flex: 1, fontSize: 14, color: colors.text },
    catScroll: { marginBottom: 8 },
    catContent: { gap: 6 },
    catTab: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 16, backgroundColor: colors.bgRaised },
    catText: { fontSize: 13, fontWeight: '600', color: colors.textMuted },
    retryBtn: { marginTop: 12, alignSelf: 'center', paddingHorizontal: 20, paddingVertical: 10, borderRadius: 8 },
    retryText: { color: colors.textOnAccent, fontWeight: '600' },
    scrollContent: { paddingBottom: 140 },
    heroPlaceholder: { alignItems: 'center', justifyContent: 'center' },
  });
}
