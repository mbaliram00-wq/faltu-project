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
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
  useWindowDimensions,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useTheme } from '../theme/ThemeProvider';
import { type, MIN_TAP_TARGET } from '../theme/type';
import { useBuyerApi, errorMessage } from '../hooks/useBuyerApi';
import { useOrders } from '../state/OrdersContext';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { fmtWindow } from '@faltu/utils/ui';
import { DialogModal } from '../components/DialogModal';
import { TrackingTimelineView, trackingTimeline } from '../components/TrackingTimelineView';
import { toast } from '../components/ToastContainer';
import { AppButton } from '../components/AppButton';
import { EmptyStateView } from '../components/EmptyStateView';
import { formatPaisa } from '../components/PriceText';
import { maxContentWidth } from '../theme/adaptive';
import { useBottomChrome } from '../hooks/useBottomChrome';
import { useHome } from '../state/HomeContext';
import { RETURN_REASON_CODES, type Order } from '@faltu/api-client';
import { localizedStatusLabel } from '../utils/statusLabel';
import { StatusPill } from '../components/StatusPill';
import { useLocale } from '../i18n/LocaleProvider';

const RETURN_CODES = RETURN_REASON_CODES;
const RETURN_REASON_KEYS: Record<(typeof RETURN_CODES)[number], string> = {
  DAMAGED: 'returns.reasons.damaged',
  WRONG_ITEM: 'returns.reasons.wrong',
  EXPIRED: 'returns.reasons.expired',
  UNDERWEIGHT: 'returns.reasons.underweight',
  MISSING: 'returns.reasons.missing',
  QUALITY: 'returns.reasons.quality',
  OTHER: 'returns.reasons.other',
};
const RATEABLE = new Set(['DELIVERED', 'RETURN_REQUESTED', 'RETURNED', 'SETTLEMENT_PENDING', 'SETTLED']);

export function OrdersScreen() {
  const { colors, space } = useTheme();
  const { t, locale } = useLocale();
  const navigation = useNavigation();
  const { height: screenHeight } = useWindowDimensions();
  const api = useBuyerApi();
  const { orders, refreshing, hasMore, loadingMore, error, load, refresh, loadMore } = useOrders();
  const { serviceMode } = useHome();
  const againLabel = serviceMode === 'grocery' ? t('home.buyAgain') : t('home.orderAgain');

  const [expandedOrder, setExpandedOrder] = useState<string | null>(null);
  const [orderPayments, setOrderPayments] = useState<Record<string, any>>({});
  const [orderReturns, setOrderReturns] = useState<Record<string, any>>({});
  const [ratingStars, setRatingStars] = useState<Record<string, number>>({});
  const [cancelTarget, setCancelTarget] = useState<string | null>(null);
  const [ratingComment, setRatingComment] = useState<Record<string, string>>({});
  const [orderTipAmounts, setOrderTipAmounts] = useState<Record<string, number>>({});
  const [timeline, setTimeline] = useState<{ orderId: string; events: any[]; currentStatus: string } | null>(null);
  const [status, setStatus] = useState('');
  const [statusIsError, setStatusIsError] = useState(false);

  const setStatusMsg = useCallback((msg: string, isError = false) => {
    setStatus(msg);
    setStatusIsError(isError);
  }, []);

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
        // COD and async PSP refunds are not instant: the order is cancelled
        // before the money moves, so "refund initiated" is the honest line and
        // "cancelled" alone reads like the buyer lost nothing.
        const refundStatus = String(o?.refund?.paymentStatus ?? '');
        toast(
          'success',
          refundStatus === 'REFUNDED'
            ? t('orders.cancelledRefund')
            : refundStatus
              ? t('orders.cancelledWithRefund').replace('{status}', refundStatus.toLowerCase())
              : t('orders.cancelled'),
        );
        setStatusMsg('');
      } catch (e) {
        toast('error', t('orders.cancelFailed'));
        setStatusMsg(errorMessage(e), true);
      }
    },
    [api, refresh, setStatusMsg, t],
  );

  const requestReturn = useCallback(
    (orderId: string) => {
      Alert.alert(t('returns.requestTitle'), t('returns.reasonPrompt'), [
        ...RETURN_CODES.map((code) => ({
          text: t(RETURN_REASON_KEYS[code]),
          onPress: () => {
            void api
              .requestReturn(orderId, code)
              .then((ret) => {
                toast('success', t('orders.returnRequested'));
                setStatusMsg(t('orders.returnReference').replace('{id}', String(ret.id ?? '').slice(0, 8)).replace('{status}', localizedStatusLabel(String(ret.status ?? ''), t)));
                return refresh();
              })
              .catch((e) => {
                toast('error', t('orders.returnFailed'));
                setStatusMsg(errorMessage(e), true);
              });
          },
        })),
        { text: t('orders.keepIt'), style: 'cancel' },
      ]);
    },
    [api, refresh, setStatusMsg, t],
  );

  const submitRating = useCallback(
    async (orderId: string) => {
      const stars = ratingStars[orderId];
      if (!stars) { setStatusMsg(t('orders.pickStars')); return; }
      try {
        await api.rateOrder(orderId, stars, ratingComment[orderId] || undefined);
        setStatusMsg(t('orders.rateSuccess').replace('{stars}', String(stars)));
      } catch (e) {
        setStatusMsg(errorMessage(e), true);
      }
    },
    [api, ratingStars, ratingComment, setStatusMsg, t],
  );

  const addTip = useCallback(
    async (orderId: string, amountPaisa: number) => {
      try {
        await api.addTip(orderId, amountPaisa);
        setOrderTipAmounts((prev) => ({ ...prev, [orderId]: amountPaisa }));
        setStatusMsg(t('orders.tipSuccess').replace('{amount}', formatPaisa(amountPaisa)));
      } catch (e) {
        setStatusMsg(errorMessage(e), true);
      }
    },
    [api, setStatusMsg, t],
  );

  const reorder = useCallback(
    async (orderId?: string) => {
      try {
        const r = await api.reorder(orderId);
        setStatusMsg(t('cart.reordered'));
      } catch (e) {
        setStatusMsg(errorMessage(e), true);
      }
    },
    [api, setStatusMsg, t],
  );

  const track = useCallback(
    async (orderId: string) => {
      try {
        const tl = await api.track(orderId);
        const currentStatus = tl.events?.[tl.events.length - 1]?.toStatus ?? 'STORE_ACCEPTED';
        setTimeline({ orderId, events: tl.events, currentStatus });
        toast('info', t('orders.trackingLoaded'));
      } catch (e) {
        toast('error', t('orders.trackingLoadFailed'));
        setStatusMsg(errorMessage(e), true);
      }
    },
    [api, setStatusMsg, t],
  );

  const styles = useMemo(() => makeStyles(colors), [colors]);
  const bottomPad = useBottomChrome(false);
  const listMaxHeight = Math.min(screenHeight * 0.55, 600);

  return (
    <>
      <FlatList
        style={styles.root}
        data={orders}
        keyExtractor={(o: Order) => String(o.id)}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} testID={refreshing ? 'orders-refresh-spinner-active' : 'orders-refresh-spinner'} />}
        contentContainerStyle={{ paddingBottom: bottomPad }}
        onEndReached={() => void loadMore()}
        onEndReachedThreshold={0.5}
        ListFooterComponent={loadingMore ? <Text style={styles.loadingMore}>{t('orders.loadingMore')}</Text> : null}
        accessibilityRole="list"
        accessibilityLabel={t('orders.listLabel').replace('{count}', String(orders.length))}
        ListHeaderComponent={
          <View>
            <View style={styles.titleRow}>
              <Text style={styles.title} testID="orders-count">{t('orders.title')}</Text>
              <View style={styles.countChip}>
                <Text style={styles.countChipText}>{orders.length}</Text>
              </View>
            </View>
            {status ? (
              <Text
                style={[type.caption, styles.status, { color: statusIsError ? colors.statusError : colors.statusInfo }]}
                accessibilityLiveRegion="polite"
              >
                {status}
              </Text>
            ) : null}
            {timeline ? (
              <View style={[styles.card, { borderColor: colors.border, borderRadius: 12, borderWidth: StyleSheet.hairlineWidth, padding: space.sm, flexDirection: 'column' }]}>
                <Text style={styles.section} accessibilityRole="header">{t('orders.timeline').replace('{id}', String(timeline.orderId).slice(0, 8))}</Text>
                <TrackingTimelineView timeline={trackingTimeline(timeline.currentStatus, '~30 min', t)} />
                {timeline.events.length > 0 ? (
                  <Text style={[styles.mono, { marginTop: 8 }]}>
                    {t('orders.last').replace('{status}', localizedStatusLabel(String(timeline.events[timeline.events.length - 1].toStatus), t))} · {new Date(timeline.events[timeline.events.length - 1].createdAt).toLocaleString(locale === 'en' ? 'en-IN' : 'hi-IN')}
                  </Text>
                ) : null}
                <AppButton title={t('orders.close')} variant="ghost" onPress={() => setTimeline(null)} />
              </View>
            ) : null}
          </View>
        }
        ListEmptyComponent={
          error ? (
            <EmptyStateView kind="offline" onCTA={() => void refresh()} />
          ) : (
            <EmptyStateView kind="orders" title={t('orders.emptyTitle')} body={t('orders.emptyBody')} onCTA={() => (navigation as any).navigate('home')} />
          )
        }
        renderItem={({ item: order }: { item: Order }) => {
          const n = order.items?.length ?? 0;
          const subbed = (order.items ?? []).filter((i: any) => i.substituteOfProductId).length;
          const id = String(order.id);
          const status = String(order.status);
          const isExpanded = expandedOrder === id;
          const created = order.createdAt ? new Date(order.createdAt) : null;

          return (
            <View key={id} style={styles.card}>
              <TouchableOpacity
                style={styles.cardHead}
                activeOpacity={0.7}
                onPress={() => void toggleExpandOrder(id)}
                testID="order-card"
                accessibilityRole="button"
                accessibilityState={{ expanded: isExpanded }}
                accessibilityLabel={`Order ${id.slice(0, 8)}, ${n} items, ${localizedStatusLabel(status, t)}, ${formatPaisa(order.totalPaisa ?? 0)}`}
              >
                <View style={styles.headRow}>
                  <Text style={[type.bodyStrong, { color: colors.text, flex: 1 }]} numberOfLines={1}>
                    {String(order.items?.[0]?.name ?? `${n} item${n === 1 ? '' : 's'}`)}
                  </Text>
                  <Text style={styles.price}>{formatPaisa(order.totalPaisa ?? 0)}</Text>
                </View>
                <View style={styles.headRow}>
                  <Text style={styles.meta} numberOfLines={1}>
                    #{id.slice(0, 8)} · {n} item{n === 1 ? '' : 's'}
                    {subbed > 0 ? ` · ${subbed} substituted` : ''}
                  </Text>
                  {created ? (
                    <Text style={styles.meta}>
                      {created.toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}
                    </Text>
                  ) : null}
                </View>
                <View style={styles.headRow}>
                  <StatusPill status={status} />
                  <Feather name={isExpanded ? 'chevron-up' : 'chevron-down'} size={18} color={colors.textMuted} />
                </View>
              </TouchableOpacity>

              {isExpanded ? (
                <View style={styles.expanded}>
                  {order.items && order.items.length > 0 ? (
                    <View style={styles.block}>
                      <Text style={styles.blockLabel}>{t('orders.items')}</Text>
                      {order.items.map((it: any, idx: number) => (
                        <View key={idx} style={styles.itemRow}>
                          <Text style={[type.body, { color: colors.text, flex: 1 }]} numberOfLines={1}>
                            {String(it.name ?? 'item')} × {it.quantity}
                            {it.substituteOfProductId ? ` · ${t('orders.substituted')}` : ''}
                          </Text>
                          {it.unitPricePaisa != null ? (
                            <Text style={[type.body, { color: colors.textSecondary }]}>
                              {formatPaisa(it.unitPricePaisa * it.quantity)}
                            </Text>
                          ) : null}
                        </View>
                      ))}
                    </View>
                  ) : null}

                  {order.deliveryAddress || order.addressLine1 ? (
                    <View style={styles.infoRow}>
                      <Feather name="map-pin" size={14} color={colors.textMuted} />
                      <Text style={[styles.infoText, { maxHeight: 38 }]} numberOfLines={2} ellipsizeMode="tail">
                        {String(order.deliveryAddress || order.addressLine1)}
                      </Text>
                    </View>
                  ) : null}
                  {orderPayments[id] ? (
                    <View style={styles.infoRow}>
                      <Feather name="credit-card" size={14} color={colors.textMuted} />
                      <Text style={styles.infoText}>
                        {localizedStatusLabel(orderPayments[id].status, t)} · {formatPaisa(orderPayments[id].amountPaisa ?? 0)}
                      </Text>
                    </View>
                  ) : null}
                  {orderReturns[id] ? (
                    <View style={styles.infoRow}>
                      <Feather name="rotate-ccw" size={14} color={colors.statusWarning} />
                      <Text style={[styles.infoText, { color: colors.statusWarning }]}>
                        Return {localizedStatusLabel(String(orderReturns[id].status ?? ''), t)}
                      </Text>
                    </View>
                  ) : null}
                  {order.deliveryNote ? (
                    <View style={styles.infoRow}>
                      <Feather name="message-square" size={14} color={colors.textMuted} />
                      <Text style={styles.infoText} numberOfLines={2}>{String(order.deliveryNote)}</Text>
                    </View>
                  ) : null}
                  {status === 'DELIVERED' && typeof order.returnWindowMsRemaining === 'number' ? (
                    <View style={styles.infoRow}>
                      <Feather name="clock" size={14} color={colors.textMuted} />
                      <Text style={styles.infoText}>{t('orders.returnWindow').replace('{time}', fmtWindow(order.returnWindowMsRemaining))}</Text>
                    </View>
                  ) : null}

                  <View style={styles.actions}>
                    {n > 0 ? <AppButton title={againLabel} variant="ghost" onPress={() => void reorder(id)} /> : null}
                    <AppButton title={t('orders.details')} variant="ghost" onPress={() => (navigation as any).navigate('orderDetail', { orderId: id })} />
                    <AppButton title={t('orders.track')} variant="ghost" onPress={() => (navigation as any).navigate('orderTracking', { orderId: id })} />
                    {['CREATED', 'PENDING_PAYMENT', 'PAYMENT_CONFIRMED', 'STORE_ACCEPTED', 'PICKING', 'PACKED'].includes(status) ? (
                      <AppButton title={t('orders.cancel')} variant="danger" testID="order-cancel" onPress={() => setCancelTarget(id)} />
                    ) : null}
                    {status === 'DELIVERED' && (order.returnWindowMsRemaining ?? 0) > 0 ? (
                      <AppButton title={t('orders.return')} variant="ghost" onPress={() => (navigation as any).navigate('returns', { orderId: id })} />
                    ) : null}
                  </View>

                  {RATEABLE.has(status) ? (
                    <View style={styles.block}>
                      <Text style={styles.blockLabel}>{t('orders.rate')}</Text>
                      <View style={styles.starsRow}>
                        {[1, 2, 3, 4, 5].map((s) => (
                          <TouchableOpacity
                            key={s}
                            activeOpacity={0.7}
                            onPress={() => setRatingStars((prev) => ({ ...prev, [id]: s }))}
                            accessibilityLabel={t('orders.star').replace('{count}', String(s))}
                            accessibilityRole="button"
                            accessibilityState={{ selected: (ratingStars[id] ?? 0) >= s }}
                            style={styles.starBtn}
                          >
                            <Text style={{ fontSize: 26, color: (ratingStars[id] ?? 0) >= s ? colors.statusWarning : colors.border }}>
                              ★
                            </Text>
                          </TouchableOpacity>
                        ))}
                      </View>
                      <TextInput
                        style={styles.input}
                        placeholder={t('orders.commentPlaceholder')}
                        value={ratingComment[id] || ''}
                        onChangeText={(t: string) => setRatingComment((prev) => ({ ...prev, [id]: t }))}
                        placeholderTextColor={colors.textMuted}
                        accessibilityLabel={t('orders.ratingComment')}
                      />
                      <AppButton title={t('orders.submitRating')} onPress={() => void submitRating(id)} />
                    </View>
                  ) : null}

                  {status === 'DELIVERED' && !orderTipAmounts[id] ? (
                    <View style={styles.block}>
                      <Text style={styles.blockLabel}>{t('orders.tipRider')}</Text>
                      <View style={styles.actions}>
                        {[1000, 2000, 5000].map((p) => (
                          <AppButton key={p} title={formatPaisa(p)} variant="ghost" onPress={() => void addTip(id, p)} />
                        ))}
                      </View>
                    </View>
                  ) : null}
                  {orderTipAmounts[id] ? (
                    <Text style={styles.infoText}>{t('orders.tipped').replace('{amount}', formatPaisa(orderTipAmounts[id]))}</Text>
                  ) : null}
                </View>
              ) : null}
            </View>
          );
        }}
      />

      <DialogModal
        visible={cancelTarget !== null}
        title={t('orders.cancelTitle')}
        body={t('orders.cancelBody')}
        onClose={() => setCancelTarget(null)}
        actions={[
          { label: t('orders.keepIt'), kind: 'secondary', onPress: () => setCancelTarget(null) },
          { label: t('orders.cancel'), kind: 'destructive', onPress: () => { if (cancelTarget) void confirmCancel(cancelTarget); } },
        ]}
      />
    </>
  );
}

function makeStyles(colors: ReturnType<typeof useTheme>['colors']) {
  return StyleSheet.create({
    root: { flex: 1, padding: 16, backgroundColor: colors.bgRaised, maxWidth: maxContentWidth(), alignSelf: 'center', width: '100%' },
    titleRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 12 },
    title: { ...type.title, color: colors.text },
    countChip: { backgroundColor: colors.accentSoft, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 3, minWidth: 32, alignItems: 'center' },
    countChipText: { fontSize: 13, fontWeight: '700', color: colors.text },
    card: {
      backgroundColor: colors.surface, borderRadius: 16, borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border, marginBottom: 12, overflow: 'hidden',
    },
    cardHead: { padding: 14, gap: 6 },
    headRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
    price: { fontSize: 15, fontWeight: '700', color: colors.text },
    meta: { fontSize: 12, color: colors.textMuted },
    expanded: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border, padding: 14, gap: 10, backgroundColor: colors.surface },
    block: { gap: 6 },
    blockLabel: { fontSize: 12, fontWeight: '600', color: colors.textSecondary },
    itemRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, paddingVertical: 3 },
    infoRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    infoText: { flex: 1, fontSize: 13, color: colors.textMuted },
    actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, alignItems: 'center' },
    starsRow: { flexDirection: 'row', gap: 4 },
    starBtn: { minHeight: MIN_TAP_TARGET, minWidth: MIN_TAP_TARGET, alignItems: 'center', justifyContent: 'center' },
    mono: { fontWeight: '600', color: colors.text, fontFamily: 'monospace', fontSize: 12 },
    status: { marginTop: 4 },
    section: { ...type.bodyStrong, marginTop: 8, color: colors.text },
    input: {
      borderWidth: 1, borderColor: colors.borderStrong, borderRadius: 8, padding: 10,
      marginTop: 4, backgroundColor: colors.surface, color: colors.text, fontSize: 14, minHeight: 44,
    },
    loadingMore: { textAlign: 'center', color: colors.textMuted, fontSize: 12, paddingVertical: 8 },
  });
}
