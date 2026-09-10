/**
 * SearchScreen — Phase 2.
 * Debounced search (250ms) with ProductCard rows.
 * Empty / loading / no-results states.
 * AD-06: search state extracted to SearchContext.
 */
import React, { useState, useCallback, useEffect, useMemo } from 'react';
import {
  ActivityIndicator,
  Button,
  FlatList,
  Image,
  RefreshControl,
  StyleSheet,
  Text,
  TextInput,
  View,
  Dimensions,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useTheme } from '../theme/ThemeProvider';
import { useCart } from '../state/CartProvider';
import { useCartConflict } from '../hooks/useCartConflict';
import { useSearch } from '../state/SearchContext';
import { useFavorites } from '../state/FavoritesContext';

import { ProductCard } from '../components/ProductCard';
import { EmptyStateView } from '../components/EmptyStateView';
import { SkeletonView } from '../components/SkeletonView';
import type { SkeletonBlock } from '../components/SkeletonView';
import { toast } from '../components/ToastContainer';
import { maxContentWidth } from '../theme/adaptive';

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
    loadMore,
    refresh,
    clear,
  } = useSearch();
  const { favorites, toggleFavorite, refresh: refreshFavorites } = useFavorites();
  const { cartItems, setQty, removeFromCart } = useCart();
  const { handleAddToCart } = useCartConflict(storeId);
  const [localStatus, setLocalStatus] = useState('');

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

  return (
    <View style={styles.root}>
      <Text style={styles.title}>Search</Text>
      <TextInput
        style={[styles.input, { minHeight: 44 }]}
        value={query}
        onChangeText={(text: string) => setQuery(text)}
        placeholder="Search products…"
        autoCapitalize="none"
        placeholderTextColor={colors.textMuted}
        accessibilityLabel="Search products"
        accessibilityRole="search"
        accessibilityState={{ busy: loading }}
      />
      <View style={styles.row}>
        <Button title="Search" onPress={() => void refresh()} />
        <Button
          title="Clear"
          color={colors.textMuted}
          onPress={() => clear()}
        />
      </View>

      {recentSearches.length > 0 && !query.trim() && (
        <View style={[styles.row, { flexWrap: 'wrap', gap: 6, marginTop: 8 }]}>
          <Text style={[styles.status, { marginRight: 4 }]}>Recent:</Text>
          {recentSearches.slice(0, 5).map((term) => (
            <Button
              key={term}
              title={term}
              color={colors.textMuted}
              onPress={() => { setQuery(term); void refresh(); }}
            />
          ))}
        </View>
      )}

      {loading && products.length === 0 ? (
        <View style={{ marginTop: 8 }}>
          <SkeletonView blocks={SEARCH_SKELETON_BLOCKS} />
        </View>
      ) : null}
      <Text style={styles.status} accessibilityLiveRegion="polite">{localStatus}</Text>

      {categories.length > 0 && (
        <View style={[styles.row, { flexWrap: 'wrap', gap: 6, marginTop: 8 }]}>
          {categories.map((c) => (
            <Button
              key={c.value}
              title={`${c.value} (${c.count})`}
              color={category === c.value ? undefined : colors.textMuted}
              onPress={() => setCategory(c.value)}
            />
          ))}
        </View>
      )}

      <FlatList
        style={{ maxHeight: listHeight }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
        data={products}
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
            <EmptyStateView kind="search" />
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
        accessibilityLabel={`Search results, ${products.length} items`}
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
          />
        )}
      />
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
