/**
 * OrdersScreen — audit-friendly order inspection (§11, §12).
 *
 * List is summary-first and dense; tapping drills into a detail view that pairs
 * CURRENT STATE with the authoritative EVENT TIMELINE. Every privileged action
 * routes through the confirmation sheet — this screen never mutates directly.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import type { FaltuTheme } from '@faltu/web-tokens/rn';
import type { Order, OrderEvent } from '@faltu/api-client';
import type { AdminActions, AdminState } from '../hooks/useAdmin';
import { durationMinutes, paisa, relativeAge, shortId } from '../lib/format';
import { classifyTimeline } from '../lib/timeline';
import { humanizeEnum, t } from '../lib/strings';
import { FilterBar } from '../components/FilterBar';
import { CurrentStateHeader } from '../components/HealthPanel';
import { OrderTimeline } from '../components/OrderTimeline';
import { DataRow, EmptyState, ErrorState, Pill, SectionHeader, SkeletonList, toneColors } from '../components/ui';

const CANCELLABLE = ['CREATED', 'PENDING_PAYMENT', 'PAYMENT_CONFIRMED', 'STORE_ACCEPTED', 'PICKING', 'PACKED'];
const ACTIVE = ['PAYMENT_CONFIRMED', 'STORE_ACCEPTED', 'PICKING', 'PACKED', 'ASSIGNED', 'PICKED_UP', 'IN_TRANSIT'];

function statusTone(status: string): 'success' | 'warning' | 'error' | 'info' | 'neutral' {
  if (status === 'DELIVERED' || status === 'SETTLED') return 'success';
  if (status === 'CANCELLED' || status === 'FAILED_DELIVERY' || status === 'REJECTED') return 'error';
  if (status === 'RETURN_REQUESTED' || status === 'RETURNED' || status === 'REFUNDED') return 'warning';
  if (ACTIVE.includes(status)) return 'info';
  return 'neutral';
}

export function OrdersScreen({
  state,
  actions,
  theme,
  initialOrderId,
}: {
  state: AdminState;
  actions: AdminActions;
  theme: FaltuTheme;
  /** Deep link from an incident: open straight onto this order. */
  initialOrderId?: string | null;
}) {
  const [statusFilter, setStatusFilter] = useState('');
  // Hold the id, not the object: after a mutation the list refreshes, and the
  // detail view must re-read that server truth instead of rendering the
  // pre-action snapshot it was opened with.
  const [selectedId, setSelectedId] = useState<string | null>(initialOrderId ?? null);
  const [events, setEvents] = useState<OrderEvent[] | null>(null);
  const [eventsError, setEventsError] = useState<string | null>(null);
  const eventsRequestId = useRef(0);

  const selected = useMemo(
    () => (selectedId ? state.orders.find((o) => String(o.id) === selectedId) ?? null : null),
    [selectedId, state.orders],
  );
  const [lookupOrder, setLookupOrder] = useState<Order | null>(null);
  const [lookupLoading, setLookupLoading] = useState(false);
  const [lookupRetryCount, setLookupRetryCount] = useState(0);
  const [dismissedInitialOrderId, setDismissedInitialOrderId] = useState<string | null>(null);
  const activeInitialOrderId = initialOrderId && dismissedInitialOrderId !== initialOrderId
    ? initialOrderId
    : null;

  // Incident links can reference orders outside the first-page queue. Resolve
  // them by id rather than silently dropping the operator back to the list.
  // A dismissed deep link must not reopen after Back, and stale fetches must
  // not resurrect a detail screen after the operator has returned to the queue.
  useEffect(() => {
    let active = true;
    if (!activeInitialOrderId) {
      setLookupOrder(null);
      setLookupLoading(false);
      return () => { active = false; };
    }
    const inQueue = state.orders.find((o) => String(o.id) === activeInitialOrderId);
    if (inQueue) {
      setLookupOrder(null);
      setLookupLoading(false);
      return () => { active = false; };
    }
    setLookupLoading(true);
    setLookupOrder(null);
    void actions.openOrder(activeInitialOrderId).then((order) => {
      if (active) setLookupOrder(order);
    }).finally(() => {
      if (active) setLookupLoading(false);
    });
    return () => { active = false; };
  }, [activeInitialOrderId, state.orders, actions.openOrder, lookupRetryCount]);

  const selectedOrder = selected ?? lookupOrder;

  const options = useMemo(() => {
    const counts = new Map<string, number>();
    for (const o of state.orders) {
      const s = String(o.status);
      counts.set(s, (counts.get(s) ?? 0) + 1);
    }
    return [
      { value: '', label: t('all'), count: state.orders.length },
      ...[...counts.entries()]
        .sort((a, b) => b[1] - a[1])
        .map(([value, count]) => ({ value, label: humanizeEnum(value), count })),
    ];
  }, [state.orders]);

  const visible = useMemo(
    () => (statusFilter ? state.orders.filter((o) => String(o.status) === statusFilter) : state.orders),
    [state.orders, statusFilter],
  );

  const loadEvents = useCallback(async (orderId: string) => {
    const requestId = ++eventsRequestId.current;
    setEvents(null);
    setEventsError(null);
    try {
      const nextEvents = await actions.loadOrderEvents(orderId);
      if (requestId === eventsRequestId.current) setEvents(nextEvents);
    } catch (e) {
      if (requestId === eventsRequestId.current) {
        setEventsError(e instanceof Error ? e.message : String(e));
      }
    }
  }, [actions.loadOrderEvents]);

  const activeOrderId = selectedOrder ? String(selectedOrder.id) : null;
  useEffect(() => {
    if (!activeOrderId) {
      eventsRequestId.current += 1;
      setEvents(null);
      setEventsError(null);
      return;
    }
    void loadEvents(activeOrderId);
    return () => {
      // Ignore a slow history response after changing orders or leaving detail.
      eventsRequestId.current += 1;
    };
  }, [activeOrderId, loadEvents]);

  const openDetail = (order: Order) => {
    setSelectedId(String(order.id));
  };

  // After any settled mutation, re-read the currently visible order history.
  const mutationAt = state.lastMutationAt;
  useEffect(() => {
    if (mutationAt && activeOrderId) void loadEvents(activeOrderId);
  }, [mutationAt, activeOrderId, loadEvents]);

  if (selectedOrder) {
    return (
      <OrderDetail
        order={selectedOrder}
        events={events}
        eventsError={eventsError}
        state={state}
        actions={actions}
        theme={theme}
        onBack={() => {
          setSelectedId(null);
          setLookupOrder(null);
          setLookupLoading(false);
          setDismissedInitialOrderId(initialOrderId ?? null);
        }}
        onReloadEvents={() => void loadEvents(String(selectedOrder.id))}
      />
    );
  }

  const firstLoad = state.connected && state.lastLoadedAt == null && state.freshness !== 'OFFLINE';
  if (activeInitialOrderId && lookupLoading) {
    return <View style={styles.wrap}><SkeletonList theme={theme} count={2} /></View>;
  }
  if (activeInitialOrderId && !lookupLoading && !lookupOrder && !selected) {
    return (
      <ErrorState
        title="Order not found in current queue"
        body={`Order ${shortId(activeInitialOrderId)} could not be loaded from the API.`}
        recovery="Refresh the order queue or verify the incident reference before taking action."
        theme={theme}
        onRetry={() => {
          setLookupRetryCount((count) => count + 1);
        }}
      />
    );
  }
  if (firstLoad) {
    return (
      <View style={styles.wrap}>
        <SkeletonList theme={theme} count={5} />
      </View>
    );
  }

  if (state.freshness === 'OFFLINE' && state.orders.length === 0) {
    return (
      <ErrorState
        title={t('serviceUnavailable')}
        body="The console could not reach the API, so no order data is available."
        recovery="Check the monolith and your connection, then retry."
        theme={theme}
        onRetry={actions.refresh}
      />
    );
  }

  return (
    <FlatList
      data={visible}
      style={styles.wrap}
      contentContainerStyle={styles.content}
      keyExtractor={(o: Order) => String(o.id)}
      accessibilityRole="list"
      accessibilityLabel={`${t('orders')}, ${visible.length}`}
      ListHeaderComponent={
        <View>
          <FilterBar
            options={options}
            value={statusFilter}
            onChange={setStatusFilter}
            onClear={() => setStatusFilter('')}
            theme={theme}
            label={t('filterStatus')}
          />
          <SectionHeader title={t('orders')} count={visible.length} theme={theme} />
        </View>
      }
      ListEmptyComponent={
        <EmptyState
          icon="package"
          title={t('emptyOrders')}
          body={t('emptyOrdersSub')}
          theme={theme}
          actionLabel={statusFilter ? t('clearFilters') : undefined}
          onAction={statusFilter ? () => setStatusFilter('') : undefined}
        />
      }
      renderItem={({ item }: { item: Order }) => {
        const status = String(item.status);
        const age = item.createdAt ? relativeAge(Date.now() - Date.parse(String(item.createdAt))) : null;
        const touched = state.touchedOrders.has(String(item.id));
        return (
          <DataRow
            theme={theme}
            tone={statusTone(status) === 'error' ? 'error' : undefined}
            primary={`#${shortId(String(item.id), 6).toUpperCase()}`}
            secondary={humanizeEnum(status)}
            meta={`${paisa(item.totalPaisa)} · ${item.items?.length ?? 0} lines${age ? ` · ${age} ago` : ''}`}
            accessibilityLabel={`Order ${shortId(String(item.id))}, ${status}, ${paisa(item.totalPaisa)}`}
            onPress={() => void openDetail(item)}
            right={
              <View style={styles.rowRight}>
                {touched ? <Feather name="edit-3" size={12} color={theme.colors.textMuted} /> : null}
                <Pill label={humanizeEnum(status)} tone={statusTone(status)} theme={theme} small />
                <Feather name="chevron-right" size={18} color={theme.colors.textMuted} />
              </View>
            }
          />
        );
      }}
    />
  );
}

function OrderDetail({
  order,
  events,
  eventsError,
  state,
  actions,
  theme,
  onBack,
  onReloadEvents,
}: {
  order: Order;
  events: OrderEvent[] | null;
  eventsError: string | null;
  state: AdminState;
  actions: AdminActions;
  theme: FaltuTheme;
  onBack: () => void;
  onReloadEvents: () => void;
}) {
  const id = String(order.id);
  const status = String(order.status);
  const payment = state.payments.find((p) => String(p.orderId) === id);
  const breach = state.breaches.find((b) => b.orderId === id);
  const timeline = useMemo(() => classifyTimeline(events ?? [], String(order.buyerId ?? '')), [events, order.buyerId]);
  const age = order.createdAt ? relativeAge(Date.now() - Date.parse(String(order.createdAt))) : null;

  return (
    <ScrollView style={styles.wrap} contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
      <TouchableOpacity style={styles.back} onPress={onBack} accessibilityRole="button" accessibilityLabel="Back to orders">
        <Feather name="arrow-left" size={18} color={theme.colors.text} />
        <Text style={[styles.backText, { color: theme.colors.text }]}>{t('orders')}</Text>
      </TouchableOpacity>

      <CurrentStateHeader
        status={status}
        theme={theme}
        meta={`${paisa(order.totalPaisa)} · ${order.items?.length ?? 0} lines${age ? ` · ${age} ago` : ''}`}
      />

      {breach ? (
        <View style={[styles.breach, { backgroundColor: theme.colors.statusWarningSurface, borderColor: theme.colors.statusWarning, borderRadius: theme.radius.sm }]}>
          <Feather name="alert-triangle" size={14} color={theme.colors.statusWarning} />
          <Text style={[styles.breachText, { color: theme.colors.statusWarning }]}>
            Stuck in this state for {durationMinutes(breach.minutesStuck)} — past the breach threshold.
          </Text>
        </View>
      ) : null}

      <SectionHeader title="Facts" theme={theme} />
      <View style={[styles.facts, { backgroundColor: theme.colors.surface, borderColor: theme.colors.border, borderRadius: theme.radius.md }]}>
        <Fact label="Order" value={shortId(id, 12)} theme={theme} />
        <Fact label="Buyer" value={shortId(String(order.buyerId ?? '—'))} theme={theme} />
        <Fact label="Store" value={shortId(String(order.storeId ?? '—'))} theme={theme} />
        <Fact
          label="Payment"
          value={payment ? `${humanizeEnum(String(payment.status))} · ${paisa(payment.amountPaisa ?? 0)}` : 'no payment record'}
          theme={theme}
        />
        <Fact label="Fulfilment" value={humanizeEnum(status)} theme={theme} last />
      </View>

      <SectionHeader title={t('timeline')} count={timeline.length} theme={theme} />
      {eventsError ? (
        <ErrorState
          title={t('actionFailed')}
          body={eventsError}
          recovery="The order is still readable; only its history failed to load."
          theme={theme}
          onRetry={onReloadEvents}
        />
      ) : events == null ? (
        <SkeletonList theme={theme} count={2} />
      ) : (
        <OrderTimeline events={timeline} theme={theme} buyerId={String(order.buyerId ?? '')} />
      )}

      <SectionHeader title={t('requiresAction')} theme={theme} />
      <View style={styles.actions}>
        {CANCELLABLE.includes(status) ? (
          <DangerButton
            label="Cancel order"
            icon="x-circle"
            theme={theme}
            onPress={() =>
              actions.request(
                'CANCEL_ORDER',
                { label: 'Order', value: shortId(id), currentState: humanizeEnum(status), proposed: 'Cancelled' },
                () => actions.mutate.cancelOrder(id),
              )
            }
          />
        ) : null}

      </View>
    </ScrollView>
  );
}

function Fact({ label, value, theme, last }: { label: string; value: string; theme: FaltuTheme; last?: boolean }) {
  return (
    <View style={[styles.fact, !last && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: theme.colors.border }]}>
      <Text style={[styles.factLabel, { color: theme.colors.textMuted }]}>{label}</Text>
      <Text style={[styles.factValue, { color: theme.colors.text }]} numberOfLines={1}>
        {value}
      </Text>
    </View>
  );
}

function DangerButton({
  label,
  icon,
  theme,
  onPress,
}: {
  label: string;
  icon: React.ComponentProps<typeof Feather>['name'];
  theme: FaltuTheme;
  onPress: () => void;
}) {
  const tc = toneColors('error', theme.colors);
  return (
    <TouchableOpacity
      style={[styles.dangerBtn, { borderColor: tc.border, borderRadius: theme.radius.md }]}
      activeOpacity={0.7}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
    >
      <Feather name={icon} size={15} color={tc.fg} />
      <Text style={[styles.dangerText, { color: tc.fg }]}>{label}</Text>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1 },
  content: { paddingBottom: 28 },
  rowRight: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  back: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44, marginBottom: 8 },
  backText: { fontSize: 15, fontWeight: '700' },
  breach: { flexDirection: 'row', alignItems: 'center', gap: 6, borderWidth: 1, padding: 8, marginTop: 8 },
  breachText: { fontSize: 12, fontWeight: '600', flexShrink: 1 },
  facts: { borderWidth: StyleSheet.hairlineWidth, paddingHorizontal: 12 },
  fact: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10 },
  factLabel: { fontSize: 11, fontWeight: '800', letterSpacing: 0.4, textTransform: 'uppercase', minWidth: 76 },
  factValue: { fontSize: 14, fontWeight: '600', flex: 1, fontVariant: ['tabular-nums'] },
  actions: { gap: 8 },
  dangerBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, minHeight: 48, borderWidth: 1 },
  dangerText: { fontSize: 15, fontWeight: '800' },
});
