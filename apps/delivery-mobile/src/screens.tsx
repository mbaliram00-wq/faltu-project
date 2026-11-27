/**
 * Rider screens. Each screen answers: where am I, what is happening, what is
 * the next action, what can go wrong, how do I recover.
 */
import { Fragment, useEffect, useState } from 'react';
import { Linking, Modal, Platform, Share, StyleSheet, TouchableOpacity, View, Text } from 'react-native';
import Feather from '@expo/vector-icons/Feather';
import type { DispatchOffer, MyWelfare, Notification } from '@faltu/api-client';
import {
  FAILED_DELIVERY_REASONS,
  availabilitySummary,
  codCollectError,
  classifyEarnings,
  countCompletedInWindow,
  deliveryPhase,
  earningsRows,
  formatPaisa,
  isRetryable,
  hasEarnings,
  isLocationUsable,
  localizedActionLabel,
  localizedCodStatus,
  localizedFailedReason,
  localizedLocationLabel,
  localizedOfferCountdown,
  localizedOfferState,
  localizedOperationalLabel,
  localizedOrderStatusText,
  localizedSyncLabel,
  localizedTimelineLabel,
  locationRecoveryAction,
  locationState,
  mapsUrl,
  normalizePickupHandoverCode,
  maskPhone,
  nextAction,
  offerSecondsRemaining,
  offerState,
  offerUrgency,
  operationalRecovery,
  parseRupeesToPaisa,
  riderDisplayName,
  riderInitials,
  secondaryActions,
  shareTripText,
  sosUrl,
  timelineSteps,
  toSettlementSummary,
  type DeliveryPhase,
  type NotificationRoute,
  type PrimaryAction,
  type OperationalState,
} from '@faltu/delivery-app';
import type { RiderData } from './useRiderData';
import { APP_VERSION, ENABLE_COD_PROOF, VEHICLES, createClient, openLocationSettings, requestRiderOtp, verifyRiderOtp } from './api';
import { toPhoneE164 } from './phone';
import { GLASS, MIN_TAP, TYPE, useAppTheme } from './theme';
import * as ImagePicker from 'expo-image-picker';
import {
  ActionButton,
  Big,
  Body,
  Card,
  ConfirmDialog,
  Divider,
  EmptyState,
  ErrorBanner,
  IconButton,
  KeyValue,
  LabeledInput,
  ListRow,
  ProfileSkeleton,
  ProgressBar,
  Row,
  Screen,
  ScreenHeader,
  SectionTitle,
  SettingsToggle,
  StatTile,
  StatusChip,
} from './ui';

function useTicker(active: boolean, ms = 1000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(timer);
  }, [active, ms]);
  return now;
}

function short(id: string): string {
  return id.slice(0, 8);
}

/** `2026-09-24T04:41:12Z` → `24/09 04:41`; numeric format avoids English month names in Hindi mode. */
function compactDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 16).replace('T', ' ');
  const day = String(d.getDate()).padStart(2, '0');
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const minute = String(d.getMinutes()).padStart(2, '0');
  return `${day}/${month} ${hh}:${minute}`;
}

function offerFactors(o: DispatchOffer): { etaStore?: number; etaBuyer?: number; surge?: number } {
  const raw = (o as { factors?: unknown }).factors;
  if (!raw || typeof raw !== 'object') return {};
  const r = raw as Record<string, unknown>;
  const num = (v: unknown) => (typeof v === 'number' ? v : undefined);
  return {
    etaStore: num(r['etaToStoreMin']),
    etaBuyer: num(r['etaToBuyerMin']),
    surge: num(r['surgeMultiplier']),
  };
}

function phaseLabel(phase: DeliveryPhase, t: (key: string) => string): string {
  switch (phase) {
    case 'ASSIGNMENT': return t('phase.assigned');
    case 'TO_PICKUP': return t('phase.goingToPickup');
    case 'AT_PICKUP': return t('phase.atPickup');
    case 'TO_CUSTOMER': return t('phase.toCustomer');
    case 'AT_DELIVERY': return t('phase.atCustomer');
    case 'EXCEPTION': return t('phase.problem');
    case 'COMPLETE': return t('phase.complete');
  }
}

const EARNING_LABEL_KEYS: Record<string, string> = {
  'This week (gross)': 'earnings.gross',
  'This week (net)': 'earnings.net',
  Deliveries: 'earnings.deliveries',
  'Pending payout': 'earnings.pending',
  'Last settled': 'earnings.lastSettled',
};



/* ── Auth ─────────────────────────────────────────────────────────────── */

export function AuthGate({ data }: { data: RiderData }) {
  const t = useAppTheme();
  const i18n = data.t;
  const [phone, setPhone] = useState('');
  const [authOtp, setAuthOtp] = useState('');
  const [authStage, setAuthStage] = useState<'phone' | 'otp'>('phone');
  const [authBusy, setAuthBusy] = useState(false);
  const [authNotice, setAuthNotice] = useState('');
  const [token, setToken] = useState('');
  const [showToken, setShowToken] = useState(false);
  const [resendIn, setResendIn] = useState(0);
  useEffect(() => {
    if (resendIn <= 0) return;
    const id = setInterval(() => setResendIn((n) => (n <= 1 ? 0 : n - 1)), 1000);
    return () => clearInterval(id);
  }, [resendIn]);

  const requestOtp = async () => {
    const normalized = toPhoneE164(phone);
    if (!normalized) {
      setAuthNotice(i18n('auth.invalidPhone'));
      setAuthStage('phone');
      return;
    }
    setAuthBusy(true);
    setAuthNotice('');
    try {
      const policy = await requestRiderOtp(normalized);
      setAuthStage('otp');
      setResendIn(policy.resendAfter);
      setAuthNotice(i18n('auth.otpSent', { phone: normalized }));
    } catch {
      setAuthNotice(i18n('auth.sendFailed'));
    } finally {
      setAuthBusy(false);
    }
  };

  const verifyOtp = async () => {
    const normalized = toPhoneE164(phone);
    const code = authOtp.trim();
    if (!normalized || code.length !== 6) {
      setAuthNotice(i18n('auth.otpNeeded'));
      return;
    }
    setAuthBusy(true);
    setAuthNotice('');
    try {
      const jwt = await verifyRiderOtp(normalized, code);
      await data.signIn(jwt);
      setAuthStage('phone');
      setAuthOtp('');
      setAuthNotice('');
    } catch {
      setAuthNotice(i18n('auth.failed'));
    } finally {
      setAuthBusy(false);
    }
  };
  return (
    <Screen>
      <View style={{ paddingTop: t.space.xl, alignItems: 'center', gap: t.space.sm }}>
        <View
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={{
            width: 72,
            height: 72,
            borderRadius: t.radius.full,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: GLASS.accentFill,
            borderWidth: StyleSheet.hairlineWidth,
            borderColor: GLASS.accentEdge,
          }}
        >
          <Feather name="zap" size={30} color={t.colors.accent} />
        </View>
        <View style={{ alignItems: 'center', gap: 2 }}>
          <Big size="hero">{i18n('auth.title')}</Big>
          <Body muted>{i18n('auth.subtitle')}</Body>
        </View>
      </View>

      {data.status.copy ? (
        <ErrorBanner
          title={data.status.copy.title}
          safe={data.status.copy.safe}
          next={data.status.copy.next}
          retryLabel={i18n('common.retry')}
          retryAccessibilityHint={i18n('common.retryHint')}
          onRetry={isRetryable(data.status.code) ? () => void data.refresh() : undefined}
        />
      ) : null}

      {/* Swiggy Partner-style phone + OTP is the primary rider login. */}
      <Card tone="info">
        <SectionTitle>{i18n('auth.phoneHeading')}</SectionTitle>
        <Body muted>{i18n('auth.phoneHint')}</Body>
        <Body muted>+91</Body>
        <LabeledInput
          id="rider-phone"
          label={i18n('auth.phoneLabel')}
          value={phone}
          onChangeText={(v) => {
            setPhone(v);
            if (authStage === 'otp' && v.trim() !== phone) setAuthStage('phone');
          }}
          placeholder={i18n('auth.phoneLabel')}
          testID="rider-phone"
        />
        {authStage === 'otp' ? (
          <LabeledInput
            id="rider-otp"
            label={i18n('auth.otpLabel')}
            value={authOtp}
            onChangeText={setAuthOtp}
            placeholder={i18n('auth.otpPlaceholder')}
            testID="rider-otp"
          />
        ) : null}
        <ActionButton
          label={authStage === 'phone' ? i18n('auth.sendOtp') : i18n('auth.verifySignIn')}
          loading={authBusy || data.booting}
          onPress={() => void (authStage === 'phone' ? requestOtp() : verifyOtp())}
          accessibilityHint={authStage === 'phone' ? i18n('auth.requestHint') : i18n('auth.verifyHint')}
        />
        {authStage === 'otp' ? (
          <ActionButton
            label={resendIn > 0 ? `${i18n('auth.resendIn')} ${resendIn}s` : i18n('auth.resend')}
            disabled={resendIn > 0 || authBusy}
            onPress={() => void requestOtp()}
          />
        ) : null}
        {authStage === 'otp' ? (
          <ListRow
            icon="edit"
            title={i18n('auth.changeNumber')}
            onPress={() => {
              setAuthStage('phone');
              setAuthOtp('');
            }}
          />
        ) : null}
        {authNotice ? <Body muted>{authNotice}</Body> : null}
      </Card>

      {/* Dev sign-in fallback: local stack only. */}
      {__DEV__ ? <Card>
        <SectionTitle>{i18n('auth.devHeading')} (dev)</SectionTitle>
        <Body muted>{i18n('auth.devHint')}</Body>
        <ActionButton
          label={i18n('auth.devButton')}
          loading={data.booting}
          onPress={() => void data.devSignIn()}
          accessibilityHint={i18n('auth.devAccessibility')}
        />
      </Card> : null}

      {__DEV__ ? (
      <Card>
        <ListRow
          icon="key"
          title={showToken ? i18n('auth.hideToken') : i18n('auth.tokenButton')}
          onPress={() => setShowToken((v) => !v)}
        />
      </Card>
      ) : null}

      {__DEV__ && showToken ? (
        <Card>
          <LabeledInput
            id="rider-token"
            label={i18n('auth.tokenLabel')}
            value={token}
            onChangeText={setToken}
            placeholder={i18n('auth.pasteToken')}
            secureTextEntry
          />
          <Body muted>{i18n('auth.mintHint')}</Body>
          <ActionButton
            label={i18n('auth.signIn')}
            loading={data.booting}
            disabled={token.trim().length === 0}
            onPress={() => void data.signIn(token)}
            accessibilityHint={i18n('auth.tokenAccessibility')}
          />
        </Card>
      ) : null}
    </Screen>
  );
}

/* ── Home ─────────────────────────────────────────────────────────────── */

export function HomeScreen({
  data,
  onNavigate,
  onOpenDelivery,
  onOpenInbox,
}: {
  data: RiderData;
  onNavigate: (tab: 'offers') => void;
  onOpenDelivery: () => void;
  onOpenInbox: () => void;
}) {
  const t = useAppTheme();
  const i18n = data.t;
  const loc = locationState({
    lastPingAt: data.location.lastPingAt,
    now: Date.now(),
    pinging: data.location.pinging,
    permission: data.location.permission,
    gpsEnabled: data.location.gpsEnabled,
  });
  const online = data.availability.online;
  const availabilityUpdating = data.pendingAction === 'availability';
  const active = data.activeOrder;
  const action = active ? nextAction(data.position) : null;
  const ops: OperationalState = data.operational.state;
  const trust = classifyEarnings(data.payout ? toSettlementSummary(data.payout) : null, data.history);
  const weekMs = 7 * 24 * 60 * 60 * 1000;
  const dayMs = 24 * 60 * 60 * 1000;
  const completedToday = countCompletedInWindow(data.history, Date.now(), dayMs);
  const completedWeek = countCompletedInWindow(data.history, Date.now(), weekMs);

  return (
    <Screen
      refreshing={data.refreshing}
      onRefresh={() => void data.refresh()}
      header={
        <ScreenHeader
          title={i18n('auth.title')}
          subtitle={availabilityUpdating ? i18n('home.availabilityUpdating') : online ? i18n('home.waiting') : i18n('home.offlineTitle')}
          right={
            <IconButton
              icon="bell"
              label={i18n('home.inbox')}
              badge={data.unreadCount > 0 ? data.unreadCount : undefined}
              onPress={onOpenInbox}
            />
          }
        />
      }
    >
      {/* Operational cockpit: show dispatch presence, live transport and GPS confidence together. */}
      <Card glass>
        <Row>
          <View style={{ flex: 1, gap: 3 }}>
            <Body muted>{i18n('home.availability')}</Body>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7 }}>
              <View style={{ width: 9, height: 9, borderRadius: 5, backgroundColor: availabilityUpdating ? t.colors.statusWarning : online ? t.colors.statusSuccess : t.colors.textMuted }} />
              <Big size="title" tone={availabilityUpdating ? 'text' : online ? 'accent' : 'text'}>{availabilityUpdating ? i18n('home.availabilityUpdating') : online ? i18n('common.online') : i18n('common.offline')}</Big>
            </View>
            <Body muted>{availabilityUpdating ? i18n('sync.syncing') : online ? i18n('home.waiting') : i18n('home.offlineTitle')}</Body>
          </View>
          <View style={{ alignItems: 'flex-end', gap: 5 }}>
            <StatusChip
              label={socketStatusLabel(data.socketStatus, i18n)}
              tone={data.socketStatus === 'open' ? 'success' : data.socketStatus === 'connecting' ? 'warning' : 'info'}
            />
            <StatusChip
              label={localizedLocationLabel(loc, i18n)}
              tone={isLocationUsable(loc) ? 'success' : 'warning'}
            />
            {ops !== 'ONLINE' && ops !== 'OFFLINE' ? (
              <StatusChip
                label={localizedOperationalLabel(ops, i18n)}
                tone={ops === 'FAILED' || ops === 'PERMISSION_REQUIRED' || ops === 'GPS_DISABLED' ? 'error' : 'warning'}
              />
            ) : null}
          </View>
        </Row>
      </Card>

      {data.pendingSync > 0 ? (
        <Card tone="warning">
          <Body strong>{i18n('common.pendingSync')}</Body>
          <Body muted>{i18n('common.pendingSyncHint')}</Body>
        </Card>
      ) : null}

      {data.status.copy ? (
        <ErrorBanner
          title={data.status.copy.title}
          safe={data.status.copy.safe}
          next={data.status.copy.next}
          retryLabel={i18n('common.retry')}
          retryAccessibilityHint={i18n('common.retryHint')}
          onRetry={
            data.status.code === 'GPS_TIMEOUT' || data.status.code === 'LOCATION_UNAVAILABLE'
              ? // GPS retry re-attempts the fix, not a data reload.
                () => void data.pingLocation()
              : isRetryable(data.status.code)
                ? () => void data.refresh()
                : undefined
          }
        />
      ) : null}

      {/* Hero: exactly one question — what am I doing right now, and the one
          thing I can do about it. */}
      <Card tone={active ? 'info' : 'default'} glass>
        <SectionTitle>
          {active ? i18n('home.activeDelivery') : online ? i18n('home.available') : i18n('home.offlineCard')}
        </SectionTitle>
        {active ? (
          <>
            <Big size="hero">{localizedOrderStatusText(String(active.status), i18n)}</Big>
            <Body muted>
              {i18n('common.orderLabel', { id: short(String(active.id)) })} · {formatPaisa(Number(active.totalPaisa ?? 0))}
            </Body>
            {typeof active.etaMinutes === 'number' ? <Body strong>{i18n('deliver.eta', { minutes: active.etaMinutes })}</Body> : null}
            {/* One button, honest label: this opens the delivery, it does not
                perform the step (that lives on the delivery screen footer). */}
            <ActionButton
              label={i18n('home.openDelivery')}
              icon="navigation"
              size="lg"
              testID="open-delivery"
              onPress={onOpenDelivery}
              accessibilityHint={i18n('home.openDeliveryHint')}
            />
            {action && action.id !== 'NONE' ? (
              <Body muted>
                {i18n('home.nextAction', { action: localizedActionLabel(action.id, i18n) })}
              </Body>
            ) : null}
          </>
        ) : (
          <>
            <Big size="hero">{availabilityUpdating ? i18n('home.availabilityUpdating') : online ? i18n('home.waiting') : i18n('home.offlineTitle')}</Big>
            <Body muted>{availabilityUpdating ? i18n('sync.syncing') : online ? i18n('home.waitingHint') : i18n('home.offlineHint')}</Body>
            <ActionButton
              label={online ? i18n('home.goOffline') : i18n('home.goOnline')}
              icon="power"
              size="lg"
              loading={data.pendingAction === 'availability'}
              onPress={() => void data.toggleAvailability(!online)}
              accessibilityHint={i18n('home.availabilityHint')}
            />
            {data.offers.length > 0 ? (
              <ActionButton
                label={i18n('offers.viewCount', { count: data.offers.length, s: data.offers.length === 1 ? '' : 's' })}
                icon="zap"
                tone="neutral"
                onPress={() => onNavigate('offers')}
              />
            ) : null}
          </>
        )}
      </Card>

      {/* Money at a glance — settled amounts from the payout service only.
          Completed deliveries awaiting settlement are shown as counts, never
          as rupees. */}
      <SectionTitle>{i18n('home.thisWeek')}</SectionTitle>
      {trust.kind === 'PENDING_SETTLEMENT' ? (
        <Card tone="warning">
          <Body strong>{i18n('home.settlementPending')}</Body>
          <Body muted>{i18n('home.settlementPendingHint', { count: trust.unsettledCount })}</Body>
        </Card>
      ) : null}
      <Row>
        <StatTile
          label={i18n('home.netEarned')}
          value={
            (() => {
              if (trust.kind === 'UNAVAILABLE') return '—';
              if (trust.kind === 'NO_DATA') return '—';
              // PENDING_SETTLEMENT: only settled money is shown; never ₹0-as-earned.
              if (trust.kind === 'PENDING_SETTLEMENT' && trust.summary.netPaisa === 0) return '—';
              return formatPaisa(trust.summary.netPaisa);
            })()
          }
          tone="accent"
          icon="credit-card"
        />
        <StatTile label={i18n('home.deliveries')} value={String(completedWeek)} icon="package" />
        <StatTile
          label={i18n('home.pendingPayout')}
          value={'summary' in trust ? formatPaisa(trust.summary.pendingPayoutPaisa) : '—'}
          icon="clock"
        />
      </Row>

      {/* Availability outranks everything else a rider might scroll to: a rider
          who cannot go online earns nothing. */}
      <Card>
        <SectionTitle>{i18n('home.availability')}</SectionTitle>
        <KeyValue
          label={i18n('home.dispatch')}
          value={localizedOperationalLabel(ops, i18n)}
          tone={online ? 'success' : ops === 'FAILED' || ops === 'PERMISSION_REQUIRED' || ops === 'GPS_DISABLED' ? 'danger' : 'muted'}
        />
        <KeyValue label={i18n('home.sync')} value={localizedSyncLabel(data.availability.status, i18n)} />
        <KeyValue
          label={i18n('home.location')}
          value={localizedLocationLabel(loc, i18n)}
          tone={isLocationUsable(loc) ? 'success' : 'warning'}
        />
        {operationalRecovery(ops) === 'ENABLE_LOCATION' || locationRecoveryAction(loc) ? (
          <>
            <ActionButton
              label={i18n('home.enableLocation')}
              // Only an online rider is blocked by a missing fix; while offline the
              // next step is "Go online", so this stays a secondary action.
              tone={online || ops === 'PERMISSION_REQUIRED' || ops === 'GPS_DISABLED' ? 'warning' : 'neutral'}
              loading={data.location.pinging}
              onPress={() => void data.pingLocation(true)}
              accessibilityHint={i18n('home.locationHint')}
            />
            {/* Permanently denied: the OS will never prompt again — Settings only. */}
            {data.location.permission === 'denied' && data.location.canAskAgain === false ? (
              <ActionButton
                label={i18n('home.openDeviceSettings')}
                icon="settings"
                tone="neutral"
                onPress={() => void openLocationSettings()}
                accessibilityHint={i18n('home.openDeviceSettingsHint')}
              />
            ) : null}
          </>
        ) : (
          <ActionButton
            label={i18n('home.sendLocation')}
            tone="neutral"
            loading={data.location.pinging}
            onPress={() => void data.pingLocation()}
            accessibilityHint={i18n('home.sendLocationHint')}
          />
        )}
        {/* With an active delivery the hero shows "Open delivery", not a
            toggle — this is then the only way offline. Without one, the hero
            owns the control (defect E: no duplicates). */}
        {active ? (
          <ActionButton
            label={online ? i18n('home.goOffline') : i18n('home.goOnline')}
            loading={data.pendingAction === 'availability'}
            onPress={() => void data.toggleAvailability(!online)}
            accessibilityHint={i18n('home.availabilityHint')}
          />
        ) : null}
        {!data.location.deviceSupported ? (
          <Body muted>{i18n('deliver.deviceUnsupported')}</Body>
        ) : null}
      </Card>
    </Screen>
  );
}

/* ── Offers ───────────────────────────────────────────────────────────── */

export function OffersScreen({ data }: { data: RiderData }) {
  const t = useAppTheme();
  const now = useTicker(data.offers.length > 0);
  const i18n = data.t;
  const availabilityUpdating = data.pendingAction === 'availability';
  const globalRetry = Boolean(data.status.copy) && isRetryable(data.status.code);
  const refreshFailed = data.offersReadState === 'unavailable';
  const loadingOffers = data.refreshing || availabilityUpdating || data.offersReadState === 'unknown';
  const offersActionable = data.offersReadState === 'confirmed' && !availabilityUpdating &&
    !data.pendingAction?.startsWith('accept:') && !data.pendingAction?.startsWith('decline:');
  return (
    <Screen
      refreshing={data.refreshing}
      onRefresh={() => void data.refresh()}
      header={
        <ScreenHeader
          title={i18n('offers.heading')}
          subtitle={loadingOffers ? i18n('offers.refreshing') : refreshFailed ? i18n('offers.unconfirmed') : data.offers.length > 0 ? `${data.offers.length}` : i18n('offers.empty')}
        />
      }
    >
      {data.status.copy ? (
        <ErrorBanner title={data.status.copy.title} safe={data.status.copy.safe} next={data.status.copy.next} retryLabel={i18n('common.retry')} retryAccessibilityHint={i18n('common.retryHint')} onRetry={globalRetry ? () => void data.refresh() : undefined} />
      ) : null}
      {refreshFailed && data.offers.length > 0 ? (
        <Card tone="warning"><Body>{i18n('offers.unconfirmed')}</Body>
          <ActionButton label={i18n('common.retry')} onPress={() => void data.refresh()} />
        </Card>
      ) : null}
      {data.offers.length === 0 && loadingOffers ? (
        <Card><Text accessibilityLiveRegion="polite" style={{ color: t.colors.text }}>{i18n('offers.refreshing')}</Text></Card>
      ) : data.offers.length === 0 && refreshFailed ? (
        <Card tone="warning"><Body>{i18n('offers.unconfirmed')}</Body>
          <ActionButton label={i18n('common.retry')} onPress={() => void data.refresh()} />
        </Card>
      ) : data.offers.length === 0 ? (
        <>
          {/* An offline rider will never receive an offer, so the empty state
              has to say that rather than letting them wait for nothing. */}
          <EmptyState
            icon="zap"
            title={data.availability.online ? i18n('offers.empty') : i18n('home.offlineTitle')}
            hint={data.availability.online ? i18n('offers.emptyHint') : i18n('offers.offlineHint')}
            action={
              !data.availability.online ? (
                <ActionButton
                  label={i18n('home.goOnline')}
                  loading={data.pendingAction === 'availability'}
                  onPress={() => void data.toggleAvailability(true)}
                  accessibilityHint={i18n('home.goOnlineHint')}
                />
              ) : undefined
            }
          />
        </>
      ) : (
        data.offers.map((o) => {
          const seconds = offerSecondsRemaining(o.expiresAt, now);
          const accepting = data.pendingAction === `accept:${o.orderId}`;
          const declining = data.pendingAction === `decline:${o.orderId}`;
          const state = offerState(
            String(o.status),
            accepting ? 'ACCEPTING' : declining ? 'REJECTING' : undefined,
          );
          const f = offerFactors(o);
          const urgent = offerUrgency(seconds);
          const countdownLabel = localizedOfferCountdown(seconds, i18n);
          // Countdown as a bar: the rider should feel the clock, not read it.
          const created = Date.parse(String(o.createdAt ?? ''));
          const expires = Date.parse(String(o.expiresAt ?? ''));
          const ttlMs = Number.isFinite(created) && Number.isFinite(expires) ? expires - created : 0;
          const ratio = ttlMs > 0 ? Math.min(1, Math.max(0, seconds * 1000) / ttlMs) : 0;
          const hasMetrics = f.etaStore !== undefined || f.etaBuyer !== undefined || (f.surge ?? 0) > 1;
          return (
            <Card key={o.id} tone={urgent === 'red' ? 'error' : urgent === 'amber' ? 'warning' : 'default'} glass>
              {/* Countdown is the frame around everything: read it without
                  parsing anything else. */}
              <Row>
                {/* The countdown chip carries the urgency: grey → amber → red. */}
                <StatusChip
                  label={countdownLabel}
                  tone={seconds === 0 ? 'error' : urgent === 'red' ? 'error' : urgent === 'amber' ? 'warning' : 'info'}
                />
                <StatusChip
                  label={localizedOfferState(state, i18n)}
                  tone={state === 'ACCEPTED' ? 'success' : state === 'NEW' ? 'info' : 'warning'}
                />
              </Row>
              <ProgressBar
                ratio={ratio}
                label={countdownLabel}
                tone={urgent === 'red' ? 'danger' : urgent === 'amber' ? 'warning' : 'accent'}
              />
              {/* Money only when the server hydrated the order — /my-offers
                  carries factors, not order money, so a missing total is
                  "unknown", never ₹0. */}
              {typeof o.order?.totalPaisa === 'number' && o.order.totalPaisa > 0 ? (
                <View style={{ gap: 0 }}>
                  <Big size="hero">{formatPaisa(o.order.totalPaisa)}</Big>
                  <Body muted>{i18n('offers.pay')}</Body>
                </View>
              ) : <Body muted>{i18n('offers.orderValueUnknown')}</Body>}
              <View style={{ gap: 2 }}>
                {o.order?.storeName ? <Body strong>{o.order.storeName}</Body> : null}
                <Body muted>
                  {(o.order?.itemCount ?? 0) > 0
                    ? `${i18n((o.order?.itemCount ?? 0) === 1 ? 'offers.item' : 'offers.items', { count: o.order?.itemCount ?? 0 })} · `
                    : ''}
                  {i18n('common.orderLabel', { id: short(o.orderId) })}
                </Body>
              </View>
              {hasMetrics ? (
                <View style={{ gap: 8, padding: 10, borderRadius: 14, backgroundColor: t.colors.surfaceHigh }}>
                  <Row>
                    {f.etaStore !== undefined ? (
                      <StatTile label={i18n('offers.toStore')} value={i18n('common.minutes', { count: Math.round(f.etaStore) })} icon="shopping-bag" />
                    ) : null}
                    {f.etaBuyer !== undefined ? (
                      <StatTile
                        label={i18n('offers.toCustomer')}
                        value={i18n('common.minutes', { count: Math.round(f.etaBuyer) })}
                        icon="map-pin"
                      />
                    ) : null}
                    {f.surge !== undefined && f.surge > 1 ? (
                      <StatTile label={i18n('offers.surge')} value={`${f.surge.toFixed(1)}×`} tone="accent" icon="trending-up" />
                    ) : null}
                  </Row>
                </View>
              ) : null}
              <Row>
                <ActionButton
                  label={i18n('offers.accept')}
                  icon="check"
                  loading={accepting}
                  disabled={!offersActionable || seconds === 0 || state !== 'NEW'}
                  onPress={() => void data.acceptOffer(o.orderId)}
                  accessibilityHint={i18n('offers.acceptHint')}
                />
                <ActionButton
                  label={i18n('offers.decline')}
                  tone="neutral"
                  loading={declining}
                  disabled={!offersActionable || seconds === 0 || state !== 'NEW'}
                  onPress={() => void data.declineOffer(o.orderId)}
                  accessibilityHint={i18n('offers.declineHint')}
                />
              </Row>
            </Card>
          );
        })
      )}
    </Screen>
  );
}

/* ── Proof of delivery ────────────────────────────────────────────────── */

/**
 * Doorstep verification. The code is generated and verified server-side (hash at
 * rest, 5 attempts) and the transition to DELIVERED happens on that call — the
 * rider never sees a code they could reuse. Full screen, not a bottom card:
 * the keyboard and the modal dialog both need room on a 5" phone.
 */
function DeliveryProofSheet({
  data,
  orderId,
  visible,
  onClose,
  onCompleted,
}: {
  data: RiderData;
  orderId: string;
  visible: boolean;
  onClose: () => void;
  onCompleted: () => void;
}) {
  const t = useAppTheme();
  const i18n = data.t;
  const [otp, setOtp] = useState('');
  const [devOtp, setDevOtp] = useState<string | null>(null);
  const [codeSent, setCodeSent] = useState(false);
  const [photoUri, setPhotoUri] = useState<string | null>(null);
  const [photoBase64, setPhotoBase64] = useState<string | null>(null);
  const [photoId, setPhotoId] = useState<string | null>(null);
  const [photoUploading, setPhotoUploading] = useState(false);
  const [photoError, setPhotoError] = useState<string | null>(null);

  const request = () =>
    void data.requestOtp(orderId).then((res) => {
      if (!res.ok) return; // the banner says why
      setCodeSent(true);
      setDevOtp(res.devOtp ?? null);
    });

  const submit = () =>
    void data.submitProof(orderId, otp.trim()).then((ok) => {
      if (ok) onCompleted();
    });

  const capturePhoto = async () => {
    setPhotoError(null);
    setPhotoId(null);
    try {
      const perm = await ImagePicker.requestCameraPermissionsAsync();
      if (!perm.granted) {
        setPhotoError(i18n('verify.photoPermissionDenied'));
        return;
      }
      const res = await ImagePicker.launchCameraAsync({
        mediaTypes: ImagePicker.MediaTypeOptions.Images,
        quality: 0.5,
        base64: true,
      });
      if (res.canceled || !res.assets?.[0]?.base64) return;
      setPhotoUri(res.assets[0].uri);
      setPhotoBase64(res.assets[0].base64);
    } catch {
      setPhotoError(i18n('verify.photoCaptureFailed'));
    }
  };

  const uploadPhoto = async () => {
    if (!photoBase64) return;
    setPhotoUploading(true);
    setPhotoError(null);
    try {
      const up = await data.uploadProofPhoto(orderId, photoBase64, 'image/jpeg');
      if (up) setPhotoId(up.id);
      else setPhotoError(i18n('verify.photoUploadFailed'));
    } catch {
      setPhotoError(i18n('verify.photoUploadFailed'));
    } finally {
      setPhotoUploading(false);
    }
  };

  const submitPhoto = () => {
    if (!photoId) return;
    void data.submitPhotoProof(orderId, photoId).then((ok) => {
      if (ok) onCompleted();
    });
  };

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: t.colors.bg, padding: t.space.md, gap: t.space.sm }}>
        <ScreenHeader title={i18n('verify.heading')} onBack={onClose} backLabel={i18n('common.back')} />
        <Body muted>{i18n('verify.hint')}</Body>

        {data.status.copy ? (
          <ErrorBanner title={data.status.copy.title} safe={data.status.copy.safe} next={data.status.copy.next} />
        ) : null}

        <ActionButton
          label={i18n('verify.requestCode')}
          icon="message-square"
          tone="neutral"
          loading={data.pendingAction === 'proof:request'}
          onPress={request}
          accessibilityHint={i18n('verify.requestCodeHint')}
        />
        {codeSent ? (
          <StatusChip label={i18n('verify.codeSent')} tone="success" />
        ) : null}
        {devOtp ? <Body strong>{i18n('verify.devCode', { code: devOtp })}</Body> : null}

        <LabeledInput
          id="delivery-code"
          label={i18n('verify.customerCode')}
          value={otp}
          onChangeText={setOtp}
          placeholder={i18n('verify.codePlaceholder')}
        />
        <ActionButton
          label={i18n('verify.complete')}
          icon="check-circle"
          size="lg"
          loading={data.pendingAction === 'proof:submit'}
          disabled={otp.trim().length < 4}
          onPress={submit}
          accessibilityHint={i18n('verify.completeHint')}
        />
        {data.photoProofEnabled ? (
          <>
            <SectionTitle>{i18n('verify.photoTitle')}</SectionTitle>
            <Body muted>{i18n('verify.photoHint')}</Body>
            {photoUri ? <Body muted>{i18n('verify.photoReady')}</Body> : null}
            {photoError ? <Body muted>{photoError}</Body> : null}
            <Row>
              <ActionButton label={i18n('verify.photoCapture')} icon="camera" tone="neutral" onPress={capturePhoto} />
              <ActionButton
                label={photoUploading ? i18n('verify.photoUploading') : i18n('verify.photoUpload')}
                icon="upload"
                tone="neutral"
                loading={photoUploading}
                disabled={!photoBase64 || photoUploading}
                onPress={uploadPhoto}
                accessibilityHint={i18n('verify.photoUploadHint')}
              />
            </Row>
            <ActionButton
              label={i18n('verify.photoComplete')}
              icon="check-circle"
              size="lg"
              loading={data.pendingAction === 'proof:submit'}
              disabled={!photoId}
              onPress={submitPhoto}
              accessibilityHint={i18n('verify.photoCompleteHint')}
            />
          </>
        ) : null}

      </View>
    </Modal>
  );
}

/* ── Active delivery ──────────────────────────────────────────────────── */

export function ActiveDeliveryScreen({
  data,
  onNavigate,
  onBack,
}: {
  data: RiderData;
  onNavigate: (tab: 'offers') => void;
  onBack?: () => void;
}) {
  const t = useAppTheme();
  const i18n = data.t;
  const [showReasons, setShowReasons] = useState(false);
  const [proofOpen, setProofOpen] = useState(false);
  const [handoverCode, setHandoverCode] = useState('');
  const [mapsFailed, setMapsFailed] = useState(false);
  const [codAmount, setCodAmount] = useState('');
  const [collectionMethod, setCollectionMethod] = useState<'CASH' | 'UPI'>('CASH');
  const [collectionConfirm, setCollectionConfirm] = useState<{ orderId: string; amount: number; method: 'CASH' | 'UPI' } | null>(null);
  const order = data.activeOrder;
  useEffect(() => {
    setCodAmount('');
    setCollectionMethod('CASH');
    setCollectionConfirm(null);
  }, [order?.id]);
  useEffect(() => {
    if (!order || String(order.status) !== 'ASSIGNED') setHandoverCode('');
  }, [order?.id, order?.status]);
  const codError =
    codAmount.trim().length === 0
      ? null
      : codCollectError(parseRupeesToPaisa(codAmount), data.cod?.outstandingPaisa ?? 0);

  if (!order) {
    return (
      <Screen
        refreshing={data.refreshing}
        onRefresh={() => void data.refresh()}
        header={<ScreenHeader title={i18n('deliver.title')} onBack={onBack} backLabel={i18n('common.back')} />}
      >
        <EmptyState
          icon="navigation"
          title={i18n('deliver.noActive')}
          hint={i18n('deliver.noActiveHint')}
          action={<ActionButton label={i18n('deliver.viewOffers')} onPress={() => onNavigate('offers')} />}
        />
      </Screen>
    );
  }

  const status = String(order.status);
  const phase = deliveryPhase(data.position);
  const action = nextAction(data.position);
  const secondary = secondaryActions(data.position);
  /**
   * NAVIGATE_TO_PICKUP is a local-only action with no implementation: the
   * order read carries no address and no coordinates, so there is nowhere to
   * send the rider. It is therefore never offered as the primary action —
   * the arrival step is, because that is the only real thing they can do.
   * When the backend ships a destination, this promotion is what to remove.
   */
  const primary: PrimaryAction =
    action.id === 'NAVIGATE_TO_PICKUP'
      ? (secondary.find((a) => a.id === 'ARRIVED_AT_PICKUP') ?? action)
      : action;
  const others = secondary.filter((a) => a.id !== primary.id);
  const steps = timelineSteps(data.position);
  const note = (order as Record<string, unknown>)['deliveryNote'];
  const address = (order as Record<string, unknown>)['deliveryAddress'];
  const hasAddress = typeof address === 'string' && address.length > 0;
  const store = order.store ?? null;
  const busy = data.pendingAction?.startsWith('transition:') ?? false;
  /** Drop-off pin from checkout; when present maps navigates to the door, not a geocode. */
  const dropLat = order.deliveryLat ?? null;
  const dropLng = order.deliveryLng ?? null;
  const hasDropPin = typeof dropLat === 'number' && typeof dropLng === 'number';
  /** Pickup leg navigates to the store anchor; drop-off to the buyer address/pin. */
  const toStore = phase === 'ASSIGNMENT' || phase === 'TO_PICKUP' || phase === 'AT_PICKUP';
  const navUrl = mapsUrl(
    toStore
      ? { address: store?.name ?? null, lat: store?.lat ?? null, lng: store?.lng ?? null }
      : { address: hasAddress ? String(address) : null, lat: dropLat, lng: dropLng },
    Platform.OS,
  );
  /**
   * Delivery completion must use the verified OTP/photo proof flow.
   * Generic status updates are blocked server-side.
   */
  const proofDue = ENABLE_COD_PROOF && phase === 'AT_DELIVERY';

  const openMaps = async () => {
    if (!navUrl) return;
    setMapsFailed(false);
    try { await Linking.openURL(navUrl); }
    catch { setMapsFailed(true); }
  };

  const run = (a: PrimaryAction) => {
    if (a.to === 'PICKED_UP') {
      const code = normalizePickupHandoverCode(handoverCode);
      void data.transition(String(order.id), a.to, code ? { handoverCode: code } : undefined).then((confirmed) => {
        // Keep the code after validation/network failures so the rider can
        // correct it or retry without asking store staff for another code.
        if (confirmed) setHandoverCode('');
      });
    } else if (a.to) void data.transition(String(order.id), a.to);
    else if (a.id === 'ARRIVED_AT_PICKUP') data.markArrived('pickup');
    else if (a.id === 'ARRIVED_AT_CUSTOMER') data.markArrived('customer');
  };

  return (
    <Screen
      refreshing={data.refreshing}
      onRefresh={() => void data.refresh()}
      header={<ScreenHeader title={i18n('deliver.title')} onBack={onBack} backLabel={i18n('common.back')} subtitle={i18n('common.orderLabel', { id: short(String(order.id)) })} />}
      footer={
        proofDue ? (
          <ActionButton
            label={i18n('verify.promptAction')}
            testID="primary-action"
            size="lg"
            icon="shield"
            onPress={() => setProofOpen(true)}
            accessibilityHint={i18n('verify.hint')}
          />
        ) : (
          <ActionButton
            label={localizedActionLabel(primary.id, i18n)}
            testID="primary-action"
            size="lg"
            icon={toStore ? 'navigation' : 'check-circle'}
            loading={busy}
            disabled={primary.id === 'NONE'}
            onPress={() => run(primary)}
            accessibilityHint={i18n('deliver.primaryActionHint')}
          />
        )
      }
    >
      <Row>
        <StatusChip label={phaseLabel(phase, i18n)} tone={phase === 'EXCEPTION' ? 'error' : 'info'} />
        <StatusChip label={localizedOrderStatusText(status, i18n)} tone="info" />
      </Row>
      {status === 'ASSIGNED' ? (
        <Card>
          <LabeledInput
            id="handover-code"
            testID="pickup-handover-input"
            label={i18n('pickup.handoverCodeLabel')}
            value={handoverCode}
            onChangeText={(value) => setHandoverCode(normalizePickupHandoverCode(value))}
            placeholder={i18n('pickup.handoverCodePlaceholder')}
            hint={i18n('pickup.handoverCodeHint')}
          />
        </Card>
      ) : null}

      {/* Unsent taps must be impossible to miss — a rider who thinks a step is
          done when the server never heard it is how deliveries go missing. */}
      {data.pendingSync > 0 ? (
        <Card tone="warning">
          <Body strong>{i18n('common.pendingSync')}</Body>
          <Body muted>{i18n('common.pendingSyncHint')}</Body>
        </Card>
      ) : null}

      {data.status.copy ? (
        <ErrorBanner
          title={data.status.copy.title}
          safe={data.status.copy.safe}
          next={data.status.copy.next}
          retryLabel={i18n('common.retry')}
          retryAccessibilityHint={i18n('common.retryHint')}
          onRetry={isRetryable(data.status.code) ? () => void data.refresh() : undefined}
        />
      ) : null}

      {/* The next action is pinned to the bottom bar (thumb zone). This card
          carries the secondary moves that must never be the reflex tap. */}
      <Card tone="info" glass>
        <SectionTitle>{i18n('deliver.nextAction')}</SectionTitle>
        <Body strong>{localizedActionLabel(primary.id, i18n)}</Body>
        {others.length > 0 ? (
          <Row>
            {others.map((a) => (
              <ActionButton key={a.id} label={localizedActionLabel(a.id, i18n)} tone="neutral" onPress={() => run(a)} />
            ))}
          </Row>
        ) : null}
      </Card>

      <Card>
        <SectionTitle
          right={
            typeof order.etaMinutes === 'number' ? (
              <StatusChip label={i18n('deliver.eta', { minutes: order.etaMinutes })} tone="info" />
            ) : undefined
          }
        >
          {i18n('deliver.destination')}
        </SectionTitle>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space.sm }}>
          <View
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            style={{
              width: 40,
              height: 40,
              borderRadius: t.radius.full,
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: GLASS.accentFill,
              borderWidth: StyleSheet.hairlineWidth,
              borderColor: GLASS.accentEdge,
            }}
          >
            <Feather name={toStore ? 'shopping-bag' : 'map-pin'} size={18} color={t.colors.accent} />
          </View>
          <View style={{ flex: 1, gap: 1 }}>
            <Big>{toStore ? (store?.name ?? i18n('deliver.store')) : i18n('deliver.customer')}</Big>
            <Body muted>{i18n('common.orderLabel', { id: short(String(order.id)) })} · {formatPaisa(Number(order.totalPaisa ?? 0))}</Body>
          </View>
        </View>
        {!toStore && hasAddress ? <Body>{String(address)}</Body> : null}
        {!toStore && !hasAddress && !hasDropPin ? (
          <Body muted>{i18n('deliver.noAddress')}</Body>
        ) : null}
        {typeof note === 'string' && note ? <Body muted>{i18n('deliver.note', { note })}</Body> : null}
        {navUrl ? (
          <ActionButton
            label={i18n(mapsFailed ? 'deliver.mapsRetry' : 'deliver.openMaps')}
            icon="navigation"
            tone="neutral"
            onPress={() => void openMaps()}
            accessibilityHint={i18n('deliver.openMapsHint')}
          />
        ) : toStore ? <Body muted>{i18n('deliver.noPickupLocation')}</Body> : null}
        {mapsFailed ? <Text accessibilityRole="alert" style={{ color: t.colors.statusError }}>{i18n('deliver.mapsFailed')}</Text> : null}
      </Card>

      {/* Safety toolkit: one tap to the emergency helpline, one to share the
          live trip. Riders work alone at night — this is table stakes. */}
      <Card>
        <SectionTitle>{i18n('safety.heading')}</SectionTitle>
        <Row>
          <ActionButton
            label={i18n('safety.sos')}
            icon="phone-call"
            tone="danger"
            onPress={() => void Linking.openURL(sosUrl())}
            accessibilityHint={i18n('safety.sosHint')}
          />
          <ActionButton
            label={i18n('safety.shareTrip')}
            icon="share-2"
            tone="neutral"
            onPress={() => {
              void Share.share({
                message: shareTripText({
                  orderId: String(order.id),
                  status,
                  destination: toStore ? (store?.name ?? null) : hasAddress ? String(address) : null,
                }),
              });
            }}
            accessibilityHint={i18n('safety.shareTripHint')}
          />
          <ActionButton
            label={data.maskedContactEnabled
              ? i18n('safety.contactCustomer')
              : i18n('safety.contactCustomerUnavailable')}
            icon="message-circle"
            tone="neutral"
            loading={data.pendingAction === 'contact:session'}
            disabled={!data.maskedContactEnabled || data.pendingAction === 'contact:session'}
            onPress={() => {
              void data.startMaskedContact(String(order.id)).then(async (maskedNumber) => {
                if (!maskedNumber) return;
                // Hand off only the Exotel virtual number to the system dialer.
                // The buyer/rider real numbers never leave the backend.
                try {
                  await Linking.openURL(`tel:${maskedNumber}`);
                } catch {
                  // Keep the rider on the active-order screen if no dialer exists.
                }
              });
            }}
            accessibilityHint={data.maskedContactEnabled
              ? i18n('safety.contactCustomerHint')
              : i18n('safety.contactCustomerUnavailableHint')}
          />
        </Row>
      </Card>

      <Card>
        <SectionTitle>{i18n('deliver.progress')}</SectionTitle>
        <View style={{ marginTop: t.space['2xs'] }}>
          {steps.map((s, idx) => {
            const stepLabel = localizedTimelineLabel(s.id, i18n);
            const done = s.state === 'done';
            const current = s.state === 'current';
            const last = idx === steps.length - 1;
            return (
              <View
                key={s.id}
                accessible
                // State is carried by colour and shape — spell it out for AT.
                accessibilityLabel={`${stepLabel}: ${done ? i18n('deliver.stepCompleted') : current ? i18n('deliver.stepCurrent') : i18n('deliver.stepPending')}`}
                style={{ flexDirection: 'row', gap: t.space.sm }}
              >
                {/* Connector column: dot for this step, line to the next. */}
                <View style={{ alignItems: 'center', width: 16 }}>
                  <View
                    style={{
                      width: 14,
                      height: 14,
                      borderRadius: 7,
                      marginTop: 2,
                      alignItems: 'center',
                      justifyContent: 'center',
                      backgroundColor: done ? t.colors.accent : 'transparent',
                      borderWidth: done ? 0 : 2,
                      borderColor: current ? t.colors.accent : t.colors.borderStrong,
                    }}
                  >
                    {done ? <Feather name="check" size={9} color={t.colors.bg} /> : null}
                  </View>
                  {!last ? (
                    <View
                      style={{
                        width: 2,
                        flex: 1,
                        minHeight: 14,
                        backgroundColor: done ? t.colors.accent : t.colors.border,
                        marginVertical: 2,
                      }}
                    />
                  ) : null}
                </View>
                <Text
                  style={{
                    flex: 1,
                    fontSize: 13.5,
                    paddingBottom: last ? 0 : 14,
                    color: current ? t.colors.textStrong : done ? t.colors.text : t.colors.textMuted,
                    fontWeight: current ? '800' : '500',
                  }}
                >
                  {stepLabel}
                </Text>
              </View>
            );
          })}
        </View>
      </Card>

      {ENABLE_COD_PROOF && data.cod && data.cod.orderId === String(order.id) && data.cod.paymentMethod === 'COD' ? (
        <Card tone={data.cod.status === 'PAID' ? 'success' : 'warning'}>
          <SectionTitle
            right={
              <StatusChip
                label={localizedCodStatus(data.cod.status, i18n)}
                tone={data.cod.status === 'PAID' ? 'success' : 'warning'}
              />
            }
          >
            {i18n('cod.heading')}
          </SectionTitle>
          <KeyValue label={i18n('cod.collect')} value={formatPaisa(data.cod.duePaisa)} />
          <KeyValue label={i18n('cod.collected')} value={formatPaisa(data.cod.collectedPaisa)} tone="success" />
          <KeyValue
            label={i18n('cod.outstanding')}
            value={formatPaisa(data.cod.outstandingPaisa)}
            tone={data.cod.outstandingPaisa > 0 ? 'danger' : 'muted'}
          />
          {data.cod.status === 'PAID' ? (
            <Body muted>{i18n('cod.done')}</Body>
          ) : (
            <>
              <Body muted>{i18n('cod.chooseTender')}</Body>
              <Row>
                <ActionButton label={i18n('cod.cashTender')} tone={collectionMethod === 'CASH' ? 'primary' : 'neutral'} disabled={!!data.pendingAction} onPress={() => setCollectionMethod('CASH')} />
                <ActionButton label={i18n('cod.upiTender')} tone="neutral" disabled onPress={() => undefined} />
              </Row>
              <Body muted>{i18n('cod.upiUnavailable')}</Body>
              <ActionButton
                label={i18n('cod.collectAmount', { amount: formatPaisa(data.cod.outstandingPaisa) })}
                icon="dollar-sign"
                size="lg"
                loading={data.pendingAction === 'cod:collect'}
                disabled={!!data.pendingAction || data.cod.outstandingPaisa <= 0}
                onPress={() => setCollectionConfirm({ orderId: String(order.id), amount: data.cod!.outstandingPaisa, method: collectionMethod })}
                accessibilityHint={i18n('cod.collectDueHint')}
              />
              {/* Partial collections are allowed by the backend; a rider who gets
                  less cash must still be able to record what was handed over. */}
              <LabeledInput
                id="cod-amount"
                label={i18n('cod.differentAmount')}
                value={codAmount}
                onChangeText={setCodAmount}
                placeholder={i18n('cod.amountPlaceholder')}
                hint={codError ?? undefined}
              />
              {codError ? (
                <Text
                  accessibilityRole="alert"
                  accessibilityLiveRegion="polite"
                  style={{ color: t.colors.textMuted, fontSize: TYPE.body }}
                >
                  {codError}
                </Text>
              ) : null}
              <ActionButton
                label={i18n('cod.recordAmount')}
                tone="neutral"
                disabled={!!data.pendingAction || codAmount.trim().length === 0 || codError !== null}
                loading={data.pendingAction === 'cod:collect'}
                onPress={() => {
                  const paisa = parseRupeesToPaisa(codAmount);
                  if (paisa == null) return;
                  setCollectionConfirm({ orderId: String(order.id), amount: paisa, method: collectionMethod });
                }}
                accessibilityHint={i18n('cod.recordAmountHint')}
              />
              <ActionButton
                label={i18n('cod.paymentFailed')}
                tone="neutral"
                disabled={!!data.pendingAction}
                loading={data.pendingAction === 'cod:fail'}
                onPress={() => void data.failCod(String(order.id))}
                accessibilityHint={i18n('cod.paymentFailedHint')}
              />
            </>
          )}
          <ActionButton label={i18n('cod.recoverAttempt')} tone="neutral" disabled={!!data.pendingAction} onPress={() => void data.collectCod(String(order.id))} />
          <ConfirmDialog
            visible={collectionConfirm !== null}
            title={i18n('cod.confirmCollection')}
            message={collectionConfirm ? i18n(collectionConfirm.method === 'UPI' ? 'cod.confirmUpi' : 'cod.confirmCash', { amount: formatPaisa(collectionConfirm.amount) }) : undefined}
            confirmLabel={i18n('cod.recordAmount')}
            cancelLabel={i18n('common.cancel')}
            onCancel={() => setCollectionConfirm(null)}
            onConfirm={() => {
              const receipt = collectionConfirm;
              setCollectionConfirm(null);
              if (!receipt || receipt.orderId !== String(order.id)) return;
              void data.collectCod(receipt.orderId, receipt.amount, receipt.method).then(ok => { if (ok) setCodAmount(''); });
            }}
          />
        </Card>
      ) : null}

      {ENABLE_COD_PROOF && phase === 'AT_DELIVERY' ? (
        <Card>
          <SectionTitle>{i18n('verify.heading')}</SectionTitle>
          <Body muted>{i18n('verify.hint')}</Body>
          <ActionButton
            label={i18n('verify.promptAction')}
            icon="shield"
            onPress={() => setProofOpen(true)}
            accessibilityHint={i18n('verify.hint')}
          />
        </Card>
      ) : null}

      {/* Background tracking: without it dispatch loses the rider the moment
          the maps app takes over the screen. */}
      <Card tone={data.backgroundPermission === 'granted' ? 'success' : 'info'}>
        <SectionTitle>{i18n('bg.heading')}</SectionTitle>
        <Body muted>
          {data.backgroundPermission === 'granted' ? i18n('bg.onHint') : i18n('bg.offHint')}
        </Body>
        {data.backgroundPermission === 'granted' ? (
          <StatusChip label={i18n('bg.enabled')} tone="success" />
        ) : (
          <ActionButton
            label={i18n('bg.enable')}
            icon="map-pin"
            onPress={() => void data.enableBackgroundTracking()}
            accessibilityHint={i18n('bg.enableHint')}
          />
        )}
      </Card>

      {showReasons ? (
        <Card tone="warning">
          <SectionTitle>{i18n('report.heading')}</SectionTitle>
          {FAILED_DELIVERY_REASONS.map((r) => (
            <ListRow
              key={r.code}
              title={localizedFailedReason(r.code, i18n)}
              onPress={() => {
                setShowReasons(false);
                void data.reportIssue(String(order.id), r.code);
              }}
              accessibilityLabel={localizedFailedReason(r.code, i18n)}
            />
          ))}
          <ActionButton label={i18n('common.cancel')} tone="neutral" onPress={() => setShowReasons(false)} />
        </Card>
      ) : (
        <ActionButton
          label={i18n('deliver.reportProblem')}
          tone="neutral"
          onPress={() => setShowReasons(true)}
          accessibilityHint={i18n('deliver.reportProblemHint')}
        />
      )}

      {proofDue ? (
        <DeliveryProofSheet
          key={String(order.id)}
          visible={proofOpen}
          data={data}
          orderId={String(order.id)}
          onClose={() => setProofOpen(false)}
          onCompleted={() => {
            setProofOpen(false);
            onBack?.();
          }}
        />
      ) : null}
    </Screen>
  );
}

/* ── Earnings ─────────────────────────────────────────────────────────── */

function WelfareCard({ token, t, revision }: Pick<RiderData, 'token' | 't'> & { revision: number }) {
  const [result, setResult] = useState<MyWelfare | 'loading' | 'error'>('loading');
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let active = true;
    setResult('loading');
    void createClient(() => token).getMyWelfare().then(
      (welfare) => { if (active) setResult(welfare); },
      () => { if (active) setResult('error'); },
    );
    return () => { active = false; };
  }, [token, revision, retry]);

  return (
    <Card>
      <SectionTitle>{t('welfare.heading')}</SectionTitle>
      {result === 'loading' ? <Body muted>{t('welfare.loading')}</Body>
        : result === 'error' ? (
          <>
            <Body muted>{t('welfare.unavailable')}</Body>
            <ActionButton label={t('common.retry')} tone="neutral" onPress={() => setRetry(n => n + 1)} />
          </>
        ) : result.totalRides === 0 ? <Body muted>{t('welfare.empty')}</Body> : (
          <>
            <KeyValue label={t('welfare.total', { count: result.totalRides })} value={formatPaisa(result.totalPaisa)} />
            {result.quarters.map(q => (
              <KeyValue key={q.quarter} label={t('welfare.quarter', { quarter: q.quarter, count: q.rides })} value={formatPaisa(q.feePaisa)} />
            ))}
            <SectionTitle>{t('welfare.recent')}</SectionTitle>
            {result.rows.slice(0, 8).map(row => (
              <KeyValue key={row.id} label={`${t('earnings.orderLabel', { id: short(row.orderId) })} · ${row.state}`} value={formatPaisa(row.feePaisa)} />
            ))}
          </>
        )}
    </Card>
  );
}

export function EarningsScreen({ data }: { data: RiderData }) {
  const [welfareRevision, setWelfareRevision] = useState(0);
  const rows = earningsRows(data.payout);
  const i18n = data.t;
  const trust = classifyEarnings(data.payout ? toSettlementSummary(data.payout) : null, data.history);
  const weekMs = 7 * 24 * 60 * 60 * 1000;
  const completedWeek = countCompletedInWindow(data.history, Date.now(), weekMs);
  // Settled money only; pending settlement and empty states never show ₹0-as-earned.
  const settledNet =
    trust.kind === 'SETTLED' || (trust.kind === 'PENDING_SETTLEMENT' && trust.summary.netPaisa > 0)
      ? formatPaisa(trust.summary.netPaisa)
      : '—';
  return (
    <Screen
      refreshing={data.refreshing}
      onRefresh={() => { setWelfareRevision(n => n + 1); void data.refresh(); }}
      header={<ScreenHeader title={i18n('earnings.heading')} />}
    >
      <Card>
        <SectionTitle>{i18n('home.netEarned')}</SectionTitle>
        <Row>
          <StatusChip
            label={trust.kind === 'SETTLED' ? i18n('earnings.settled') : trust.kind === 'PENDING_SETTLEMENT' ? i18n('home.settlementPending') : i18n('profile.notAvailable')}
            tone={trust.kind === 'SETTLED' ? 'success' : trust.kind === 'PENDING_SETTLEMENT' ? 'warning' : 'info'}
          />
          <Body muted>{i18n('home.thisWeek')}</Body>
        </Row>
        <Big size="hero" tone="accent">
          {settledNet}
        </Big>
        <Row>
          <StatTile label={i18n('home.deliveries')} value={String(completedWeek)} icon="package" />
          <StatTile
            label={i18n('home.pendingPayout')}
            value={'summary' in trust ? formatPaisa(trust.summary.pendingPayoutPaisa) : '—'}
            icon="clock"
          />
        </Row>
      </Card>
      {trust.kind === 'PENDING_SETTLEMENT' ? (
        <Card tone="warning">
          <Body strong>{i18n('home.settlementPending')}</Body>
          <Body muted>{i18n('home.settlementPendingHint', { count: trust.unsettledCount })}</Body>
        </Card>
      ) : null}
      {trust.kind === 'UNAVAILABLE' ? (
        <Card tone="warning">
          <Body muted>{trust.reason}</Body>
        </Card>
      ) : null}
      {hasEarnings(data.payout) ? (
        <Card>
          {rows.map((r) => (
            <KeyValue key={r.label} label={i18n(EARNING_LABEL_KEYS[r.label] ?? 'profile.notAvailable')} value={r.value} />
          ))}
        </Card>
      ) : trust.kind !== 'PENDING_SETTLEMENT' ? (
        <Card>
          <Body muted>{i18n('earnings.empty')}</Body>
        </Card>
      ) : null}
      <WelfareCard key={data.token} token={data.token} t={i18n} revision={welfareRevision} />
      <SectionTitle>{i18n('earnings.recent')}</SectionTitle>
      {data.history.length === 0 ? (
        <EmptyState
          icon="package"
          title={i18n('earnings.noHistory')}
          hint={i18n('earnings.noHistoryHint')}
        />
      ) : (
        // One card, one line per delivery: rows scan faster than stacked cards.
        // `totalPaisa` is the CUSTOMER order value — labelled as such, never as
        // rider pay (the only rider pay is the settlement above).
        <Card>
          {data.history.map((h, idx) => (
            <Fragment key={h.id}>
              {idx > 0 ? <Divider /> : null}
              <ListRow
                icon={
                  h.status === 'DELIVERED' ? 'check-circle' : h.status === 'RETURNED' ? 'rotate-ccw' : 'x-circle'
                }
                tone={h.status === 'DELIVERED' ? 'success' : h.status === 'RETURNED' ? 'warning' : 'danger'}
                title={i18n('earnings.orderLabel', { id: short(h.orderId) })}
                subtitle={`${localizedOrderStatusText(h.status, i18n)} · ${compactDate(h.deliveredAt ?? h.updatedAt)}`}
                right={typeof h.totalPaisa === 'number' && h.totalPaisa > 0 ? i18n('earnings.orderValue', { amount: formatPaisa(h.totalPaisa) }) : undefined}
              />
            </Fragment>
          ))}
        </Card>
      )}
      <Card>
        <SectionTitle>{i18n('earnings.payout')}</SectionTitle>
        <Body muted>{i18n('earnings.payoutHint')}</Body>
      </Card>
    </Screen>
  );
}

/* ── Inbox ────────────────────────────────────────────────────────────── */

export function InboxScreen({
  data,
  onRoute,
  onBack,
}: {
  data: RiderData;
  onRoute: (route: NotificationRoute) => void;
  onBack?: () => void;
}) {
  const t = useAppTheme();
  const hasUnread = data.notifications.some((n) => !n.read);
  return (
    <Screen
      refreshing={data.refreshing}
      onRefresh={() => void data.refresh()}
      header={
        <ScreenHeader
          title={data.t('inbox.heading')}
          onBack={onBack}
          backLabel={data.t('common.back')}
          right={
            hasUnread ? (
              <TouchableOpacity
                onPress={() => void data.markAllRead()}
                accessibilityRole="button"
                accessibilityLabel={data.t('inbox.markAllReadLabel')}
                style={{ paddingVertical: t.space.xs, paddingHorizontal: t.space.sm }}
              >
                <Text style={{ color: t.colors.accent, fontSize: 14, fontWeight: '700' }}>
                  {data.t('inbox.markAllRead')}
                </Text>
              </TouchableOpacity>
            ) : undefined
          }
        />
      }
    >
      {data.notifications.length === 0 ? (
        <EmptyState
          icon="bell"
          title={data.t('inbox.empty')}
          hint={data.t('inbox.emptyHint')}
        />
      ) : (
        <Card>
          {data.notifications.map((n: Notification, idx) => (
            <Fragment key={n.id}>
              {idx > 0 ? <Divider /> : null}
              <ListRow
                icon="bell"
                tone={n.read ? 'muted' : 'accent'}
                badge={!n.read}
                title={n.title}
                subtitle={n.body}
                right={compactDate(String(n.createdAt))}
                onPress={() => {
                  void data.markRead(n.id);
                  onRoute(data.routeForNotification(n));
                }}
                accessibilityLabel={`${n.read ? '' : data.t('inbox.unreadPrefix')}${n.title}. ${n.body}`}
              />
            </Fragment>
          ))}
        </Card>
      )}
    </Screen>
  );
}

/* ── Profile ──────────────────────────────────────────────────────────── */

/** Human labels for the transport state — never show the raw enum. */
function socketStatusLabel(status: string, t: (key: string) => string): string {
  switch (status) {
    case 'open':
      return t('socket.liveOn');
    case 'connecting':
      return t('socket.connecting');
    case 'closed':
    default:
      return t('socket.liveOff');
  }
}

export function ProfileScreen({
  data,
  onOpenSupport,
  onNavigate,
}: {
  data: RiderData;
  onOpenSupport?: () => void;
  onNavigate?: (tab: 'home' | 'earnings') => void;
}) {
  const t = useAppTheme();
  const i18n = data.t;
  const [vehicleOpen, setVehicleOpen] = useState(false);
  const [showSignOut, setShowSignOut] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [editName, setEditName] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [editError, setEditError] = useState<string | null>(null);

  const loc = locationState({
    lastPingAt: data.location.lastPingAt,
    now: Date.now(),
    pinging: data.location.pinging,
    permission: data.location.permission,
    gpsEnabled: data.location.gpsEnabled,
  });
  const summary = availabilitySummary({
    online: data.availability.online,
    confirmedOnline: data.availability.online,
    locationUsable: isLocationUsable(loc),
    locationPermission: data.location.permission,
    gpsEnabled: loc !== 'GPS_DISABLED',
    t: i18n,
  });

  const displayName = riderDisplayName(data.profileName, data.riderId, i18n('profile.fallbackName'));
  const initials = riderInitials(data.profileName);
  const maskedPhone = data.profilePhone ? maskPhone(data.profilePhone) : '';
  const loading = !data.riderId && !data.profileError;

  const openSettings = () => {
    void Linking.openSettings();
  };

  const openEdit = () => {
    setEditName(data.profileName ?? '');
    setEditEmail(data.profileEmail ?? '');
    setEditError(null);
    setEditOpen(true);
  };

  const saveEdit = async () => {
    // Mirror the backend contract (PATCH /me): name ≤60 chars, email optional
    // with a valid format. Invalid input never leaves the device.
    const name = editName.trim();
    const email = editEmail.trim();
    if (name.length > 60) {
      setEditError(i18n('profile.nameHint'));
      return;
    }
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setEditError(i18n('profile.emailHint'));
      return;
    }
    const ok = await data.editProfile({ name: name || null, email: email || null });
    if (ok) setEditOpen(false);
  };

  const confirmSignOut = () => {
    setShowSignOut(false);
    data.signOut();
  };

  return (
    <Screen
      refreshing={data.refreshing}
      onRefresh={() => void data.refresh()}
      header={
        <ScreenHeader
          title={i18n('tab.profile').toUpperCase()}
          right={
            <IconButton
              icon="edit-2"
              label={i18n('profile.editProfile')}
              onPress={openEdit}
              testID="edit-profile"
            />
          }
        />
      }
    >
      {loading ? (
        <ProfileSkeleton loadingLabel={i18n('profile.loading')} />
      ) : (
        <>
          {data.profileError ? (
            <ErrorBanner
              title={i18n('profile.loadFailed')}
              safe={data.profileError}
              next={i18n('profile.offlineHint')}
              onRetry={() => void data.refreshProfile()}
              retryLabel={i18n('profile.retry')}
              retryAccessibilityHint={i18n('common.retryHint')}
            />
          ) : null}
          {/* Identity header: who I am + one meaningful availability state. */}
          <Card>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space.sm }}>
              <View
                accessibilityElementsHidden
                importantForAccessibility="no-hide-descendants"
                style={{
                  width: 52,
                  height: 52,
                  borderRadius: t.radius.full,
                  alignItems: 'center',
                  justifyContent: 'center',
                  backgroundColor: GLASS.accentFill,
                  borderWidth: StyleSheet.hairlineWidth,
                  borderColor: GLASS.accentEdge,
                }}
              >
                <Text style={{ color: t.colors.accent, fontSize: 18, fontWeight: '800' }}>{initials}</Text>
              </View>
              <View style={{ flex: 1, gap: 4 }}>
                <Body strong>{displayName}</Body>
                {maskedPhone ? <Body muted>{maskedPhone}</Body> : null}
                <Row>
                  <StatusChip
                    label={summary.label}
                    tone={summary.tone === 'success' ? 'success' : summary.tone === 'warning' ? 'warning' : 'info'}
                  />
                  {data.riderId ? (
                    <Body muted>{`# ${short(data.riderId)}`}</Body>
                  ) : null}
                </Row>
              </View>
            </View>
          </Card>

          {/* ── Account ── */}
          <SectionTitle>{i18n('profile.accountInfo')}</SectionTitle>
          <Card>
            <ListRow
              icon="user"
              title={i18n('profile.personalInfo')}
              subtitle={displayName}
              onPress={openEdit}
            />
            <Divider />
            <KeyValue label={i18n('profile.mobile')} value={maskedPhone || '—'} />
            <Divider />
            <KeyValue label={i18n('profile.email')} value={data.profileEmail || '—'} />
          </Card>

          {/* ── Earnings ── */}
          <SectionTitle>{i18n('earnings.heading')}</SectionTitle>
          <Card>
            <ListRow
              icon="dollar-sign"
              title={i18n('profile.earnings')}
              subtitle={i18n('profile.earningsHint')}
              onPress={() => onNavigate?.('earnings')}
            />
            {data.cod ? (
              <>
                <Divider />
                <KeyValue
                  label={i18n('profile.codSettlement')}
                  value={formatPaisa(data.cod.outstandingPaisa)}
                />
              </>
            ) : null}
          </Card>

          {/* ── Preferences: language + notifications ── */}
          <SectionTitle>{i18n('profile.notifications')}</SectionTitle>
          <Card>
            <ListRow
              icon="bell"
              title={i18n('profile.osPermission')}
              titleLines={2}
              subtitle={
                data.osNotificationPermission === 'granted'
                  ? i18n('profile.osPermissionGranted')
                  : i18n('profile.osPermissionDenied')
              }
              right={data.osNotificationPermission === 'granted' ? undefined : i18n('profile.openSettings')}
              onPress={data.osNotificationPermission === 'granted' ? undefined : openSettings}
            />
            {data.notificationPrefs ? (
              <>
                <Divider />
                <SettingsToggle
                  label={i18n('profile.pushNotifications')}
                  value={data.notificationPrefs.push}
                  onChange={(push) => void data.updateNotificationPrefs({ channels: { push } })}
                />
                <Divider />
                <SettingsToggle
                  label={i18n('profile.smsNotifications')}
                  value={data.notificationPrefs.sms}
                  onChange={(sms) => void data.updateNotificationPrefs({ channels: { sms } })}
                />
                <Divider />
                <SettingsToggle
                  label={i18n('profile.emailNotifications')}
                  value={data.notificationPrefs.email}
                  onChange={(email) => void data.updateNotificationPrefs({ channels: { email } })}
                />
              </>
            ) : null}
          </Card>
          <Card>
            <View style={{ gap: t.space['2xs'] }}>
              <Body strong>{i18n('profile.language')}</Body>
              <Row>
                <ActionButton
                  label={i18n('profile.english')}
                  tone={data.locale === 'en' ? 'primary' : 'neutral'}
                  onPress={() => data.setLocale('en')}
                  accessibilityHint={i18n('profile.englishHint')}
                />
                <ActionButton
                  label={i18n('profile.hindi')}
                  tone={data.locale === 'hi' ? 'primary' : 'neutral'}
                  onPress={() => data.setLocale('hi')}
                  accessibilityHint={i18n('profile.hindiHint')}
                />
                <ActionButton
                  label={i18n('profile.bhojpuri')}
                  tone="neutral"
                  disabled
                  onPress={() => undefined}
                  accessibilityHint={i18n('profile.bhojpuriHint')}
                />
              </Row>
            </View>
          </Card>

          {/* ── Availability & device: one summary + link to the real control ── */}
          <SectionTitle>{i18n('profile.availability')}</SectionTitle>
          <Card>
            <ListRow icon="truck" title={i18n('vehicle.title')}
              subtitle={i18n(`vehicle.${data.vehicle ?? 'none'}`)}
              onPress={() => setVehicleOpen(!vehicleOpen)}
            />
            {vehicleOpen && [undefined, ...VEHICLES].map((option) => (
              <TouchableOpacity key={option ?? 'none'} accessibilityRole="radio"
                accessibilityState={{ checked: data.vehicle === option }}
                style={{ minHeight: MIN_TAP, justifyContent: 'center', paddingHorizontal: t.space.sm }}
                onPress={() => { data.setVehicle(option); setVehicleOpen(false); }}
              >
                <Body strong={data.vehicle === option}>{i18n(`vehicle.${option ?? 'none'}`)}</Body>
              </TouchableOpacity>
            ))}
          </Card>
          <Card>
            <ListRow
              icon={summary.needsAttention ? 'alert-triangle' : 'check-circle'}
              title={summary.label}
              titleLines={2}
              subtitle={summary.needsAttention ? i18n('profile.manageAvailabilityHint') : localizedLocationLabel(loc, i18n)}
              tone={summary.needsAttention ? 'warning' : 'success'}
              right={i18n('profile.manageAvailability')}
              onPress={() => onNavigate?.('home')}
            />
          </Card>

          {/* ── Help & safety ── */}
          <SectionTitle>{i18n('profile.helpCentre')}</SectionTitle>
          <Card>
            <ListRow
              icon="life-buoy"
              title={i18n('support.title')}
              subtitle={i18n('support.titleHint')}
              onPress={onOpenSupport}
            />
            <Divider />
            <ListRow
              icon="phone-forwarded"
              title={i18n('profile.safety')}
              subtitle={i18n('profile.safetyHint')}
              onPress={() => void Linking.openURL(sosUrl())}
            />
          </Card>

          {/* ── About ── */}
          <SectionTitle>{i18n('profile.appVersion')}</SectionTitle>
          <Card>
            <KeyValue label={i18n('profile.appVersion')} value={APP_VERSION} />
          </Card>

          {/* ── Session: separated, low-emphasis sign out with confirmation ── */}
          <View style={{ marginTop: t.space.md, gap: t.space.xs }}>
            <ActionButton
              label={i18n('profile.signOut')}
              icon="log-out"
              tone="neutral"
              testID="sign-out"
              onPress={() => setShowSignOut(true)}
              accessibilityHint={i18n('profile.signOutConfirmHint')}
            />
          </View>
        </>
      )}

      {/* Edit profile sheet — Modal so it renders above the scrolled list. */}
      <Modal visible={editOpen} animationType="slide">
        <View
          style={{
            flex: 1,
            backgroundColor: t.colors.bg,
            padding: t.space.md,
            gap: t.space.sm,
          }}
        >
          <ScreenHeader
            title={i18n('profile.editProfile')}
            onBack={() => setEditOpen(false)}
            backLabel={i18n('common.back')}
          />
          <LabeledInput
            id="edit-name"
            testID="edit-name"
            label={i18n('profile.editName')}
            value={editName}
            onChangeText={setEditName}
            placeholder={i18n('profile.editNamePlaceholder')}
          />
          <Body muted>{i18n('profile.nameHint')}</Body>
          <LabeledInput
            id="edit-email"
            label={i18n('profile.editEmail')}
            value={editEmail}
            onChangeText={setEditEmail}
            placeholder={i18n('profile.editEmailPlaceholder')}
          />
          <Body muted>{i18n('profile.emailHint')}</Body>
          {editError ? (
            <Text accessibilityRole="alert" style={{ color: t.colors.statusError, fontSize: 13 }}>
              {editError}
            </Text>
          ) : null}
          <ActionButton
            label={i18n('profile.save')}
            icon="check"
            loading={data.pendingAction === 'profile:edit'}
            testID="save-profile"
            onPress={() => void saveEdit()}
          />
        </View>
      </Modal>

      {/* Sign-out confirmation */}
      <ConfirmDialog
        visible={showSignOut}
        testID="sign-out-dialog"
        title={i18n('profile.signOutConfirm')}
        message={i18n('profile.signOutConfirmHint')}
        confirmLabel={i18n('profile.signOut')}
        cancelLabel={i18n('profile.cancel')}
        destructive
        onConfirm={confirmSignOut}
        onCancel={() => setShowSignOut(false)}
      />
    </Screen>
  );
}

/* ── Support ────────────────────────────────────────────────────────────── */

export function SupportScreen({ data, onBack }: { data: RiderData; onBack: () => void }) {
  const t = useAppTheme();
  const i18n = data.t;
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [linkOrder, setLinkOrder] = useState(false);
  const activeOrder = data.activeOrder;

  const canSend = subject.trim().length >= 3 && message.trim().length >= 3 && !data.pendingAction;

  const submit = async () => {
    const ok = await data.createSupportCase({
      subject: subject.trim(),
      message: message.trim(),
      orderId: linkOrder && activeOrder ? activeOrder.id : undefined,
    });
    if (ok) {
      setSubject('');
      setMessage('');
      setLinkOrder(false);
    }
  };

  return (
    <Screen
      header={<ScreenHeader title={i18n('support.heading')} onBack={onBack} backLabel={i18n('common.back')} />}
    >
      <Card>
        <Body strong>{i18n('support.title')}</Body>
        <Body muted>{i18n('support.titleHint')}</Body>
      </Card>
      <Card>
        <LabeledInput
          label={i18n('support.subjectPlaceholder')}
          value={subject}
          onChangeText={setSubject}
          placeholder={i18n('support.subjectPlaceholder')}
        />
        <LabeledInput
          label={i18n('support.messagePlaceholder')}
          value={message}
          onChangeText={setMessage}
          placeholder={i18n('support.messagePlaceholder')}
        />
        {activeOrder ? (
          <Row>
            <Body muted>{i18n('support.linkOrder')}</Body>
            <TouchableOpacity
              onPress={() => setLinkOrder(!linkOrder)}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: linkOrder }}
              accessibilityLabel={i18n('support.linkOrder')}
            >
              <Feather name={linkOrder ? 'check-square' : 'square'} size={20} color={t.colors.accent} />
            </TouchableOpacity>
          </Row>
        ) : null}
        <ActionButton
          label={i18n('support.send')}
          icon="send"
          disabled={!canSend}
          loading={data.pendingAction === 'support:create'}
          onPress={() => void submit()}
        />
      </Card>
      <SectionTitle>{i18n('support.heading')}</SectionTitle>
      {data.supportCases.length === 0 ? (
        <EmptyState
          icon="life-buoy"
          title={i18n('support.empty')}
          hint={i18n('support.emptyHint')}
        />
      ) : (
        <Card>
          {data.supportCases.map((c, idx) => (
            <Fragment key={c.id}>
              {idx > 0 ? <Divider /> : null}
              <ListRow
                icon="life-buoy"
                title={c.subject}
                subtitle={`${c.intent} · ${compactDate(String(c.createdAt))}`}
                right={c.status === 'OPEN' ? i18n('support.open') : c.status === 'RESOLVED' ? i18n('support.resolved') : i18n('support.closed')}
              />
            </Fragment>
          ))}
        </Card>
      )}
    </Screen>
  );
}
