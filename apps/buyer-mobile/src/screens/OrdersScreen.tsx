/**
 * OrdersScreen — Phase 2.
 * useAuth token, useToast feedback, SkeletonView loading, DialogModal cancel,
 * TrackingTimelineView for active orders.
 *
 * AD-02/03: orders list + pagination moved to OrdersContext.
 * Per-order detail state (expanded, payment, returns, rating, tip, timeline)
 * stays in component — loaded on demand per order.
 */
import React, { useState, useCallback, useMemo } from 'react';
import {
  Alert,
  FlatList,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
  Dimensions,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useTheme } from '../theme/ThemeProvider';
import { useBuyerApi, errorMessage } from '../hooks/useBuyerApi';
import { getCachedOrders, setCachedOrders } from '../state/recentOrdersCache';
import { useOrders } from '../state/OrdersContext';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { fmtWindow } from '@faltu/utils/ui';
import { SkeletonView } from '../components/SkeletonView';
import { DialogModal } from '../components/DialogModal';
import { TrackingTimelineView, trackingTimeline } from '../components/TrackingTimelineView';
import type { SkeletonBlock } from '../components/SkeletonView';
import { toast } from '../components/ToastContainer';
import { AppButton } from '../components/AppButton';
import { EmptyStateView } from '../components/EmptyStateView';
import { formatPaisa } from '../components/PriceText';
import { maxContentWidth } from '../theme/adaptive';
import { useBottomChrome } from '../hooks/useBottomChrome';
import { useHome } from '../state/HomeContext';
import type { Order } from '@faltu/api-client';

const ORDER_SKELETON_BLOCKS: SkeletonBlock[] = [
  { kind: 'heading', widthRatio: 0.6, heightPx: 24 },
  { kind: 'divider', widthRatio: 1, heightPx: 1 },
  { kind: 'text', widthRatio: 0.8, heightPx: 16 },
  { kind: 'text', widthRatio: 0.5, heightPx: 16 },
  { kind: 'button', widthRatio: 0.4, heightPx: 44 },
];

const RETURN_CODES = ['DAMAGED', 'WRONG_ITEM', 'EXPIRED', 'QUALITY', 'OTHER'] as const;
const RATEABLE = new Set(['DELIVERED', 'RETURN_REQUESTED', 'RETURNED', 'SETTLEMENT_PENDING', 'SETTLED']);

export function OrdersScreen() {
  const { colors } = useTheme();
  const navigation = useNavigation();
  const screenHeight = Dimensions.get('window').height;
  const api = useBuyerApi();
  const { orders, refreshing, hasMore, loadingMore, load, refresh, loadMore } = useOrders();
  const { serviceMode } = useHome();
  const againLabel = serviceMode === 'grocery' ? 'Buy again' : 'Order again';

  const [expandedOrder, setExpandedOrder] = useState<string | null>(null);
  const [orderPayments, setOrderPayments] = useState<Record<string, any>>({});
  const [orderReturns, setOrderReturns] = useState<Record<string, any>>({});
  const [ratingStars, setRatingStars] = useState<Record<string, number>>({});
  const [cancelTarget, setCancelTarget] = useState<string | null>(null);
  const [ratingComment, setRatingComment] = useState<Record<string, string>>({});
  const [orderTipAmounts, setOrderTipAmounts] = useState<Record<string, number>>({});
  const [timeline, setTimeline] = useState<{ orderId: string; events: any[]; currentStatus: string } | null>(null);
  const [status, setStatus] = useState('');

  // PG-29: reload orders on screen focus — no stale data when navigating back
  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load])
  );

  const toggleExpandOrder = useCallback(
    async (orderId: string) => {
      if (expandedOrder === orderId) {
        setExpandedOrder(null);
        return;
      }
      setExpandedOrder(orderId);
      if (!orderPayments[orderId]) {
        try {
          const p = await api.getPaymentByOrder(orderId);
          setOrderPayments((prev) => ({ ...prev, [orderId]: p }));
        } catch { /* no payment */ }
      }
      if (!orderReturns[orderId]) {
        try {
          const ret = await api.listReturnRequests(orderId);
          setOrderReturns((prev) => ({ ...prev, [orderId]: ret }));
        } catch { /* no returns */ }
      }
    },
    [api, expandedOrder, orderPayments, orderReturns],
  );

  const confirmCancel = useCallback(
    async (orderId: string) => {
      setCancelTarget(null);
      try {
        const o: any = await api.cancelOrder(orderId);
        await refresh();
        toast('success', o.refund?.paymentStatus === 'REFUNDED' ? 'Cancelled — refund initiated' : 'Order cancelled');
      } catch (e) {
        toast('error', 'Cancel failed');
        setStatus(errorMessage(e));
      }
    },
    [api, refresh],
  );

  const requestReturn = useCallback(
    (orderId: string) => {
      Alert.alert('Return request', 'Pick a reason', [
        ...RETURN_CODES.map((code) => ({
          text: code,
          onPress: () => {
            void api
              .requestReturn(orderId, code)
              .then((ret) => {
                toast('success', 'Return requested');
                setStatus(`Return #${ret.id?.slice(0, 8)} · ${ret.status}`);
                return refresh();
              })
              .catch((e) => {
                toast('error', 'Return failed');
                setStatus(errorMessage(e));
              });
          },
        })),
        { text: 'Cancel', style: 'cancel' },
      ]);
    },
    [api, refresh],
  );

  const submitRating = useCallback(
    async (orderId: string) => {
      const stars = ratingStars[orderId];
      if (!stars) { setStatus('Pick stars first'); return; }
      try {
        await api.rateOrder(orderId, stars, ratingComment[orderId] || undefined);
        setStatus(`Rated ${stars}★ ${orderId.slice(0, 8)}…`);
      } catch (e) {
        setStatus(errorMessage(e));
      }
    },
    [api, ratingStars, ratingComment],
  );

  const addTip = useCallback(
    async (orderId: string, amountPaisa: number) => {
      try {
        await api.addTip(orderId, amountPaisa);
        setOrderTipAmounts((prev) => ({ ...prev, [orderId]: amountPaisa }));
        setStatus(`Tipped ₹${amountPaisa / 100} on ${orderId.slice(0, 8)}…`);
      } catch (e) {
        setStatus(errorMessage(e));
      }
    },
    [api],
  );

  const reorder = useCallback(
    async (orderId?: string) => {
      try {
        const r = await api.reorder(orderId);
        setStatus(`Reordered ${r.sourceOrderId.slice(0, 8)}… · ${r.cart.items.length} line(s)`);
      } catch (e) {
        setStatus(errorMessage(e));
      }
    },
    [api],
  );

  const track = useCallback(
    async (orderId: string) => {
      try {
        const tl = await api.track(orderId);
        const currentStatus = tl.events?.[tl.events.length - 1]?.toStatus ?? 'STORE_ACCEPTED';
        setTimeline({ orderId, events: tl.events, currentStatus });
        toast('info', 'Tracking loaded');
      } catch (e) {
        toast('error', 'Failed to load tracking');
        setStatus(errorMessage(e));
      }
    },
    [api],
  );

  const styles = useMemo(() => makeStyles(colors), [colors]);
  const bottomPad = useBottomChrome(false);

  const listHeight = Math.min(screenHeight * 0.55, 600);

  return (
    <>
      <ScrollView
        style={styles.root}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} />}
        contentContainerStyle={{ paddingBottom: bottomPad }}
      >
        <Text style={styles.title}>Orders ({orders.length})</Text>
        <Text style={styles.status} accessibilityLiveRegion="polite">{status}</Text>

        <FlatList
          style={{ maxHeight: listHeight }}
          scrollEnabled={false}
          data={orders}
          keyExtractor={(o: Order) => String(o.id)}
          onEndReached={() => void loadMore()}
          onEndReachedThreshold={0.5}
          ListFooterComponent={loadingMore ? <Text style={styles.loadingMore}>Loading more…</Text> : null}
          accessibilityRole="list"
          accessibilityLabel={`Orders list, ${orders.length} orders`}
          ListEmptyComponent={
            <EmptyStateView kind="orders" onCTA={() => (navigation as any).navigate('home')} />
          }
          renderItem={({ item: order }: { item: Order }) => {
            const n = order.items?.length ?? 0;
            const subbed = (order.items ?? []).filter((i: any) => i.substituteOfProductId).length;
            const isExpanded = expandedOrder === String(order.id);

            return (
              <View key={String(order.id)}>
                <TouchableOpacity style={styles.card} activeOpacity={0.7} onPress={() => void toggleExpandOrder(String(order.id))}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.mono}>{n} item{n === 1 ? '' : 's'}</Text>
                    <Text style={styles.muted}>
                      {String(order.status)} · {formatPaisa(order.totalPaisa ?? 0)}
                      {subbed > 0 ? ` · ${subbed} substituted` : ''}
                      {String(order.status) === 'DELIVERED' && typeof order.returnWindowMsRemaining === 'number'
                        ? ` · return window ${fmtWindow(order.returnWindowMsRemaining)}`
                        : ''}
                      {order.deliveryNote ? ` · note "${String(order.deliveryNote).slice(0, 40)}"` : ''}
                    </Text>
                  </View>
                  <Text style={styles.muted}>{isExpanded ? '▾' : '▸'}</Text>
                </TouchableOpacity>

                {isExpanded ? (
                  <View style={[styles.card, { flexDirection: 'column', gap: 4 }]}>
                    {order.items && order.items.length > 0 ? (
                      <View>
                        <Text style={styles.label}>Items</Text>
                        {order.items.map((it: any, idx: number) => (
                          <Text key={idx} style={styles.muted}>
                            {String(it.name ?? it.productId).slice(0, 40)} × {it.quantity}
                            {it.unitPricePaisa != null ? ` @ ${it.unitPricePaisa}p` : ''}
                            {it.substituteOfProductId ? ` (sub of ${String(it.substituteOfProductId).slice(0, 8)}…)` : ''}
                          </Text>
                        ))}
                      </View>
                    ) : null}
                    {order.deliveryAddress || order.addressLine1 ? (
                      <Text style={styles.muted}>Addr: {String(order.deliveryAddress || order.addressLine1)}</Text>
                    ) : null}
                    {orderPayments[String(order.id)] ? (
                      <Text style={styles.muted}>
                        Payment: {orderPayments[String(order.id)].status} · {orderPayments[String(order.id)].amountPaisa}p
                      </Text>
                    ) : null}
                    {orderReturns[String(order.id)] ? (
                      <Text style={[styles.muted, { color: colors.statusWarning }]}>
                        Return: {orderReturns[String(order.id)].status}
                      </Text>
                    ) : null}

                    <View style={styles.row}>
                      {n > 0 ? <AppButton title={againLabel} variant="ghost" onPress={() => void reorder(String(order.id))} /> : null}
                      <AppButton title="Details" variant="ghost" onPress={() => (navigation as any).navigate('orderDetail', { orderId: String(order.id) })} />
                      <AppButton title="Track" variant="ghost" onPress={() => void track(String(order.id))} />
                      {['CREATED', 'PENDING_PAYMENT', 'PAYMENT_CONFIRMED', 'STORE_ACCEPTED', 'PICKING', 'PACKED'].includes(String(order.status)) ? (
                        <AppButton title="Cancel" variant="danger" onPress={() => setCancelTarget(String(order.id))} />
                      ) : null}
                      {String(order.status) === 'DELIVERED' && (order.returnWindowMsRemaining ?? 0) > 0 ? (
                        <AppButton title="Return" variant="ghost" onPress={() => requestReturn(String(order.id))} />
                      ) : null}
                    </View>

                    {RATEABLE.has(String(order.status)) ? (
                      <View style={{ gap: 4 }}>
                        <Text style={styles.label}>Rate this order</Text>
                        <View style={styles.row}>
                          {[1, 2, 3, 4, 5].map((s) => (
                            <TouchableOpacity
                              key={s}
                              style={[
                                styles.fillBtn,
                                {
                                  backgroundColor: (ratingStars[String(order.id)] ?? 0) >= s ? colors.accent : colors.surface,
                                  paddingHorizontal: 10, paddingVertical: 8,
                                },
                              ]}
                              activeOpacity={0.7}
                              onPress={() => setRatingStars((prev) => ({ ...prev, [String(order.id)]: s }))}
                              accessibilityLabel={`${s} star${s > 1 ? 's' : ''}`}
                              accessibilityRole="button"
                            >
                              <Text
                                style={[
                                  styles.fillBtnText,
                                  { color: (ratingStars[String(order.id)] ?? 0) >= s ? colors.textOnAccent : colors.textMuted },
                                ]}
                              >
                                {s}★
                              </Text>
                            </TouchableOpacity>
                          ))}
                        </View>
                        <TextInput
                          style={[styles.input, { minHeight: 44 }]}
                          placeholder="Comment (optional)"
                          value={ratingComment[String(order.id)] || ''}
                          onChangeText={(t: string) => setRatingComment((prev) => ({ ...prev, [String(order.id)]: t }))}
                          placeholderTextColor={colors.textMuted}
                          accessibilityLabel="Rating comment"
                        />
                        <AppButton title="Submit rating" onPress={() => void submitRating(String(order.id))} />
                      </View>
                    ) : null}

                    {String(order.status) === 'DELIVERED' && !orderTipAmounts[String(order.id)] ? (
                      <View style={{ gap: 4 }}>
                        <Text style={styles.label}>Tip your rider</Text>
                        <View style={styles.row}>
                          {[1000, 2000, 5000].map((p) => (
                            <AppButton key={p} title={`₹${p / 100}`} variant="ghost" onPress={() => void addTip(String(order.id), p)} />
                          ))}
                        </View>
                      </View>
                    ) : null}
                    {orderTipAmounts[String(order.id)] ? (
                      <Text style={styles.muted}>Tipped: ₹{orderTipAmounts[String(order.id)] / 100}</Text>
                    ) : null}
                  </View>
                ) : null}
              </View>
            );
          }}
        />

        {timeline ? (
          <View style={styles.card}>
            <Text style={styles.section} accessibilityRole="header">Timeline {String(timeline.orderId).slice(0, 8)}…</Text>
            <TrackingTimelineView timeline={trackingTimeline(timeline.currentStatus, '~30 min')} />
            {timeline.events.length > 0 ? (
              <Text style={[styles.mono, { marginTop: 8 }]}>
                Last: {String(timeline.events[timeline.events.length - 1].toStatus)} · {new Date(timeline.events[timeline.events.length - 1].createdAt).toLocaleString()}
              </Text>
            ) : null}
            <AppButton title="Close" variant="ghost" onPress={() => setTimeline(null)} />
          </View>
        ) : null}
      </ScrollView>

      <View>
        <DialogModal
          visible={cancelTarget !== null}
          title="Cancel order?"
          body="This cannot be undone."
          onClose={() => setCancelTarget(null)}
          actions={[
            { label: 'Keep it', kind: 'secondary', onPress: () => setCancelTarget(null) },
            { label: 'Cancel order', kind: 'destructive', onPress: () => { if (cancelTarget) void confirmCancel(cancelTarget); } },
          ]}
        />
      </View>
    </>
  );
}

function makeStyles(colors: ReturnType<typeof useTheme>['colors']) {
  return StyleSheet.create({
    root: { flex: 1, padding: 16, backgroundColor: colors.bgRaised, maxWidth: maxContentWidth(), alignSelf: 'center', width: '100%' },
    title: { fontSize: 22, fontWeight: '700', color: colors.text, marginBottom: 12 },
    muted: { color: colors.textMuted, fontSize: 13 },
    mono: { fontWeight: '600', color: colors.text, fontFamily: 'monospace', fontSize: 12 },
    label: { marginTop: 8, fontWeight: '600', color: colors.textSecondary, fontSize: 12 },
    row: { marginTop: 8, flexDirection: 'row', gap: 8, alignItems: 'center' },
    status: { marginTop: 4, color: colors.statusInfo, fontSize: 12 },
    section: { marginTop: 8, fontWeight: '700', color: colors.text },
    card: {
      flexDirection: 'row', alignItems: 'flex-start', gap: 8, paddingVertical: 10,
      borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border,
    },
    fillBtn: { borderRadius: 8, paddingVertical: 14, paddingHorizontal: 16, alignItems: 'center', minHeight: 44 },
    fillBtnText: { color: colors.textOnAccent, fontWeight: '600', fontSize: 14 },
    input: {
      borderWidth: 1, borderColor: colors.borderStrong, borderRadius: 8, padding: 8,
      minHeight: 40, marginTop: 4, backgroundColor: colors.surface, color: colors.text, fontSize: 12,
    },
    empty: { alignItems: 'center', justifyContent: 'center', paddingVertical: 32, gap: 8 },
    loadingMore: { textAlign: 'center', color: colors.textMuted, fontSize: 12, paddingVertical: 8 },
  });
}
