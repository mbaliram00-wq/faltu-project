/**
 * CategoryGrid — 2-column category browser for grocery mode.
 * Shows category grid → tap to see products in that category.
 */
import React, { useState, useCallback, useEffect, useMemo } from 'react';
import {
  FlatList,
  RefreshControl,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { categoryIcon } from '../utils/categoryIcon';
import { useTheme } from '../theme/ThemeProvider';
import { type, MIN_TAP_TARGET } from '../theme/type';
import { useNavigation, useRoute } from '@react-navigation/native';
import { useBuyerApi, errorMessage } from '../hooks/useBuyerApi';
import { useCart } from '../state/CartProvider';
import { useFavorites } from '../state/FavoritesContext';
import { useCartConflict } from '../hooks/useCartConflict';
import { ProductTile } from '../components/ProductTile';
import { FiltersSheet, DEFAULT_FILTERS, applyFilters, type Filters } from '../components/FiltersSheet';
import { EmptyStateView } from '../components/EmptyStateView';
import { SkeletonView } from '../components/SkeletonView';
import type { SkeletonBlock } from '../components/SkeletonView';
import { toast } from '../components/ToastContainer';
import { logEvent } from '../observability/logger';
import { maxContentWidth, productGridColumns, productTileWidth } from '../theme/adaptive';
import type { StoreProduct } from '@faltu/api-client';

const GRID_SKELETON: SkeletonBlock[] = [
  { kind: 'image', widthRatio: 0.5, heightPx: 80 },
  { kind: 'text', widthRatio: 0.4, heightPx: 14 },
  { kind: 'image', widthRatio: 0.5, heightPx: 80 },
  { kind: 'text', widthRatio: 0.4, heightPx: 14 },
];

interface CategoryItem {
  value: string;
  count: number;
}

export function CategoryGridScreen() {
  const { colors, space } = useTheme();
  const navigation = useNavigation();
  const route = useRoute<any>();
  const storeId: string = route.params?.storeId ?? '';
  const api = useBuyerApi();
  const { cart, setQty, adjustQty } = useCart();
  const { favorites, toggleFavorite } = useFavorites();
  const { handleAddToCart, dialog } = useCartConflict(storeId);
  const tileW = productTileWidth();
  const cols = productGridColumns();

  const [categories, setCategories] = useState<CategoryItem[]>([]);
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);
  const [products, setProducts] = useState<StoreProduct[]>([]);
  const [loading, setLoading] = useState(true);
  const [menuLoading, setMenuLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [filters, setFilters] = useState<Filters>(DEFAULT_FILTERS);
  const [filtersOpen, setFiltersOpen] = useState(false);

  const loadCategories = useCallback(async () => {
    if (!storeId) return;
    try {
      const r = await api.searchCatalog(storeId, {});
      setCategories(r.categories ?? []);
      setError('');
    } catch (e) {
      setError(errorMessage(e));
    }
  }, [api, storeId]);

  const loadProducts = useCallback(async (cat: string) => {
    if (!storeId) return;
    setMenuLoading(true);
    setProducts([]);
    try {
      const r = await api.searchCatalog(storeId, { category: cat });
      setProducts(r.products ?? []);
      setError('');
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setMenuLoading(false);
    }
  }, [api, storeId]);

  useEffect(() => {
    setLoading(true);
    void loadCategories().finally(() => setLoading(false));
  }, [storeId, loadCategories]);

  const onRefresh = useCallback(() => {
    setRefreshing(true);
    const task = selectedCategory ? loadProducts(selectedCategory) : loadCategories();
    void task.finally(() => setRefreshing(false));
  }, [selectedCategory, loadCategories, loadProducts]);

  const handleCategoryPress = useCallback(async (cat: string) => {
    setSelectedCategory(cat);
    await loadProducts(cat);
  }, [loadProducts]);

  const handleSetQty = useCallback(async (productId: string, next: number) => {
    try {
      await setQty(productId, Math.max(0, next));
    } catch {
      toast('error', 'Failed to update');
    }
  }, [setQty]);
  const handleAdjustQty = useCallback(async (productId: string, delta: number) => {
    try {
      await adjustQty(productId, delta);
    } catch {
      toast('error', 'Failed to update');
    }
  }, [adjustQty]);

  const handleToggleFavorite = useCallback(async (productId: string) => {
    if (!storeId) return;
    await toggleFavorite(storeId, productId);
  }, [storeId, toggleFavorite]);

  const cartItems = useMemo(() => {
    const map: Record<string, number> = {};
    for (const item of cart?.items ?? []) map[item.productId] = item.quantity ?? 0;
    return map;
  }, [cart]);

  const shownProducts = useMemo(() => applyFilters(products as any[], filters) as StoreProduct[], [products, filters]);
  const brands = useMemo(
    () => Array.from(new Set(products.map((p) => (p as any).brand).filter(Boolean))).slice(0, 20) as string[],
    [products],
  );
  const activeFilterCount =
    (filters.inStockOnly ? 1 : 0) +
    (filters.maxPricePaisa != null ? 1 : 0) + filters.brands.length;

  const styles = useMemo(() => makeStyles(colors), [colors]);

  const backBtn = (onPress: () => void, label: string, testID?: string) => (
    <TouchableOpacity
      onPress={onPress}
      style={styles.backBtn}
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
    >
      <Feather name="arrow-left" size={20} color={colors.text} />
    </TouchableOpacity>
  );

  // Category grid view
  if (!selectedCategory) {
    return (
      <View style={styles.root}>
        <View style={styles.header}>
          {backBtn(() => navigation.goBack(), 'Go back', 'category-back')}
          <Text style={styles.title} accessibilityRole="header">Categories</Text>
        </View>
        {loading ? (
          <SkeletonView blocks={GRID_SKELETON} count={2} />
        ) : error ? (
          <EmptyStateView kind="offline" onCTA={() => { void onRefresh(); }} />
        ) : categories.length === 0 ? (
          <EmptyStateView kind="browse" onCTA={() => { void onRefresh(); }} />
        ) : (
          <FlatList
            data={categories}
            numColumns={2}
            key="category-grid"
            keyExtractor={(c: CategoryItem) => c.value}
            contentContainerStyle={{ gap: space.xs + 2 }}
            columnWrapperStyle={{ gap: space.xs + 2 }}
            refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
            accessibilityRole="grid"
            renderItem={({ item }: { item: CategoryItem }) => (
              <TouchableOpacity
                style={[styles.gridItem, { backgroundColor: colors.surface, borderColor: colors.border, borderRadius: 12 }]}
                activeOpacity={0.7}
                onPress={() => void handleCategoryPress(item.value)}
                accessibilityRole="button"
                accessibilityLabel={`${item.value}, ${item.count} items`}
              >
                <Feather name={categoryIcon(item.value)} size={28} color={colors.textSecondary} />
                <Text style={[type.bodyStrong, styles.gridLabel, { color: colors.text }]} numberOfLines={2}>{item.value}</Text>
                <Text style={[type.caption, { color: colors.textMuted }]}>{item.count} items</Text>
              </TouchableOpacity>
            )}
          />
        )}
      </View>
    );
  }

  // Product list view
  return (
    <View style={styles.root}>
      <View style={styles.header}>
        {backBtn(() => setSelectedCategory(null), 'Back to categories', 'category-list-back')}
        <Text style={styles.title} accessibilityRole="header">{selectedCategory}</Text>
        <TouchableOpacity
          onPress={() => setFiltersOpen(true)}
          accessibilityRole="button"
          accessibilityLabel={`Sort and filter${activeFilterCount ? `, ${activeFilterCount} active` : ''}`}
          style={[styles.filterBtn, { borderColor: activeFilterCount ? colors.accent : colors.border, backgroundColor: activeFilterCount ? colors.accentPale : colors.surface }]}
        >
          <Feather name="sliders" size={18} color={activeFilterCount ? colors.accentDeep : colors.textSecondary} />
        </TouchableOpacity>
      </View>
      {menuLoading ? (
        <SkeletonView blocks={GRID_SKELETON} count={3} />
      ) : error ? (
        <EmptyStateView kind="offline" onCTA={() => void loadProducts(selectedCategory)} />
      ) : products.length === 0 ? (
        <EmptyStateView kind="browse" onCTA={() => void loadProducts(selectedCategory)} />
      ) : (
        <FlatList
          data={shownProducts}
          key={`category-products-${cols}`}
          numColumns={cols}
          columnWrapperStyle={cols > 1 ? { gap: 8 } : undefined}
          keyExtractor={(p: StoreProduct) => String(p.id)}
          accessibilityRole="list"
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
          renderItem={({ item }: { item: StoreProduct }) => (
            <View style={{ width: tileW, marginBottom: 8 }}>
            <ProductTile
              width={tileW}
              product={item}
              cartQty={cartItems[String(item.id)] ?? 0}
              isFavorite={favorites.has(String(item.id))}
              onAdd={() => {
                logEvent('cart.quick_add', { productId: String(item.id), source: 'category' });
                void handleAddToCart(String(item.id));
              }}
              onDec={() => void handleAdjustQty(String(item.id), -1)}
              onInc={() => void handleAdjustQty(String(item.id), 1)}
              onToggleFavorite={() => void handleToggleFavorite(String(item.id))}
              onPress={() =>
                (navigation as any).navigate('productDetail', {
                  productId: String(item.id),
                  product: item,
                  storeId,
                })
              }
            />
            </View>
          )}
        />
      )}
      <FiltersSheet
        visible={filtersOpen}
        filters={filters}
        brands={brands}
        onApply={setFilters}
        onClose={() => setFiltersOpen(false)}
      />
      {dialog}
    </View>
  );
}

function makeStyles(colors: ReturnType<typeof useTheme>['colors']) {
  return StyleSheet.create({
    root: { flex: 1, backgroundColor: colors.bgRaised, padding: 16, maxWidth: maxContentWidth(), alignSelf: 'center', width: '100%' },
    header: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 16 },
    backBtn: { width: MIN_TAP_TARGET, height: MIN_TAP_TARGET, alignItems: 'center', justifyContent: 'center', marginLeft: -12 },
    title: { ...type.title, color: colors.text },
    gridItem: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingVertical: 20, borderWidth: StyleSheet.hairlineWidth, gap: 4 },
    gridLabel: { textAlign: 'center' },
    filterBtn: { width: 44, height: 44, borderRadius: 12, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  });
}
