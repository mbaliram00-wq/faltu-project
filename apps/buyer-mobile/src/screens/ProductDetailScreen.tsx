/**
 * ProductDetail — full product view with hero image, details, quantity selector.
 * Product data passed via nav params (no separate API — catalog search provides it).
 */
import React, { useMemo, useState } from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { useTheme } from '../theme/ThemeProvider';
import { type, MIN_TAP_TARGET } from '../theme/type';
import { useNavigation, useRoute } from '@react-navigation/native';
import { useCart } from '../state/CartProvider';
import { useCatalog } from '../state/CatalogContext';
import { CartStepper } from '../components/CartStepper';
import { StockBadge } from '../components/StockBadge';
import { EmptyStateView } from '../components/EmptyStateView';
import { formatPaisa } from '../components/PriceText';
import { toast } from '../components/ToastContainer';
import { perUnitPrice } from '../utils/perUnitPrice';
import { maxContentWidth } from '../theme/adaptive';
import { apiBaseUrl } from '../config/apiBaseUrl';
import type { StoreProduct } from '@faltu/api-client';

export function ProductDetailScreen() {
  const { colors, radius, space } = useTheme();
  const navigation = useNavigation();
  const route = useRoute<any>();
  const { products } = useCatalog();
  const productId = route.params?.productId;
  const product: StoreProduct | null =
    route.params?.product ??
    products.find((p: any) => String(p.id) === String(productId)) ??
    null;
  const storeId: string = route.params?.storeId ?? product?.storeId ?? '';
  const { cart, addToCart, setQty } = useCart();
  const [imageFailed, setImageFailed] = useState(false);

  const cartItems = useMemo(() => {
    const map: Record<string, number> = {};
    for (const item of cart?.items ?? []) map[item.productId] = item.quantity ?? 0;
    return map;
  }, [cart]);

  const unit = product ? perUnitPrice(product.pricePaisa, product.weight ?? null, 1) : null;
  const savings = product?.savingsPaisa && product.savingsPaisa > 0;
  const cartQty = product ? cartItems[String(product.id)] ?? 0 : 0;

  const handleAdd = async () => {
    if (!product || !storeId) return;
    try {
      await addToCart(storeId, String(product.id));
    } catch {
      toast('error', 'Could not add to cart');
    }
  };
  const handleDec = async () => {
    if (!product) return;
    try {
      await setQty(String(product.id), Math.max(0, cartQty - 1));
    } catch {
      toast('error', 'Could not update quantity');
    }
  };
  const handleInc = async () => {
    if (!product) return;
    try {
      await setQty(String(product.id), cartQty + 1);
    } catch {
      toast('error', 'Could not update quantity');
    }
  };

  const styles = useMemo(() => makeStyles(colors), [colors]);

  const backBtn = (
    <TouchableOpacity
      onPress={() => navigation.goBack()}
      style={styles.backBtn}
      accessibilityRole="button"
      accessibilityLabel="Go back"
    >
      <Feather name="arrow-left" size={20} color={colors.text} />
    </TouchableOpacity>
  );

  if (!product) {
    return (
      <View style={styles.root}>
        <View style={styles.header}>{backBtn}</View>
        <EmptyStateView kind="search" onCTA={() => (navigation as any).navigate('homeMain')} />
      </View>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: colors.bgRaised }}>
    <ScrollView style={styles.root} contentContainerStyle={[styles.scrollContent, { paddingBottom: 120 }]}>
      <View style={styles.header}>{backBtn}</View>

      {product.imageUrl && !imageFailed ? (
        <Image
          source={{ uri: apiBaseUrl() + product.imageUrl }}
          style={[styles.hero, { backgroundColor: colors.skeletonBase, borderRadius: radius.lg }]}
          contentFit="cover"
          onError={() => setImageFailed(true)}
          accessibilityLabel={product.name}
        />
      ) : (
        <View style={[styles.hero, styles.heroPlaceholder, { backgroundColor: colors.skeletonBase, borderRadius: radius.lg }]}>
          <Feather name="image" size={48} color={colors.textMuted} />
        </View>
      )}

      <View style={[styles.info, { padding: space.md, gap: space.xs }]}>
        <Text style={[type.title, { color: colors.text }]} accessibilityLabel={product.name}>{product.name}</Text>
        {product.brand ? <Text style={[type.body, { color: colors.textMuted }]}>{product.brand}</Text> : null}
        {product.weight ? <Text style={[type.caption, { color: colors.textMuted }]}>{product.weight}</Text> : null}

        <View style={styles.priceRow}>
          <Text style={[type.display, { color: colors.price }]} accessibilityLabel={`Price ${formatPaisa(product.pricePaisa)}`}>{formatPaisa(product.pricePaisa)}</Text>
          {unit ? <Text style={[type.caption, { color: colors.textMuted }]}>{unit.label}</Text> : null}
          {savings ? <Text style={[type.caption, { color: colors.priceSavings }]}>Save {formatPaisa(product.savingsPaisa!)}</Text> : null}
        </View>

        {product.available != null ? <StockBadge stock={product.available} /> : null}

        {product.description ? <Text style={[type.body, { color: colors.textSecondary, marginTop: space.xs }]}>{product.description}</Text> : null}

      </View>
    </ScrollView>

    <View
      style={[
        styles.stickyBar,
        {
          backgroundColor: colors.surface,
          borderTopColor: colors.border,
          paddingBottom: 8,
          maxWidth: maxContentWidth(),
        },
      ]}
    >
      <View style={{ flex: 1 }}>
        <Text style={[type.caption, { color: colors.textMuted }]}>Price</Text>
        <Text style={[type.section, { color: colors.price }]}>{formatPaisa(product.pricePaisa)}</Text>
      </View>
      <CartStepper
        cartQty={cartQty}
        available={product.available}
        onAdd={() => void handleAdd()}
        onDec={() => void handleDec()}
        onInc={() => void handleInc()}
      />
    </View>
    </View>
  );
}

function makeStyles(colors: ReturnType<typeof useTheme>['colors']) {
  return StyleSheet.create({
    root: { flex: 1, backgroundColor: colors.bgRaised, maxWidth: maxContentWidth(), alignSelf: 'center', width: '100%' },
    header: { paddingHorizontal: 4 },
    backBtn: { width: MIN_TAP_TARGET, height: MIN_TAP_TARGET, alignItems: 'center', justifyContent: 'center' },
    hero: { width: '100%', height: 240 },
    info: {},
    priceRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 4 },
    scrollContent: {},
    heroPlaceholder: { alignItems: 'center', justifyContent: 'center' },
    stickyBar: {
      alignSelf: 'center',
      width: '100%',
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      paddingHorizontal: 16,
      paddingTop: 10,
      borderTopWidth: 1,
    },
  });
}
