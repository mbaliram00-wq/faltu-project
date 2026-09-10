/**
 * CartScreen — Phase 2.
 * Full cart with ProductCard rows, quantity steppers, checkout.
 */
import React, { useState, useCallback, useMemo, useRef, useEffect } from 'react';
import {
  Alert,
  Button,
  FlatList,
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
  // P2-05: track prices at load time to detect changes
  const priceSnapshotRef = useRef<Record<string, number>>({});
  // G3: snapshot once on first cart load, not on every cart change
  const priceSnapshotDoneRef = useRef(false);

  const api = useBuyerApi();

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
      setStatus(`Cart paid · ${full?.id?.slice(0, 8) ?? order.id.slice(0, 8)}… · ${full?.status ?? order.status}`);
    } catch (e) {
      toast('error', 'Checkout failed');
      setStatus(errorMessage(e));
    } finally {
      checkoutInFlight.current = false;
      setLoading(false);
    }
  }, [doCheckout, deliveryNote, promoCode, tipRupees, addresses, checkoutInFlight, loadCart, loadOrders, cart]);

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

  const styles = useMemo(() => makeStyles(colors), [colors]);

  return (
    <ScrollView
      style={styles.root}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
      contentContainerStyle={{ paddingBottom: 80 }}
    >
      <Text style={styles.title}>Cart ({cartLines.length})</Text>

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
      <View style={styles.row}>
        <Button title="Checkout & pay" disabled={loading} onPress={() => void checkoutCart()} />
        <Button
          title="Order again"
          color={colors.textMuted}
          onPress={() => void handleReorder()}
        />
        <Button
          title="Clear"
          color={colors.textMuted}
          onPress={() => void handleClearCart()}
        />
      </View>
      <Text style={styles.status} accessibilityLiveRegion="polite">{status}</Text>

      {checkoutState.phase === 'UNKNOWN' ? (
        <View style={[styles.row, { marginTop: 8 }]}>
          <Button
            title="Retry checkout"
            onPress={() => void checkoutCart()}
          />
          <Text style={[styles.status, { marginLeft: 8 }]}>
            {checkoutState.error ?? 'Network error — try again'}
          </Text>
        </View>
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
          <Button
            title="Close"
            color={colors.textMuted}
            onPress={() => { setTimeline(null); setRiderLocation(null); }}
          />
        </View>
      ) : null}
    </ScrollView>
  );
}

function makeStyles(colors: ReturnType<typeof useTheme>['colors']) {
  return StyleSheet.create({
    root: { flex: 1, padding: 16, backgroundColor: colors.bgRaised },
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
