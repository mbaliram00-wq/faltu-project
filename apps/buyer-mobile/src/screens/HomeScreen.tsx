/**
 * HomeScreen — Phase 2.
 * Now a thin render layer consuming HomeContext (P2-01).
 */
import React, { useMemo, useState, useEffect } from 'react';
import {
  Button,
  FlatList,
  Image,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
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
import { maxContentWidth } from '../theme/adaptive';
import { ProductCard } from '../components/ProductCard';
import { StickyCartBar } from '../components/StickyCartBar';
import { BottomSheet } from '../components/BottomSheet';
import { SkeletonView } from '../components/SkeletonView';
import type { SkeletonBlock } from '../components/SkeletonView';
import { apiBaseUrl } from '../config/apiBaseUrl';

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
    serviceMode, setServiceMode, status, loading, refreshing, query, setQuery,
    category, setCategory, storeId, setStoreId, citySlug, setCitySlug,
    cities, favorites, feed,
    selectedProduct, setSelectedProduct, selectedStore, setSelectedStore,
    cart, cartCount, cartItems, api, colors, isDark, setLoading, setStatus,
    onRefresh, handleAddToCart, handleSetQty, toggleFavorite, load,
  } = useHome();
  const { products, categories, searchBackend, loadProducts } = useCatalog();

  const styles = useMemo(() => makeStyles(colors), [colors]);
  const [recentSearches, setRecentSearches] = useState<string[]>([]);

  useEffect(() => {
    loadRecentSearches().then(setRecentSearches);
  }, []);

  return (
    <ScrollView
      style={styles.root}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
      contentContainerStyle={{ paddingBottom: 80 }}
    >
      <Text style={styles.title}>Faltu Buyer</Text>
      <Text style={styles.muted}>Stage 1 Expo · {apiBaseUrl()}</Text>

      <ServiceSwitcher active={serviceMode} onChange={setServiceMode} />

      <Text style={styles.label}>Search products</Text>
      <TextInput
        style={[styles.input, { minHeight: 40 }]}
        value={query}
        onChangeText={setQuery}
        placeholder="name…"
        autoCapitalize="none"
        placeholderTextColor={colors.textMuted}
        accessibilityLabel="Search products by name"
        accessibilityRole="search"
      />
      {recentSearches.length > 0 && (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 8 }}>
          {recentSearches.slice(0, 5).map((q) => (
            <TouchableOpacity
              key={q}
              style={[styles.chip, { backgroundColor: colors.surfaceLow, borderColor: colors.border }]}
              onPress={() => setQuery(q)}
              accessibilityLabel={`Search for ${q}`}
            >
              <Text style={[styles.chipText, { color: colors.text }]}>{q}</Text>
            </TouchableOpacity>
          ))}
        </View>
      )}
      <View style={styles.row}>
        <Button
          title="Search"
          onPress={() => { setLoading(true); void load().finally(() => setLoading(false)); }}
        />
      </View>

      {loading && products.length === 0 ? <SkeletonView blocks={HOME_SKELETON_BLOCKS} count={4} /> : null}
      <Text style={styles.status} accessibilityLiveRegion="polite">{status}</Text>

      {cities.length ? (
        <>
          <Text style={styles.section} accessibilityRole="header">City ({citySlug})</Text>
          <View style={[styles.row, { flexWrap: 'wrap', gap: 6 }]}>
            {cities.map((c) => (
              <Button
                key={c.slug}
                title={`${c.name} · ${c.deliveryFeePaisa}p`}
                color={citySlug === c.slug ? undefined : colors.textMuted}
                onPress={() => {
                  setCitySlug(c.slug);
                  const sid = c.defaultStoreId ? String(c.defaultStoreId) : storeId;
                  setStoreId(sid);
                  setLoading(true);
                  void loadProducts(sid, query, category)
                    .then((r) => setStatus(`${c.name}: fee ${c.deliveryFeePaisa}p · SLA ${c.slaMinutes}m · free above ${c.freeDeliveryAbovePaisa}${r.backend ? ` · ${r.backend}` : ''}`))
                    .catch((e) => setStatus(String(e)))
                    .finally(() => setLoading(false));
                }}
              />
            ))}
          </View>
        </>
      ) : null}

      <Text style={styles.section} accessibilityRole="header">
        Products {storeId ? `(store ${storeId.slice(0, 8)}…)` : ''}
        {searchBackend ? ` · ${searchBackend}` : ''}
        {cartCount > 0 ? ` · cart ${cartCount}` : ''}
      </Text>

      {categories.length ? (
        <View style={[styles.row, { flexWrap: 'wrap', gap: 6, marginBottom: 8 }]}>
          <Button
            title="All"
            color={category ? colors.textMuted : undefined}
            onPress={() => {
              setCategory('');
              if (storeId) { setLoading(true); void loadProducts(storeId, query, '').then(() => setStatus('All categories')).catch((e) => setStatus(String(e))).finally(() => setLoading(false)); }
            }}
          />
          {categories.map((c) => (
            <Button
              key={c.value}
              title={`${c.value} (${c.count})`}
              color={category === c.value ? undefined : colors.textMuted}
              onPress={() => {
                setCategory(c.value);
                if (storeId) { setLoading(true); void loadProducts(storeId, query, c.value).then(() => setStatus(`Category ${c.value}`)).catch((e) => setStatus(String(e))).finally(() => setLoading(false)); }
              }}
            />
          ))}
        </View>
      ) : null}

      <FlatList
        data={products}
        scrollEnabled={false}
        keyExtractor={(item: any) => String(item.id)}
        renderItem={({ item }: { item: any }) => (
          <ProductCard
            product={item}
            cartQty={cartItems[String(item.id)] ?? 0}
            isFavorite={favorites.some((f: any) => f.productId === item.id)}
            onAdd={() => void handleAddToCart(String(item.id))}
            onDec={() => void handleSetQty(String(item.id), Math.max(0, (cartItems[String(item.id)] ?? 0) - 1))}
            onInc={() => void handleSetQty(String(item.id), (cartItems[String(item.id)] ?? 0) + 1)}
            onToggleFavorite={() => void toggleFavorite(String(item.id))}
          />
        )}
      />

      {feed && feed.sections.length > 0 ? (
        <>
          <Text style={styles.section} accessibilityRole="header">For you</Text>
          {feed.sections.map((section: any) => (
            <View key={section.id} style={{ marginBottom: 12 }}>
              <Text style={styles.muted}>{section.emoji} {section.title}</Text>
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

      <BottomSheet visible={selectedProduct != null} onClose={() => setSelectedProduct(null)} title={selectedProduct?.name}>
        {selectedProduct ? (
          <View style={{ gap: 12 }}>
            <ProductCard
              product={selectedProduct}
              cartQty={cartItems[String(selectedProduct.id)] ?? 0}
              isFavorite={favorites.some((f: any) => f.productId === selectedProduct.id)}
              onAdd={() => void handleAddToCart(String(selectedProduct.id))}
              onDec={() => void handleSetQty(String(selectedProduct.id), Math.max(0, (cartItems[String(selectedProduct.id)] ?? 0) - 1))}
              onInc={() => void handleSetQty(String(selectedProduct.id), (cartItems[String(selectedProduct.id)] ?? 0) + 1)}
              onToggleFavorite={() => void toggleFavorite(String(selectedProduct.id))}
            />
            {selectedProduct.description ? <Text style={{ color: colors.textTertiary, fontSize: 14 }}>{selectedProduct.description}</Text> : null}
          </View>
        ) : null}
      </BottomSheet>

      <BottomSheet visible={selectedStore != null} onClose={() => setSelectedStore(null)} title={selectedStore?.name}>
        {selectedStore ? (
          <View style={{ gap: 12 }}>
            <Text style={{ color: colors.textMuted, fontSize: 13 }}>
              {selectedStore.cuisine ? `${selectedStore.cuisine} · ` : ''}
              {selectedStore.rating?.average != null ? `★ ${selectedStore.rating.average.toFixed(1)} ` : ''}
              {selectedStore.prepMinutes ? `· ${selectedStore.prepMinutes} min` : ''}
            </Text>
            {selectedStore.minOrderPaisa != null ? <Text style={{ color: colors.text, fontSize: 14 }}>Min order: ₹{(selectedStore.minOrderPaisa / 100).toFixed(0)}</Text> : null}
            {selectedStore.deliveryFeePaisa != null ? <Text style={{ color: colors.text, fontSize: 14 }}>Delivery: ₹{(selectedStore.deliveryFeePaisa / 100).toFixed(0)}</Text> : null}
            {selectedStore.freeDeliveryAbovePaisa != null ? <Text style={{ color: colors.textMuted, fontSize: 13 }}>Free delivery above ₹{(selectedStore.freeDeliveryAbovePaisa / 100).toFixed(0)}</Text> : null}
            <Button
              title={`Browse ${selectedStore.name}`}
              onPress={() => {
                setStoreId(String(selectedStore.id));
                setLoading(true);
                setSelectedStore(null);
                void loadProducts(String(selectedStore.id), query, category)
                  .then(() => setStatus(`Store: ${selectedStore.name}`))
                  .catch((e) => setStatus(String(e)))
                  .finally(() => setLoading(false));
              }}
            />
          </View>
        ) : null}
      </BottomSheet>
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
  });
}
