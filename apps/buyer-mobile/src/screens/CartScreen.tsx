/**
 * CartScreen — Phase 2.
 * Full cart with ProductCard rows, quantity steppers, checkout.
 */
import React, { useState, useCallback, useMemo, useRef, useEffect } from 'react';
import {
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
import { DISABLED_OPACITY } from '@faltu/web-tokens/rn';
import { useTheme } from '../theme/ThemeProvider';
import { type, MIN_TAP_TARGET } from '../theme/type';
import { useCart } from '../state/CartProvider';
import { useBuyerApi, errorMessage } from '../hooks/useBuyerApi';
import { useFeatureFlag } from '../state/ConfigProvider';
import { CartItemRow } from '../components/CartItemRow';
import { BillSummary } from '../components/BillSummary';
import { EmptyStateView } from '../components/EmptyStateView';
import { formatPaisa } from '../components/PriceText';
import { toast } from '../components/ToastContainer';
import { DialogModal } from '../components/DialogModal';
import { useSecureAuth } from '../state/SecureAuthProvider';
import { useNavigation } from '@react-navigation/native';
import { useCatalog } from '../state/CatalogContext';
import { maxContentWidth } from '../theme/adaptive';
import { useBottomChrome } from '../hooks/useBottomChrome';



export function CartScreen() {
  const { colors } = useTheme();
  const checkoutV2 = useFeatureFlag('checkout_v2');
  const [deliveryNote, setDeliveryNote] = useState('');
  const [promoCode, setPromoCode] = useState('');
  const [tipRupees, setTipRupees] = useState('');
  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [timeline, setTimeline] = useState<{ orderId: string; events: any[] } | null>(null);
  const [riderLocation, setRiderLocation] = useState<string | null>(null);
  const { cart, addToCart, setQty, removeFromCart, clearCart, reorder, loadCart, checkoutState, loadError } = useCart();
  const [lastOrder, setLastOrder] = useState<any>(null);
  const [recentOrders, setRecentOrders] = useState<any[]>([]);
  const [addresses, setAddresses] = useState<any[]>([]);
  const [reorderOpen, setReorderOpen] = useState(false);
  const [clearOpen, setClearOpen] = useState(false);
  // P2-05: track prices at load time to detect changes
  const priceSnapshotRef = useRef<Record<string, number>>({});
  // G3: snapshot once on first cart load, not on every cart change
  const priceSnapshotDoneRef = useRef(false);

  const api = useBuyerApi();
  const { token } = useSecureAuth();
  const navigation = useNavigation();
  const { stores, products } = useCatalog();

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
    void Promise.all([loadOrders(), loadCart()]).finally(() => setRefreshing(false));
  }, [loadOrders, loadCart]);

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

  const goCheckout = useCallback(() => {
    if (!token) {
      toast('info', 'Sign in to pay. Your cart is saved.');
      (navigation as any).navigate('orders');
      return;
    }
    (navigation as any).navigate('checkout', {
      promoCode,
      deliveryNote,
      tipRupees,
    });
  }, [token, navigation, promoCode, deliveryNote, tipRupees]);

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

  // Cart API returns thin lines (id + qty); merge catalog data so rows show
  // name, price and image instead of "Item 33333333 · ₹0".
  const cartLines = useMemo(
    () =>
      (cart?.items ?? []).map((line: any) => {
        const p = products.find((x: any) => String(x.id) === String(line.productId));
        return {
          ...line,
          name: line.name ?? p?.name,
          pricePaisa: line.pricePaisa ?? p?.pricePaisa,
          unitPricePaisa: line.unitPricePaisa ?? p?.pricePaisa,
          imageUrl: line.imageUrl ?? p?.imageUrl,
          weight: line.weight ?? p?.weight,
          available: line.available ?? p?.available,
          savingsPaisa: line.savingsPaisa ?? p?.savingsPaisa,
        };
      }),
    [cart, products],
  );
  const subtotalPaisa = cartLines.reduce((s: number, i: any) => s + (i.unitPricePaisa ?? 0) * (i.quantity ?? 0), 0);
  const savingsPaisa = cartLines.reduce((s: number, i: any) => s + (i.savingsPaisa ?? 0) * (i.quantity ?? 0), 0);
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

      {cartLines.length === 0 ? (
        loadError ? (
          <EmptyStateView kind="offline" onCTA={() => void loadCart()} />
        ) : (
          <EmptyStateView kind="cart" onCTA={() => (navigation as any).navigate('home')} />
        )
      ) : (
        <View accessibilityRole="list" accessibilityLabel={`Cart items, ${cartLines.length} items`}>
          {cartLines.map((item: any) => (
            <CartItemRow
              key={String(item.productId)}
              item={item}
              onPress={() => (navigation as any).navigate('home', { screen: 'productDetail', params: { productId: String(item.productId) } })}
              onDec={() => void handleSetQty(String(item.productId), Math.max(0, (item.quantity ?? 0) - 1))}
              onInc={() => void handleSetQty(String(item.productId), (item.quantity ?? 0) + 1)}
            />
          ))}
        </View>
      )}

      {cartLines.length > 0 ? (
        <BillSummary subtotalPaisa={subtotalPaisa} savingsPaisa={savingsPaisa} />
      ) : null}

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
        <TouchableOpacity
          style={styles.textBtn}
          accessibilityRole="button"
          accessibilityLabel="Order again"
          onPress={() => {
            if (cartLines.length) setReorderOpen(true);
            else void handleReorder();
          }}
        >
          <Text style={[type.label, { color: colors.textMuted }]}>Order again</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={styles.textBtn}
          accessibilityRole="button"
          accessibilityLabel="Clear cart"
          onPress={() => setClearOpen(true)}
        >
          <Text style={[type.label, { color: colors.danger }]}>Clear</Text>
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
      <DialogModal
        visible={clearOpen}
        title="Clear cart?"
        body="This removes all items from your cart."
        onClose={() => setClearOpen(false)}
        actions={[
          { label: 'Keep items', kind: 'secondary', onPress: () => {} },
          { label: 'Clear cart', kind: 'destructive', onPress: () => { void handleClearCart(); } },
        ]}
      />
    </ScrollView>

    {cartLines.length > 0 ? (
      <View
        style={[
          styles.checkoutBar,
          {
            backgroundColor: colors.surface,
            borderTopColor: colors.border,
            // clear the floating TabBar dock, otherwise it covers this CTA
            paddingBottom: bottomPad,
            maxWidth: maxContentWidth(),
          },
        ]}
      >
        <View style={{ flex: 1 }}>
          <Text style={[type.caption, { color: colors.textMuted }]}>To pay</Text>
          <Text style={[type.section, { color: colors.price }]}>{formatPaisa(subtotalPaisa)}</Text>
        </View>
        <TouchableOpacity
          style={[
            styles.checkoutBtn,
            {
              backgroundColor: colors.accent,
              opacity: loading || needMorePaisa > 0 || placing ? DISABLED_OPACITY : 1,
            },
          ]}
          disabled={loading || needMorePaisa > 0 || placing}
          accessibilityRole="button"
          accessibilityState={{ disabled: loading || needMorePaisa > 0 || placing, busy: loading || placing }}
          accessibilityLabel={`Proceed to checkout, ${formatPaisa(subtotalPaisa)}`}
          onPress={goCheckout}
        >
          <Text style={[type.bodyStrong, { color: colors.textOnAccent }]}>
            {loading || placing ? 'Placing…' : 'Proceed to checkout'}
          </Text>
          {!loading && !placing ? <Feather name="arrow-right" size={16} color={colors.textOnAccent} /> : null}
        </TouchableOpacity>
      </View>
    ) : null}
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
    fillBtnText: { color: colors.textOnAccent, fontWeight: '600', fontSize: 14 },
    textBtn: { minHeight: MIN_TAP_TARGET, justifyContent: 'center', paddingHorizontal: 4 },
    checkoutBar: {
      alignSelf: 'center',
      width: '100%',
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      paddingHorizontal: 16,
      paddingTop: 10,
      borderTopWidth: 1,
    },
    checkoutBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      minHeight: MIN_TAP_TARGET + 4,
      paddingHorizontal: 22,
      borderRadius: 12,
    },
  });
}
