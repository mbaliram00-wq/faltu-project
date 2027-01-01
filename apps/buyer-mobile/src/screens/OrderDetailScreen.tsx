/**
 * OrderDetail — full order view with timeline, items, payment, actions.
 * orderId passed via nav params.
 */
import React, { useState, useCallback, useEffect, useMemo, useRef } from 'react';
import {
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useTheme } from '../theme/ThemeProvider';
import { type, MIN_TAP_TARGET } from '../theme/type';
import { useNavigation, useRoute } from '@react-navigation/native';
import { useBuyerApi, errorMessage } from '../hooks/useBuyerApi';
import { TrackingTimelineView, trackingTimeline } from '../components/TrackingTimelineView';
import { EmptyStateView } from '../components/EmptyStateView';
import { DialogModal } from '../components/DialogModal';
import { SkeletonView } from '../components/SkeletonView';
import type { SkeletonBlock } from '../components/SkeletonView';
import { ScreenHeader } from '../components/ScreenHeader';
import { formatPaisa } from '../components/PriceText';
import { BillSummary } from '../components/BillSummary';
import { toast } from '../components/ToastContainer';
import { maxContentWidth } from '../theme/adaptive';
import { RETURN_REASON_CODES, type Order } from '@faltu/api-client';
import { localizedStatusLabel } from '../utils/statusLabel';
import { formatCustomizations } from '../utils/cartLineDisplay';
import { useLocale } from '../i18n/LocaleProvider';

const ORDER_SKELETON: SkeletonBlock[] = [
  { kind: 'heading', widthRatio: 0.6, heightPx: 24 },
  { kind: 'divider', widthRatio: 1, heightPx: 1 },
  { kind: 'text', widthRatio: 0.8, heightPx: 16 },
  { kind: 'text', widthRatio: 0.5, heightPx: 16 },
  { kind: 'text', widthRatio: 0.7, heightPx: 16 },
];

const RETURN_CODES = RETURN_REASON_CODES;
const CANCELLABLE = new Set(['CREATED', 'PENDING_PAYMENT', 'PAYMENT_CONFIRMED', 'STORE_ACCEPTED', 'PICKING', 'PACKED']);
const RETURN_REASON_KEYS: Record<(typeof RETURN_CODES)[number], string> = {
  DAMAGED: 'returns.reasons.damaged',
  WRONG_ITEM: 'returns.reasons.wrong',
  EXPIRED: 'returns.reasons.expired',
  UNDERWEIGHT: 'returns.reasons.underweight',
  MISSING: 'returns.reasons.missing',
  QUALITY: 'returns.reasons.quality',
  OTHER: 'returns.reasons.other',
};

export function OrderDetailScreen() {
  const route = useRoute<any>();
  const orderId = String(route.params?.orderId ?? '');
  return <OrderDetailContent key={orderId} orderId={orderId} />;
}

function OrderDetailContent({ orderId }: { orderId: string }) {
  const { colors } = useTheme();
  const { t } = useLocale();
  const navigation = useNavigation();
  const api = useBuyerApi();

  const [order, setOrder] = useState<Order | null>(null);
  const [payment, setPayment] = useState<any>(null);
  const [timeline, setTimeline] = useState<{ events: any[]; currentStatus: string } | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [cancelVisible, setCancelVisible] = useState(false);
  const [cancelBusy, setCancelBusy] = useState(false);
  const [ratingStars, setRatingStars] = useState(0);
  const [ratingComment, setRatingComment] = useState('');
  const [ratingBusy, setRatingBusy] = useState(false);
  const [rated, setRated] = useState(false);
  const [tipBusy, setTipBusy] = useState(false);
  const [tipGiven, setTipGiven] = useState(false);
  const [error, setError] = useState('');
  const readRequestId = useRef(0);

  const load = useCallback(async () => {
    if (!orderId) { setLoading(false); return; }
    const requestId = ++readRequestId.current;
    setPayment(null);
    setTimeline(null);
    try {
      const o = await api.getOrderById(orderId);
      if (requestId !== readRequestId.current) return;
      if (String(o.id) !== orderId) throw new Error('Order response mismatch');
      setOrder(o);
      setError('');
      if (o.paymentMethod !== 'COD') {
        try {
          const p = await api.getPaymentByOrder(orderId);
          if (requestId !== readRequestId.current) return;
          if (String(p.orderId) === orderId) setPayment(p);
        } catch { /* Unknown payment state is not proof of payment. */ }
      }
    } catch (e) {
      if (requestId !== readRequestId.current) return;
      setOrder(null);
      setError(errorMessage(e));
      setLoading(false);
      setRefreshing(false);
      return;
    }
    if (requestId !== readRequestId.current) return;
    try {
      const tl = await api.track(orderId);
      if (requestId !== readRequestId.current) return;
      const currentStatus = String(tl.status);
      setTimeline({ events: tl.events, currentStatus });
    } catch { /* timeline is optional detail */ }
    finally {
      if (requestId === readRequestId.current) { setLoading(false); setRefreshing(false); }
    }
  }, [api, orderId]);

  useEffect(() => {
    void load();
    return () => { readRequestId.current += 1; };
  }, [load]);

  const onRefresh = useCallback(() => {
    setRefreshing(true);
    void load();
  }, [load]);

  const confirmCancel = useCallback(async () => {
    if (cancelBusy) return;
    setCancelBusy(true);
    try {
      await api.cancelOrder(orderId);
      await load();
      toast('success', t('orders.cancelled'));
    } catch (e) {
      toast('error', errorMessage(e));
    } finally {
      setCancelBusy(false);
      setCancelVisible(false);
    }
  }, [api, cancelBusy, orderId, load, t]);

  const submitRating = useCallback(async () => {
    if (ratingBusy) return;
    if (!ratingStars) { toast('info', t('orders.pickStars')); return; }
    setRatingBusy(true);
    try {
      await api.rateOrder(orderId, ratingStars, ratingComment || undefined);
      setRated(true);
      toast('success', t('orders.rateSuccess').replace('{stars}', String(ratingStars)));
    } catch (e) {
      toast('error', errorMessage(e));
    } finally {
      setRatingBusy(false);
    }
  }, [api, orderId, ratingBusy, ratingStars, ratingComment, t]);

  const addTip = useCallback(async (amountPaisa: number) => {
    if (tipBusy) return;
    setTipBusy(true);
    try {
      await api.addTip(orderId, amountPaisa);
      setTipGiven(true);
      toast('success', t('orders.tipSuccess').replace('{amount}', formatPaisa(amountPaisa)));
    } catch (e) {
      toast('error', errorMessage(e));
    } finally {
      setTipBusy(false);
    }
  }, [api, orderId, tipBusy, t]);

  const styles = useMemo(() => makeStyles(colors), [colors]);
  const isTransit = order?.status === 'IN_TRANSIT' || order?.status === 'PICKED_UP';
  const isDelivered = order?.status === 'DELIVERED';

  if (loading && !order) {
    return (
      <View style={styles.root}>
        <ScreenHeader title={t('orderDetail.title')} onBack={() => navigation.goBack()} />
        <SkeletonView blocks={ORDER_SKELETON} />
      </View>
    );
  }

  if (!order) {
    return (
      <View style={styles.root}>
        <ScreenHeader title={t('orderDetail.title')} onBack={() => navigation.goBack()} />
        {error ? (
          <EmptyStateView
            kind="error"
            title={t('aux.loadFailed')}
            body={t('aux.loadFailedBody')}
            ctaLabel={t('tracking.retry')}
            onCTA={() => { setLoading(true); void load(); }}
          />
        ) : (
          <EmptyStateView
            kind="orders"
            title={t('orderDetail.notFoundTitle')}
            body={t('orderDetail.notFoundBody')}
            ctaLabel={t('orderDetail.viewOrders')}
            onCTA={() => (navigation as any).navigate('ordersMain')}
          />
        )}
      </View>
    );
  }

  return (
    <ScrollView
      style={styles.root}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
      contentContainerStyle={styles.scrollContent}
    >
      <ScreenHeader title={`${t('orderDetail.title')} #${String(order.id).slice(0, 8)}`} onBack={() => navigation.goBack()} />

      {/* Status */}
      <View style={[styles.statusBadge, { backgroundColor: colors.statusInfoSurface }]}>
        <Text style={[type.label, { color: colors.statusInfo }]}>{localizedStatusLabel(String(order.status), t)}</Text>
      </View>
      {typeof order.addItemsWindowMsRemaining === 'number' && order.addItemsWindowMsRemaining > 0 ? (
        <TouchableOpacity
          testID="order-add-items"
          style={[styles.actionBtn, { backgroundColor: colors.accent, marginTop: 8 }]}
          onPress={() => (navigation as any).navigate('home', { screen: 'homeMain' })}
          accessibilityRole="button"
          accessibilityLabel={t('orderDetail.forgotten').replace('{seconds}', String(Math.ceil(order.addItemsWindowMsRemaining / 1000)))}
        >
          <Text style={styles.actionBtnText}>
            {t('orderDetail.forgotten').replace('{seconds}', String(Math.ceil(order.addItemsWindowMsRemaining / 1000)))}
          </Text>
        </TouchableOpacity>
      ) : null}

      {/* Timeline */}
      {timeline ? (
        <View style={styles.timelineWrap}>
          <TrackingTimelineView timeline={trackingTimeline(timeline.currentStatus, t('tracking.etaNotAvailable'), t)} />
        </View>
      ) : null}

      {/* Items */}
      {order.items && order.items.length > 0 ? (
        <View style={styles.section}>
          <Text style={styles.sectionTitle} accessibilityRole="header">{t('orderDetail.items')}</Text>
          {order.items.map((it: any, idx: number) => {
            const mods = formatCustomizations(it.customizations);
            return (
              <View key={idx} style={styles.itemRow}>
                <View style={{ flex: 1, paddingRight: 8 }}>
                  <Text style={[styles.muted, { color: colors.text }]}>
                    {String(it.name ?? it.productId)} × {it.quantity}
                  </Text>
                  {mods ? <Text style={styles.muted}>{mods}</Text> : null}
                </View>
                {it.unitPricePaisa != null ? <Text style={styles.muted}>{formatPaisa(it.unitPricePaisa * it.quantity)}</Text> : null}
              </View>
            );
          })}
        </View>
      ) : null}

      <View style={styles.section}>
        <Text style={styles.sectionTitle} accessibilityRole="header">{t('orderDetail.payment')}</Text>
        <BillSummary
          subtotalPaisa={(order.items ?? []).reduce((s: number, it: any) => s + (it.unitPricePaisa ?? 0) * (it.quantity ?? 0), 0)}
          deliveryPaisa={typeof order.deliveryFeePaisa === 'number' ? order.deliveryFeePaisa : null}
        />
        <Text style={[type.bodyStrong, { color: colors.text }]}>{order.paymentMethod === 'COD' ? t('orderDetail.payOnDelivery') : payment?.provider === 'youpi' ? t('orderDetail.upiYoupi') : t('orderDetail.onlinePayment')}</Text>
        {order.paymentMethod === 'COD' ? (
          <>
            <Text style={styles.muted}>{t('orderDetail.collectionStatus').replace('{status}', order.codStatus ?? t('orderDetail.unknown'))}</Text>
            {typeof order.codDuePaisa === 'number' && typeof order.codCollectedPaisa === 'number' &&
              Number.isSafeInteger(order.codDuePaisa) && Number.isSafeInteger(order.codCollectedPaisa) &&
              order.codDuePaisa >= 0 && order.codCollectedPaisa >= 0 && order.codCollectedPaisa <= order.codDuePaisa ? (
                <Text style={styles.muted}>{t('orderDetail.collectedOutstanding').replace('{collected}', formatPaisa(order.codCollectedPaisa)).replace('{outstanding}', formatPaisa(order.codDuePaisa - order.codCollectedPaisa))}</Text>
              ) : <Text style={styles.muted}>{t('orderDetail.collectionUnavailable')}</Text>}
          </>
        ) : payment?.orderId === order.id ? (
          <Text style={styles.muted}>{payment.status === 'PENDING' ? t('orderDetail.paymentPendingVerify') : t('orderDetail.paymentStatus').replace('{status}', localizedStatusLabel(String(payment.status), t))}</Text>
        ) : <Text style={styles.muted}>{t('orderDetail.paymentUnavailable')}</Text>}
      </View>

      {/* Address */}
      {order.deliveryAddress || order.addressLine1 ? (
        <View style={styles.section}>
          <Text style={styles.sectionTitle} accessibilityRole="header">{t('orderDetail.deliveryAddress')}</Text>
          <Text style={styles.muted}>{String(order.deliveryAddress || order.addressLine1)}</Text>
        </View>
      ) : null}

      {/* Rider tracking */}
      {isTransit ? (
        <View style={styles.section}>
          <TouchableOpacity style={[styles.actionBtn, { backgroundColor: colors.accent }]} onPress={() => (navigation as any).navigate('orderTracking', { orderId })} accessibilityRole="button" accessibilityLabel={t('orderDetail.openTracking')}>
            <Text style={styles.actionBtnText}>{t('orderDetail.openTracking')}</Text>
          </TouchableOpacity>
        </View>
      ) : null}

      {/* Actions */}
      <View style={styles.actions}>
        {CANCELLABLE.has(String(order.status)) ? (
          <TouchableOpacity
            style={[styles.actionBtn, { backgroundColor: colors.danger }]}
            onPress={() => setCancelVisible(true)}
            accessibilityRole="button"
            accessibilityLabel={t('orderDetail.cancel')}
          >
            <Text style={[styles.actionBtnText, { color: colors.textOnError }]}>{t('orderDetail.cancel')}</Text>
          </TouchableOpacity>
        ) : null}

        {isDelivered && (order.returnWindowMsRemaining ?? 0) > 0 ? (
          <TouchableOpacity
            style={[styles.actionBtn, { backgroundColor: colors.statusWarning }]}
            onPress={() => (navigation as any).navigate('returns', { orderId })}
            accessibilityRole="button"
            accessibilityLabel={t('orderDetail.return')}
          >
            <Text style={[styles.actionBtnText, { color: colors.textOnWarning }]}>{t('orderDetail.return')}</Text>
          </TouchableOpacity>
        ) : null}
      </View>

      {/* Rating */}
      {isDelivered && !rated ? (
        <View style={styles.section}>
          <Text style={styles.sectionTitle} accessibilityRole="header">{t('orderDetail.rate')}</Text>
          <View style={styles.stars}>
            {[1, 2, 3, 4, 5].map((s) => (
              <TouchableOpacity
                key={s}
                style={[styles.starBtn, ratingStars >= s && { backgroundColor: colors.accent }]}
                onPress={() => setRatingStars(s)}
                accessibilityRole="button"
                accessibilityLabel={t(s === 1 ? 'orders.starOne' : 'orders.star').replace('{count}', String(s))}
                accessibilityState={{ selected: ratingStars >= s }}
              >
                <Text style={[type.label, { color: ratingStars >= s ? colors.textOnAccentPrimary : colors.textMuted }]}>{s}★</Text>
              </TouchableOpacity>
            ))}
          </View>
          <TextInput
            style={[styles.input, { borderColor: colors.borderStrong, backgroundColor: colors.surface, color: colors.text }]}
            placeholder={t('orders.commentPlaceholder')}
            placeholderTextColor={colors.textMuted}
            value={ratingComment}
            onChangeText={setRatingComment}
            accessibilityLabel={t('orders.ratingComment')}
          />
          <TouchableOpacity
            style={[styles.actionBtn, { backgroundColor: colors.accent, marginTop: 8 }, ratingBusy && { opacity: 0.5 }]}
            onPress={() => void submitRating()}
            disabled={ratingBusy}
            accessibilityRole="button"
            accessibilityLabel={t('orderDetail.submitRating')}
            accessibilityState={{ disabled: ratingBusy, busy: ratingBusy }}
          >
            <Text style={styles.actionBtnText}>{t('orderDetail.submitRating')}</Text>
          </TouchableOpacity>
        </View>
      ) : null}

      {/* Tip */}
      {isDelivered && !tipGiven ? (
        <View style={styles.section}>
          <Text style={styles.sectionTitle} accessibilityRole="header">{t('orderDetail.tipRider')}</Text>
          <View style={styles.tipRow}>
            {[1000, 2000, 5000].map((p) => (
              <TouchableOpacity
                key={p}
                style={[styles.tipBtn, { borderColor: colors.border }, tipBusy && { opacity: 0.5 }]}
                onPress={() => void addTip(p)}
                disabled={tipBusy}
                accessibilityRole="button"
                accessibilityLabel={t('orderDetail.tip').replace('{amount}', formatPaisa(p))}
                accessibilityState={{ disabled: tipBusy, busy: tipBusy }}
              >
                <Text style={[type.label, { color: colors.text }]}>{formatPaisa(p)}</Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>
      ) : null}

      <DialogModal
        visible={cancelVisible}
        title={t('orders.cancelTitle')}
        body={t('orders.cancelBody')}
        onClose={() => { if (!cancelBusy) setCancelVisible(false); }}
        loading={cancelBusy}
        actions={[
          { label: t('orders.keepIt'), kind: 'secondary', onPress: () => setCancelVisible(false) },
          { label: t('orderDetail.cancel'), kind: 'destructive', onPress: confirmCancel },
        ]}
      />
    </ScrollView>
  );
}

function makeStyles(colors: ReturnType<typeof useTheme>['colors']) {
  return StyleSheet.create({
    root: { flex: 1, backgroundColor: colors.bgRaised, padding: 16, maxWidth: maxContentWidth(), alignSelf: 'center', width: '100%' },
    header: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 12 },
    backBtn: { width: MIN_TAP_TARGET, height: MIN_TAP_TARGET, alignItems: 'center', justifyContent: 'center', marginLeft: -12 },
    title: { ...type.title, color: colors.text },
    statusBadge: { alignSelf: 'flex-start', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 12 },
    scrollContent: { paddingBottom: 40 },
    timelineWrap: { marginVertical: 12 },
    section: { marginTop: 16 },
    sectionTitle: { ...type.bodyStrong, color: colors.text, marginBottom: 6 },
    muted: { color: colors.textMuted, fontSize: 13 },
    itemRow: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', paddingVertical: 4 },
    input: { borderWidth: 1, borderRadius: 8, padding: 10, marginTop: 8, minHeight: 44 },
    actions: { flexDirection: 'row', gap: 8, marginTop: 16, flexWrap: 'wrap' },
    actionBtn: { paddingHorizontal: 16, minHeight: MIN_TAP_TARGET, justifyContent: 'center', borderRadius: 8 },
    actionBtnText: { color: colors.textOnAccentPrimary, fontWeight: '600', fontSize: 14 },
    stars: { flexDirection: 'row', gap: 6 },
    starBtn: { width: MIN_TAP_TARGET, height: MIN_TAP_TARGET, borderRadius: 8, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: 'transparent' },
    tipRow: { flexDirection: 'row', gap: 8 },
    tipBtn: { paddingHorizontal: 16, minHeight: MIN_TAP_TARGET, justifyContent: 'center', borderRadius: 8, borderWidth: 1 },
  });
}
