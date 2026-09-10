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
import { useTheme } from '../theme/ThemeProvider';
import { useNavigation, useRoute } from '@react-navigation/native';
import { useBuyerApi } from '../hooks/useBuyerApi';
import { useCart } from '../state/CartProvider';
import { useCartConflict } from '../hooks/useCartConflict';
import { ProductCard } from '../components/ProductCard';
import { EmptyStateView } from '../components/EmptyStateView';
import { SkeletonView } from '../components/SkeletonView';
import type { SkeletonBlock } from '../components/SkeletonView';
import { toast } from '../components/ToastContainer';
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
  const { colors } = useTheme();
  const navigation = useNavigation();
  const route = useRoute<any>();
  const storeId: string = route.params?.storeId ?? '';
  const api = useBuyerApi();
  const { cart, setQty } = useCart();
  const { handleAddToCart } = useCartConflict(storeId);

  const [categories, setCategories] = useState<CategoryItem[]>([]);
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);
  const [products, setProducts] = useState<StoreProduct[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const loadCategories = useCallback(async () => {
    if (!storeId) return;
    try {
      const r = await api.searchCatalog(storeId, {});
      setCategories(r.categories ?? []);
    } catch { /* ignore */ }
  }, [api, storeId]);

  const loadProducts = useCallback(async (cat: string) => {
    if (!storeId) return;
    try {
      const r = await api.searchCatalog(storeId, { category: cat });
      setProducts(r.products ?? []);
    } catch { /* ignore */ }
  }, [api, storeId]);

  useEffect(() => {
    setLoading(true);
    void loadCategories().finally(() => setLoading(false));
  }, [storeId]);

  const onRefresh = useCallback(() => {
    setRefreshing(true);
    void loadCategories().finally(() => setRefreshing(false));
  }, [loadCategories]);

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

  const cartItems = useMemo(() => {
    const map: Record<string, number> = {};
    for (const item of cart?.items ?? []) map[item.productId] = item.quantity ?? 0;
    return map;
  }, [cart]);

  const styles = useMemo(() => makeStyles(colors), [colors]);

  // Category grid view
  if (!selectedCategory) {
    return (
      <View style={styles.root}>
        <View style={styles.header}>
          <TouchableOpacity onPress={() => navigation.goBack()} accessibilityRole="button" accessibilityLabel="Go back">
            <Feather name="arrow-left" size={20} color={colors.text} />
          </TouchableOpacity>
          <Text style={styles.title} accessibilityRole="header">Categories</Text>
        </View>
        {loading ? (
          <SkeletonView blocks={GRID_SKELETON} count={2} />
        ) : categories.length === 0 ? (
          <EmptyStateView kind="search" />
        ) : (
          <FlatList
            data={categories}
            numColumns={2}
            keyExtractor={(c: CategoryItem) => c.value}
            contentContainerStyle={styles.gridContent}
            columnWrapperStyle={styles.gridRow}
            refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
            accessibilityRole="grid"
            renderItem={({ item }: { item: CategoryItem }) => (
              <TouchableOpacity
                style={[styles.gridItem, styles.gridItemBg]}
                activeOpacity={0.7}
                onPress={() => void handleCategoryPress(item.value)}
                accessibilityLabel={`${item.value}, ${item.count} items`}
              >
                <Feather name="grid" size={28} color={colors.textSecondary} />
                <Text style={[styles.gridLabel, styles.gridLabelText]} numberOfLines={2}>{item.value}</Text>
                <Text style={[styles.gridCount, styles.gridCountText]}>{item.count} items</Text>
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
          <TouchableOpacity onPress={() => setSelectedCategory(null)} accessibilityRole="button" accessibilityLabel="Back to categories">
            <Feather name="arrow-left" size={20} color={colors.text} />
          </TouchableOpacity>
        <Text style={styles.title} accessibilityRole="header">{selectedCategory}</Text>
      </View>
      {products.length === 0 ? (
        <EmptyStateView kind="search" />
      ) : (
        <FlatList
          data={products}
          keyExtractor={(p: StoreProduct) => String(p.id)}
          accessibilityRole="list"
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
    </View>
  );
}

function makeStyles(colors: ReturnType<typeof useTheme>['colors']) {
  return StyleSheet.create({
    root: { flex: 1, backgroundColor: colors.bgRaised, padding: 16 },
    header: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 16 },
    title: { fontSize: 20, fontWeight: '700', color: colors.text },
    gridContent: { gap: 10 },
    gridRow: { gap: 10 },
    gridItem: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingVertical: 20, borderRadius: 12, borderWidth: StyleSheet.hairlineWidth, gap: 4 },
    gridLabel: { fontSize: 14, fontWeight: '600', textAlign: 'center' },
    gridCount: { fontSize: 12 },
    gridItemBg: { backgroundColor: colors.surface, borderColor: colors.border },
    gridLabelText: { color: colors.text },
    gridCountText: { color: colors.textMuted },
  });
}
