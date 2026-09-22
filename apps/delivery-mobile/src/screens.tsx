/**
 * Rider screens. Each screen answers: where am I, what is happening, what is
 * the next action, what can go wrong, how do I recover.
 */
import { useEffect, useState } from 'react';
import { TouchableOpacity, View, Text } from 'react-native';
import type { DispatchOffer, Notification } from '@faltu/api-client';
import {
  FAILED_DELIVERY_REASONS,
  deliveryPhase,
  earningsRows,
  failedReasonLabel,
  formatPaisa,
  hasEarnings,
  isLocationUsable,
  locationLabel,
  locationRecoveryAction,
  locationState,
  nextAction,
  offerCountdownLabel,
  offerSecondsRemaining,
  offerState,
  offerUrgency,
  orderStatusText,
  secondaryActions,
  syncLabel,
  timelineSteps,
  type DeliveryPhase,
  type NotificationRoute,
  type PrimaryAction,
} from '@faltu/delivery-app';
import type { RiderData } from './useRiderData';
import { ENABLE_COD_PROOF } from './api';
import { MIN_TAP, useAppTheme } from './theme';
import {
  ActionButton,
  Body,
  Big,
  Card,
  EmptyState,
  ErrorBanner,
  KeyValue,
  LabeledInput,
  Row,
  Screen,
  SectionTitle,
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
  const [token, setToken] = useState('');
  const [showToken, setShowToken] = useState(false);
  return (
    <Screen>
      <View style={{ paddingTop: t.space.xl, gap: t.space.xs }}>
        <Big>Faltu Rider</Big>
        <Body muted>Delivery console — sign in to start taking deliveries.</Body>
      </View>

      {data.status.copy ? (
        <ErrorBanner
          title={data.status.copy.title}
          safe={data.status.copy.safe}
          next={data.status.copy.next}
        />
      ) : null}

      {/* Dev sign-in first: on a local stack this is the whole login story. */}
      <Card tone="info">
        <SectionTitle>DEV SIGN IN</SectionTitle>
        <Body muted>
          Mints a rider token from the local monolith. Needs `AUTH_DEV_LOGIN=1`; disabled in
          production.
        </Body>
        <ActionButton
          label="Sign in as seed rider"
          loading={data.booting}
          onPress={() => void data.devSignIn()}
          accessibilityHint="Signs in with the seeded demo rider account"
        />
      </Card>

      <TouchableOpacity
        onPress={() => setShowToken((v) => !v)}
        accessibilityRole="button"
        accessibilityLabel={showToken ? 'Hide token sign-in' : 'Use a rider token instead'}
        style={{ minHeight: MIN_TAP, justifyContent: 'center', alignItems: 'center' }}
      >
        <Body muted>{showToken ? 'Hide token sign-in' : 'Use a rider token instead'}</Body>
      </TouchableOpacity>

      {showToken ? (
        <Card>
          <LabeledInput
            id="rider-token"
            label="Rider token"
            value={token}
            onChangeText={setToken}
            placeholder="Paste token"
            secureTextEntry
          />
          <Body muted>Generate one with `pnpm mint-token rider`.</Body>
          <ActionButton
            label="Sign in"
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
}: {
  data: RiderData;
  onNavigate: (tab: 'offers' | 'deliver') => void;
}) {
  const t = useAppTheme();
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
    <Screen refreshing={data.refreshing} onRefresh={() => void data.refresh()}>
      <Row>
        <StatusChip
          label={online ? 'Online' : 'Offline'}
          tone={online ? 'success' : 'info'}
        />
        <StatusChip
          label={locationLabel(loc)}
          tone={isLocationUsable(loc) ? 'success' : 'warning'}
        />
      </Row>

      {data.status.copy ? (
        <ErrorBanner
          title={data.status.copy.title}
          safe={data.status.copy.safe}
          next={data.status.copy.next}
        />
      ) : null}

      <Card tone={active ? 'info' : 'default'}>
        <SectionTitle>{active ? 'ACTIVE DELIVERY' : 'AVAILABLE'}</SectionTitle>
        {active ? (
          <>
            <Big>{orderStatusText(String(active.status))}</Big>
            <Body muted>Order {short(String(active.id))}</Body>
            {typeof active.etaMinutes === 'number' ? (
              <Body strong>ETA {active.etaMinutes} min</Body>
            ) : null}
            {action && action.id !== 'NONE' ? <Body strong>Next: {action.label}</Body> : null}
            <ActionButton
              label="Open delivery"
              onPress={() => onNavigate('deliver')}
              accessibilityHint="Opens the active delivery with its next action"
            />
          </>
        ) : (
          <>
            <Big>{online ? 'Waiting for offers' : 'You are offline'}</Big>
            <Body muted>
              {online
                ? 'Stay available — new deliveries appear here.'
                : 'Go online to receive delivery offers.'}
            </Body>
            <ActionButton
              label={online ? 'Go offline' : 'Go online'}
              loading={data.pendingAction === 'availability'}
              onPress={() => void data.toggleAvailability(!online)}
              accessibilityHint="Changes your dispatch availability"
            />
            {data.offers.length > 0 ? (
              <ActionButton
                label={`View ${data.offers.length} offer${data.offers.length === 1 ? '' : 's'}`}
                tone="neutral"
                onPress={() => onNavigate('offers')}
              />
            ) : null}
          </>
        )}
      </Card>

      {/* Availability outranks earnings: a rider who cannot go online earns
          nothing, so the control comes first and the money second. */}
      <Card>
        <SectionTitle>AVAILABILITY</SectionTitle>
        <KeyValue label="Dispatch" value={online ? 'Online' : 'Offline'} />
        <KeyValue label="Sync" value={syncLabel(data.availability.status)} />
        <KeyValue label="Location" value={locationLabel(loc)} />
        {locationRecoveryAction(loc) ? (
          <ActionButton
            label="Enable location"
            tone="warning"
            loading={data.location.pinging}
            onPress={() => void data.pingLocation()}
            accessibilityHint="Opens the location permission prompt so dispatch can see you"
          />
        ) : (
          <ActionButton
            label="Send location"
            tone="neutral"
            loading={data.location.pinging}
            onPress={() => void data.pingLocation()}
          />
        )}
        {active ? (
          <ActionButton
            label={online ? 'Go offline' : 'Go online'}
            loading={data.pendingAction === 'availability'}
            onPress={() => void data.toggleAvailability(!online)}
            accessibilityHint="Changes whether you receive new delivery offers"
          />
        ) : null}
        {!data.location.deviceSupported ? (
          <Body muted>Device location is unavailable in this build (web only).</Body>
        ) : null}
      </Card>

      <Card>
        {/* Weekly figures only — the payout summary carries no daily split, so
            the header must not claim "today". */}
        <SectionTitle>THIS WEEK</SectionTitle>
        <KeyValue label="Net earned" value={formatPaisa(net)} />
        <KeyValue label="Deliveries" value={String(data.payout?.currentWeek.orderCount ?? 0)} />
        <KeyValue label="Pending payout" value={formatPaisa(data.payout?.pendingPayouts ?? 0)} />
      </Card>
    </Screen>
  );
}

/* ── Offers ───────────────────────────────────────────────────────────── */

export function OffersScreen({ data }: { data: RiderData }) {
  const now = useTicker(data.offers.length > 0);
  return (
    <Screen refreshing={data.refreshing} onRefresh={() => void data.refresh()}>
      <SectionTitle>OFFERS ({data.offers.length})</SectionTitle>
      {data.offers.length === 0 ? (
        <>
          {/* An offline rider will never receive an offer, so the empty state
              has to say that rather than letting them wait for nothing. */}
          <EmptyState
            title={data.availability.online ? 'No offers right now' : "You're offline"}
            hint={
              data.availability.online
                ? 'New delivery requests appear here.'
                : 'Offers are only sent to riders who are online.'
            }
          />
          {!data.availability.online ? (
            <ActionButton
              label="Go online"
              loading={data.pendingAction === 'availability'}
              onPress={() => void data.toggleAvailability(true)}
              accessibilityHint="Goes online so dispatch can send you delivery offers"
            />
          ) : null}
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
          return (
            <Card key={o.id} tone={urgent === 'red' ? 'error' : urgent === 'amber' ? 'warning' : 'default'}>
              <Row>
                <StatusChip label={offerCountdownLabel(seconds)} tone={seconds > 0 ? 'info' : 'error'} />
                <StatusChip
                  label={state}
                  tone={state === 'ACCEPTED' ? 'success' : state === 'NEW' ? 'info' : 'warning'}
                />
              </Row>
              <Body strong>Order {short(o.orderId)}</Body>
              {f.etaStore !== undefined ? <KeyValue label="To store" value={`${Math.round(f.etaStore)} min`} /> : null}
              {f.etaBuyer !== undefined ? (
                <KeyValue label="To customer" value={`${Math.round(f.etaBuyer)} min`} />
              ) : null}
              {f.surge !== undefined && f.surge > 1 ? (
                <KeyValue label="Surge" value={`${f.surge.toFixed(1)}×`} />
              ) : null}
              <Row>
                <ActionButton
                  label="Accept"
                  loading={accepting}
                  disabled={seconds === 0 || state !== 'NEW'}
                  onPress={() => void data.acceptOffer(o.orderId)}
                  accessibilityHint="Accepts this delivery assignment"
                />
                <ActionButton
                  label="Decline"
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
}: {
  data: RiderData;
  onNavigate: (tab: 'offers') => void;
}) {
  const t = useAppTheme();
  const [showReasons, setShowReasons] = useState(false);
  const [otp, setOtp] = useState('');
  const [devOtp, setDevOtp] = useState<string | null>(null);
  const order = data.activeOrder;

  if (!order) {
    return (
      <Screen refreshing={data.refreshing} onRefresh={() => void data.refresh()}>
        <EmptyState title="No active delivery" hint="Accept an offer to start delivering." />
        <ActionButton label="View offers" onPress={() => onNavigate('offers')} />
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
  const busy = data.pendingAction?.startsWith('transition:') ?? false;

  const run = (a: PrimaryAction) => {
    if (a.to) void data.transition(String(order.id), a.to);
    else if (a.id === 'ARRIVED_AT_PICKUP') data.markArrived('pickup');
    else if (a.id === 'ARRIVED_AT_CUSTOMER') data.markArrived('customer');
  };

  return (
    <Screen refreshing={data.refreshing} onRefresh={() => void data.refresh()}>
      <Row>
        <StatusChip label={PHASE_LABEL[phase]} tone={phase === 'EXCEPTION' ? 'error' : 'info'} />
        <StatusChip label={orderStatusText(status)} tone="info" />
      </Row>

      {data.status.copy ? (
        <ErrorBanner
          title={data.status.copy.title}
          safe={data.status.copy.safe}
          next={data.status.copy.next}
        />
      ) : null}

      {/* NEXT ACTION first. A rider mid-delivery is asking one question — what
          do I do now — and everything else on this screen is context for it.
          Destination and progress sit below because they answer a question the
          rider has already asked. */}
      <Card tone="info">
        <SectionTitle>NEXT ACTION</SectionTitle>
        <ActionButton
          label={primary.label}
          loading={busy}
          disabled={primary.id === 'NONE'}
          onPress={() => run(primary)}
          accessibilityHint="Performs the next step of this delivery"
        />
        {others.map((a) => (
          <ActionButton
            key={a.id}
            label={a.label}
            tone="neutral"
            onPress={() => run(a)}
          />
        ))}
      </Card>

      <Card>
        <SectionTitle>DESTINATION</SectionTitle>
        <Big>{phase === 'TO_CUSTOMER' || phase === 'AT_DELIVERY' ? 'Customer' : 'Store'}</Big>
        {/* Say why there is nothing to navigate to, rather than leaving the
            rider to wonder where the navigation went. */}
        {hasAddress ? (
          <Body>{String(address)}</Body>
        ) : (
          <Body muted>No address on this order — use your own maps app.</Body>
        )}
        {typeof order.etaMinutes === 'number' ? <Body strong>ETA {order.etaMinutes} min</Body> : null}
        <Body muted>Order {short(String(order.id))} · {formatPaisa(Number(order.totalPaisa ?? 0))}</Body>
        {typeof note === 'string' && note ? <Body muted>Note: {note}</Body> : null}
      </Card>

      <Card>
        <SectionTitle>PROGRESS</SectionTitle>
        {steps.map((s) => (
          <View key={s.id} style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
            <Text style={{ color: t.colors.textMuted, width: 16 }}>
              {s.state === 'done' ? '✓' : s.state === 'current' ? '●' : '○'}
            </Text>
            <Text
              style={{
                color: s.state === 'current' ? t.colors.textStrong : t.colors.textMuted,
                fontWeight: s.state === 'current' ? '700' : '400',
                fontSize: 13,
              }}
            >
              {s.label}
            </Text>
          </View>
        ))}
      </Card>

      {ENABLE_COD_PROOF && data.cod && data.cod.paymentMethod === 'COD' ? (
        <Card tone={data.cod.status === 'PAID' ? 'success' : 'warning'}>
          <SectionTitle>CASH ON DELIVERY</SectionTitle>
          <KeyValue label="Collect" value={formatPaisa(data.cod.duePaisa)} />
          <KeyValue label="Collected" value={formatPaisa(data.cod.collectedPaisa)} />
          <KeyValue label="Outstanding" value={formatPaisa(data.cod.outstandingPaisa)} />
          <KeyValue label="Status" value={data.cod.status} />
          {data.cod.status === 'PAID' ? (
            <Body muted>Cash collected — nothing left to take.</Body>
          ) : (
            <>
              <ActionButton
                label={`Collected ${formatPaisa(data.cod.outstandingPaisa)}`}
                loading={data.pendingAction === 'cod:collect'}
                onPress={() => void data.collectCod(String(order.id))}
                accessibilityHint="Records that the customer paid the outstanding cash"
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
            <TouchableOpacity
              key={r.code}
              onPress={() => {
                setShowReasons(false);
                void data.reportIssue(String(order.id), r.code);
              }}
              accessibilityRole="button"
              accessibilityLabel={failedReasonLabel(r.code)}
              style={{ minHeight: 48, justifyContent: 'center' }}
            >
              <Body>{r.label}</Body>
            </TouchableOpacity>
          ))}
          <ActionButton label="Cancel" tone="neutral" onPress={() => setShowReasons(false)} />
        </Card>
      ) : (
        <ActionButton
          label="Report a problem"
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
  return (
    <Screen refreshing={data.refreshing} onRefresh={() => void data.refresh()}>
      <SectionTitle>EARNINGS</SectionTitle>
      {hasEarnings(data.payout) ? (
        <Card>
          {rows.map((r) => (
            <KeyValue key={r.label} label={r.label} value={r.value} />
          ))}
        </Card>
      ) : (
        <Card>
          <Body muted>No settled earnings yet. Payouts are settled weekly.</Body>
        </Card>
      )}
      <SectionTitle>RECENT DELIVERIES</SectionTitle>
      {data.history.length === 0 ? (
        <EmptyState
          title="No completed deliveries yet"
          hint="Your completed, failed and returned deliveries appear here."
        />
      ) : (
        data.history.map((h) => (
          <Card key={h.id}>
            <StatusChip
              label={orderStatusText(h.status)}
              tone={h.status === 'DELIVERED' ? 'success' : h.status === 'RETURNED' ? 'warning' : 'error'}
            />
            <Body strong>Order {short(h.orderId)}</Body>
            <KeyValue label="Order value" value={formatPaisa(h.totalPaisa)} />
            <Body muted>
              {(h.deliveredAt ?? h.updatedAt).slice(0, 16).replace('T', ' ')}
            </Body>
          </Card>
        ))
      )}
      <Card>
        <SectionTitle>PAYOUT</SectionTitle>
        <Body muted>Payouts are settled weekly and released by operations.</Body>
      </Card>
    </Screen>
  );
}

/* ── Inbox ────────────────────────────────────────────────────────────── */

export function InboxScreen({
  data,
  onRoute,
}: {
  data: RiderData;
  onRoute: (route: NotificationRoute) => void;
}) {
  const t = useAppTheme();
  return (
    <Screen refreshing={data.refreshing} onRefresh={() => void data.refresh()}>
      <SectionTitle>NOTIFICATIONS ({data.notifications.length})</SectionTitle>
      {data.notifications.length === 0 ? (
        <EmptyState title="No notifications yet" hint="Dispatch and support messages appear here." />
      ) : (
        data.notifications.map((n: Notification) => (
          <TouchableOpacity
            key={n.id}
            onPress={() => {
              void data.markRead(n.id);
              onRoute(data.routeForNotification(n));
            }}
            accessibilityRole="button"
            accessibilityLabel={`${n.read ? '' : 'Unread. '}${n.title}. ${n.body}`}
            style={{ minHeight: 48 }}
          >
            <Card>
              <Body strong>{n.read ? n.title : `${n.title} · new`}</Body>
              <Body muted>{n.body}</Body>
              <Text style={{ color: t.colors.textMuted, fontSize: 11 }}>
                {String(n.createdAt).slice(0, 16).replace('T', ' ')}
              </Text>
            </Card>
          </TouchableOpacity>
        ))
      )}
    </Screen>
  );
}

/* ── Profile ──────────────────────────────────────────────────────────── */

export function ProfileScreen({ data }: { data: RiderData }) {
  const loc = locationState({
    lastPingAt: data.location.lastPingAt,
    now: Date.now(),
    pinging: data.location.pinging,
    permission: data.location.permission,
  });
  return (
    <Screen refreshing={data.refreshing} onRefresh={() => void data.refresh()}>
      <SectionTitle>ACCOUNT</SectionTitle>
      <Card>
        <KeyValue label="Rider ID" value={data.riderId ? `${short(data.riderId)}…` : '—'} />
        <KeyValue label="Availability" value={data.availability.online ? 'Online' : 'Offline'} />
        <KeyValue label="Availability sync" value={syncLabel(data.availability.status)} />
        <KeyValue label="Location" value={locationLabel(loc)} />
      </Card>
      <SectionTitle>SESSION</SectionTitle>
      <Card>
        <KeyValue label="Receive offers" value={data.availability.online ? 'Online' : 'Offline'} />
        <ActionButton
          label={data.availability.online ? 'Go offline' : 'Go online'}
          loading={data.pendingAction === 'availability'}
          onPress={() => void data.toggleAvailability(!data.availability.online)}
          accessibilityHint="Changes whether you receive new delivery offers"
        />
      </Card>
      <ActionButton
        label="Sign out"
        tone="danger"
        onPress={data.signOut}
        accessibilityHint="Clears the token from this device"
      />
    </Screen>
  );
}
