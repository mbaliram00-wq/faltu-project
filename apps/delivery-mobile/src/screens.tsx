/**
 * Rider screens. Each screen answers: where am I, what is happening, what is
 * the next action, what can go wrong, how do I recover.
 */
import { Fragment, useEffect, useState } from 'react';
import { Linking, Platform, Share, StyleSheet, View, Text } from 'react-native';
import Feather from '@expo/vector-icons/Feather';
import type { DispatchOffer, Notification } from '@faltu/api-client';
import {
  FAILED_DELIVERY_REASONS,
  codCollectError,
  deliveryPhase,
  earningsRows,
  failedReasonLabel,
  formatPaisa,
  isRetryable,
  hasEarnings,
  isLocationUsable,
  locationLabel,
  locationRecoveryAction,
  locationState,
  mapsUrl,
  nextAction,
  offerCountdownLabel,
  offerSecondsRemaining,
  offerState,
  offerUrgency,
  orderStatusText,
  parseRupeesToPaisa,
  secondaryActions,
  shareTripText,
  sosUrl,
  syncLabel,
  timelineSteps,
  type DeliveryPhase,
  type NotificationRoute,
  type PrimaryAction,
} from '@faltu/delivery-app';
import type { RiderData } from './useRiderData';
import { ENABLE_COD_PROOF } from './api';
import { GLASS, MIN_TAP, TYPE, useAppTheme } from './theme';
import {
  ActionButton,
  Body,
  Big,
  Card,
  Divider,
  EmptyState,
  ErrorBanner,
  IconButton,
  KeyValue,
  LabeledInput,
  ListRow,
  ProgressBar,
  Row,
  Screen,
  ScreenHeader,
  SectionTitle,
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

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;

/** `2026-09-24T04:41:12Z` → `24 Sep 04:41`; raw string if unparsable. */
function compactDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 16).replace('T', ' ');
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${hh}:${mm}`;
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

const PHASE_LABEL: Record<DeliveryPhase, string> = {
  ASSIGNMENT: 'Assigned',
  TO_PICKUP: 'Going to pickup',
  AT_PICKUP: 'At pickup',
  TO_CUSTOMER: 'To customer',
  AT_DELIVERY: 'At customer',
  EXCEPTION: 'Delivery problem',
  COMPLETE: 'Complete',
};

/* ── Auth ─────────────────────────────────────────────────────────────── */

export function AuthGate({ data }: { data: RiderData }) {
  const t = useAppTheme();
  const i18n = data.t;
  const [token, setToken] = useState('');
  const [showToken, setShowToken] = useState(false);
  return (
    <Screen>
      <View style={{ paddingTop: t.space.xl, alignItems: 'center', gap: t.space.sm }}>
        <View
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={{
            width: 72,
            height: 72,
            borderRadius: 36,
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
          onRetry={isRetryable(data.status.code) ? () => void data.refresh() : undefined}
        />
      ) : null}

      {/* Dev sign-in first: on a local stack this is the whole login story. */}
      <Card tone="info">
        <SectionTitle>{i18n('auth.devHeading')}</SectionTitle>
        <Body muted>{i18n('auth.devHint')}</Body>
        <ActionButton
          label={i18n('auth.devButton')}
          loading={data.booting}
          onPress={() => void data.devSignIn()}
          accessibilityHint="Signs in with the seeded demo rider account"
        />
      </Card>

      <Card>
        <ListRow
          icon="key"
          title={showToken ? 'Hide token sign-in' : i18n('auth.tokenButton')}
          onPress={() => setShowToken((v) => !v)}
        />
      </Card>

      {showToken ? (
        <Card>
          <LabeledInput
            id="rider-token"
            label={i18n('auth.tokenLabel')}
            value={token}
            onChangeText={setToken}
            placeholder="Paste token"
            secureTextEntry
          />
          <Body muted>Generate one with `pnpm mint-token rider`.</Body>
          <ActionButton
            label={i18n('auth.signIn')}
            loading={data.booting}
            disabled={token.trim().length === 0}
            onPress={() => void data.signIn(token)}
            accessibilityHint="Validates the token and loads your deliveries"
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
  });
  const online = data.availability.online;
  const active = data.activeOrder;
  const action = active ? nextAction(data.position) : null;
  const net = data.payout?.currentWeek.netPaisa ?? 0;

  return (
    <Screen
      refreshing={data.refreshing}
      onRefresh={() => void data.refresh()}
      header={
        <ScreenHeader
          title={i18n('auth.title')}
          subtitle={online ? i18n('home.waiting') : i18n('home.offlineTitle')}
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
      {/* Status first: the two truths a rider checks before anything else. */}
      <Row>
        <StatusChip
          label={online ? i18n('common.online') : i18n('common.offline')}
          tone={online ? 'success' : 'info'}
        />
        <StatusChip
          label={locationLabel(loc)}
          tone={isLocationUsable(loc) ? 'success' : 'warning'}
        />
      </Row>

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
          onRetry={isRetryable(data.status.code) ? () => void data.refresh() : undefined}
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
            <Big size="hero">{orderStatusText(String(active.status))}</Big>
            <Body muted>
              Order {short(String(active.id))} · {formatPaisa(Number(active.totalPaisa ?? 0))}
            </Body>
            {typeof active.etaMinutes === 'number' ? <Body strong>ETA {active.etaMinutes} min</Body> : null}
            {/* One button, honest label: this opens the delivery, it does not
                perform the step (that lives on the delivery screen footer). */}
            <ActionButton
              label={i18n('home.openDelivery')}
              icon="navigation"
              size="lg"
              testID="open-delivery"
              onPress={onOpenDelivery}
              accessibilityHint="Opens the active delivery with its next action"
            />
            {action && action.id !== 'NONE' ? (
              <Body muted>
                Next: {action.label}
              </Body>
            ) : null}
          </>
        ) : (
          <>
            <Big size="hero">{online ? i18n('home.waiting') : i18n('home.offlineTitle')}</Big>
            <Body muted>{online ? i18n('home.waitingHint') : i18n('home.offlineHint')}</Body>
            <ActionButton
              label={online ? i18n('home.goOffline') : i18n('home.goOnline')}
              icon="power"
              size="lg"
              loading={data.pendingAction === 'availability'}
              onPress={() => void data.toggleAvailability(!online)}
              accessibilityHint="Changes your dispatch availability"
            />
            {data.offers.length > 0 ? (
              <ActionButton
                label={`View ${data.offers.length} offer${data.offers.length === 1 ? '' : 's'}`}
                icon="zap"
                tone="neutral"
                onPress={() => onNavigate('offers')}
              />
            ) : null}
          </>
        )}
      </Card>

      {/* Money at a glance — three numbers a rider checks between runs. */}
      <SectionTitle>{i18n('home.thisWeek')}</SectionTitle>
      <Row>
        <StatTile label={i18n('home.netEarned')} value={formatPaisa(net)} tone="accent" icon="credit-card" />
        <StatTile
          label={i18n('home.deliveries')}
          value={String(data.payout?.currentWeek.orderCount ?? 0)}
          icon="package"
        />
        <StatTile
          label={i18n('home.pendingPayout')}
          value={formatPaisa(data.payout?.pendingPayouts ?? 0)}
          icon="clock"
        />
      </Row>

      {/* Availability outranks everything else a rider might scroll to: a rider
          who cannot go online earns nothing. */}
      <Card>
        <SectionTitle>{i18n('home.availability')}</SectionTitle>
        <KeyValue
          label={i18n('home.dispatch')}
          value={online ? i18n('common.online') : i18n('common.offline')}
          tone={online ? 'success' : 'muted'}
        />
        <KeyValue label={i18n('home.sync')} value={syncLabel(data.availability.status)} />
        <KeyValue
          label={i18n('home.location')}
          value={locationLabel(loc)}
          tone={isLocationUsable(loc) ? 'success' : 'warning'}
        />
        {locationRecoveryAction(loc) ? (
          <ActionButton
            label={i18n('home.enableLocation')}
            // Only an online rider is blocked by a missing fix; while offline the
            // next step is "Go online", so this stays a secondary action.
            tone={online ? 'warning' : 'neutral'}
            loading={data.location.pinging}
            onPress={() => void data.pingLocation(true)}
            accessibilityHint="Opens the location permission prompt so dispatch can see you"
          />
        ) : (
          <ActionButton
            label={i18n('home.sendLocation')}
            tone="neutral"
            loading={data.location.pinging}
            onPress={() => void data.pingLocation()}
          />
        )}
        {active ? (
          <ActionButton
            label={online ? i18n('home.goOffline') : i18n('home.goOnline')}
            loading={data.pendingAction === 'availability'}
            onPress={() => void data.toggleAvailability(!online)}
            accessibilityHint="Changes whether you receive new delivery offers"
          />
        ) : null}
        {!data.location.deviceSupported ? (
          <Body muted>Device location is unavailable in this build (web only).</Body>
        ) : null}
      </Card>
    </Screen>
  );
}

/* ── Offers ───────────────────────────────────────────────────────────── */

export function OffersScreen({ data }: { data: RiderData }) {
  const now = useTicker(data.offers.length > 0);
  const i18n = data.t;
  return (
    <Screen
      refreshing={data.refreshing}
      onRefresh={() => void data.refresh()}
      header={
        <ScreenHeader
          title={i18n('offers.heading')}
          subtitle={data.offers.length > 0 ? `${data.offers.length}` : i18n('offers.empty')}
        />
      }
    >
      {data.offers.length === 0 ? (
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
                  accessibilityHint="Goes online so dispatch can send you delivery offers"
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
          // Countdown as a bar: the rider should feel the clock, not read it.
          const created = Date.parse(String(o.createdAt ?? ''));
          const expires = Date.parse(String(o.expiresAt ?? ''));
          const ttlMs = Number.isFinite(created) && Number.isFinite(expires) ? expires - created : 0;
          const ratio = ttlMs > 0 ? Math.max(0, seconds * 1000) / ttlMs : 0;
          const hasMetrics = f.etaStore !== undefined || f.etaBuyer !== undefined || (f.surge ?? 0) > 1;
          return (
            <Card key={o.id} tone={urgent === 'red' ? 'error' : urgent === 'amber' ? 'warning' : 'default'} glass>
              {/* Countdown is the frame around everything: read it without
                  parsing anything else. */}
              <Row>
                {/* The countdown chip carries the urgency: grey → amber → red. */}
                <StatusChip
                  label={offerCountdownLabel(seconds)}
                  tone={seconds === 0 ? 'error' : urgent === 'red' ? 'error' : urgent === 'amber' ? 'warning' : 'info'}
                />
                <StatusChip
                  label={state}
                  tone={state === 'ACCEPTED' ? 'success' : state === 'NEW' ? 'info' : 'warning'}
                />
              </Row>
              <ProgressBar
                ratio={ratio}
                label={offerCountdownLabel(seconds)}
                tone={urgent === 'red' ? 'danger' : urgent === 'amber' ? 'warning' : 'accent'}
              />
              {/* The payout is the hero: riders accept on money first. */}
              <View style={{ gap: 0 }}>
                <Big size="hero">{formatPaisa(o.order?.totalPaisa ?? 0)}</Big>
                <Body muted>{i18n('offers.pay')}</Body>
              </View>
              <View style={{ gap: 2 }}>
                {o.order?.storeName ? <Body strong>{o.order.storeName}</Body> : null}
                <Body muted>
                  {(o.order?.itemCount ?? 0) > 0
                    ? `${i18n((o.order?.itemCount ?? 0) === 1 ? 'offers.item' : 'offers.items', { count: o.order?.itemCount ?? 0 })} · `
                    : ''}
                  Order {short(o.orderId)}
                </Body>
              </View>
              {hasMetrics ? (
                <Row>
                  {f.etaStore !== undefined ? (
                    <StatTile label={i18n('offers.toStore')} value={`${Math.round(f.etaStore)} min`} icon="shopping-bag" />
                  ) : null}
                  {f.etaBuyer !== undefined ? (
                    <StatTile
                      label={i18n('offers.toCustomer')}
                      value={`${Math.round(f.etaBuyer)} min`}
                      icon="map-pin"
                    />
                  ) : null}
                  {f.surge !== undefined && f.surge > 1 ? (
                    <StatTile label={i18n('offers.surge')} value={`${f.surge.toFixed(1)}×`} tone="accent" icon="trending-up" />
                  ) : null}
                </Row>
              ) : null}
              <Row>
                <ActionButton
                  label={i18n('offers.accept')}
                  icon="check"
                  loading={accepting}
                  disabled={seconds === 0 || state !== 'NEW'}
                  onPress={() => void data.acceptOffer(o.orderId)}
                  accessibilityHint="Accepts this delivery assignment"
                />
                <ActionButton
                  label={i18n('offers.decline')}
                  tone="neutral"
                  loading={declining}
                  disabled={seconds === 0 || state !== 'NEW'}
                  onPress={() => void data.declineOffer(o.orderId)}
                  accessibilityHint="Declines this offer"
                />
              </Row>
            </Card>
          );
        })
      )}
    </Screen>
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
  const [otp, setOtp] = useState('');
  const [devOtp, setDevOtp] = useState<string | null>(null);
  const [codAmount, setCodAmount] = useState('');
  const order = data.activeOrder;
  const codError =
    codAmount.trim().length === 0
      ? null
      : codCollectError(parseRupeesToPaisa(codAmount), data.cod?.outstandingPaisa ?? 0);

  if (!order) {
    return (
      <Screen
        refreshing={data.refreshing}
        onRefresh={() => void data.refresh()}
        header={<ScreenHeader title={i18n('deliver.title')} onBack={onBack} />}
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
  /** Pickup leg navigates to the store anchor; drop-off to the buyer address. */
  const toStore = phase === 'ASSIGNMENT' || phase === 'TO_PICKUP' || phase === 'AT_PICKUP';
  const navUrl = mapsUrl(
    toStore
      ? { address: store?.name ?? null, lat: store?.lat ?? null, lng: store?.lng ?? null }
      : { address: hasAddress ? String(address) : null },
    Platform.OS,
  );

  const run = (a: PrimaryAction) => {
    if (a.to) void data.transition(String(order.id), a.to);
    else if (a.id === 'ARRIVED_AT_PICKUP') data.markArrived('pickup');
    else if (a.id === 'ARRIVED_AT_CUSTOMER') data.markArrived('customer');
  };

  return (
    <Screen
      refreshing={data.refreshing}
      onRefresh={() => void data.refresh()}
      header={<ScreenHeader title={i18n('deliver.title')} onBack={onBack} subtitle={`Order ${short(String(order.id))}`} />}
      footer={
        <ActionButton
          label={primary.label}
          testID="primary-action"
          size="lg"
          icon={toStore ? 'navigation' : 'check-circle'}
          loading={busy}
          disabled={primary.id === 'NONE'}
          onPress={() => run(primary)}
          accessibilityHint="Performs the next step of this delivery"
        />
      }
    >
      <Row>
        <StatusChip label={PHASE_LABEL[phase]} tone={phase === 'EXCEPTION' ? 'error' : 'info'} />
        <StatusChip label={orderStatusText(status)} tone="info" />
      </Row>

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
          onRetry={isRetryable(data.status.code) ? () => void data.refresh() : undefined}
        />
      ) : null}

      {/* The next action is pinned to the bottom bar (thumb zone). This card
          carries the secondary moves that must never be the reflex tap. */}
      <Card tone="info" glass>
        <SectionTitle>{i18n('deliver.nextAction')}</SectionTitle>
        <Body strong>{primary.label}</Body>
        {others.length > 0 ? (
          <Row>
            {others.map((a) => (
              <ActionButton key={a.id} label={a.label} tone="neutral" onPress={() => run(a)} />
            ))}
          </Row>
        ) : null}
      </Card>

      <Card>
        <SectionTitle
          right={
            typeof order.etaMinutes === 'number' ? (
              <StatusChip label={`ETA ${order.etaMinutes} min`} tone="info" />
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
              borderRadius: 20,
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
            <Body muted>Order {short(String(order.id))} · {formatPaisa(Number(order.totalPaisa ?? 0))}</Body>
          </View>
        </View>
        {!toStore && hasAddress ? <Body>{String(address)}</Body> : null}
        {!toStore && !hasAddress ? (
          <Body muted>No address on this order — use your own maps app.</Body>
        ) : null}
        {typeof note === 'string' && note ? <Body muted>Note: {note}</Body> : null}
        {navUrl ? (
          <ActionButton
            label={i18n('deliver.openMaps')}
            icon="navigation"
            tone="neutral"
            onPress={() => void Linking.openURL(navUrl)}
            accessibilityHint="Opens the platform maps app with this destination"
          />
        ) : null}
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
            accessibilityHint="Dials the emergency helpline"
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
            accessibilityHint="Shares your delivery status with someone you trust"
          />
        </Row>
      </Card>

      <Card>
        <SectionTitle>{i18n('deliver.progress')}</SectionTitle>
        <View style={{ marginTop: t.space['2xs'] }}>
          {steps.map((s, idx) => {
            const done = s.state === 'done';
            const current = s.state === 'current';
            const last = idx === steps.length - 1;
            return (
              <View
                key={s.id}
                accessible
                // State is carried by colour and shape — spell it out for AT.
                accessibilityLabel={`${s.label}: ${done ? 'completed' : current ? 'current step' : 'pending'}`}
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
                  {s.label}
                </Text>
              </View>
            );
          })}
        </View>
      </Card>

      {ENABLE_COD_PROOF && data.cod && data.cod.paymentMethod === 'COD' ? (
        <Card tone={data.cod.status === 'PAID' ? 'success' : 'warning'}>
          <SectionTitle
            right={
              <StatusChip
                label={data.cod.status}
                tone={data.cod.status === 'PAID' ? 'success' : 'warning'}
              />
            }
          >
            CASH ON DELIVERY
          </SectionTitle>
          <KeyValue label="Collect" value={formatPaisa(data.cod.duePaisa)} />
          <KeyValue label="Collected" value={formatPaisa(data.cod.collectedPaisa)} tone="success" />
          <KeyValue
            label="Outstanding"
            value={formatPaisa(data.cod.outstandingPaisa)}
            tone={data.cod.outstandingPaisa > 0 ? 'danger' : 'muted'}
          />
          {data.cod.status === 'PAID' ? (
            <Body muted>Cash collected — nothing left to take.</Body>
          ) : (
            <>
              <ActionButton
                label={`Collected ${formatPaisa(data.cod.outstandingPaisa)}`}
                icon="dollar-sign"
                size="lg"
                loading={data.pendingAction === 'cod:collect'}
                onPress={() => void data.collectCod(String(order.id))}
                accessibilityHint="Records that the customer paid the outstanding cash"
              />
              {/* Partial collections are allowed by the backend; a rider who gets
                  less cash must still be able to record what was handed over. */}
              <LabeledInput
                id="cod-amount"
                label="Different amount (₹)"
                value={codAmount}
                onChangeText={setCodAmount}
                placeholder="e.g. 249.50"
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
                label="Record amount"
                tone="neutral"
                disabled={codAmount.trim().length === 0 || codError !== null}
                loading={data.pendingAction === 'cod:collect'}
                onPress={() => {
                  const paisa = parseRupeesToPaisa(codAmount);
                  if (paisa == null) return;
                  void data.collectCod(String(order.id), paisa).then((ok) => {
                    if (ok) setCodAmount('');
                  });
                }}
                accessibilityHint="Records the cash actually collected from the customer"
              />
              <ActionButton
                label="Payment failed"
                tone="neutral"
                loading={data.pendingAction === 'cod:fail'}
                onPress={() => void data.failCod(String(order.id))}
                accessibilityHint="Flags the collection as failed for reconciliation"
              />
            </>
          )}
        </Card>
      ) : null}

      {ENABLE_COD_PROOF && phase === 'AT_DELIVERY' ? (
        <Card>
          <SectionTitle>VERIFY DELIVERY</SectionTitle>
          <Body muted>Ask the customer for the delivery code, or complete directly.</Body>
          {devOtp ? <Body strong>Dev code: {devOtp}</Body> : null}
          <ActionButton
            label="Request code"
            icon="message-square"
            tone="neutral"
            loading={data.pendingAction === 'proof:request'}
            onPress={() => void data.requestOtp(String(order.id)).then(setDevOtp)}
            accessibilityHint="Sends a delivery code to the customer"
          />
          <LabeledInput
            id="delivery-code"
            label="Customer code"
            value={otp}
            onChangeText={setOtp}
            placeholder="4-digit code"
          />
          <ActionButton
            label="Verify & complete"
            icon="check-circle"
            size="lg"
            loading={data.pendingAction === 'proof:submit'}
            disabled={otp.trim().length < 4}
            onPress={() => void data.submitProof(String(order.id), otp.trim())}
            accessibilityHint="Verifies the customer code and completes the delivery"
          />
        </Card>
      ) : null}

      {showReasons ? (
        <Card tone="warning">
          <SectionTitle>WHAT HAPPENED?</SectionTitle>
          {FAILED_DELIVERY_REASONS.map((r) => (
            <ListRow
              key={r.code}
              title={r.label}
              onPress={() => {
                setShowReasons(false);
                void data.reportIssue(String(order.id), r.code);
              }}
              accessibilityLabel={failedReasonLabel(r.code)}
            />
          ))}
          <ActionButton label={i18n('common.cancel')} tone="neutral" onPress={() => setShowReasons(false)} />
        </Card>
      ) : (
        <ActionButton
          label={i18n('deliver.reportProblem')}
          tone="neutral"
          onPress={() => setShowReasons(true)}
          accessibilityHint="Opens a short reason picker for a failed delivery"
        />
      )}
    </Screen>
  );
}

/* ── Earnings ─────────────────────────────────────────────────────────── */

export function EarningsScreen({ data }: { data: RiderData }) {
  const rows = earningsRows(data.payout);
  const i18n = data.t;
  const net = data.payout?.currentWeek.netPaisa ?? 0;
  return (
    <Screen
      refreshing={data.refreshing}
      onRefresh={() => void data.refresh()}
      header={<ScreenHeader title={i18n('earnings.heading')} />}
    >
      <Card>
        <SectionTitle>{i18n('home.netEarned')}</SectionTitle>
        <Big size="hero" tone="accent">
          {formatPaisa(net)}
        </Big>
        <Row>
          <StatTile
            label={i18n('home.deliveries')}
            value={String(data.payout?.currentWeek.orderCount ?? 0)}
            icon="package"
          />
          <StatTile
            label={i18n('home.pendingPayout')}
            value={formatPaisa(data.payout?.pendingPayouts ?? 0)}
            icon="clock"
          />
        </Row>
      </Card>
      {hasEarnings(data.payout) ? (
        <Card>
          {rows.map((r) => (
            <KeyValue key={r.label} label={r.label} value={r.value} />
          ))}
        </Card>
      ) : (
        <Card>
          <Body muted>{i18n('earnings.empty')}</Body>
        </Card>
      )}
      <SectionTitle>{i18n('earnings.recent')}</SectionTitle>
      {data.history.length === 0 ? (
        <EmptyState
          icon="package"
          title="No completed deliveries yet"
          hint="Your completed, failed and returned deliveries appear here."
        />
      ) : (
        // One card, one line per delivery: rows scan faster than stacked cards.
        <Card>
          {data.history.map((h, idx) => (
            <Fragment key={h.id}>
              {idx > 0 ? <Divider /> : null}
              <ListRow
                icon={
                  h.status === 'DELIVERED' ? 'check-circle' : h.status === 'RETURNED' ? 'rotate-ccw' : 'x-circle'
                }
                tone={h.status === 'DELIVERED' ? 'success' : h.status === 'RETURNED' ? 'warning' : 'danger'}
                title={`Order ${short(h.orderId)}`}
                subtitle={`${orderStatusText(h.status)} · ${compactDate(h.deliveredAt ?? h.updatedAt)}`}
                right={formatPaisa(h.totalPaisa)}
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
  return (
    <Screen
      refreshing={data.refreshing}
      onRefresh={() => void data.refresh()}
      header={<ScreenHeader title={data.t('inbox.heading')} onBack={onBack} />}
    >
      {data.notifications.length === 0 ? (
        <EmptyState icon="bell" title="No notifications yet" hint="Dispatch and support messages appear here." />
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
                accessibilityLabel={`${n.read ? '' : 'Unread. '}${n.title}. ${n.body}`}
              />
            </Fragment>
          ))}
        </Card>
      )}
    </Screen>
  );
}

/* ── Profile ──────────────────────────────────────────────────────────── */

export function ProfileScreen({ data }: { data: RiderData }) {
  const t = useAppTheme();
  const loc = locationState({
    lastPingAt: data.location.lastPingAt,
    now: Date.now(),
    pinging: data.location.pinging,
    permission: data.location.permission,
  });
  const i18n = data.t;
  return (
    <Screen
      refreshing={data.refreshing}
      onRefresh={() => void data.refresh()}
      header={<ScreenHeader title={i18n('tab.profile').toUpperCase()} />}
    >
      {/* Identity first: who am I on this shift, and am I reachable. */}
      <Card>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space.sm }}>
          <View
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            style={{
              width: 52,
              height: 52,
              borderRadius: 26,
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: GLASS.accentFill,
              borderWidth: StyleSheet.hairlineWidth,
              borderColor: GLASS.accentEdge,
            }}
          >
            <Text style={{ color: t.colors.accent, fontSize: 18, fontWeight: '800' }}>FR</Text>
          </View>
          <View style={{ flex: 1, gap: 4 }}>
            <Body strong>{data.riderId ? `Rider ${short(data.riderId)}…` : i18n('auth.title')}</Body>
            <Row>
              <StatusChip
                label={data.availability.online ? i18n('common.online') : i18n('common.offline')}
                tone={data.availability.online ? 'success' : 'info'}
              />
              <StatusChip
                label={data.socketStatus === 'open' ? 'Realtime' : 'Realtime off'}
                tone={data.socketStatus === 'open' ? 'success' : 'warning'}
              />
            </Row>
          </View>
        </View>
      </Card>
      <SectionTitle>{i18n('profile.account')}</SectionTitle>
      <Card>
        <KeyValue label="Rider ID" value={data.riderId ? `${short(data.riderId)}…` : '—'} />
        <KeyValue
          label="Availability"
          value={data.availability.online ? i18n('common.online') : i18n('common.offline')}
          tone={data.availability.online ? 'success' : 'muted'}
        />
        <KeyValue label="Availability sync" value={syncLabel(data.availability.status)} />
        <KeyValue
          label="Location"
          value={locationLabel(loc)}
          tone={isLocationUsable(loc) ? 'success' : 'warning'}
        />
        <KeyValue label="Realtime" value={data.socketStatus} />
      </Card>
      {/* Native language names, labelled bilingually so the row reads as
          intentional rather than half-translated. */}
      <SectionTitle>{`${i18n('profile.language')} · भाषा`}</SectionTitle>
      <Card>
        <Row>
          <ActionButton
            label="English"
            tone={data.locale === 'en' ? 'primary' : 'neutral'}
            onPress={() => data.setLocale('en')}
            accessibilityHint="Switches the app language to English"
          />
          <ActionButton
            label="हिन्दी"
            tone={data.locale === 'hi' ? 'primary' : 'neutral'}
            onPress={() => data.setLocale('hi')}
            accessibilityHint="ऐप की भाषा हिन्दी में बदलता है"
          />
        </Row>
      </Card>
      <SectionTitle>SESSION</SectionTitle>
      <Card>
        <KeyValue
          label="Receive offers"
          value={data.availability.online ? i18n('common.online') : i18n('common.offline')}
          tone={data.availability.online ? 'success' : 'muted'}
        />
        <ActionButton
          label={data.availability.online ? i18n('home.goOffline') : i18n('home.goOnline')}
          icon="power"
          loading={data.pendingAction === 'availability'}
          onPress={() => void data.toggleAvailability(!data.availability.online)}
          accessibilityHint="Changes whether you receive new delivery offers"
        />
      </Card>
      <ActionButton
        label={i18n('profile.signOut')}
        icon="log-out"
        tone="danger"
        onPress={data.signOut}
        accessibilityHint="Clears the token from this device"
      />
    </Screen>
  );
}
