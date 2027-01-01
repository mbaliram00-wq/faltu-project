/**
 * OrdersScreen — Phase 2.
 * useAuth token, useToast feedback, SkeletonView loading, DialogModal cancel,
 * Dedicated order tracking via the Orders stack.
 *
 * AD-02/03: orders list + pagination moved to OrdersContext.
 * Per-order detail state (expanded, payment, returns, rating, tip)
 * stays in component — loaded on demand per order.
 */
import React, { useState, useCallback, useMemo } from 'react';
import {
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
import { SkeletonView } from '../components/SkeletonView';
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
import { TERMINAL_ORDER_STATUSES } from '../utils/orderTrackingRiderCard';
import { formatOrderTimestamp } from '../utils/orderDate';
import { formatCustomizations } from '../utils/cartLineDisplay';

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
  const { colors } = useTheme();
  const { t, locale } = useLocale();
  const navigation = useNavigation();
  const { height: screenHeight } = useWindowDimensions();
  const api = useBuyerApi();
  const { orders, loading, refreshing, hasMore, loadingMore, error, load, refresh, loadMore } = useOrders();
  const { serviceMode } = useHome();
  const againLabel = serviceMode === 'grocery' ? t('home.buyAgain') : t('home.orderAgain');

  const [expandedOrder, setExpandedOrder] = useState<string | null>(null);
  const [orderPayments, setOrderPayments] = useState<Record<string, any>>({});
  const [orderReturns, setOrderReturns] = useState<Record<string, any>>({});
  const [ratingStars, setRatingStars] = useState<Record<string, number>>({});
  const [cancelTarget, setCancelTarget] = useState<string | null>(null);
  const [returnTarget, setReturnTarget] = useState<string | null>(null);
  const [returnBusy, setReturnBusy] = useState(false);
  const [ratingBusy, setRatingBusy] = useState<string | null>(null);
  const [tipBusy, setTipBusy] = useState<string | null>(null);
  const [reorderBusy, setReorderBusy] = useState<string | null>(null);
  const [ratingComment, setRatingComment] = useState<Record<string, string>>({});
  const [orderTipAmounts, setOrderTipAmounts] = useState<Record<string, number>>({});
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

  const submitReturn = useCallback(
    async (orderId: string, code: (typeof RETURN_CODES)[number]) => {
      if (returnBusy) return;
      setReturnBusy(true);
      try {
        const ret = await api.requestReturn(orderId, code);
        toast('success', t('orders.returnRequested'));
        setStatusMsg(t('orders.returnReference').replace('{id}', String(ret.id ?? '').slice(0, 8)).replace('{status}', localizedStatusLabel(String(ret.status ?? ''), t)));
        await refresh();
      } catch (e) {
        toast('error', t('orders.returnFailed'));
        setStatusMsg(errorMessage(e), true);
      } finally {
        setReturnBusy(false);
        setReturnTarget(null);
      }
    },
    [api, refresh, returnBusy, setStatusMsg, t],
  );

  const submitRating = useCallback(
    async (orderId: string) => {
      if (ratingBusy) return;
      const stars = ratingStars[orderId];
      if (!stars) { setStatusMsg(t('orders.pickStars')); return; }
      setRatingBusy(orderId);
      try {
        await api.rateOrder(orderId, stars, ratingComment[orderId] || undefined);
        setStatusMsg(t('orders.rateSuccess').replace('{stars}', String(stars)));
      } catch (e) {
        setStatusMsg(errorMessage(e), true);
      } finally {
        setRatingBusy(null);
      }
    },
    [api, ratingStars, ratingComment, ratingBusy, setStatusMsg, t],
  );

  const addTip = useCallback(
    async (orderId: string, amountPaisa: number) => {
      if (tipBusy) return;
      setTipBusy(orderId);
      try {
        await api.addTip(orderId, amountPaisa);
        setOrderTipAmounts((prev) => ({ ...prev, [orderId]: amountPaisa }));
        setStatusMsg(t('orders.tipSuccess').replace('{amount}', formatPaisa(amountPaisa)));
      } catch (e) {
        setStatusMsg(errorMessage(e), true);
      } finally {
        setTipBusy(null);
      }
    },
    [api, tipBusy, setStatusMsg, t],
  );

  const reorder = useCallback(
    async (orderId?: string) => {
      if (orderId && reorderBusy) return;
      if (orderId) setReorderBusy(orderId);
      try {
        await api.reorder(orderId);
        setStatusMsg(t('cart.reordered'));
      } catch (e) {
        setStatusMsg(errorMessage(e), true);
      } finally {
        if (orderId) setReorderBusy(null);
      }
    },
    [api, reorderBusy, setStatusMsg, t],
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
                accessibilityRole={statusIsError ? 'alert' : undefined}
                accessibilityLiveRegion="polite"
              >
                {status}
              </Text>
            ) : null}
            {error && orders.length > 0 ? (
              <View style={styles.inlineError} accessibilityRole="alert">
                <Text style={[type.caption, { color: colors.statusError, flex: 1 }]}>{t('profile.ordersRefreshFailed')}</Text>
                <TouchableOpacity
                  onPress={() => void refresh()}
                  style={styles.inlineRetry}
                  accessibilityRole="button"
                  accessibilityLabel={t('tracking.retry')}
                >
                  <Text style={[type.label, { color: colors.accent }]}>{t('tracking.retry')}</Text>
                </TouchableOpacity>
              </View>
            ) : null}
          </View>
        }
        ListEmptyComponent={
          loading ? (
            <View style={{ padding: 16 }}>
              <SkeletonView
                blocks={[
                  { kind: 'text', widthRatio: 0.7, heightPx: 20 },
                  { kind: 'text', widthRatio: 1, heightPx: 88 },
                  { kind: 'text', widthRatio: 1, heightPx: 88 },
                ]}
              />
            </View>
          ) : error ? (
            <EmptyStateView kind="error" title={t('aux.loadFailed')} body={t('aux.loadFailedBody')} onCTA={() => void refresh()} />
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
          const createdLabel = formatOrderTimestamp(order.createdAt, locale);
          const itemsLabel = t(n === 1 ? 'orders.itemOne' : 'orders.itemCount').replace('{count}', String(n));
          const substitutedLabel = subbed > 0 ? ` · ${t('orders.substitutedCount').replace('{count}', String(subbed))}` : '';

          return (
            <View key={id} style={styles.card}>
              <TouchableOpacity
                style={styles.cardHead}
                activeOpacity={0.7}
                onPress={() => void toggleExpandOrder(id)}
                testID="order-card"
                accessibilityRole="button"
                accessibilityState={{ expanded: isExpanded }}
                accessibilityLabel={t('orders.cardA11y')
                  .replace('{id}', id.slice(0, 8))
                  .replace('{items}', itemsLabel)
                  .replace('{status}', localizedStatusLabel(status, t))
                  .replace('{total}', formatPaisa(order.totalPaisa ?? 0))}
              >
                <View style={styles.headRow}>
                  <Text style={[type.bodyStrong, { color: colors.text, flex: 1 }]} numberOfLines={1}>
                    {String(order.items?.[0]?.name ?? itemsLabel)}
                  </Text>
                  <Text style={styles.price}>{formatPaisa(order.totalPaisa ?? 0)}</Text>
                </View>
                <View style={styles.headRow}>
                  <Text style={styles.meta} numberOfLines={1}>
                    #{id.slice(0, 8)} · {itemsLabel}{substitutedLabel}
                  </Text>
                  {createdLabel ? (
                    <Text style={styles.meta}>{createdLabel}</Text>
                  ) : null}
                </View>
                <View style={styles.headRow}>
                  <StatusPill status={status} />
                  <Feather name={isExpanded ? 'chevron-up' : 'chevron-down'} size={18} color={colors.textMuted}  importantForAccessibility="no" />
                </View>
              </TouchableOpacity>

              {isExpanded ? (
                <View style={styles.expanded}>
                  {order.items && order.items.length > 0 ? (
                    <View style={styles.block}>
                      <Text style={styles.blockLabel}>{t('orders.items')}</Text>
                      {order.items.map((it: any, idx: number) => {
                        const mods = formatCustomizations(it.customizations);
                        return (
                          <View key={idx} style={styles.itemRow}>
                            <View style={{ flex: 1 }}>
                              <Text style={[type.body, { color: colors.text }]}>
                                {String(it.name ?? t('orders.itemFallback'))} × {it.quantity}
                                {it.substituteOfProductId ? ` · ${t('orders.substituted')}` : ''}
                              </Text>
                              {mods ? <Text style={[type.caption, { color: colors.textMuted }]}>{mods}</Text> : null}
                            </View>
                            {it.unitPricePaisa != null ? (
                              <Text style={[type.body, { color: colors.textSecondary }]}>
                                {formatPaisa(it.unitPricePaisa * it.quantity)}
                              </Text>
                            ) : null}
                          </View>
                        );
                      })}
                    </View>
                  ) : null}

                  {order.deliveryAddress || order.addressLine1 ? (
                    <View style={styles.infoRow}>
                      <Feather name="map-pin" size={14} color={colors.textMuted}  importantForAccessibility="no" />
                      <Text style={[styles.infoText, { maxHeight: 38 }]} numberOfLines={2} ellipsizeMode="tail">
                        {String(order.deliveryAddress || order.addressLine1)}
                      </Text>
                    </View>
                  ) : null}
                  {orderPayments[id] ? (
                    <View style={styles.infoRow}>
                      <Feather name="credit-card" size={14} color={colors.textMuted}  importantForAccessibility="no" />
                      <Text style={styles.infoText}>
                        {localizedStatusLabel(orderPayments[id].status, t)} · {formatPaisa(orderPayments[id].amountPaisa ?? 0)}
                      </Text>
                    </View>
                  ) : null}
                  {orderReturns[id] ? (
                    <View style={styles.infoRow}>
                      <Feather name="rotate-ccw" size={14} color={colors.statusWarning}  importantForAccessibility="no" />
                      <Text style={[styles.infoText, { color: colors.statusWarning }]}>
                        {t('orders.returnStatus').replace('{status}', localizedStatusLabel(String(orderReturns[id].status ?? ''), t))}
                      </Text>
                    </View>
                  ) : null}
                  {order.deliveryNote ? (
                    <View style={styles.infoRow}>
                      <Feather name="message-square" size={14} color={colors.textMuted}  importantForAccessibility="no" />
                      <Text style={styles.infoText} numberOfLines={2}>{String(order.deliveryNote)}</Text>
                    </View>
                  ) : null}
                  {status === 'DELIVERED' && typeof order.returnWindowMsRemaining === 'number' ? (
                    <View style={styles.infoRow}>
                      <Feather name="clock" size={14} color={colors.textMuted}  importantForAccessibility="no" />
                      <Text style={styles.infoText}>{t('orders.returnWindow').replace('{time}', fmtWindow(order.returnWindowMsRemaining))}</Text>
                    </View>
                  ) : null}

                  <View style={styles.actions}>
                    {n > 0 ? <AppButton title={againLabel} variant="ghost" disabled={reorderBusy === id} onPress={() => void reorder(id)} /> : null}
                    <AppButton title={t('orders.details')} variant="ghost" onPress={() => (navigation as any).navigate('orderDetail', { orderId: id })} />
                    {!TERMINAL_ORDER_STATUSES.has(status) ? (
                      <AppButton title={t('orders.track')} variant="ghost" onPress={() => (navigation as any).navigate('orderTracking', { orderId: id })} />
                    ) : null}
                    {['CREATED', 'PENDING_PAYMENT', 'PAYMENT_CONFIRMED', 'STORE_ACCEPTED', 'PICKING', 'PACKED'].includes(status) ? (
                      <AppButton title={t('orders.cancel')} variant="danger" testID="order-cancel" onPress={() => setCancelTarget(id)} />
                    ) : null}
                    {status === 'DELIVERED' && (order.returnWindowMsRemaining ?? 0) > 0 ? (
                      <AppButton title={t('orders.return')} variant="ghost" onPress={() => setReturnTarget(id)} />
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
                            accessibilityLabel={t(s === 1 ? 'orders.starOne' : 'orders.star').replace('{count}', String(s))}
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
                      <AppButton title={t('orders.submitRating')} disabled={ratingBusy === id} onPress={() => void submitRating(id)} />
                    </View>
                  ) : null}

                  {status === 'DELIVERED' && !orderTipAmounts[id] ? (
                    <View style={styles.block}>
                      <Text style={styles.blockLabel}>{t('orders.tipRider')}</Text>
                      <View style={styles.actions}>
                        {[1000, 2000, 5000].map((p) => (
                          <AppButton key={p} title={formatPaisa(p)} variant="ghost" disabled={tipBusy === id} onPress={() => void addTip(id, p)} />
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

      <DialogModal
        visible={returnTarget !== null}
        title={t('returns.requestTitle')}
        body={t('returns.reasonPrompt')}
        onClose={() => { if (!returnBusy) setReturnTarget(null); }}
        loading={returnBusy}
        stacked
        actions={[
          ...RETURN_CODES.map((code) => ({
            label: t(RETURN_REASON_KEYS[code]),
            kind: 'secondary' as const,
            testID: `return-reason-${code.toLowerCase()}`,
            onPress: (): Promise<void> => (returnTarget ? submitReturn(returnTarget, code) : Promise.resolve()),
          })),
          { label: t('orders.keepIt'), kind: 'secondary' as const, testID: 'return-reason-cancel', onPress: () => setReturnTarget(null) },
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
    status: { marginTop: 4 },
    inlineError: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 4 },
    inlineRetry: { minHeight: MIN_TAP_TARGET, minWidth: MIN_TAP_TARGET, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4 },
    input: {
      borderWidth: 1, borderColor: colors.borderStrong, borderRadius: 8, padding: 10,
      marginTop: 4, backgroundColor: colors.surface, color: colors.text, fontSize: 14, minHeight: 44,
    },
    loadingMore: { textAlign: 'center', color: colors.textMuted, fontSize: 12, paddingVertical: 8 },
  });
}
