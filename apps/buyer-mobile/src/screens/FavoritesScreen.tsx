import React, { useCallback, useMemo, useRef, useState } from 'react';
import { FlatList, RefreshControl, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { useTheme } from '../theme/ThemeProvider';
import { MIN_TAP_TARGET } from '../theme/type';
import { useBuyerApi, errorMessage } from '../hooks/useBuyerApi';
import { useAuth } from '../hooks/useAuth';
import { useCatalog } from '../state/CatalogContext';
import { useCart } from '../state/CartProvider';
import { useFavorites } from '../state/FavoritesContext';
import { EmptyStateView } from '../components/EmptyStateView';
import { SkeletonView } from '../components/SkeletonView';
import { ProductTile } from '../components/ProductTile';
import { ScreenHeader } from '../components/ScreenHeader';
import { AppButton } from '../components/AppButton';
import { toast } from '../components/ToastContainer';
import { useLocale } from '../i18n/LocaleProvider';
import { maxContentWidth, productGridColumns, productTileWidth } from '../theme/adaptive';

export function FavoritesScreen() {
  const { token } = useAuth();
  // Reset this screen's private rows on session change, even if navigation
  // stays mounted. Use an opaque revision, never the raw token as a React key.
  const [scope, setScope] = useState({ token, revision: 0 });
  if (scope.token !== token) {
    setScope({ token, revision: scope.revision + 1 });
    return null;
  }
  return <FavoritesContent key={scope.revision} signedIn={Boolean(token)} />;
}

function FavoritesContent({ signedIn }: { signedIn: boolean }) {
  const { colors } = useTheme();
  const { t } = useLocale();
  const navigation = useNavigation();
  const api = useBuyerApi();
  const { products } = useCatalog();
  const { cart, adjustQty, addToCart } = useCart();
  const { removeFavorite: removeSavedFavorite } = useFavorites();
  const [items, setItems] = useState<any[]>([]);
  const [error, setError] = useState('');
  // First load must not flash "Nothing saved yet" — skeletons hold the space.
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [addAllBusy, setAddAllBusy] = useState(false);

  const requestId = useRef(0);
  const focused = useRef(false);
  const removing = useRef(new Set<string>());
  const load = useCallback(async (refresh = false) => {
    const id = ++requestId.current;
    setError('');
    if (!signedIn) {
      setItems([]);
      setLoading(false);
      setRefreshing(false);
      return;
    }
    setLoading(!refresh);
    setRefreshing(refresh);
    try {
      const r = await api.listFavorites();
      if (id !== requestId.current) return;
      setItems(r.items ?? []);
    } catch (e) {
      if (id !== requestId.current) return;
      setError(errorMessage(e));
      setItems([]);
    } finally {
      if (id === requestId.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, [api, signedIn]);

  useFocusEffect(useCallback(() => {
    focused.current = true;
    void load();
    return () => {
      focused.current = false;
      requestId.current += 1;
    };
  }, [load]));

  const removeFavorite = async (id: string) => {
    if (removing.current.has(id)) return;
    removing.current.add(id);
    try {
      await removeSavedFavorite(id);
      if (focused.current) await load();
    } catch (e) {
      toast('error', errorMessage(e) || t('favorites.updateFailed'));
    } finally {
      removing.current.delete(id);
    }
  };
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const tileW = productTileWidth();
  const cols = productGridColumns();
  const cartItems = useMemo(() => {
    const map: Record<string, number> = {};
    for (const it of cart?.items ?? []) map[it.productId] = it.quantity ?? 0;
    return map;
  }, [cart]);
  // Keep every server favourite visible. The loaded catalog is store-scoped.
  const shown = items;
  const productsByKey = useMemo(() => {
    const indexed = new Map<string, (typeof products)[number]>();
    for (const product of products) {
      const key = JSON.stringify([String(product.storeId), String(product.id)]);
      if (!indexed.has(key)) indexed.set(key, product);
    }
    return indexed;
  }, [products]);

  const addAll = async () => {
    if (addAllBusy) return;
    setAddAllBusy(true);
    try {
      const r = await api.favsToCart();
      toast('success', t('favorites.addSuccess').replace('{count}', String(r.added)));
    } catch (e) {
      toast('error', errorMessage(e));
    } finally {
      setAddAllBusy(false);
    }
  };

  return (
    <View style={styles.root}>
      <ScreenHeader
        title={t('favorites.title')}
        onBack={() => navigation.goBack()}
        right={items.length ? <AppButton title={t('favorites.addAll')} onPress={() => void addAll()} disabled={addAllBusy} /> : undefined}
      />
        <FlatList
          style={{ flex: 1 }}
          data={shown}
          key={`favs-${cols}`}
          numColumns={cols}
          columnWrapperStyle={cols > 1 ? { gap: 8 } : undefined}
          keyExtractor={(f: any) => String(f.productId)}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void load(true)} />}
          contentContainerStyle={{ flexGrow: 1 }}
          ListEmptyComponent={
            !signedIn ? <EmptyStateView kind="favorites" title={t('aux.signInTitle')} body={t('aux.signInBody')} ctaLabel={t('favorites.browse')} onCTA={() => (navigation as any).navigate('home')} /> :
            error ? <EmptyStateView kind="error" title={t('aux.loadFailed')} body={t('aux.loadFailedBody')} onCTA={() => void load()} /> : loading || refreshing ? (
              <SkeletonView
                count={4}
                blocks={[
                  { kind: 'image', widthRatio: 1, heightPx: 96 },
                  { kind: 'text', widthRatio: 0.6, heightPx: 16 },
                ]}
              />
            ) : (
              <EmptyStateView kind="favorites" title={t('favorites.emptyTitle')} body={t('favorites.emptyBody')} ctaLabel={t('favorites.browse')} onCTA={() => (navigation as any).navigate('home')} />
            )
          }
          renderItem={({ item }: { item: any }) => {
            const storeId = String(item.storeId ?? '');
            const id = String(item.productId);
            const p = productsByKey.get(JSON.stringify([storeId, id]));
            if (!p) {
              return (
                <View style={[styles.savedElsewhere, { width: tileW }]}>
                  <TouchableOpacity
                    style={{ flex: 1, minHeight: 56, justifyContent: 'center' }}
                    onPress={() => (navigation as any).navigate('productDetail', { productId: id, storeId })}
                    accessibilityRole="button"
                    accessibilityLabel={t('favorites.openItemA11y').replace('{name}', String(item.name ?? t('favorites.savedItem')))}
                  >
                    <Text style={{ color: colors.text, fontWeight: '600' }} numberOfLines={2}>
                      {item.name || t('favorites.savedItem')}
                    </Text>
                    <Text style={{ color: colors.textMuted, fontSize: 12 }}>{t('favorites.openOriginalStore')}</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={() => { void removeFavorite(id); }}
                    accessibilityRole="button"
                    accessibilityLabel={t('favorites.removeA11y').replace('{name}', String(item.name ?? t('favorites.savedItem')))}
                    style={{ minHeight: MIN_TAP_TARGET, justifyContent: 'center', paddingHorizontal: 8 }}
                  >
                    <Text style={{ color: colors.accent, fontWeight: '600' }}>{t('favorites.remove')}</Text>
                  </TouchableOpacity>
                </View>
              );
            }
            const qty = cartItems[id] ?? 0;
            return (
              <View style={{ width: tileW, marginBottom: 8 }}>
                <ProductTile
                  width={tileW}
                  product={p}
                  cartQty={qty}
                  isFavorite
                  onAdd={() => { if (storeId) void addToCart(storeId, id); }}
                  onDec={() => void adjustQty(id, -1)}
                  onInc={() => void adjustQty(id, 1)}
                  onToggleFavorite={() => { void removeFavorite(id); }}
                  onPress={() => (navigation as any).navigate('productDetail', { productId: id, storeId })}
                />
              </View>
            );
          }}
        />
    </View>
  );
}

function makeStyles(colors: ReturnType<typeof useTheme>['colors']) {
  return StyleSheet.create({
    root: { flex: 1, padding: 16, backgroundColor: colors.bgRaised, maxWidth: maxContentWidth(), alignSelf: 'center', width: '100%' },
    savedElsewhere: { width: '100%', minHeight: 72, marginBottom: 8, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', borderRadius: 12, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border, backgroundColor: colors.surface },
  });
}
