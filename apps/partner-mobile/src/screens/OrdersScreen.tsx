/**
 * OrdersScreen — the merchant order queue.
 *
 * Lanes are the real partner buckets (New / Active / Completed). On a phone the
 * merchant drills from list into detail; on a wide screen the list and detail
 * sit side by side so an order can be inspected without losing the queue.
 *
 * Every action routes through the confirmation sheet — this screen never
 * mutates directly.
 */
import { useEffect, useMemo, useState } from 'react';
import { FlatList, StyleSheet, Text, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import type { FaltuTheme } from '@faltu/web-tokens/rn';
import type { Order, OrderEvent } from '@faltu/api-client';
import type { PartnerActions, PartnerState } from '../hooks/usePartner';
import { groupQueue, partnerBucketOf, partnerTransition, type PartnerBucket } from '../lib/orders';
import { orderRef } from '../lib/format';
import { t } from '../lib/strings';
import { FilterBar } from '../components/FilterBar';
import { OrderCard } from '../components/OrderCard';
import { OrderDetail } from '../components/OrderDetail';
import { EmptyState, ErrorState, SectionHeader, SkeletonList } from '../components/ui';

const BUCKET_LABEL: Record<PartnerBucket, string> = {
  NEW: t('new'),
  ACTIVE: t('active'),
  COMPLETED: t('completedLane'),
};

export function OrdersScreen({
  state,
  actions,
  theme,
  wide,
  focusOrderId,
  onFocusHandled,
}: {
  state: PartnerState;
  actions: PartnerActions;
  theme: FaltuTheme;
  wide: boolean;
  focusOrderId?: string | null;
  onFocusHandled?: () => void;
}) {
  const [bucket, setBucket] = useState<string>('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [events, setEvents] = useState<OrderEvent[] | null>(null);
  const [eventsError, setEventsError] = useState<string | null>(null);

  const loadEvents = async (orderId: string) => {
    setEvents(null);
    setEventsError(null);
    try {
      setEvents(await actions.loadOrderEvents(orderId));
    } catch (e) {
      setEventsError(e instanceof Error ? e.message : String(e));
    }
  };

  // Deep-link from the dashboard / a requirement: open that order directly and
  // load its history, exactly as tapping the card would.
  useEffect(() => {
    if (focusOrderId) {
      setSelectedId(focusOrderId);
      void loadEvents(focusOrderId);
      onFocusHandled?.();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusOrderId]);

  // Hold the id, not the object: after a mutation the list refreshes and the
  // detail must re-read server truth instead of the pre-action snapshot.
  const selected = useMemo(
    () => (selectedId ? state.orders.find((o) => String(o.id) === selectedId) ?? null : null),
    [selectedId, state.orders],
  );

  const mutationAt = state.lastMutationAt;
  useEffect(() => {
    if (mutationAt && selectedId) void loadEvents(selectedId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mutationAt]);

  const options = useMemo(() => {
    const counts: Record<PartnerBucket, number> = { NEW: 0, ACTIVE: 0, COMPLETED: 0 };
    for (const o of state.orders) counts[partnerBucketOf(String(o.status))] += 1;
    return [
      { value: '', label: t('allItems'), count: state.orders.length },
      { value: 'NEW', label: BUCKET_LABEL.NEW, count: counts.NEW },
      { value: 'ACTIVE', label: BUCKET_LABEL.ACTIVE, count: counts.ACTIVE },
      { value: 'COMPLETED', label: BUCKET_LABEL.COMPLETED, count: counts.COMPLETED },
    ];
  }, [state.orders]);

  const runAction = (order: Order) => {
    const transition = partnerTransition(String(order.status));
    if (!transition) return;
    const id = String(order.id);
    const ref = orderRef(id);
    if (transition.action === 'accept') {
      actions.request(
        'ACCEPT_ORDER',
        { label: 'Order', value: ref, currentState: 'Awaiting acceptance', proposed: 'Accepted' },
        () => actions.mutate.acceptOrder(id),
      );
    } else {
      actions.request(
        'COMPLETE_RETURN',
        { label: 'Order', value: ref, currentState: 'Return requested', proposed: 'Returned' },
        () => actions.mutate.completeReturn(id),
      );
    }
  };

  const detail = selected ? (
    <OrderDetail
      order={selected}
      products={state.productMap}
      events={events}
      eventsError={eventsError}
      pending={state.pendingOrders.has(String(selected.id))}
      error={state.orderErrors[String(selected.id)] ?? null}
      theme={theme}
      onBack={wide ? () => setSelectedId(null) : () => setSelectedId(null)}
      onReloadEvents={() => void loadEvents(String(selected.id))}
      onAction={() => runAction(selected)}
    />
  ) : null;

  const firstLoad = state.connected && state.lastLoadedAt == null && state.freshness !== 'OFFLINE';
  if (firstLoad) {
    return (
      <View style={styles.wrap}>
        <SkeletonList theme={theme} count={4} />
      </View>
    );
  }

  if (state.freshness === 'OFFLINE' && state.orders.length === 0) {
    return (
      <ErrorState
        title={t('offline')}
        body="The console could not reach the store API, so no orders are available."
        recovery={t('offlineNote')}
        theme={theme}
        onRetry={actions.refresh}
      />
    );
  }

  const visible = bucket ? state.orders.filter((o) => partnerBucketOf(String(o.status)) === bucket) : state.orders;
  const lanes = groupQueue(visible);

  type Row =
    | { kind: 'lane'; key: string; bucket: PartnerBucket; count: number }
    | { kind: 'order'; key: string; order: Order };
  const rows: Row[] = [];
  for (const lane of lanes) {
    rows.push({ kind: 'lane', key: `lane-${lane.bucket}`, bucket: lane.bucket, count: lane.orders.length });
    for (const o of lane.orders) rows.push({ kind: 'order', key: String(o.id), order: o });
  }

  const list = (
    <FlatList
      data={rows}
      style={styles.wrap}
      contentContainerStyle={styles.content}
      keyExtractor={(r: Row) => r.key}
      accessibilityRole="list"
      accessibilityLabel={`${t('orders')}, ${visible.length}`}
      ListHeaderComponent={
        <FilterBar
          options={options}
          value={bucket}
          onChange={setBucket}
          onClear={() => setBucket('')}
          theme={theme}
          label={t('status')}
        />
      }
      ListEmptyComponent={
        <EmptyState
          icon="package"
          title={
            bucket === 'NEW'
              ? t('emptyNew')
              : bucket === 'ACTIVE'
                ? t('emptyActive')
                : bucket === 'COMPLETED'
                  ? t('emptyCompleted')
                  : t('emptyOrders')
          }
          body={
            bucket === 'NEW'
              ? t('emptyNewSub')
              : bucket === 'ACTIVE'
                ? t('emptyActiveSub')
                : bucket === 'COMPLETED'
                  ? t('emptyCompletedSub')
                  : t('emptyOrdersSub')
          }
          theme={theme}
        />
      }
      renderItem={({ item }: { item: Row }) => {
        if (item.kind === 'lane') {
          return <SectionHeader title={BUCKET_LABEL[item.bucket]} count={item.count} theme={theme} />;
        }
        const id = String(item.order.id);
        const isOpen = selectedId === id;
        return (
          <View style={isOpen && wide ? [styles.selectedCard, { borderColor: theme.colors.accent, borderRadius: theme.radius.md }] : undefined}>
            <OrderCard
              order={item.order}
              theme={theme}
              pending={state.pendingOrders.has(id)}
              error={state.orderErrors[id] ?? null}
              onOpen={() => {
                setSelectedId(id);
                void loadEvents(id);
              }}
              onAccept={() => runAction(item.order)}
            />
          </View>
        );
      }}
    />
  );

  // Wide: master list + detail panel. Phone: list, then detail.
  if (wide) {
    return (
      <View style={styles.split}>
        <View style={styles.listPane}>{list}</View>
        <View style={[styles.detailPane, { borderLeftColor: theme.colors.border }]}>
          {detail ?? (
            <View style={styles.placeholder}>
              <Feather name="package" size={30} color={theme.colors.textMuted} />
              <Text style={[styles.placeholderTitle, { color: theme.colors.text }]}>Select an order</Text>
              <Text style={[styles.placeholderBody, { color: theme.colors.textMuted }]}>
                Pick a row to inspect its items, timing and history without leaving the queue.
              </Text>
            </View>
          )}
        </View>
      </View>
    );
  }

  return detail ?? list;
}

const styles = StyleSheet.create({
  wrap: { flex: 1 },
  content: { paddingBottom: 28 },
  split: { flex: 1, flexDirection: 'row' },
  listPane: { width: 360, minWidth: 0 },
  detailPane: { flex: 1, minWidth: 0, paddingLeft: 16, borderLeftWidth: StyleSheet.hairlineWidth },
  placeholder: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 6, paddingHorizontal: 24 },
  placeholderTitle: { fontSize: 15, fontWeight: '700' },
  placeholderBody: { fontSize: 12, textAlign: 'center', lineHeight: 17 },
  selectedCard: { borderWidth: 1, marginBottom: 2 },
});
