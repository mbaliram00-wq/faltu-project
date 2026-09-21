/**
 * HomeScreen — Phase 2.
 * Now a thin render layer consuming HomeContext (P2-01).
 */
import React, { useMemo, useState, useEffect } from 'react';
import {
  FlatList,
  Image,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import { useTheme } from '../theme/ThemeProvider';
import { useHome } from '../state/HomeContext';
import { useCatalog } from '../state/CatalogContext';
import { loadRecentSearches } from '../state/recentSearches';
import { ServiceSwitcher } from '../components/ServiceSwitcher';
import { LocationBar } from '../components/LocationBar';
import { maxContentWidth } from '../theme/adaptive';
import { useBottomChrome } from '../hooks/useBottomChrome';
import { ProductCard } from '../components/ProductCard';
import { RestaurantCard } from '../components/RestaurantCard';
import { StickyCartBar } from '../components/StickyCartBar';
import { SkeletonView } from '../components/SkeletonView';
import type { SkeletonBlock } from '../components/SkeletonView';
import { apiBaseUrl } from '../config/apiBaseUrl';
import { useCartConflict } from '../hooks/useCartConflict';

const HOME_SKELETON_BLOCKS: SkeletonBlock[] = [
  { kind: 'heading', widthRatio: 0.5, heightPx: 28 },
  { kind: 'text', widthRatio: 0.7, heightPx: 16 },
  { kind: 'image', widthRatio: 1, heightPx: 120 },
  { kind: 'text', widthRatio: 0.9, heightPx: 16 },
  { kind: 'text', widthRatio: 0.5, heightPx: 16 },
];

export function HomeScreen() {
  const navigation = useNavigation();
  const {
    serviceMode, setServiceMode, loading, refreshing, query, setQuery,
    category, setCategory, storeId, favorites, feed, recentOrders,
    cart, cartCount, cartItems, colors, setLoading, setStatus,
    onRefresh, handleAddToCart, handleSetQty, toggleFavorite,
  } = useHome();
  const { products, categories, stores, loadProducts } = useCatalog();
  const { handleAddToCart: addWithConflict, dialog: conflictDialog } = useCartConflict(storeId);

  const styles = useMemo(() => makeStyles(colors), [colors]);
  const bottomPad = useBottomChrome(cartCount > 0);
  const [recentSearches, setRecentSearches] = useState<string[]>([]);
  const under300 = products.filter((p: { pricePaisa?: number }) => (p.pricePaisa ?? 0) <= 30000);

  useEffect(() => {
    loadRecentSearches().then(setRecentSearches);
  }, []);

  return (
    <ScrollView
      style={styles.root}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
      contentContainerStyle={{ paddingBottom: bottomPad }}
    >
      <LocationBar />
      <ServiceSwitcher active={serviceMode} onChange={setServiceMode} />

      <TouchableOpacity
        style={styles.searchRow}
        onPress={() => navigation.navigate('search' as never)}
        accessibilityLabel="Search products"
        accessibilityRole="button"
      >
        <Feather name="search" size={20} color={colors.textMuted} style={{ marginRight: 10 }} />
        <Text style={[styles.searchPlaceholder, { color: colors.textMuted }]}>Search for atta, milk, bread…</Text>
      </TouchableOpacity>

      {recentSearches.length > 0 && (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 8 }}>
          {recentSearches.slice(0, 5).map((q) => (
            <TouchableOpacity
              key={q}
              style={[styles.chip, { backgroundColor: colors.surface, borderColor: colors.border }]}
              onPress={() => setQuery(q)}
              accessibilityLabel={`Search for ${q}`}
            >
              <Text style={[styles.chipText, { color: colors.text }]}>{q}</Text>
            </TouchableOpacity>
          ))}
        </View>
      )}

      {loading && products.length === 0 && stores.length === 0 ? <SkeletonView blocks={HOME_SKELETON_BLOCKS} count={4} /> : null}

      {serviceMode === 'food' ? (
        <>
          {recentOrders.length > 0 ? (
            <TouchableOpacity
              style={[styles.searchRow, { marginBottom: 8 }]}
              onPress={() => (navigation as any).navigate('orders')}
              accessibilityRole="button"
              accessibilityLabel="Order again"
            >
              <Feather name="rotate-cw" size={16} color={colors.accent} style={{ marginRight: 8 }} />
              <Text style={[styles.searchPlaceholder, { color: colors.text }]}>Order again</Text>
            </TouchableOpacity>
          ) : null}
          <Text style={styles.section} accessibilityRole="header">Nearby</Text>
          <FlatList
            data={stores}
            scrollEnabled={false}
            keyExtractor={(s: any) => String(s.id)}
            renderItem={({ item }: { item: any }) => (
              <RestaurantCard
                store={item}
                imageUrl={item.imageUrl}
                onPress={() => (navigation as any).navigate('restaurant', { storeId: String(item.id) })}
              />
            )}
          />
        </>
      ) : (
        <>
      {products.length >= 8 && categories.length ? (
        <>
          <Text style={styles.section} accessibilityRole="header">Categories</Text>
          <FlatList
            horizontal
            showsHorizontalScrollIndicator={false}
            data={categories}
            keyExtractor={(c: { value: string }) => c.value}
            contentContainerStyle={{ paddingRight: 16, marginBottom: 8 }}
            renderItem={({ item }: { item: { value: string; count: number } }) => (
              <TouchableOpacity
                style={[
                  styles.categoryChip,
                  category === item.value ? styles.categoryChipActive : {},
                  { backgroundColor: category === item.value ? colors.accent : colors.surface, borderColor: colors.border }
                ]}
                onPress={() => {
                  setCategory(item.value);
                  if (storeId) { setLoading(true); void loadProducts(storeId, query, item.value).then(() => setStatus(`Category ${item.value}`)).catch((e) => setStatus(String(e))).finally(() => setLoading(false)); }
                }}
                accessibilityRole="button"
                accessibilityState={{ selected: category === item.value }}
                accessibilityLabel={`${item.value} ${item.count} items`}
              >
                <Text style={[styles.categoryChipText, { color: category === item.value ? colors.surface : colors.text }]}>{item.value} ({item.count})</Text>
              </TouchableOpacity>
            )}
          />
        </>
      ) : null}

      {recentOrders.length > 0 ? (
        <TouchableOpacity
          style={[styles.searchRow, { marginBottom: 8 }]}
          onPress={() => (navigation as any).navigate('orders')}
          accessibilityRole="button"
          accessibilityLabel="Buy again"
        >
          <Feather name="rotate-cw" size={16} color={colors.accent} style={{ marginRight: 8 }} />
          <Text style={[styles.searchPlaceholder, { color: colors.text }]}>Buy again</Text>
        </TouchableOpacity>
      ) : null}

      {under300.length >= 3 ? (
        <>
          <Text style={styles.section} accessibilityRole="header">Under ₹300</Text>
          <FlatList
            horizontal
            showsHorizontalScrollIndicator={false}
            data={under300.slice(0, 12)}
            keyExtractor={(item: any) => `u300-${item.id}`}
            renderItem={({ item }: { item: any }) => (
              <View style={{ width: 160, marginRight: 8 }}>
                <ProductCard
                  product={item}
                  cartQty={cartItems[String(item.id)] ?? 0}
                  isFavorite={favorites.some((f: any) => f.productId === item.id)}
                  onAdd={() => void addWithConflict(String(item.id))}
                  onDec={() => void handleSetQty(String(item.id), Math.max(0, (cartItems[String(item.id)] ?? 0) - 1))}
                  onInc={() => void handleSetQty(String(item.id), (cartItems[String(item.id)] ?? 0) + 1)}
                  onToggleFavorite={() => void toggleFavorite(String(item.id))}
                  onPress={() => (navigation as any).navigate('productDetail', { productId: String(item.id) })}
                />
              </View>
            )}
          />
        </>
      ) : null}

      <Text style={styles.section} accessibilityRole="header">Products</Text>

      <FlatList
        data={products}
        scrollEnabled={false}
        keyExtractor={(item: any) => String(item.id)}
        renderItem={({ item }: { item: any }) => (
          <ProductCard
            product={item}
            cartQty={cartItems[String(item.id)] ?? 0}
            isFavorite={favorites.some((f: any) => f.productId === item.id)}
            onAdd={() => void addWithConflict(String(item.id))}
            onDec={() => void handleSetQty(String(item.id), Math.max(0, (cartItems[String(item.id)] ?? 0) - 1))}
            onInc={() => void handleSetQty(String(item.id), (cartItems[String(item.id)] ?? 0) + 1)}
            onToggleFavorite={() => void toggleFavorite(String(item.id))}
            onPress={() => (navigation as any).navigate('productDetail', { productId: String(item.id) })}
          />
        )}
      />
        </>
      )}

      {feed && feed.sections?.some((s: any) => s.items?.length) ? (
        <>
          <Text style={styles.section} accessibilityRole="header">For you</Text>
          {(() => {
            const seen = new Set<string>();
            return feed.sections.filter((s: any) => s.items?.length).filter((section: any) => {
              const key = (section.items as { id: string }[]).map((i) => i.id).join(',');
              if (!key || seen.has(key)) return false;
              seen.add(key);
              return true;
            });
          })().map((section: any) => (
            <View key={section.id} style={{ marginBottom: 12 }}>
              <Text style={styles.muted}>{section.title}</Text>
              <FlatList
                horizontal
                showsHorizontalScrollIndicator={false}
                data={section.items}
                keyExtractor={(item: any) => String(item.id)}
                accessibilityRole="list"
                accessibilityLabel={section.title}
                renderItem={({ item: item2 }: any) => (
                  <TouchableOpacity
                    style={{ width: 120, marginRight: 8, padding: 8, borderRadius: 8, backgroundColor: colors.surface, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border }}
                    activeOpacity={0.7}
                  >
                    {item2.imageUrl ? <Image source={{ uri: apiBaseUrl() + item2.imageUrl }} style={{ width: 104, height: 64, borderRadius: 4, marginBottom: 4 }} /> : null}
                    <Text style={[styles.productName, { fontSize: 12 }]} numberOfLines={1}>{item2.name}</Text>
                    {item2.rating != null ? <Text style={styles.muted}>{item2.rating.toFixed(1)}★</Text> : null}
                  </TouchableOpacity>
                )}
              />
            </View>
          ))}
        </>
      ) : null}

      <StickyCartBar
        cartCount={cartCount}
        subtotalPaisa={cart?.items?.reduce((s: number, i: any) => s + (i.unitPricePaisa ?? 0) * i.quantity, 0) ?? 0}
        onPress={() => { navigation.navigate('cart' as never); }}
      />
      {conflictDialog}
    </ScrollView>
  );
}

function makeStyles(colors: ReturnType<typeof useTheme>['colors']) {
  return StyleSheet.create({
    root: { flex: 1, padding: 16, backgroundColor: colors.bgRaised, maxWidth: maxContentWidth(), alignSelf: 'center' },
    title: { fontSize: 22, fontWeight: '700', color: colors.text },
    muted: { color: colors.textMuted, marginTop: 4, fontSize: 13 },
    label: { marginTop: 12, fontWeight: '600', color: colors.textSecondary },
    input: { borderWidth: 1, borderColor: colors.borderStrong, borderRadius: 8, padding: 8, minHeight: 64, marginTop: 4, backgroundColor: colors.surface, color: colors.text, fontSize: 12 },
    row: { marginTop: 8, flexDirection: 'row', gap: 8, alignItems: 'flex-start' },
    status: { marginTop: 8, color: colors.statusInfo, minHeight: 20 },
    section: { marginTop: 16, marginBottom: 8, fontWeight: '700', color: colors.text },
    productName: { fontWeight: '600', color: colors.text },
    chip: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 14, borderWidth: 1 },
    chipText: { fontSize: 12 },
    searchRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 14, backgroundColor: colors.surface, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border, borderRadius: 12, marginBottom: 8 },
    searchPlaceholder: { fontSize: 16, flex: 1 },
    categoryChip: { paddingHorizontal: 16, paddingVertical: 8, borderRadius: 20, borderWidth: StyleSheet.hairlineWidth, marginRight: 8 },
    categoryChipActive: { borderWidth: 2, borderColor: colors.accent },
    categoryChipText: { fontSize: 13, fontWeight: '600' },
  });
}
