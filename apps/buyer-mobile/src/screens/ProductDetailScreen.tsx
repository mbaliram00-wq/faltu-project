/**
 * ProductDetail — full product view with hero image, details, quantity selector.
 * Product data passed via nav params (no separate API — catalog search provides it).
 */
import React, { useMemo } from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { useTheme } from '../theme/ThemeProvider';
import { useNavigation, useRoute } from '@react-navigation/native';
import { useCart } from '../state/CartProvider';
import { CartStepper } from '../components/CartStepper';
import { StockBadge } from '../components/StockBadge';
import { formatPaisa } from '../components/PriceText';
import { perUnitPrice } from '../utils/perUnitPrice';
import { apiBaseUrl } from '../config/apiBaseUrl';
import type { StoreProduct } from '@faltu/api-client';

export function ProductDetailScreen() {
  const { colors } = useTheme();
  const navigation = useNavigation();
  const route = useRoute<any>();
  const product: StoreProduct | null = route.params?.product ?? null;
  const storeId: string = route.params?.storeId ?? product?.storeId ?? '';
  const { cart, addToCart, setQty } = useCart();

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
    await addToCart(storeId, String(product.id));
  };
  const handleDec = async () => {
    if (!product) return;
    await setQty(String(product.id), Math.max(0, cartQty - 1));
  };
  const handleInc = async () => {
    if (!product) return;
    await setQty(String(product.id), cartQty + 1);
  };

  const styles = useMemo(() => makeStyles(colors), [colors]);

  if (!product) {
    return (
      <View style={styles.root}>
        <TouchableOpacity onPress={() => navigation.goBack()} accessibilityRole="button" accessibilityLabel="Go back">
          <Feather name="arrow-left" size={20} color={colors.text} />
        </TouchableOpacity>
        <Text style={[styles.muted, styles.mutedTop]}>Product not found</Text>
      </View>
    );
  }

  return (
    <ScrollView style={styles.root} contentContainerStyle={styles.scrollContent}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => navigation.goBack()} accessibilityRole="button" accessibilityLabel="Go back">
          <Feather name="arrow-left" size={20} color={colors.text} />
        </TouchableOpacity>
      </View>

      {product.imageUrl ? (
        <Image
          source={{ uri: apiBaseUrl() + product.imageUrl }}
          style={[styles.hero, { backgroundColor: colors.skeletonBase }]}
          contentFit="cover"
          accessibilityLabel={product.name}
        />
      ) : (
        <View style={[styles.hero, styles.heroPlaceholder, { backgroundColor: colors.skeletonBase }]}>
          <Feather name="image" size={48} color={colors.textMuted} />
        </View>
      )}

      <View style={styles.info}>
        <Text style={styles.name} accessibilityLabel={product.name}>{product.name}</Text>
        {product.brand ? <Text style={styles.brand}>{product.brand}</Text> : null}
        {product.weight ? <Text style={styles.weight}>{product.weight}</Text> : null}

        <View style={styles.priceRow}>
          <Text style={styles.price} accessibilityLabel={`Price ${formatPaisa(product.pricePaisa)}`}>{formatPaisa(product.pricePaisa)}</Text>
          {unit ? <Text style={styles.unit}>{unit.label}</Text> : null}
          {savings ? <Text style={styles.savings}>Save {formatPaisa(product.savingsPaisa!)}</Text> : null}
        </View>

        {product.available != null ? <StockBadge stock={product.available} /> : null}

        {product.description ? <Text style={styles.desc}>{product.description}</Text> : null}

        <View style={styles.stepperRow}>
          <CartStepper
            cartQty={cartQty}
            available={product.available}
            onAdd={handleAdd}
            onDec={handleDec}
            onInc={handleInc}
          />
        </View>
      </View>
    </ScrollView>
  );
}

function makeStyles(colors: ReturnType<typeof useTheme>['colors']) {
  return StyleSheet.create({
    root: { flex: 1, backgroundColor: colors.bgRaised },
    header: { padding: 16 },
    hero: { width: '100%', height: 240 },
    info: { padding: 16, gap: 8 },
    name: { fontSize: 20, fontWeight: '700', color: colors.text },
    brand: { fontSize: 14, color: colors.textMuted },
    weight: { fontSize: 13, color: colors.textMuted },
    priceRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 4 },
    price: { fontSize: 22, fontWeight: '700', color: colors.text },
    unit: { fontSize: 13, color: colors.textMuted },
    savings: { fontSize: 13, fontWeight: '600', color: colors.statusSuccess },
    desc: { fontSize: 14, color: colors.textSecondary, lineHeight: 20, marginTop: 8 },
    stepperRow: { marginTop: 12 },
    muted: { color: colors.textMuted, fontSize: 14 },
    mutedTop: { marginTop: 16 },
    scrollContent: { paddingBottom: 40 },
    heroPlaceholder: { alignItems: 'center', justifyContent: 'center' },
  });
}
