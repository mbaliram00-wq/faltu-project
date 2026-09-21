/**
 * CartScreen — Phase 2.
 * Full cart with ProductCard rows, quantity steppers, checkout.
 */
import React, { useState, useCallback, useMemo, useRef, useEffect } from 'react';
import {
  FlatList,
  KeyboardAvoidingView,
  Platform,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useTheme } from '../theme/ThemeProvider';
import { useCart } from '../state/CartProvider';
import { useBuyerApi, errorMessage } from '../hooks/useBuyerApi';
import { useFeatureFlag } from '../state/ConfigProvider';
import { requireBiometric } from '../infrastructure/biometric';
import { ProductCard } from '../components/ProductCard';
import { EmptyStateView } from '../components/EmptyStateView';
import { formatPaisa } from '../components/PriceText';
import { toast } from '../components/ToastContainer';
import { DialogModal } from '../components/DialogModal';
import { useSecureAuth } from '../state/SecureAuthProvider';
import { useNavigation } from '@react-navigation/native';
import { useCatalog } from '../state/CatalogContext';
import { maxContentWidth } from '../theme/adaptive';
import { useBottomChrome } from '../hooks/useBottomChrome';
import type { StoreProduct } from '@faltu/api-client';



export function CartScreen() {
  const { colors } = useTheme();
  const { checkout: doCheckout } = useCart();
  const checkoutV2 = useFeatureFlag('checkout_v2');
  const [deliveryNote, setDeliveryNote] = useState('');
  const [promoCode, setPromoCode] = useState('');
  const [tipRupees, setTipRupees] = useState('');
  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [timeline, setTimeline] = useState<{ orderId: string; events: any[] } | null>(null);
  const [riderLocation, setRiderLocation] = useState<string | null>(null);
  const { cart, addToCart, setQty, removeFromCart, clearCart, reorder, loadCart, checkoutState } = useCart();
  const [lastOrder, setLastOrder] = useState<any>(null);
  const [recentOrders, setRecentOrders] = useState<any[]>([]);
  const [addresses, setAddresses] = useState<any[]>([]);
  const [reorderOpen, setReorderOpen] = useState(false);
  // P2-05: track prices at load time to detect changes
  const priceSnapshotRef = useRef<Record<string, number>>({});
  // G3: snapshot once on first cart load, not on every cart change
  const priceSnapshotDoneRef = useRef(false);

  const api = useBuyerApi();
  const { token } = useSecureAuth();
  const navigation = useNavigation();
  const { stores } = useCatalog();

  const checkoutInFlight = useMemo(() => ({ current: false }), []);

  // G3: snapshot prices once on first cart load only
  useEffect(() => {
    if (priceSnapshotDoneRef.current) return;
    const items = cart?.items ?? [];
    if (items.length === 0) return;
    const snapshot: Record<string, number> = {};
    for (const item of items) {
      snapshot[item.productId] = item.unitPricePaisa ?? 0;
    }
    priceSnapshotRef.current = snapshot;
    priceSnapshotDoneRef.current = true;
  }, [cart]);

  const loadOrders = useCallback(async () => {
    try {
      const o = await api.loadOrders();
      setRecentOrders(o);
      if (o[0]) setLastOrder(o[0]);
    } catch { setRecentOrders([]); }
    try {
      const r = await api.listDeliveryPins();
      setAddresses(r.items ?? []);
    } catch { /* ignore */ }
  }, [api]);

  const onRefresh = useCallback(() => {
    setRefreshing(true);
    void Promise.all([loadOrders()]).finally(() => setRefreshing(false));
  }, [loadOrders]);

  const handleSetQty = useCallback(
    async (productId: string, next: number) => {
      // P2-04: client-side stock cap — max 99 per item
      if (next > 99) {
        toast('info', 'Maximum 99 per item');
        return;
      }
      try {
        await setQty(productId, Math.min(Math.max(next, 0), 99));
        setStatus(next === 0 ? 'Removed from cart' : `Qty → ${next}`);
      } catch (e) {
        setStatus(errorMessage(e));
      }
    },
    [setQty],
  );

  const handleRemoveFromCart = useCallback(
    async (productId: string) => {
      try {
        await removeFromCart(productId);
        setStatus('Removed from cart');
      } catch (e) {
        setStatus(errorMessage(e));
      }
    },
    [removeFromCart],
  );

  const handleClearCart = useCallback(async () => {
    try {
      await clearCart();
      toast('info', 'Cart cleared');
    } catch (e) {
      toast('error', 'Failed to clear cart');
      setStatus(errorMessage(e));
    }
  }, [clearCart]);

  const handleReorder = useCallback(
    async (orderId?: string) => {
      try {
        await reorder(orderId);
        toast('success', 'Reordered!');
      } catch (e) {
        toast('error', 'Reorder failed');
        setStatus(errorMessage(e));
      }
    },
    [reorder],
  );

  const checkoutCart = useCallback(async () => {
    if (checkoutInFlight.current) return;
    if (!token) {
      toast('info', 'Sign in to pay. Your cart is saved.');
      (navigation as any).navigate('orders');
      return;
    }
    // P3-05: biometric gate before checkout
    const authed = await requireBiometric('Authenticate to checkout');
    if (!authed) { toast('info', 'Checkout cancelled'); return; }
    // P2-05: detect price changes since load
    const items = cart?.items ?? [];
    const priceChanged = items.some((item: any) => {
      const snap = priceSnapshotRef.current[item.productId];
      return snap !== undefined && snap !== (item.unitPricePaisa ?? 0);
    });
    if (priceChanged) {
      toast('info', 'Prices changed since load — reviewing cart');
      return;
    }
    checkoutInFlight.current = true;
    setLoading(true);
    try {
      const tip = Math.min(Math.max(Math.round(Number(tipRupees) * 100) || 0, 0), 50_000);
      const order = await doCheckout({
        citySlug: cart?.storeId ?? '',
        ...(deliveryNote.trim() ? { deliveryNote: deliveryNote.trim() } : {}),
        ...(promoCode.trim() ? { promoCode: promoCode.trim() } : {}),
        ...(tip > 0 ? { tipPaisa: tip } : {}),
        ...(addresses[0] ? { lat: addresses[0].lat, lng: addresses[0].lng } : {}),
      });
      const full = await api.getOrderById(order.id).catch(() => order);
      setLastOrder(full);
      await Promise.all([loadCart(), loadOrders()]);
      toast('success', 'Order placed!');
      setStatus(`Cart paid · ${full?.status ?? order.status}`);
      (navigation as any).navigate('orders', { screen: 'orderDetail', params: { orderId: order.id } });
    } catch (e) {
      toast('error', 'Payment failed. Your cart is safe.');
      setStatus(errorMessage(e));
    } finally {
      checkoutInFlight.current = false;
      setLoading(false);
    }
  }, [doCheckout, deliveryNote, promoCode, tipRupees, addresses, checkoutInFlight, loadCart, loadOrders, cart, token, api, navigation]);

  const track = useCallback(
    async (orderId: string) => {
      try {
        const tl = await api.track(orderId);
        setTimeline({ orderId, events: tl.events });
      } catch (e) {
        setStatus(errorMessage(e));
      }
    },
    [api],
  );

  const cartLines = cart?.items ?? [];
  const subtotalPaisa = cartLines.reduce((s: number, i: any) => s + (i.unitPricePaisa ?? 0) * (i.quantity ?? 0), 0);
  const cartStore = stores.find((s: any) => String(s.id) === String(cart?.storeId));
  const minOrderPaisa = cartStore?.minOrderPaisa ?? 0;
  const needMorePaisa = minOrderPaisa > 0 ? Math.max(0, minOrderPaisa - subtotalPaisa) : 0;

  const styles = useMemo(() => makeStyles(colors), [colors]);
  const bottomPad = useBottomChrome(false);
  const placing = checkoutState.phase === 'CHECKING_OUT' || checkoutState.phase === 'PAYMENT_PENDING';

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
    <ScrollView
      style={styles.root}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
      contentContainerStyle={{ paddingBottom: bottomPad }}
      keyboardShouldPersistTaps="handled"
    >
      <Text style={styles.title}>Cart ({cartLines.length})</Text>

      {(checkoutState.phase === 'FAILED' || checkoutState.phase === 'UNKNOWN') ? (
        <Text style={styles.status}>Payment didn’t go through. Your cart is safe.</Text>
      ) : checkoutState.phase === 'CHECKING_OUT' || checkoutState.phase === 'PAYMENT_PENDING' || checkoutState.phase === 'CONFIRMING' ? (
        <Text style={styles.status}>Placing order…</Text>
      ) : null}
      {needMorePaisa > 0 ? (
        <Text style={styles.status}>Add {formatPaisa(needMorePaisa)} more to meet the minimum order.</Text>
      ) : null}

      <FlatList
        style={{ maxHeight: 400 }}
        scrollEnabled={false}
        data={cartLines}
        keyExtractor={(i: any) => String(i.productId)}
        accessibilityRole="list"
        accessibilityLabel={`Cart items, ${cartLines.length} items`}
        ListEmptyComponent={<EmptyStateView kind="cart" />}
        renderItem={({ item }: { item: any }) => {
          const product: StoreProduct = {
            id: item.productId,
            storeId: item.storeId ?? '',
            name: item.name ?? `Item ${String(item.productId).slice(0, 8)}`,
            pricePaisa: item.pricePaisa ?? 0,
            available: item.available ?? true,
            imageUrl: item.imageUrl,
            weight: item.weight,
            category: item.category,
            veg: item.veg,
            description: item.description,
            deliveryTime: item.deliveryTime,
            rating: item.rating,
            ordersCount: item.ordersCount,
            savingsPaisa: item.savingsPaisa,
            brand: item.brand,
          };
          return (
            <ProductCard
              product={product}
              cartQty={item.quantity ?? 0}
              isFavorite={false}
              onAdd={() => void handleSetQty(String(item.productId), (item.quantity ?? 0) + 1)}
              onDec={() => void handleSetQty(String(item.productId), Math.max(0, (item.quantity ?? 0) - 1))}
              onInc={() => void handleSetQty(String(item.productId), (item.quantity ?? 0) + 1)}
              onToggleFavorite={() => {}}
            />
          );
        }}
      />

      <TextInput
        style={styles.input}
        placeholder="Delivery note (optional)"
        value={deliveryNote}
        onChangeText={setDeliveryNote}
        placeholderTextColor={colors.textMuted}
        accessibilityLabel="Delivery note"
      />
      <View style={styles.row}>
        <TextInput
          style={[styles.input, { flex: 1 }]}
          placeholder="Promo code"
          value={promoCode}
          onChangeText={setPromoCode}
          placeholderTextColor={colors.textMuted}
          accessibilityLabel="Promo code"
        />
        <TextInput
          style={[styles.input, { flex: 1 }]}
          placeholder="Tip ₹"
          keyboardType="numeric"
          value={tipRupees}
          onChangeText={setTipRupees}
          placeholderTextColor={colors.textMuted}
          accessibilityLabel="Tip amount in rupees"
        />
      </View>
      <TouchableOpacity
        style={[styles.fillBtn, { backgroundColor: colors.accent, marginTop: 12, minHeight: 44, justifyContent: 'center' }]}
        disabled={loading || cartLines.length === 0 || needMorePaisa > 0 || placing}
        accessibilityRole="button"
        accessibilityState={{ disabled: loading || cartLines.length === 0 || needMorePaisa > 0 || placing, busy: loading || placing }}
        accessibilityLabel="Place order"
        onPress={() => void checkoutCart()}
      >
        <Text style={styles.fillBtnText}>{loading || placing ? 'Placing…' : 'Place order'}</Text>
      </TouchableOpacity>
      <View style={styles.row}>
        <TouchableOpacity onPress={() => {
          if (cartLines.length) setReorderOpen(true);
          else void handleReorder();
        }}>
          <Text style={{ color: colors.textMuted, fontWeight: '600' }}>Order again</Text>
        </TouchableOpacity>
        <TouchableOpacity onPress={() => void handleClearCart()}>
          <Text style={{ color: colors.danger, fontWeight: '600' }}>Clear</Text>
        </TouchableOpacity>
      </View>

      {timeline ? (
        <View style={styles.card}>
          <Text style={styles.section} accessibilityRole="header">Timeline {String(timeline.orderId).slice(0, 8)}…</Text>
          {timeline.events.map((ev: any) => (
            <Text key={`${ev.toStatus}-${ev.createdAt}`} style={styles.mono}>
              {ev.toStatus} · {new Date(ev.createdAt).toLocaleString()}
              {ev.note ? ` · ${ev.note}` : ''}
            </Text>
          ))}
          {lastOrder && ['IN_TRANSIT', 'PICKED_UP'].includes(String(lastOrder.status)) ? (
            <View style={{ marginTop: 4 }}>
              {!riderLocation ? (
                <TouchableOpacity
                  style={[styles.fillBtn, { backgroundColor: colors.accent, marginTop: 4 }]}
                  activeOpacity={0.7}
                  onPress={async () => {
                    try {
                      const assignment = await api.getDispatchAssignment(String(lastOrder.id));
                      if (assignment?.riderId) {
                        const loc = await api.getDispatchLocation(assignment.riderId);
                        setRiderLocation(`${loc.lat.toFixed(4)}, ${loc.lng.toFixed(4)}`);
                      }
                    } catch { setRiderLocation(' unavailable'); }
                  }}
                >
                  <Text style={styles.fillBtnText}>Load rider</Text>
                </TouchableOpacity>
              ) : (
                <Text style={styles.muted}>Rider: {riderLocation}</Text>
              )}
            </View>
          ) : null}
          <TouchableOpacity onPress={() => { setTimeline(null); setRiderLocation(null); }}>
            <Text style={{ color: colors.textMuted, fontWeight: '600' }}>Close</Text>
          </TouchableOpacity>
        </View>
      ) : null}
      <DialogModal
        visible={reorderOpen}
        title="Replace cart?"
        body="This replaces your current cart with the previous order."
        onClose={() => setReorderOpen(false)}
        actions={[
          { label: 'Cancel', kind: 'secondary', onPress: () => {} },
          { label: 'Replace', kind: 'destructive', onPress: () => { void handleReorder(); } },
        ]}
      />
    </ScrollView>
    </KeyboardAvoidingView>
  );
}

function makeStyles(colors: ReturnType<typeof useTheme>['colors']) {
  return StyleSheet.create({
    root: { flex: 1, padding: 16, backgroundColor: colors.bgRaised, maxWidth: maxContentWidth(), alignSelf: 'center', width: '100%' },
    title: { fontSize: 22, fontWeight: '700', color: colors.text, marginBottom: 12 },
    muted: { color: colors.textMuted, fontSize: 13 },
    mono: { fontWeight: '600', color: colors.text, fontFamily: 'monospace', fontSize: 12 },
    label: { marginTop: 12, fontWeight: '600', color: colors.textSecondary },
    input: {
      borderWidth: 1, borderColor: colors.borderStrong, borderRadius: 8, padding: 8,
      minHeight: 40, marginTop: 4, backgroundColor: colors.surface, color: colors.text, fontSize: 12,
    },
    row: { marginTop: 8, flexDirection: 'row', gap: 8, alignItems: 'center' },
    status: { marginTop: 8, color: colors.statusInfo, fontSize: 12 },
    section: { marginTop: 8, fontWeight: '700', color: colors.text },
    card: {
      flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 10,
      borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border,
    },
    fillBtn: { borderRadius: 8, paddingVertical: 8, paddingHorizontal: 12, alignItems: 'center' },
    fillBtnText: { color: colors.textOnAccent, fontWeight: '600', fontSize: 12 },
    empty: { alignItems: 'center', justifyContent: 'center', paddingVertical: 32, gap: 8 },
  });
}
