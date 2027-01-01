import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { AppState, Image, Linking, Platform, RefreshControl, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useIsFocused, useNavigation, useRoute } from '@react-navigation/native';
import { useTheme } from '../theme/ThemeProvider';
import { type, MIN_TAP_TARGET } from '../theme/type';
import { useBuyerApi, errorMessage } from '../hooks/useBuyerApi';
import { useSecureAuth } from '../state/SecureAuthProvider';
import { apiBaseUrl } from '../config/apiBaseUrl';
import {
  TrackingTimelineView,
  trackingTimeline,
} from '../components/TrackingTimelineView';
import { stepTimesFromEvents } from '../utils/trackingTimeline';
import { StatusPill } from '../components/StatusPill';
import { EmptyStateView } from '../components/EmptyStateView';
import { SkeletonView } from '../components/SkeletonView';
import { ScreenHeader } from '../components/ScreenHeader';
import { AppButton } from '../components/AppButton';
import { DialogModal } from '../components/DialogModal';
import { formatPaisa } from '../components/PriceText';
import { toast } from '../components/ToastContainer';
import { maxContentWidth } from '../theme/adaptive';
import { riderMapsUrl } from '../utils/maps';
import RiderMap from '../components/RiderMap';
import { anchorCountdown, formatCountdown, remainingSeconds, type CountdownAnchor } from '../utils/etaCountdown';
import { localizedStatusLabel } from '../utils/statusLabel';
import { riderCardMode, TERMINAL_ORDER_STATUSES as TERMINAL } from '../utils/orderTrackingRiderCard';
import { etaRangeLabel } from '@faltu/buyer-app';
import type { CodView, DeliveryProof, Order, OrderTimeline, RiderLocation } from '@faltu/api-client';
import { useLocale } from '../i18n/LocaleProvider';

const POLL_MS = 20_000;

const VEHICLE_KEYS: Record<string, string> = {
  bike: 'tracking.vehicleBike',
  scooter: 'tracking.vehicleScooter',
  cycle: 'tracking.vehicleBicycle',
  ev: 'tracking.vehicleEV',
  'ev-bike': 'tracking.vehicleEVBike',
  'ev-scooter': 'tracking.vehicleEVScooter',
  auto: 'tracking.vehicleAuto',
  walk: 'tracking.vehicleWalk',
};
const vehicleLabel = (v: string | null | undefined, t: (key: string) => string): string =>
  v ? (VEHICLE_KEYS[v] ? t(VEHICLE_KEYS[v]) : v) : t('tracking.deliveryPartner');

/** One-line headline for the hero card — the sentence a world-class tracker leads with. */
function headlineFor(
  status: string,
  phase: string,
  etaMinutes: number | null,
  etaRange: string | null,
  overdue: boolean,
  t: (key: string) => string,
): string {
  if (status === 'DELIVERED') return t('tracking.delivered');
  if (status === 'CANCELLED' || status === 'REFUNDED') return t('tracking.cancelled');
  if (phase === 'return') return t('tracking.returnProgress');
  if (phase === 'delivery_issue') return t('tracking.deliveryIssue');
  // Local countdown passed the server's own point estimate while the order is
  // still moving — say so instead of parroting a stale "5–6 min" window.
  if (overdue && (phase === 'out_for_delivery' || phase === 'preparing')) return t('tracking.runningLate');
  if (phase === 'out_for_delivery') {
    // Range wins over the point estimate (S1.1): "8–13 min", never a hard
    // single number the delivery might contradict.
    if (etaRange) return t('tracking.arrivingRange').replace('{range}', etaRange);
    return etaMinutes != null ? t('tracking.arrivingMinutes').replace('{minutes}', String(etaMinutes)) : t('tracking.outForDelivery');
  }
  if (phase === 'preparing') {
    // Backend folds PAYMENT_CONFIRMED into 'preparing', but the store hasn't
    // accepted yet — don't claim otherwise before STORE_ACCEPTED.
    return status === 'PAYMENT_CONFIRMED' ? t('tracking.waitingStore') : t('tracking.preparing');
  }
  if (phase === 'awaiting_payment') return t('tracking.awaitingPayment');
  if (phase === 'settled') return t('tracking.settled');
  return localizedStatusLabel(status, t);
}

function heroSurface(phase: string, colors: ReturnType<typeof useTheme>['colors']): string {
  if (phase === 'delivered' || phase === 'settled') return colors.statusSuccessSurface;
  if (phase === 'cancelled') return colors.statusErrorSurface;
  if (phase === 'delivery_issue' || phase === 'return') return colors.statusWarningSurface;
  if (phase === 'out_for_delivery') return colors.accentSoft;
  return colors.statusInfoSurface;
}

function relTime(iso: string | null | undefined, t: (key: string) => string, locale: string): string {
  if (!iso) return t('tracking.unknown');
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return t('tracking.unknown');
  const ageSec = Math.max(0, Math.round((Date.now() - date.getTime()) / 1000));
  if (ageSec < 60) return t('tracking.justNow');
  const minutes = Math.round(ageSec / 60);
  if (minutes < 60) return t('tracking.minutesAgo').replace('{minutes}', String(minutes));
  const hours = Math.round(minutes / 60);
  if (hours < 24) return t('tracking.hoursAgo').replace('{hours}', String(hours));
  return date.toLocaleDateString(locale === 'en' ? 'en-IN' : 'hi-IN', { month: 'short', day: 'numeric' });
}

export function OrderTrackingScreen() {
  const orderId = String(useRoute<any>().params?.orderId ?? '');
  const { token } = useSecureAuth();
  // Opaque credentials cannot safely be decoded into a buyer identity. Use
  // an in-memory epoch, never the bearer token itself as a React key.
  const [session, setSession] = useState({ token, generation: 0 });
  if (session.token !== token) {
    setSession({ token, generation: session.generation + 1 });
    return null;
  }
  if (!token || !orderId) return null;
  return <OrderTrackingContent key={JSON.stringify([session.generation, orderId])} orderId={orderId} />;
}

function OrderTrackingContent({ orderId }: { orderId: string }) {
  const { colors } = useTheme();
  const { t, locale } = useLocale();
  const navigation = useNavigation();
  const api = useBuyerApi();
  const { token } = useSecureAuth();

  const [tl, setTl] = useState<OrderTimeline | null>(null);
  const [order, setOrder] = useState<Order | null>(null);
  const [assigned, setAssigned] = useState(false);
  const [riderLoc, setRiderLoc] = useState<RiderLocation | null>(null);
  const [cod, setCod] = useState<CodView | null>(null);
  const [proof, setProof] = useState<DeliveryProof | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [cancelVisible, setCancelVisible] = useState(false);
  const [cancelBusy, setCancelBusy] = useState(false);
  const loadInFlight = useRef(false);
  const activeRef = useRef(true);
  const generationRef = useRef(0);
  const focused = useIsFocused();
  const [foreground, setForeground] = useState(AppState.currentState === 'active' || AppState.currentState == null);
  const visible = focused && foreground;
  useLayoutEffect(() => {
    activeRef.current = true;
    return () => {
      activeRef.current = false;
      generationRef.current += 1;
      loadInFlight.current = false;
    };
  }, []);
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => setForeground(state === 'active'));
    return () => subscription.remove();
  }, []);

  const load = useCallback(async () => {
    if (!orderId || !token || !activeRef.current || loadInFlight.current) return;
    const generation = generationRef.current;
    const isCurrent = () => activeRef.current && generationRef.current === generation;
    loadInFlight.current = true;
    try {
      // The timeline is the authority for terminal state. If it is unavailable,
      // keep the last known snapshot and do not infer CREATED or resurrect a
      // stale dispatch assignment from a failed polling request.
      let t: OrderTimeline;
      try {
        t = await api.track(orderId);
        if (!isCurrent()) return;
        setTl(t);
        setError('');
      } catch (e) {
        if (!isCurrent()) return;
        setError(errorMessage(e));
        return;
      }
      try {
        const detail = await api.getOrderById(orderId);
        if (!isCurrent()) return;
        if (String(detail.id) === orderId) setOrder(detail);
      } catch { /* detail is progressive enhancement */ }
      if (!isCurrent()) return;
      const newStatus = String(t?.status ?? 'CREATED');
      // Terminal orders (DELIVERED/CANCELLED/REFUNDED/...) must never show a
      // live rider card: the assignment row persists in the DB, so a naive
      // `assigned = true` would keep "Rider assigned — locating..." (and the map)
      // on a completed order. Drop every piece of live-rider state here and stop
      // fetching the assignment — a delayed/reconnect event re-running load()
      // lands here again and stays clear. The poller also stops at terminal.
      if (TERMINAL.has(newStatus)) {
        setAssigned(false);
        setRiderLoc(null);
      } else {
        try {
          const a = await api.getDispatchAssignment(orderId);
          if (!isCurrent()) return;
          setAssigned(Boolean(a?.riderId));
          if (a?.riderId) {
            const location = await api.getDispatchLocation(a.riderId);
            if (!isCurrent()) return;
            setRiderLoc(location);
          } else {
            setRiderLoc(null);
          }
        } catch {
          if (!isCurrent()) return;
          setAssigned(false);
          setRiderLoc(null);
        }
      }
      if (!isCurrent()) return;
      try {
        const c = await api.raw.getOrderCod(orderId);
        if (isCurrent()) setCod(c && c.outstandingPaisa ? c : null);
      } catch { if (isCurrent()) setCod(null); }
      if (!isCurrent()) return;
      try {
        const result = await api.raw.getDeliveryProof(orderId);
        if (isCurrent()) setProof(result);
      } catch { if (isCurrent()) setProof(null); }
    } finally {
      if (isCurrent()) {
        loadInFlight.current = false;
        setLoading(false);
      }
    }
  }, [api, orderId, token]);

  useEffect(() => {
    if (visible) void load();
  }, [load, visible]);

  // Live polling while the order is still moving — stops itself at terminal states.
  const status = String(tl?.status ?? 'CREATED');
  useEffect(() => {
    if (!visible || !tl || TERMINAL.has(status)) return;
    const h = setInterval(() => void load(), POLL_MS);
    return () => clearInterval(h);
  }, [tl, status, load, visible]);

  const styles = useMemo(() => makeStyles(colors), [colors]);
  const phase = tl?.phase ?? 'unknown';
  // Live ETA (computed from the rider's position) wins over the status
  // estimate when the server says so — the basis travels with the number.
  const liveEtaMin = tl?.liveEtaMin ?? null;
  const liveEtaMax = tl?.liveEtaMax ?? null;
  const eta = liveEtaMin ?? tl?.etaMinutes ?? null;
  // Window from the timeline payload; null until the server sends both bounds
  // (or on a terminal status) — never fabricated client-side.
  const etaRange =
    liveEtaMin != null && liveEtaMax != null
      ? etaRangeLabel({ etaMin: liveEtaMin, etaMax: liveEtaMax })
      : tl && tl.etaMin != null && tl.etaMax != null
        ? etaRangeLabel({ etaMin: tl.etaMin, etaMax: tl.etaMax })
        : null;
  // What the arrival number is based on — an estimate and a rider-derived
  // time must not read the same.
  const etaBasis = tl?.etaBasis ?? 'sla';
  const etaSource =
    etaBasis === 'rider-position'
      ? tl?.etaMode === 'road'
        ? t('tracking.etaRoad')
        : t('tracking.etaRider')
      : t('tracking.etaEstimate');
  const active = Boolean(tl) && !TERMINAL.has(status);
  // Live countdown (Blinkit-style). Only phases where the estimate is a real
  // arrival promise — awaiting payment would tick against an unpaid order.
  const countdownLive = active && eta != null && (phase === 'preparing' || phase === 'out_for_delivery');
  // A range is not overdue at its lower bound. Keep the existing local anchor
  // behavior, but count against the server's upper bound when a range exists.
  const countdownMinutes = etaRange ? (liveEtaMin != null && liveEtaMax != null ? liveEtaMax : tl?.etaMax ?? eta) : eta;
  const showArrivalEstimate = countdownLive && !error;
  const [anchor, setAnchor] = useState<CountdownAnchor | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    if (!countdownLive || countdownMinutes == null) {
      setAnchor(null);
      return;
    }
    setAnchor((prev) => anchorCountdown(prev, `${orderId}:${status}:${countdownMinutes}`, countdownMinutes, Date.now()));
  }, [countdownLive, countdownMinutes, status, orderId]);
  useEffect(() => {
    if (!visible || !anchor) return;
    setNowMs(Date.now());
    const t = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(t);
  }, [anchor, visible]);
  const cdSeconds = anchor ? remainingSeconds(anchor.targetMs, nowMs) : null;
  const overdue = showArrivalEstimate && cdSeconds === 0;
  const stepTimes = useMemo(() => stepTimesFromEvents(tl?.events), [tl]);
  const timeline = useMemo(
    () => trackingTimeline(status, showArrivalEstimate && !overdue ? etaRange ?? (eta != null ? `~${eta} ${t('tracking.minutes')}` : t('tracking.unknown')) : t('tracking.etaNotAvailable'), t),
    [status, eta, etaRange, showArrivalEstimate, overdue, t],
  );
  const itemCount = order?.items?.length ?? 0;
  const storeName = String(order?.store?.name ?? t('store.fallbackName'));
  const address = String(order?.deliveryAddress ?? order?.addressLine1 ?? '');

  const confirmCancel = useCallback(async () => {
    if (cancelBusy) return;
    setCancelBusy(true);
    try {
      await api.cancelOrder(orderId);
      toast('success', t('tracking.cancelled'));
      await load();
    } catch (e) {
      toast('error', errorMessage(e));
    } finally {
      setCancelBusy(false);
      setCancelVisible(false);
    }
  }, [api, cancelBusy, orderId, load, t]);

  // The timeline's fix is the live one (it refreshes with every poll); the
  // one-shot dispatch read is the fallback.
  const liveFix = tl?.riderFix ?? null;
  const riderPos = liveFix ?? riderLoc;
  // Live rider UI (map + open-in-maps + "locating" card) — gated on active so
  // it can never appear on a terminal order, even if the assignment row
  // persists in the DB or a stale riderFix slips through.
  const riderMode = riderCardMode(status, Boolean(tl), assigned, Boolean(riderPos));
  const openMaps = useCallback(() => {
    if (!riderPos) return;
    void Linking.openURL(riderMapsUrl(riderPos.lat, riderPos.lng, Platform.OS)).catch(() => toast('error', t('tracking.mapUnavailable')));
  }, [riderPos, t]);

  return (
    <>
    <ScrollView
      style={styles.root}
      testID="order-tracking"
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={() => {
            setRefreshing(true);
            void load().finally(() => setRefreshing(false));
          }}
        />
      }
    >
      <ScreenHeader
        title={orderId ? `${t('orders.track')} · #${orderId.slice(0, 8)}` : t('orders.track')}
        onBack={() => navigation.goBack()}
      />

      {loading && !tl ? (
        <SkeletonView
          blocks={[
            { kind: 'text', widthRatio: 0.7, heightPx: 24 },
            { kind: 'text', widthRatio: 1, heightPx: 80 },
            { kind: 'text', widthRatio: 1, heightPx: 120 },
          ]}
        />
      ) : null}

      {error && !tl ? <EmptyStateView kind="error" title={t('aux.loadFailed')} body={t('aux.loadFailedBody')} ctaLabel={t('tracking.retry')} onCTA={() => void load()} /> : null}
      {error && tl ? (
        <View style={styles.refreshWarning} testID="tracking-stale-error" accessibilityRole="alert">
          <Feather name="alert-circle" size={16} color={colors.statusWarning}  importantForAccessibility="no" />
          <Text style={styles.refreshWarningText}>{t('tracking.liveUnavailable')}</Text>
          <TouchableOpacity
            style={styles.refreshWarningAction}
            onPress={() => void load()}
            accessibilityRole="button"
            accessibilityLabel={t('tracking.retry')}
          >
            <Text style={[type.label, { color: colors.accent }]}>{t('tracking.retry')}</Text>
          </TouchableOpacity>
        </View>
      ) : null}

      {tl ? (
        <>
          {/* Hero — headline first, the sentence users read at a glance */}
          <View style={[styles.hero, { backgroundColor: heroSurface(phase, colors) }]}>
            <View style={styles.heroTop}>
              <StatusPill status={status} />
              <Text style={[type.caption, { color: colors.textSecondary }]}>
                {t('tracking.updated').replace('{time}', relTime(tl.updatedAt, t, locale))}
              </Text>
            </View>
            <Text
              style={styles.headline}
              accessibilityRole="header"
              accessibilityLiveRegion="polite"
              testID="tracking-headline"
            >
              {error ? t('tracking.lastKnownStatus').replace('{status}', localizedStatusLabel(status, t)) : headlineFor(status, phase, eta, etaRange, overdue, t)}
            </Text>
            {showArrivalEstimate && !overdue ? (
              <View style={styles.etaRow}>
                {etaRange ? (
                  <Text style={styles.etaNum}>{etaRange}</Text>
                ) : cdSeconds != null ? (
                  <Text style={styles.etaNum} testID="eta-countdown">
                    {formatCountdown(cdSeconds)}
                  </Text>
                ) : (
                  <>
                    <Text style={styles.etaNum}>{eta}</Text>
                    <Text style={styles.etaUnit}>{t('tracking.minutes')}</Text>
                  </>
                )}
                <Text style={[type.caption, { color: colors.textSecondary }]}>
                  {etaSource}
                </Text>
              </View>
            ) : null}
            {showArrivalEstimate && !overdue ? <Text style={[type.caption, { color: colors.textSecondary }]}>{t('tracking.estimateOnly')}</Text> : null}
            {phase === 'awaiting_payment' ? <Text testID="tracking-payment-pending" style={[type.body, { color: colors.textSecondary }]}>{t('tracking.paymentPendingNote')}</Text> : null}
            {tl.deliveryNote ? (
              <View style={styles.row}>
                <Feather name="message-square" size={13} color={colors.textSecondary}  importantForAccessibility="no" />
                <Text style={[type.caption, { color: colors.textSecondary, flex: 1 }]}>
                  {tl.deliveryNote}
                </Text>
              </View>
            ) : null}
          </View>

          {/* Live rider map (web no-ops — RiderMap handles the split). Never
              render it for a terminal order, even if a stale riderFix slipped
              through the poller (which stops at terminal states). */}
          {!error && riderMode === 'map' ? <RiderMap lat={riderPos!.lat} lng={riderPos!.lng} /> : null}

          {/* Progress stepper with real event timestamps. Terminal cancelled/refunded
              orders must not show future pending steps; the hero already states
              the final outcome. */}
          {status !== 'CANCELLED' && status !== 'REFUNDED' ? (
            <View style={styles.card}>
              <Text style={styles.cardLabel}>{t('tracking.progress')}</Text>
              <TrackingTimelineView timeline={timeline} times={stepTimes} />
            </View>
          ) : null}

          {/* Rider / delivery partner */}
          {!error && riderMode === 'map' ? (
            <TouchableOpacity
              style={[styles.card, styles.row]}
              onPress={openMaps}
              accessibilityRole="button"
              accessibilityLabel={t('tracking.openMaps')}
              testID="tracking-open-maps"
            >
              <View style={styles.avatar}>
                <Feather name="navigation" size={18} color={colors.text}  importantForAccessibility="no" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[type.bodyStrong, { color: colors.text }]}>
                  {vehicleLabel(riderPos!.vehicleType, t)}
                </Text>
                <Text style={[type.caption, { color: colors.textMuted }]}>
                  {t('tracking.deliveryPartner')} · {t('tracking.updated').replace('{time}', relTime(riderPos!.updatedAt, t, locale))}
                  {tl?.etaDistanceKm != null ? ` · ${t('tracking.distanceAway').replace('{distance}', Number(tl.etaDistanceKm).toFixed(1))}` : ''}
                </Text>
              </View>
              <Text style={[type.label, { color: colors.accent }]}>{t('tracking.openMaps')}</Text>
            </TouchableOpacity>
          ) : !error && riderMode === 'locating' ? (
            <View style={[styles.card, styles.row]}>
              <View style={styles.avatar}>
                <Feather name="truck" size={18} color={colors.text}  importantForAccessibility="no" />
              </View>
              <Text style={[type.body, { color: colors.text, flex: 1 }]}>
                {t('tracking.riderLocating')}
              </Text>
            </View>
          ) : null}

          {/* Where it's going */}
          {address ? (
            <View style={styles.card}>
              <Text style={styles.cardLabel}>{t('tracking.deliveringTo')}</Text>
              <View style={styles.row}>
                <Feather name="map-pin" size={15} color={colors.textMuted}  importantForAccessibility="no" />
                <Text style={[type.body, { color: colors.text, flex: 1 }]}>
                  {address}
                </Text>
              </View>
            </View>
          ) : null}

          {/* Order summary → details */}
          <TouchableOpacity
            style={styles.card}
            onPress={() => (navigation as any).navigate('orderDetail', { orderId })}
            accessibilityRole="button"
            accessibilityLabel={t('tracking.details')}
            testID="tracking-order-details"
          >
            <View style={[styles.row, { justifyContent: 'space-between' }]}>
              <View style={[styles.row, { flex: 1, gap: 8 }]}>
                <Feather name="shopping-bag" size={15} color={colors.textMuted}  importantForAccessibility="no" />
                <Text style={[type.body, { color: colors.text, flex: 1 }]}>
                  {storeName}
                  {itemCount > 0 ? ' · ' + t('tracking.itemCount').replace('{count}', String(itemCount)) : ''}
                </Text>
              </View>
              <Text style={[type.bodyStrong, { color: colors.text }]}>
                {formatPaisa(tl.totalPaisa)}
              </Text>
            </View>
            {cod ? (
              <View style={[styles.row, { marginTop: 8 }]}>
                <Feather name="credit-card" size={14} color={colors.statusWarning}  importantForAccessibility="no" />
                <Text style={[type.caption, { color: colors.statusWarning }]}>
                  {t('tracking.codDue').replace('{amount}', formatPaisa(cod.outstandingPaisa))}
                </Text>
              </View>
            ) : null}
            {tl.actions.canRate ? (
              <View style={[styles.row, { marginTop: 8 }]}>
                <Feather name="star" size={14} color={colors.accent}  importantForAccessibility="no" />
                <Text style={[type.caption, { color: colors.accent }]}>
                  {t('tracking.rateDelivered')}
                </Text>
              </View>
            ) : null}
          </TouchableOpacity>

          {/* Delivery proof */}
          {proof ? (
            <View style={[styles.card, styles.row]}>
              <Feather name="check-circle" size={16} color={colors.statusSuccess}  importantForAccessibility="no" />
              <View style={{ flex: 1 }}>
                <Text style={[type.body, { color: colors.text }]}>{t('tracking.deliveredProof')}</Text>
                <Text style={[type.caption, { color: colors.textMuted }]}>
                  {localizedStatusLabel(proof.status, t)} · {t('tracking.proofAttempt').replace('{count}', String(proof.attempts))}
                </Text>
              </View>
              {proof.photoUrl ? (
                <Image
                  source={{
                    uri: (() => {
                      // Legacy proof rows stored /images/:id; route them through
                      // the same private, order-scoped reader as newly uploaded proof.
                      const path = proof.photoUrl!
                        .replace(/^https?:\/\/[^/]+/i, '')
                        .replace(/^\/images\//, `/orders/${orderId}/delivery-proof/photo/`);
                      return `${apiBaseUrl().replace(/\/$/, '')}${path.startsWith('/') ? path : `/${path}`}`;
                    })(),
                    headers: token ? { Authorization: `Bearer ${token}` } : undefined,
                  }}
                  style={styles.proofImg}
                  resizeMode="cover"
                  accessible
                  accessibilityRole="image"
                  accessibilityLabel={t('tracking.proofPhotoLabel')}
                />
              ) : null}
            </View>
          ) : null}

          {/* Existing Help screen lets the buyer select the relevant order. */}
          <View style={styles.card}>
            <Text style={[type.body, { color: colors.textSecondary }]}>{t('tracking.helpNote')}</Text>
            <TouchableOpacity style={styles.refreshWarningAction} onPress={() => (navigation as any).navigate('profile', { screen: 'help' })} accessibilityRole="button" testID="tracking-help">
              <Text style={[type.label, { color: colors.accent }]}>{t('tracking.help')}</Text>
            </TouchableOpacity>
          </View>
          {/* Actions */}
          <View style={styles.actions}>
            {tl.actions.canCancel ? (
              <AppButton title={t('tracking.cancelAction')} variant="danger" onPress={() => setCancelVisible(true)} testID="tracking-cancel" />
            ) : null}
            <AppButton
              title={t('tracking.details')}
              variant="ghost"
              onPress={() => (navigation as any).navigate('orderDetail', { orderId })}
            />
          </View>
        </>
      ) : null}
    </ScrollView>
    <DialogModal
      visible={cancelVisible}
      title={t('tracking.cancelTitle')}
      body={t('tracking.cancelBody')}
      onClose={() => { if (!cancelBusy) setCancelVisible(false); }}
      loading={cancelBusy}
      actions={[
        { label: t('tracking.cancelKeep'), kind: 'secondary', onPress: () => setCancelVisible(false) },
        { label: t('tracking.cancelAction'), kind: 'destructive', onPress: confirmCancel },
      ]}
    />
    </>
  );
}

function makeStyles(colors: ReturnType<typeof useTheme>['colors']) {
  return StyleSheet.create({
    root: {
      flex: 1,
      padding: 16,
      backgroundColor: colors.bgRaised,
      maxWidth: maxContentWidth(),
      alignSelf: 'center',
      width: '100%',
    },
    hero: { borderRadius: 16, padding: 16, gap: 8, marginBottom: 12 },
    refreshWarning: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      padding: 12,
      marginBottom: 12,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: colors.statusWarning,
      backgroundColor: colors.statusWarningSurface,
    },
    refreshWarningText: { flex: 1, fontSize: 12, color: colors.text },
    refreshWarningAction: { minHeight: MIN_TAP_TARGET, minWidth: MIN_TAP_TARGET, justifyContent: 'center', paddingHorizontal: 4 },
    heroTop: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
    headline: { fontSize: 22, fontWeight: '800', color: colors.text, letterSpacing: -0.3 },
    etaRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', gap: 6 },
    etaNum: { fontSize: 34, fontWeight: '800', color: colors.text },
    etaUnit: { fontSize: 15, fontWeight: '700', color: colors.text },
    card: {
      backgroundColor: colors.surface,
      borderRadius: 16,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
      padding: 14,
      gap: 8,
      marginBottom: 12,
    },
    cardLabel: { fontSize: 12, fontWeight: '600', color: colors.textSecondary },
    row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    avatar: {
      width: 40,
      height: 40,
      borderRadius: 20,
      backgroundColor: colors.accentSoft,
      alignItems: 'center',
      justifyContent: 'center',
    },
    proofImg: { width: 44, height: 44, borderRadius: 8 },
    actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 4, marginBottom: 16 },
  });
}
