/**
 * OrderDetail — full order view with timeline, items, payment, actions.
 * orderId passed via nav params.
 */
import React, { useState, useCallback, useEffect, useMemo } from 'react';
import {
  Alert,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  ActivityIndicator,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useTheme } from '../theme/ThemeProvider';
import { useNavigation, useRoute } from '@react-navigation/native';
import { useBuyerApi, errorMessage } from '../hooks/useBuyerApi';
import { TrackingTimelineView, trackingTimeline } from '../components/TrackingTimelineView';
import { DialogModal } from '../components/DialogModal';
import { SkeletonView } from '../components/SkeletonView';
import type { SkeletonBlock } from '../components/SkeletonView';
import { formatPaisa } from '../components/PriceText';
import { toast } from '../components/ToastContainer';
import type { Order } from '@faltu/api-client';

const ORDER_SKELETON: SkeletonBlock[] = [
  { kind: 'heading', widthRatio: 0.6, heightPx: 24 },
  { kind: 'divider', widthRatio: 1, heightPx: 1 },
  { kind: 'text', widthRatio: 0.8, heightPx: 16 },
  { kind: 'text', widthRatio: 0.5, heightPx: 16 },
  { kind: 'text', widthRatio: 0.7, heightPx: 16 },
];

const RETURN_CODES = ['DAMAGED', 'WRONG_ITEM', 'EXPIRED', 'QUALITY', 'OTHER'] as const;
const CANCELLABLE = new Set(['CREATED', 'PENDING_PAYMENT', 'PAYMENT_CONFIRMED', 'STORE_ACCEPTED', 'PICKING', 'PACKED']);

export function OrderDetailScreen() {
  const { colors } = useTheme();
  const navigation = useNavigation();
  const route = useRoute<any>();
  const orderId: string = route.params?.orderId ?? '';
  const api = useBuyerApi();

  const [order, setOrder] = useState<Order | null>(null);
  const [payment, setPayment] = useState<any>(null);
  const [timeline, setTimeline] = useState<{ events: any[]; currentStatus: string } | null>(null);
  const [riderLocation, setRiderLocation] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [cancelVisible, setCancelVisible] = useState(false);
  const [ratingStars, setRatingStars] = useState(0);
  const [ratingComment, setRatingComment] = useState('');
  const [rated, setRated] = useState(false);
  const [tipGiven, setTipGiven] = useState(false);

  const load = useCallback(async () => {
    if (!orderId) return;
    try {
      const o = await api.getOrderById(orderId);
      setOrder(o);
    } catch { /* ignore */ }
    try {
      const p = await api.getPaymentByOrder(orderId);
      setPayment(p);
    } catch { /* ignore */ }
    try {
      const tl = await api.track(orderId);
      const currentStatus = tl.events?.[tl.events.length - 1]?.toStatus ?? 'CREATED';
      setTimeline({ events: tl.events, currentStatus });
    } catch { /* ignore */ }
  }, [api, orderId]);

  useEffect(() => {
    void load().finally(() => setLoading(false));
  }, [load]);

  const onRefresh = useCallback(() => {
    setRefreshing(true);
    void load().finally(() => setRefreshing(false));
  }, [load]);

  const confirmCancel = useCallback(async () => {
    setCancelVisible(false);
    try {
      await api.cancelOrder(orderId);
      await load();
      toast('success', 'Order cancelled');
    } catch (e) {
      toast('error', errorMessage(e));
    }
  }, [api, orderId, load]);

  const requestReturn = useCallback(() => {
    Alert.alert('Return request', 'Pick a reason', [
      ...RETURN_CODES.map((code) => ({
        text: code,
        onPress: () => {
          void api.requestReturn(orderId, code).then(() => {
            toast('success', 'Return requested');
            return load();
          }).catch((e) => toast('error', errorMessage(e)));
        },
      })),
      { text: 'Cancel', style: 'cancel' },
    ]);
  }, [api, orderId, load]);

  const submitRating = useCallback(async () => {
    if (!ratingStars) { toast('info', 'Pick stars first'); return; }
    try {
      await api.rateOrder(orderId, ratingStars, ratingComment || undefined);
      setRated(true);
      toast('success', `Rated ${ratingStars}★`);
    } catch (e) {
      toast('error', errorMessage(e));
    }
  }, [api, orderId, ratingStars, ratingComment]);

  const addTip = useCallback(async (amountPaisa: number) => {
    try {
      await api.addTip(orderId, amountPaisa);
      setTipGiven(true);
      toast('success', `Tipped ${formatPaisa(amountPaisa)}`);
    } catch (e) {
      toast('error', errorMessage(e));
    }
  }, [api, orderId]);

  const loadRider = useCallback(async () => {
    try {
      const assignment = await api.getDispatchAssignment(orderId);
      if (assignment?.riderId) {
        const loc = await api.getDispatchLocation(assignment.riderId);
        setRiderLocation(`${loc.lat.toFixed(4)}, ${loc.lng.toFixed(4)}`);
      }
    } catch {
      setRiderLocation('unavailable');
    }
  }, [api, orderId]);

  const styles = useMemo(() => makeStyles(colors), [colors]);
  const isTransit = order?.status === 'IN_TRANSIT' || order?.status === 'PICKED_UP';
  const isDelivered = order?.status === 'DELIVERED';

  if (loading && !order) {
    return (
      <View style={styles.root}>
        <SkeletonView blocks={ORDER_SKELETON} />
      </View>
    );
  }

  if (!order) {
    return (
      <View style={styles.root}>
        <TouchableOpacity onPress={() => navigation.goBack()} accessibilityRole="button" accessibilityLabel="Go back">
          <Feather name="arrow-left" size={20} color={colors.text} />
        </TouchableOpacity>
        <Text style={[styles.muted, { marginTop: 16 }]}>Order not found</Text>
      </View>
    );
  }

  return (
    <ScrollView
      style={styles.root}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
      contentContainerStyle={styles.scrollContent}
    >
      <View style={styles.header}>
        <TouchableOpacity onPress={() => navigation.goBack()} accessibilityRole="button" accessibilityLabel="Go back">
          <Feather name="arrow-left" size={20} color={colors.text} />
        </TouchableOpacity>
        <Text style={styles.title}>Order {String(order.id).slice(0, 8)}…</Text>
      </View>

      {/* Status */}
      <View style={[styles.statusBadge, styles.statusBadgeBg]}>
        <Text style={[styles.statusText, styles.statusTextCol]}>{String(order.status)}</Text>
      </View>

      {/* Timeline */}
      {timeline ? (
        <View style={styles.timelineWrap}>
          <TrackingTimelineView timeline={trackingTimeline(timeline.currentStatus, '~30 min')} />
        </View>
      ) : null}

      {/* Items */}
      {order.items && order.items.length > 0 ? (
        <View style={styles.section}>
          <Text style={styles.sectionTitle} accessibilityRole="header">Items</Text>
          {order.items.map((it: any, idx: number) => (
            <View key={idx} style={styles.itemRow}>
              <Text style={[styles.muted, { flex: 1 }]} numberOfLines={1}>
                {String(it.name ?? it.productId).slice(0, 40)} × {it.quantity}
              </Text>
              {it.unitPricePaisa != null ? <Text style={styles.muted}>{formatPaisa(it.unitPricePaisa * it.quantity)}</Text> : null}
            </View>
          ))}
        </View>
      ) : null}

      {/* Price breakdown */}
      <View style={styles.section}>
        <Text style={styles.sectionTitle} accessibilityRole="header">Payment</Text>
        <Text style={styles.muted}>Total: {formatPaisa(order.totalPaisa ?? 0)}</Text>
        {payment ? <Text style={styles.muted}>Status: {payment.status}</Text> : null}
      </View>

      {/* Address */}
      {order.deliveryAddress || order.addressLine1 ? (
        <View style={styles.section}>
          <Text style={styles.sectionTitle} accessibilityRole="header">Delivery Address</Text>
          <Text style={styles.muted}>{String(order.deliveryAddress || order.addressLine1)}</Text>
        </View>
      ) : null}

      {/* Rider tracking */}
      {isTransit ? (
        <View style={styles.section}>
          {riderLocation ? (
            <Text style={styles.muted}>Rider: {riderLocation}</Text>
          ) : (
            <TouchableOpacity style={[styles.actionBtn, { backgroundColor: colors.accent }]} onPress={() => void loadRider()} accessibilityRole="button">
              <Text style={styles.actionBtnText}>Track Rider</Text>
            </TouchableOpacity>
          )}
        </View>
      ) : null}

      {/* Actions */}
      <View style={styles.actions}>
        {CANCELLABLE.has(String(order.status)) ? (
          <TouchableOpacity style={[styles.actionBtn, { backgroundColor: colors.danger }]} onPress={() => setCancelVisible(true)} accessibilityRole="button">
            <Text style={styles.actionBtnText}>Cancel Order</Text>
          </TouchableOpacity>
        ) : null}

        {isDelivered && (order.returnWindowMsRemaining ?? 0) > 0 ? (
          <TouchableOpacity style={[styles.actionBtn, { backgroundColor: colors.statusWarning }]} onPress={() => requestReturn()} accessibilityRole="button">
            <Text style={[styles.actionBtnText, { color: colors.textOnWarning }]}>Return</Text>
          </TouchableOpacity>
        ) : null}
      </View>

      {/* Rating */}
      {isDelivered && !rated ? (
        <View style={styles.section}>
          <Text style={styles.sectionTitle} accessibilityRole="header">Rate this order</Text>
          <View style={styles.stars}>
            {[1, 2, 3, 4, 5].map((s) => (
              <TouchableOpacity
                key={s}
                style={[styles.starBtn, ratingStars >= s && { backgroundColor: colors.accent }]}
                onPress={() => setRatingStars(s)}
                accessibilityLabel={`${s} star${s > 1 ? 's' : ''}`}
              >
                <Text style={[styles.starText, { color: ratingStars >= s ? colors.textOnAccent : colors.textMuted }]}>{s}★</Text>
              </TouchableOpacity>
            ))}
          </View>
          <TouchableOpacity style={[styles.actionBtn, { backgroundColor: colors.accent, marginTop: 8 }]} onPress={() => void submitRating()} accessibilityRole="button">
            <Text style={styles.actionBtnText}>Submit Rating</Text>
          </TouchableOpacity>
        </View>
      ) : null}

      {/* Tip */}
      {isDelivered && !tipGiven ? (
        <View style={styles.section}>
          <Text style={styles.sectionTitle} accessibilityRole="header">Tip your rider</Text>
          <View style={styles.tipRow}>
            {[1000, 2000, 5000].map((p) => (
              <TouchableOpacity key={p} style={[styles.tipBtn, { borderColor: colors.border }]} onPress={() => void addTip(p)}>
                <Text style={[styles.tipText, { color: colors.text }]}>{formatPaisa(p)}</Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>
      ) : null}

      <DialogModal
        visible={cancelVisible}
        title="Cancel order?"
        body="This cannot be undone."
        onClose={() => setCancelVisible(false)}
        actions={[
          { label: 'Keep it', kind: 'secondary', onPress: () => setCancelVisible(false) },
          { label: 'Cancel order', kind: 'destructive', onPress: () => void confirmCancel() },
        ]}
      />
    </ScrollView>
  );
}

function makeStyles(colors: ReturnType<typeof useTheme>['colors']) {
  return StyleSheet.create({
    root: { flex: 1, backgroundColor: colors.bgRaised, padding: 16 },
    header: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 12 },
    title: { fontSize: 20, fontWeight: '700', color: colors.text },
    statusBadge: { alignSelf: 'flex-start', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 12 },
    statusText: { fontWeight: '600', fontSize: 13 },
    scrollContent: { paddingBottom: 40 },
    statusBadgeBg: { backgroundColor: colors.accentSoft },
    statusTextCol: { color: colors.textSecondary },
    timelineWrap: { marginVertical: 12 },
    section: { marginTop: 16 },
    sectionTitle: { fontWeight: '700', fontSize: 14, color: colors.text, marginBottom: 6 },
    muted: { color: colors.textMuted, fontSize: 13 },
    itemRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 4 },
    actions: { flexDirection: 'row', gap: 8, marginTop: 16, flexWrap: 'wrap' },
    actionBtn: { paddingHorizontal: 16, paddingVertical: 10, borderRadius: 8 },
    actionBtnText: { color: colors.textOnAccent, fontWeight: '600', fontSize: 14 },
    stars: { flexDirection: 'row', gap: 6 },
    starBtn: { width: 40, height: 40, borderRadius: 8, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: 'transparent' },
    starText: { fontWeight: '600', fontSize: 16 },
    tipRow: { flexDirection: 'row', gap: 8 },
    tipBtn: { paddingHorizontal: 16, paddingVertical: 10, borderRadius: 8, borderWidth: 1 },
    tipText: { fontWeight: '600', fontSize: 14 },
  });
}
