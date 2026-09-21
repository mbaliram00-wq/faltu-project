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
  RefreshControl,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
  Dimensions,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import { useTheme } from '../theme/ThemeProvider';
import { useCart } from '../state/CartProvider';
import { useCartConflict } from '../hooks/useCartConflict';
import { useSearch } from '../state/SearchContext';
import { useFavorites } from '../state/FavoritesContext';

import { ProductCard } from '../components/ProductCard';
import { RestaurantCard } from '../components/RestaurantCard';
import { EmptyStateView } from '../components/EmptyStateView';
import { useAI } from '../hooks/useAI';
import { SkeletonView } from '../components/SkeletonView';
import type { SkeletonBlock } from '../components/SkeletonView';
import { toast } from '../components/ToastContainer';
import { maxContentWidth } from '../theme/adaptive';
import { useBottomChrome } from '../hooks/useBottomChrome';
import { parseSearchIntent, intentSummary } from '../search-intent';

const SEARCH_SKELETON_BLOCKS: SkeletonBlock[] = [
  { kind: 'text', widthRatio: 0.8, heightPx: 16 },
  { kind: 'text', widthRatio: 0.5, heightPx: 16 },
  { kind: 'divider', widthRatio: 1, heightPx: 1 },
  { kind: 'text', widthRatio: 0.9, heightPx: 16 },
  { kind: 'text', widthRatio: 0.6, heightPx: 16 },
];
// P2-13: fixed item height for getItemLayout
const PRODUCT_ITEM_HEIGHT = 88;

export function SearchScreen() {
  const { colors } = useTheme();
  const navigation = useNavigation();

  const screenHeight = Dimensions.get('window').height;
  const listHeight = Math.min(screenHeight * 0.55, 600);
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
    loadMore,
    refresh,
    clear,
  } = useSearch();
  const { favorites, toggleFavorite, refresh: refreshFavorites } = useFavorites();
  const { cartItems, setQty, removeFromCart, cartCount } = useCart();
  const { handleAddToCart, dialog } = useCartConflict(storeId);
  const [localStatus, setLocalStatus] = useState('');
  const { suggest } = useAI();

  // P2-13: prefetch images for first 5 visible products
  useEffect(() => {
    const { Image: RNImage } = require('react-native');
    for (const p of products.slice(0, 5)) {
      if (p.imageUrl && typeof RNImage.prefetch === 'function') {
        void RNImage.prefetch(p.imageUrl);
      }
    }
  }, [products]);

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
  const intent = query.trim() ? parseSearchIntent(query) : null;
  const shownProducts = intent?.budgetPaisa != null
    ? products.filter((p: { pricePaisa?: number }) => (p.pricePaisa ?? 0) <= intent.budgetPaisa!)
    : products;
  const qMatch = (intent?.text || query).trim().toLowerCase();
  const shownStores = qMatch.length >= 2
    ? stores.filter((s: { name?: string }) => (s.name ?? '').toLowerCase().includes(qMatch))
    : [];

  return (
    <View style={[styles.root, { paddingBottom: bottomPad }]}>
      <Text style={styles.title}>Search</Text>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <TextInput
          style={[styles.input, { minHeight: 44, flex: 1 }]}
          value={query}
          onChangeText={(text: string) => setQuery(text)}
          placeholder="Search products…"
          autoCapitalize="none"
          placeholderTextColor={colors.textMuted}
          accessibilityLabel="Search products"
          accessibilityRole="search"
          accessibilityState={{ busy: loading }}
          returnKeyType="search"
          onSubmitEditing={() => {
            void refresh();
            if (query.trim().length >= 3) {
              void suggest(query, { storeId: storeId || undefined }).then((r) => {
                if (r.text) setLocalStatus(r.text);
              });
            }
          }}
        />
        {query ? (
          <TouchableOpacity onPress={() => clear()} accessibilityLabel="Clear search" style={{ minHeight: 44, minWidth: 44, justifyContent: 'center', alignItems: 'center' }}>
            <Feather name="x" size={20} color={colors.textMuted} />
          </TouchableOpacity>
        ) : null}
      </View>

      {query.trim().length >= 1 ? (
        <View style={[styles.row, { flexWrap: 'wrap', gap: 6, marginTop: 8 }]}>
          {recentSearches.filter((s) => s.toLowerCase().startsWith(query.trim().toLowerCase())).slice(0, 5).map((term) => (
            <TouchableOpacity
              key={term}
              onPress={() => { setQuery(term); void refresh(); }}
              style={{ paddingHorizontal: 12, paddingVertical: 8, borderRadius: 16, backgroundColor: colors.surface, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border }}
            >
              <Text style={{ color: colors.text, fontSize: 13 }}>{term}</Text>
            </TouchableOpacity>
          ))}
        </View>
      ) : recentSearches.length > 0 ? (
        <View style={[styles.row, { flexWrap: 'wrap', gap: 6, marginTop: 8 }]}>
          <Text style={[styles.status, { marginRight: 4 }]}>Recent:</Text>
          {recentSearches.slice(0, 5).map((term) => (
            <TouchableOpacity
              key={term}
              onPress={() => { setQuery(term); void refresh(); }}
              style={{ paddingHorizontal: 12, paddingVertical: 8, borderRadius: 16, backgroundColor: colors.surface, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border }}
            >
              <Text style={{ color: colors.text, fontSize: 13 }}>{term}</Text>
            </TouchableOpacity>
          ))}
        </View>
      ) : null}

      {loading && products.length === 0 ? (
        <View style={{ marginTop: 8 }}>
          <SkeletonView blocks={SEARCH_SKELETON_BLOCKS} />
        </View>
      ) : null}
      {intent && (intent.budgetPaisa || intent.diets.length || intent.mealTime) ? (
        <Text style={styles.status} accessibilityLiveRegion="polite">{intentSummary(intent)}</Text>
      ) : (
        <Text style={styles.status} accessibilityLiveRegion="polite">{localStatus}</Text>
      )}

      {categories.length > 0 && (
        <View style={[styles.row, { flexWrap: 'wrap', gap: 6, marginTop: 8 }]}>
          {categories.map((c) => (
            <TouchableOpacity
              key={c.value}
              onPress={() => setCategory(c.value)}
              accessibilityRole="button"
              accessibilityState={{ selected: category === c.value }}
              style={{
                paddingHorizontal: 12,
                paddingVertical: 8,
                minHeight: 44,
                justifyContent: 'center',
                borderRadius: 16,
                backgroundColor: category === c.value ? colors.accent : colors.surface,
                borderWidth: StyleSheet.hairlineWidth,
                borderColor: colors.border,
              }}
            >
              <Text style={{ color: category === c.value ? colors.surface : colors.text, fontSize: 13, fontWeight: '600' }}>
                {c.value} ({c.count})
              </Text>
            </TouchableOpacity>
          ))}
        </View>
      )}

      {shownStores.length > 0 ? (
        <View style={{ marginTop: 8 }}>
          <Text style={styles.section} accessibilityRole="header">Restaurants</Text>
          {shownStores.slice(0, 5).map((s: any) => (
            <RestaurantCard
              key={String(s.id)}
              store={s}
              imageUrl={s.imageUrl}
              onPress={() => (navigation as any).navigate('restaurant', { storeId: String(s.id) })}
            />
          ))}
          <Text style={styles.section} accessibilityRole="header">Products</Text>
        </View>
      ) : null}

      <FlatList
        style={{ maxHeight: listHeight }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
        data={shownProducts}
        keyExtractor={(p: any) => String(p.id)}
        getItemLayout={(_data: any, index: number) => ({
          length: PRODUCT_ITEM_HEIGHT,
          offset: PRODUCT_ITEM_HEIGHT * index,
          index,
        })}
        onEndReached={() => void loadMore()}
        onEndReachedThreshold={0.5}
        ListFooterComponent={loadingMore ? <ActivityIndicator style={{ paddingVertical: 8 }} color={colors.accent} /> : null}
        ListEmptyComponent={
          query.trim().length >= 2 && !loading ? (
            <EmptyStateView kind="search" onCTA={() => { setCategory(''); clear(); }} />
          ) : (
            <View style={styles.empty}>
              <Feather name="search" size={32} color={colors.textMuted} />
              <Text style={styles.muted}>
                {query.trim() ? 'Searching…' : 'Type to search products'}
              </Text>
            </View>
          )
        }
        accessibilityRole="list"
        accessibilityLabel={`Search results, ${shownProducts.length} items`}
        renderItem={({ item }: { item: any }) => (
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
            onPress={() => (navigation as any).navigate('productDetail', { productId: String(item.id) })}
          />
        )}
      />
      {dialog}
    </View>
  );
}

function makeStyles(colors: ReturnType<typeof useTheme>['colors']) {
  return StyleSheet.create({
    root: { flex: 1, padding: 16, backgroundColor: colors.bgRaised, maxWidth: maxContentWidth(), alignSelf: 'center' },
    title: { fontSize: 22, fontWeight: '700', color: colors.text, marginBottom: 12 },
    muted: { color: colors.textMuted, fontSize: 13 },
    input: {
      borderWidth: 1,
      borderColor: colors.borderStrong,
      borderRadius: 8,
      padding: 8,
      backgroundColor: colors.surfaceHigh,
      color: colors.text,
      fontSize: 14,
    },
    row: { marginTop: 8, flexDirection: 'row', gap: 8 },
    status: { marginTop: 8, color: colors.statusInfo, fontSize: 12 },
    loadingMore: { textAlign: 'center', color: colors.textMuted, fontSize: 12, paddingVertical: 8 },
    section: { marginTop: 16, fontWeight: '700', color: colors.text },
    card: {
      flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 10,
      borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border,
    },
    productName: { fontWeight: '600', color: colors.text },
    actions: { gap: 4, alignItems: 'flex-end' },
    empty: { alignItems: 'center', justifyContent: 'center', paddingVertical: 32, gap: 8 },
  });
}
