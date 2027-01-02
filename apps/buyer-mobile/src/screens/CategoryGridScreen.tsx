/**
 * CategoryGrid — adaptive grocery category browser.
 * Category grid → direct product/brand search or tap through to the
 * category's products. Catalog facets remain the source of category labels
 * and counts; no category imagery or popularity is invented.
 */
import React, { useState, useCallback, useEffect, useMemo, useRef } from 'react';
import {
  FlatList,
  RefreshControl,
  StyleSheet,
  Text,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { categoryIcon } from '../utils/categoryIcon';
import { mediaTint } from '../utils/mediaTint';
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
import { useLocale } from '../i18n/LocaleProvider';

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
  const route = useRoute<any>();
  const storeId = String(route.params?.storeId ?? '');
  return <CategoryGridContent key={storeId} storeId={storeId} />;
}

function CategoryGridContent({ storeId }: { storeId: string }) {
  const { colors, space, radius, isDark } = useTheme();
  const { t } = useLocale();
  const navigation = useNavigation();
  const api = useBuyerApi();
  const { cart, adjustQty } = useCart();
  const { favorites, toggleFavorite } = useFavorites();
  const { handleAddToCart, dialog } = useCartConflict(storeId);
  // Subscribe to viewport changes so rotation/foldable resizing recalculates
  // both the category columns and the product tile width.
  const { width: viewportWidth } = useWindowDimensions();
  const tileW = useMemo(() => productTileWidth(), [viewportWidth]);
  const cols = useMemo(() => productGridColumns(), [viewportWidth]);

  const [categories, setCategories] = useState<CategoryItem[]>([]);
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);
  const [products, setProducts] = useState<StoreProduct[]>([]);
  const [loading, setLoading] = useState(true);
  const [menuLoading, setMenuLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [categoryError, setCategoryError] = useState('');
  const [productError, setProductError] = useState('');
  const categoryRequestId = useRef(0);
  const productRequestId = useRef(0);
  const [filters, setFilters] = useState<Filters>(DEFAULT_FILTERS);
  const [filtersOpen, setFiltersOpen] = useState(false);

  const loadCategories = useCallback(async () => {
    const requestId = ++categoryRequestId.current;
    if (!storeId) { setLoading(false); setRefreshing(false); return; }
    setCategoryError('');
    try {
      const r = await api.searchCatalog(storeId, {});
      if (categoryRequestId.current !== requestId) return;
      setCategories(r.categories ?? []);
    } catch (e) {
      if (categoryRequestId.current === requestId) setCategoryError(errorMessage(e));
    } finally {
      if (categoryRequestId.current === requestId) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, [api, storeId]);

  const loadProducts = useCallback(async (cat: string) => {
    const requestId = ++productRequestId.current;
    if (!storeId) { setMenuLoading(false); setRefreshing(false); return; }
    setMenuLoading(true);
    setProductError('');
    setProducts([]);
    try {
      const r = await api.searchCatalog(storeId, { category: cat });
      if (productRequestId.current !== requestId) return;
      setProducts((r.products ?? []).filter((p) => String(p.storeId) === storeId));
    } catch (e) {
      if (productRequestId.current === requestId) setProductError(errorMessage(e));
    } finally {
      if (productRequestId.current === requestId) {
        setMenuLoading(false);
        setRefreshing(false);
      }
    }
  }, [api, storeId]);

  useEffect(() => {
    setLoading(true);
    void loadCategories();
    return () => {
      categoryRequestId.current += 1;
      productRequestId.current += 1;
    };
  }, [loadCategories]);

  const onRefresh = useCallback(() => {
    setRefreshing(true);
    if (selectedCategory) void loadProducts(selectedCategory);
    else void loadCategories();
  }, [selectedCategory, loadCategories, loadProducts]);

  const handleCategoryPress = useCallback((cat: string) => {
    categoryRequestId.current += 1;
    setLoading(false);
    setSelectedCategory(cat);
    setFilters(DEFAULT_FILTERS);
    setFiltersOpen(false);
    setRefreshing(false);
    void loadProducts(cat);
  }, [loadProducts]);

  const leaveCategory = useCallback(() => {
    productRequestId.current += 1;
    setSelectedCategory(null);
    setProducts([]);
    setProductError('');
    setMenuLoading(false);
    setRefreshing(false);
    setFiltersOpen(false);
  }, []);

  const openSearch = useCallback(() => {
    logEvent('search.opened', { source: 'category_browse', q: null, mode: 'grocery' });
    (navigation as any).navigate('search', {
      screen: 'searchMain',
      params: { focus: true },
    });
  }, [navigation]);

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

  const cartItems = useMemo(() => {
    const map: Record<string, number> = {};
    if (String(cart?.storeId ?? '') === storeId) {
      for (const item of cart?.items ?? []) map[item.productId] = item.quantity ?? 0;
    }
    return map;
  }, [cart, storeId]);

  const shownProducts = useMemo(() => applyFilters(products as any[], filters) as StoreProduct[], [products, filters]);
  const brands = useMemo(
    () => Array.from(new Set(products.map((p) => (p as any).brand).filter(Boolean))).slice(0, 20) as string[],
    [products],
  );
  const activeFilterCount =
    (filters.inStockOnly ? 1 : 0) +
    (filters.maxPricePaisa != null ? 1 : 0) + filters.brands.length;

  const styles = useMemo(() => makeStyles(colors), [colors, viewportWidth]);

  const backBtn = (onPress: () => void, label: string, testID?: string) => (
    <TouchableOpacity
      onPress={onPress}
      style={styles.backBtn}
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
    >
      <Feather name="arrow-left" size={20} color={colors.text}  importantForAccessibility="no" />
    </TouchableOpacity>
  );

  // Category browser
  if (!selectedCategory) {
    return (
      <View style={styles.root}>
        <View style={styles.header}>
          {backBtn(() => navigation.goBack(), t('detail.back'), 'category-back')}
          <Text style={styles.title} accessibilityRole="header">{t('category.title')}</Text>
        </View>

        <TouchableOpacity
          onPress={openSearch}
          testID="category-search-entry"
          style={[
            styles.searchEntry,
            { backgroundColor: colors.surface, borderColor: colors.border, borderRadius: radius.lg },
          ]}
          activeOpacity={0.85}
          accessibilityRole="button"
          accessibilityLabel={t('category.searchProducts')}
          accessibilityHint={t('category.searchHint')}
        >
          <Feather name="search" size={18} color={colors.accent} accessible={false}  importantForAccessibility="no" />
          <Text style={[type.body, styles.searchEntryText, { color: colors.textMuted }]}>
            {t('category.searchProducts')}
          </Text>
          <Feather name="chevron-right" size={18} color={colors.textMuted} accessible={false}  importantForAccessibility="no" />
        </TouchableOpacity>

        {loading ? (
          <SkeletonView blocks={GRID_SKELETON} count={2} />
        ) : categoryError ? (
          <EmptyStateView kind="error" onCTA={() => { void onRefresh(); }} />
        ) : categories.length === 0 ? (
          <EmptyStateView kind="browse" onCTA={() => { void onRefresh(); }} />
        ) : (
          <FlatList
            data={categories}
            numColumns={cols}
            key={`category-grid-${cols}`}
            keyExtractor={(c: CategoryItem) => c.value}
            contentContainerStyle={{ gap: space.sm }}
            columnWrapperStyle={cols > 1 ? { gap: space.sm } : undefined}
            refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
            accessibilityRole="grid"
            renderItem={({ item }: { item: CategoryItem }) => (
              <TouchableOpacity
                style={[
                  styles.gridItem,
                  { backgroundColor: colors.surface, borderColor: colors.border, borderRadius: radius.lg },
                ]}
                activeOpacity={0.82}
                onPress={() => void handleCategoryPress(item.value)}
                accessibilityRole="button"
                accessibilityLabel={`${item.value}, ${item.count} ${t(item.count === 1 ? 'category.item' : 'category.items')}`}
              >
                <View
                  style={[
                    styles.gridIconWrap,
                    { backgroundColor: mediaTint(item.value, isDark), borderRadius: radius.md },
                  ]}
                >
                  <Feather name={categoryIcon(item.value)} size={26} color={colors.text} accessible={false}  importantForAccessibility="no" />
                </View>
                <Text style={[type.bodyStrong, styles.gridLabel, { color: colors.text }]} numberOfLines={2}>
                  {item.value}
                </Text>
                <Text style={[type.caption, { color: colors.textMuted }]}>
                  {item.count} {t(item.count === 1 ? 'category.item' : 'category.items')}
                </Text>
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
        {backBtn(leaveCategory, t('category.back'), 'category-list-back')}
        <Text style={[styles.title, styles.categoryTitle]} accessibilityRole="header" numberOfLines={1}>
          {selectedCategory}
        </Text>
        <TouchableOpacity
          onPress={openSearch}
          testID="category-search-entry"
          style={[styles.iconAction, { backgroundColor: colors.surface, borderColor: colors.border }]}
          accessibilityRole="button"
          accessibilityLabel={t('category.searchProducts')}
        >
          <Feather name="search" size={18} color={colors.accent}  importantForAccessibility="no" />
        </TouchableOpacity>
        <TouchableOpacity
          onPress={() => setFiltersOpen(true)}
          accessibilityRole="button"
          accessibilityLabel={`${t('search.sortAndFilter')}${activeFilterCount ? ', ' + t('search.activeOptions').replace('{count}', String(activeFilterCount)) : ''}`}
          style={[
            styles.iconAction,
            {
              borderColor: activeFilterCount ? colors.accent : colors.border,
              backgroundColor: activeFilterCount ? colors.accentPale : colors.surface,
            },
          ]}
        >
          <Feather
            name="sliders"
            size={18}
            color={activeFilterCount ? colors.accentDeep : colors.textSecondary}
           importantForAccessibility="no" />
        </TouchableOpacity>
      </View>

      {menuLoading ? (
        <SkeletonView blocks={GRID_SKELETON} count={3} />
      ) : productError ? (
        <EmptyStateView kind="error" onCTA={() => void loadProducts(selectedCategory)} />
      ) : products.length === 0 ? (
        <EmptyStateView kind="browse" onCTA={() => void loadProducts(selectedCategory)} />
      ) : shownProducts.length === 0 ? (
        <View style={styles.filteredEmpty} testID="category-filter-empty">
          <Feather name="filter" size={28} color={colors.textMuted} accessible={false}  importantForAccessibility="no" />
          <Text style={[type.bodyStrong, { color: colors.text, textAlign: 'center' }]}>
            {t('category.emptyFilterTitle')}
          </Text>
          <Text style={[type.caption, { color: colors.textMuted, textAlign: 'center' }]}>
            {t('category.emptyFilterBody')}
          </Text>
          <TouchableOpacity
            onPress={() => setFilters(DEFAULT_FILTERS)}
            style={[styles.clearFiltersButton, { backgroundColor: colors.accent, borderRadius: radius.md }]}
            accessibilityRole="button"
            accessibilityLabel={t('category.clearFilters')}
          >
            <Text style={[type.label, { color: colors.textOnAccentPrimary }]}>{t('category.clearFilters')}</Text>
          </TouchableOpacity>
        </View>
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
    root: {
      flex: 1,
      backgroundColor: colors.bgRaised,
      padding: 16,
      maxWidth: maxContentWidth(),
      alignSelf: 'center',
      width: '100%',
    },
    header: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 12 },
    backBtn: {
      width: MIN_TAP_TARGET,
      height: MIN_TAP_TARGET,
      alignItems: 'center',
      justifyContent: 'center',
      marginLeft: -12,
    },
    title: { ...type.title, color: colors.text, flexShrink: 1 },
    categoryTitle: { flex: 1 },
    searchEntry: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      minHeight: 54,
      paddingHorizontal: 14,
      borderWidth: 1,
      marginBottom: 16,
    },
    searchEntryText: { flex: 1 },
    iconAction: {
      width: MIN_TAP_TARGET,
      height: MIN_TAP_TARGET,
      borderRadius: 12,
      borderWidth: 1,
      alignItems: 'center',
      justifyContent: 'center',
    },
    gridItem: {
      flex: 1,
      minWidth: 0,
      minHeight: 148,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: 10,
      paddingVertical: 16,
      borderWidth: StyleSheet.hairlineWidth,
      gap: 8,
    },
    gridIconWrap: {
      width: 52,
      height: 52,
      alignItems: 'center',
      justifyContent: 'center',
    },
    gridLabel: { textAlign: 'center' },
    filteredEmpty: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: 24,
      gap: 10,
    },
    clearFiltersButton: {
      minHeight: MIN_TAP_TARGET,
      paddingHorizontal: 20,
      alignItems: 'center',
      justifyContent: 'center',
      marginTop: 4,
    },
  });
}
