/**
 * SearchScreen — Phase 2.
 * Debounced search (250ms) with ProductCard rows.
 * Empty / loading / no-results states.
 * AD-06: search state extracted to SearchContext.
 */
import React, { useState, useCallback, useEffect, useMemo } from 'react';
import {
  ActivityIndicator,
  FlatList,
  KeyboardAvoidingView,
  Platform,
  RefreshControl,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useNavigation, useRoute } from '@react-navigation/native';
import { useTheme } from '../theme/ThemeProvider';
import { type } from '../theme/type';
import { useCart } from '../state/CartProvider';
import { useCartConflict } from '../hooks/useCartConflict';
import { useSearch } from '../state/SearchContext';
import { useService } from '../state/ServiceContext';
import { useFavorites } from '../state/FavoritesContext';

import { ProductCard } from '../components/ProductCard';
import { RestaurantCard } from '../components/RestaurantCard';
import { FiltersSheet, DEFAULT_FILTERS, applyFilters, type Filters } from '../components/FiltersSheet';
import { EmptyStateView } from '../components/EmptyStateView';
import { SkeletonView } from '../components/SkeletonView';
import type { SkeletonBlock } from '../components/SkeletonView';
import { toast } from '../components/ToastContainer';
import { maxContentWidth } from '../theme/adaptive';
import { useBottomChrome } from '../hooks/useBottomChrome';
import { parseSearchIntent, parseShoppingList, intentSummary } from '../search-intent';

const SEARCH_SKELETON_BLOCKS: SkeletonBlock[] = [
  { kind: 'text', widthRatio: 0.8, heightPx: 16 },
  { kind: 'text', widthRatio: 0.5, heightPx: 16 },
  { kind: 'divider', widthRatio: 1, heightPx: 1 },
  { kind: 'text', widthRatio: 0.9, heightPx: 16 },
  { kind: 'text', widthRatio: 0.6, heightPx: 16 },
];
export function SearchScreen() {
  const { colors, space } = useTheme();
  const navigation = useNavigation();
  const route = useRoute();
  const {
    query,
    setQuery,
    category,
    setCategory,
    storeId,
    products,
    categories,
    loading,
    refreshing,
    hasMore,
    loadingMore,
    recentSearches,
    stores,
    status,
    loadMore,
    refresh,
    clearQuery,
    commitRecent,
  } = useSearch();
  const { favorites, toggleFavorite, refresh: refreshFavorites } = useFavorites();
  const { cartItems, setQty, removeFromCart, cartCount } = useCart();
  const { handleAddToCart, dialog } = useCartConflict(storeId);
  const [localStatus, setLocalStatus] = useState('');
  const [filters, setFilters] = useState<Filters>(DEFAULT_FILTERS);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const { config, mode } = useService();

  // P2-13: prefetch images for first 5 visible products
  useEffect(() => {
    const { Image: RNImage } = require('react-native');
    for (const p of products.slice(0, 5)) {
      if (p.imageUrl && typeof RNImage.prefetch === 'function') {
        void RNImage.prefetch(p.imageUrl);
      }
    }
  }, [products]);

  // Deep link / Home chip: prefill the query and run the search.
  const routeParams = route.params as { q?: string; focus?: boolean } | undefined;
  const routeQuery = routeParams?.q;
  useEffect(() => {
    if (!routeQuery) return;
    setQuery(routeQuery);
  }, [routeQuery, setQuery]);

  const onRefresh = useCallback(() => {
    void Promise.all([refresh(), refreshFavorites()]);
  }, [refresh, refreshFavorites]);

  const handleSetQty = useCallback(
    async (productId: string, next: number) => {
      try {
        await setQty(productId, next);
        if (next === 0) toast('info', 'Removed from cart');
      } catch {
        toast('error', 'Failed to update quantity');
      }
    },
    [setQty],
  );

  const handleRemoveFromCart = useCallback(
    async (productId: string) => {
      try {
        await removeFromCart(productId);
        toast('info', 'Removed from cart');
      } catch {
        toast('error', 'Failed to remove from cart');
      }
    },
    [removeFromCart],
  );

  const handleToggleFavorite = useCallback(
    async (productId: string) => {
      if (!storeId) return;
      const was = favorites.has(productId);
      await toggleFavorite(storeId, productId);
      toast(was ? 'info' : 'success', was ? 'Removed from favorites' : 'Saved');
    },
    [storeId, favorites, toggleFavorite],
  );

  const styles = useMemo(() => makeStyles(colors), [colors]);
  const bottomPad = useBottomChrome(cartCount > 0);
  const shoppingList = query.trim() ? parseShoppingList(query) : [];
  const intent = query.trim() ? parseSearchIntent(query) : null;
  const budgetFiltered = intent?.budgetPaisa != null
    ? products.filter((p: { pricePaisa?: number }) => (p.pricePaisa ?? 0) <= intent.budgetPaisa!)
    : products;
  const shownProducts = useMemo(() => applyFilters(budgetFiltered as any[], filters) as typeof budgetFiltered, [budgetFiltered, filters]);
  const brands = useMemo(
    () => Array.from(new Set(products.map((p: any) => p.brand).filter(Boolean))).slice(0, 20) as string[],
    [products],
  );
  const activeFilterCount =
    (filters.vegOnly ? 1 : 0) + (filters.inStockOnly ? 1 : 0) +
    (filters.maxPricePaisa != null ? 1 : 0) + (filters.minRating != null ? 1 : 0) + filters.brands.length;
  const qMatch = (intent?.text || query).trim().toLowerCase();
  const shownStores = qMatch.length >= 2
    ? stores.filter((s: { name?: string }) => (s.name ?? '').toLowerCase().includes(qMatch))
    : [];

  // Budget/diet filters run client-side on the loaded page. If everything on the
  // page was filtered out but more pages exist, pull the next page so the filter
  // is not a dead end.
  useEffect(() => {
    if (!hasMore || loadingMore || loading) return;
    if (query.trim().length < 2) return;
    if (shownProducts.length === 0 && products.length > 0) void loadMore();
  }, [shownProducts.length, products.length, hasMore, loadingMore, loading, query, loadMore]);

  const statusText = localStatus || status;
  const showError = statusText && products.length === 0 && !loading;

  const header = (
    <>
      <Text style={styles.title}>Discover</Text>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <TextInput
          style={[styles.input, { minHeight: 44, flex: 1 }]}
          value={query}
          onChangeText={(text: string) => setQuery(text)}
          placeholder={config.searchPlaceholder}
          autoCapitalize="none"
          placeholderTextColor={colors.textMuted}
          testID="search-input"
          autoFocus={Boolean(routeParams?.focus || routeQuery)}
          accessibilityLabel={config.searchPlaceholder}
          accessibilityRole="search"
          accessibilityState={{ busy: loading }}
          returnKeyType="search"
          onSubmitEditing={() => {
            commitRecent();
            void refresh();
          }}
        />
        {query ? (
          <TouchableOpacity onPress={() => clearQuery()} testID="search-clear" accessibilityLabel="Clear search" style={{ minHeight: 44, minWidth: 44, justifyContent: 'center', alignItems: 'center' }}>
            <Feather name="x" size={20} color={colors.textMuted} />
          </TouchableOpacity>
        ) : null}
        <TouchableOpacity
          onPress={() => setFiltersOpen(true)}
          testID="search-filter"
          accessibilityRole="button"
          accessibilityLabel={`Sort and filter${activeFilterCount ? `, ${activeFilterCount} active` : ''}`}
          style={[styles.filterBtn, { borderColor: activeFilterCount ? colors.accent : colors.border, backgroundColor: activeFilterCount ? colors.accentPale : colors.surface }]}
        >
          <Feather name="sliders" size={18} color={activeFilterCount ? colors.accentDeep : colors.textSecondary} />
          {activeFilterCount ? (
            <View testID="search-filter-badge" style={[styles.filterBadge, { backgroundColor: colors.accent }]}>
              <Text style={styles.filterBadgeText}>{activeFilterCount}</Text>
            </View>
          ) : null}
        </TouchableOpacity>
      </View>

      {(() => {
        const terms = (query.trim().length >= 1
          ? recentSearches.filter((s) => s.toLowerCase().startsWith(query.trim().toLowerCase()))
          : recentSearches
        ).slice(0, 5);
        if (terms.length === 0) return null;
        return (
          <View style={[styles.row, { flexWrap: 'wrap', marginTop: 8, gap: space.xs }]}>
            {query.trim().length < 1 ? <Text style={[type.caption, styles.status, { color: colors.textMuted }]}>Recent:</Text> : null}
            {terms.map((term) => (
              <TouchableOpacity
                key={term}
                // setQuery alone drives the (debounced) fetch. Calling refresh()
                // here too fired a second request with the *previous* query —
                // its response landed after the chip's query and briefly showed
                // results for the wrong term.
                onPress={() => setQuery(term)}
                testID="search-recent-item"
                style={[styles.termChip, { backgroundColor: colors.surface, borderColor: colors.border }]}
                accessibilityRole="button"
                accessibilityLabel={`Search for ${term}`}
              >
                <Text style={[type.caption, { color: colors.text }]}>{term}</Text>
              </TouchableOpacity>
            ))}
          </View>
        );
      })()}

      {loading && products.length === 0 ? (
        <View testID="search-loading" style={{ marginTop: 8 }}>
          <SkeletonView blocks={SEARCH_SKELETON_BLOCKS} />
        </View>
      ) : null}
      {intent && (intent.budgetPaisa || intent.diets.length || intent.mealTime) ? (
        <Text style={[type.caption, styles.status, { color: colors.statusInfo }]} accessibilityLiveRegion="polite">{intentSummary(intent)}</Text>
      ) : statusText ? (
        <Text
          testID="search-status"
          style={[type.caption, styles.status, { color: showError ? colors.statusError : colors.statusInfo }]}
          accessibilityLiveRegion="polite"
        >
          {statusText}
        </Text>
      ) : null}

      {categories.length > 0 && (
        <View style={[styles.row, { flexWrap: 'wrap', marginTop: 8, gap: space.xs }]}>
          {categories.map((c) => (
            <TouchableOpacity
              key={c.value}
              onPress={() => setCategory(c.value)}
              accessibilityRole="button"
              accessibilityState={{ selected: category === c.value }}
              style={[styles.catChip, { backgroundColor: category === c.value ? colors.accent : colors.surface, borderColor: colors.border }]}
            >
              <Text style={[type.label, { color: category === c.value ? colors.textOnAccent : colors.text }]}>
                {c.value} ({c.count})
              </Text>
            </TouchableOpacity>
          ))}
        </View>
      )}

      {shoppingList.length > 1 ? (
        <View style={[styles.row, { flexWrap: 'wrap', marginTop: 8, gap: space.xs }]}>
          {shoppingList.map((it) => (
            <TouchableOpacity
              key={it.text}
              onPress={() => setQuery(it.text)}
              style={[styles.termChip, { backgroundColor: colors.accentPale, borderColor: colors.accent }]}
              accessibilityRole="button"
              accessibilityLabel={`Search ${it.text}`}
            >
              <Text style={[type.caption, { color: colors.accentDeep }]}>
                {it.text}{it.qty != null ? ` ${it.qty}${it.unit ?? ''}` : ''}
              </Text>
            </TouchableOpacity>
          ))}
        </View>
      ) : null}

      {shownStores.length > 0 ? (
        <View style={{ marginTop: 8 }}>
          <Text style={styles.section} accessibilityRole="header">{mode === 'food' ? 'Restaurants' : 'Stores'}</Text>
          {shownStores.slice(0, 5).map((s: any) => (
            <View key={String(s.id)} testID="search-result-restaurant">
              <RestaurantCard
                store={s}
                imageUrl={s.imageUrl}
                onPress={() => (navigation as any).navigate('restaurant', { storeId: String(s.id) })}
              />
            </View>
          ))}
          <Text style={styles.section} accessibilityRole="header">{mode === 'food' ? 'Dishes' : 'Products'}</Text>
        </View>
      ) : null}
    </>
  );

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
    <View style={[styles.root, { paddingBottom: bottomPad }]}>
      <FlatList
        style={{ flex: 1 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
        data={shownProducts}
        keyExtractor={(p: any) => String(p.id)}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        onEndReached={() => void loadMore()}
        onEndReachedThreshold={0.5}
        ListHeaderComponent={header}
        ListFooterComponent={loadingMore ? <ActivityIndicator style={{ paddingVertical: 8 }} color={colors.accent} /> : null}
        ListEmptyComponent={
          showError ? (
            <EmptyStateView kind="offline" onCTA={() => { void refresh(); }} />
          ) : query.trim().length >= 2 && !loading ? (
            <EmptyStateView kind="search" onCTA={() => { setCategory(''); clearQuery(); }} />
          ) : (
            <View style={styles.empty}>
              <Feather name="search" size={32} color={colors.textMuted} />
              <Text style={[type.caption, { color: colors.textMuted }]}>
                {loading ? 'Searching…' : config.searchPlaceholder}
              </Text>
            </View>
          )
        }
        accessibilityRole="list"
        accessibilityLabel={`Search results, ${shownProducts.length} items`}
        renderItem={({ item }: { item: any }) => (
          <View testID="search-result-product">
            <ProductCard
              product={item}
              cartQty={cartItems[String(item.id)] ?? 0}
              isFavorite={favorites.has(String(item.id))}
              onAdd={() => void handleAddToCart(String(item.id))}
              onDec={() => {
                const qty = cartItems[String(item.id)] ?? 0;
                void handleSetQty(String(item.id), Math.max(0, qty - 1));
              }}
              onInc={() => void handleSetQty(String(item.id), (cartItems[String(item.id)] ?? 0) + 1)}
              onToggleFavorite={() => void handleToggleFavorite(String(item.id))}
              onPress={() =>
                (navigation as any).navigate('productDetail', {
                  productId: String(item.id),
                  product: item,
                  storeId: String(item.storeId ?? ''),
                })
              }
            />
          </View>
        )}
      />
      <FiltersSheet
        visible={filtersOpen}
        filters={filters}
        brands={brands}
        onApply={setFilters}
        onClose={() => setFiltersOpen(false)}
      />
      {dialog}
    </View>
    </KeyboardAvoidingView>
  );
}

function makeStyles(colors: ReturnType<typeof useTheme>['colors']) {
  return StyleSheet.create({
    root: { flex: 1, padding: 16, backgroundColor: colors.bgRaised, maxWidth: maxContentWidth(), alignSelf: 'center', width: '100%' },
    title: { ...type.title, color: colors.text, marginBottom: 12 },
    input: {
      borderWidth: 1,
      borderColor: colors.borderStrong,
      borderRadius: 10,
      padding: 8,
      backgroundColor: colors.surface,
      color: colors.text,
      fontSize: 15,
    },
    row: { flexDirection: 'row', alignItems: 'center' },
    status: { marginTop: 8 },
    section: { ...type.section, marginTop: 16, color: colors.text },
    termChip: {
      paddingHorizontal: 12,
      minHeight: 44,
      justifyContent: 'center',
      borderRadius: 22,
      borderWidth: StyleSheet.hairlineWidth,
    },
    catChip: {
      paddingHorizontal: 12,
      minHeight: 44,
      justifyContent: 'center',
      borderRadius: 22,
      borderWidth: StyleSheet.hairlineWidth,
    },
    empty: { alignItems: 'center', justifyContent: 'center', paddingVertical: 32, gap: 8 },
    filterBtn: { width: 44, height: 44, borderRadius: 12, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
    filterBadge: { position: 'absolute', top: -4, right: -4, minWidth: 16, height: 16, borderRadius: 8, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 3 },
    filterBadgeText: { color: '#ffffff', fontSize: 10, fontWeight: '700' },
  });
}
