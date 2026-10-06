import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { FlatList, RefreshControl, StyleSheet, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { useTheme } from '../theme/ThemeProvider';
import { useBuyerApi, errorMessage } from '../hooks/useBuyerApi';
import { useCatalog } from '../state/CatalogContext';
import { useCart } from '../state/CartProvider';
import { useFavorites } from '../state/FavoritesContext';
import { EmptyStateView } from '../components/EmptyStateView';
import { SkeletonView } from '../components/SkeletonView';
import { ProductTile } from '../components/ProductTile';
import { ScreenHeader } from '../components/ScreenHeader';
import { AppButton } from '../components/AppButton';
import { toast } from '../components/ToastContainer';
import { maxContentWidth, productGridColumns, productTileWidth } from '../theme/adaptive';

export function FavoritesScreen() {
  const { colors } = useTheme();
  const navigation = useNavigation();
  const api = useBuyerApi();
  const { products } = useCatalog();
  const { cart, setQty, addToCart } = useCart();
  const { toggleFavorite } = useFavorites();
  const [items, setItems] = useState<any[]>([]);
  const [error, setError] = useState('');
  // First load must not flash "Nothing saved yet" — skeletons hold the space.
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    try {
      const r = await api.listFavorites();
      setItems(r.items ?? []);
      setError('');
    } catch (e) {
      setError(errorMessage(e));
      setItems([]);
    } finally {
      setLoading(false);
    }
  }, [api]);

  useEffect(() => { void load(); }, [load]);
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const tileW = productTileWidth();
  const cols = productGridColumns();
  const cartItems = useMemo(() => {
    const map: Record<string, number> = {};
    for (const it of cart?.items ?? []) map[it.productId] = it.quantity ?? 0;
    return map;
  }, [cart]);
  const shown = useMemo(
    () => items.filter((f: any) => products.some((p: any) => String(p.id) === String(f.productId))),
    [items, products],
  );

  const addAll = async () => {
    try {
      const r = await api.favsToCart();
      toast('success', `${r.added} added to cart`);
    } catch (e) {
      toast('error', errorMessage(e));
    }
  };

  return (
    <View style={styles.root}>
      <ScreenHeader
        title="Favourites"
        onBack={() => navigation.goBack()}
        right={items.length ? <AppButton title="Add all" onPress={() => void addAll()} /> : undefined}
      />
      {error ? <EmptyStateView kind="offline" onCTA={() => void load()} /> : (
        <FlatList
          style={{ flex: 1 }}
          data={shown}
          key={`favs-${cols}`}
          numColumns={cols}
          columnWrapperStyle={cols > 1 ? { gap: 8 } : undefined}
          keyExtractor={(f: any) => String(f.productId)}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); void load().finally(() => setRefreshing(false)); }} />}
          contentContainerStyle={{ flexGrow: 1 }}
          ListEmptyComponent={
            loading ? (
              <SkeletonView
                count={4}
                blocks={[
                  { kind: 'image', widthRatio: 1, heightPx: 96 },
                  { kind: 'text', widthRatio: 0.6, heightPx: 16 },
                ]}
              />
            ) : (
              <EmptyStateView kind="favorites" onCTA={() => (navigation as any).navigate('home')} />
            )
          }
          renderItem={({ item }: { item: any }) => {
            const p = products.find((x: any) => String(x.id) === String(item.productId))!;
            const id = String(p.id);
            const qty = cartItems[id] ?? 0;
            const storeId = String(item.storeId ?? p.storeId ?? '');
            return (
              <View style={{ width: tileW, marginBottom: 8 }}>
              <ProductTile
                width={tileW}
                product={p}
                cartQty={qty}
                isFavorite
                onAdd={() => { if (storeId) void addToCart(storeId, id); }}
                onDec={() => void setQty(id, Math.max(0, qty - 1))}
                onInc={() => void setQty(id, qty + 1)}
                onToggleFavorite={() => { void toggleFavorite(storeId, id); void load(); }}
                onPress={() => (navigation as any).navigate('productDetail', { productId: id, storeId })}
              />
              </View>
            );
          }}
        />
      )}
    </View>
  );
}

function makeStyles(colors: ReturnType<typeof useTheme>['colors']) {
  return StyleSheet.create({
    root: { flex: 1, padding: 16, backgroundColor: colors.bgRaised, maxWidth: maxContentWidth(), alignSelf: 'center', width: '100%' },
  });
}
