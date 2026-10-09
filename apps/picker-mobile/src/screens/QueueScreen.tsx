/**
 * QueueScreen — the picker's home.
 *
 * This is a WORK QUEUE, not a dashboard (§5). Blocked work leads, then the
 * active lane, then what is waiting, then what is done. Nothing decorative.
 */
import { useMemo } from 'react';
import { FlatList, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import type { FaltuTheme } from '@faltu/web-tokens/rn';
import type { Order } from '@faltu/api-client';
import { availableLookup, type PickerActions, type PickerState } from '../hooks/usePicker';
import {
  deriveBlockers,
  groupQueue,
  floorJob,
  floorTransition,
  stageLabel,
  stageOf,
  summarisePick,
  workSnapshot,
  type PickerStage,
} from '../lib/picking';
import { orderRef, plural } from '../lib/format';
import { t } from '../lib/strings';
import { OrderCard } from '../components/OrderCard';
import { EmptyState, ErrorState, SectionHeader, SkeletonList, StatRow, toneColors } from '../components/ui';

const EMPTY: Record<PickerStage, { title: string; body: string }> = {
  TO_START: { title: t('emptyToStart'), body: t('emptyToStartSub') },
  PICKING: { title: t('emptyPicking'), body: t('emptyPickingSub') },
  PACKED: { title: t('emptyPacked'), body: t('emptyPackedSub') },
  OTHER: { title: t('emptyQueue'), body: t('emptyQueueSub') },
};

export function QueueScreen({
  state,
  actions,
  theme,
  onOpen,
  onBlocked,
}: {
  state: PickerState;
  actions: PickerActions;
  theme: FaltuTheme;
  onOpen: (orderId: string) => void;
  onBlocked: (orderId: string) => void;
}) {
  const job = floorJob(state.me?.role);
  const availableOf = useMemo(() => availableLookup(state.inventory), [state.inventory]);
  const snapshot = workSnapshot(state.orders);
  const blockers = deriveBlockers(state.orders, availableOf).filter(
    (b) => job === 'picker' || b.substitutable,
  );

  const actionable = state.orders.filter((o) => stageOf(String(o.status)) !== 'OTHER');
  const lanes = groupQueue(actionable, job);

  type Row =
    | { kind: 'lane'; key: string; stage: PickerStage; count: number }
    | { kind: 'order'; key: string; order: Order };
  const rows: Row[] = [];
  for (const lane of lanes) {
    rows.push({ kind: 'lane', key: `lane-${lane.stage}`, stage: lane.stage, count: lane.orders.length });
    for (const o of lane.orders) rows.push({ kind: 'order', key: String(o.id), order: o });
  }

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
        body="The app could not reach the store API, so the work queue is unavailable."
        recovery="Check the store network and retry. Any progress already confirmed by the server is safe."
        theme={theme}
        onRetry={actions.refresh}
      />
    );
  }

  const primaryFor = (order: Order) => {
    const transition = floorTransition(String(order.status), job);
    if (!transition) return;
    const id = String(order.id);
    const ref = orderRef(id);
    const summary = summarisePick(order, availableOf, state.pickProgress[id]);
    if (transition.action === 'start') {
      actions.request(
        'START_PICK',
        { label: 'Order', value: ref, currentState: stageLabel('TO_START'), proposed: stageLabel('PICKING') },
        () => actions.mutate.startPick(id),
      );
      return;
    }
    // Packing: if any line is unfulfillable the picker must acknowledge it.
    if (summary.canPack) {
      actions.request(
        'PACK_ORDER',
        { label: 'Order', value: ref, currentState: stageLabel('PICKING'), proposed: stageLabel('PACKED') },
        () => actions.mutate.markPacked(id),
      );
    } else {
      actions.request(
        'PACK_WITH_SHORTFALL',
        {
          label: 'Order',
          value: ref,
          currentState: `${summary.blocked.length + summary.shortPickedLines} lines short`,
          proposed: `Packed without ${summary.shortfallUnits + summary.shortPickedUnits} units`,
        },
        () => actions.mutate.markPacked(id),
      );
    }
  };

  return (
    <FlatList
      data={rows}
      style={styles.wrap}
      contentContainerStyle={styles.content}
      keyExtractor={(r: Row) => r.key}
      accessibilityRole="list"
      accessibilityLabel={`Work queue, ${actionable.length} orders`}
      ListHeaderComponent={
        <View>
          {/* Work at a glance — four facts, no charts. */}
          <View style={[styles.stats, { backgroundColor: theme.colors.surface, borderColor: theme.colors.border, borderRadius: theme.radius.md }]}>
            {job === 'picker' ? (
              <StatRow label={t('toStart')} value={String(snapshot.toStart)} tone={snapshot.toStart > 0 ? 'warning' : undefined} theme={theme} />
            ) : null}
            <StatRow label={t('picking')} value={String(snapshot.picking)} tone={snapshot.picking > 0 ? 'accent' : undefined} theme={theme} />
            <StatRow label={t('packed')} value={String(snapshot.packed)} theme={theme} last />
          </View>

          {/* Blocked work leads the screen. */}
          {blockers.length > 0 ? (
            <>
              <SectionHeader title={t('needAttention')} count={blockers.length} theme={theme} />
              {blockers.map((b) => {
                const tc = toneColors('warning', theme.colors);
                return (
                  <TouchableOpacity
                    key={b.orderId}
                    style={[styles.blocker, { backgroundColor: theme.colors.surface, borderColor: tc.border, borderRadius: theme.radius.md, borderLeftColor: tc.fg }]}
                    activeOpacity={0.7}
                    onPress={() => onBlocked(b.orderId)}
                    accessibilityRole="button"
                    accessibilityLabel={`${b.orderRef}, ${plural(b.blockedLines, t('line'), t('lines'))} short, ${plural(b.shortfallUnits, t('unit'), t('units'))}. ${b.substitutable ? 'Open to substitute.' : 'Start picking to substitute.'}`}
                  >
                    <View style={styles.blockerTop}>
                      <Text style={[styles.blockerRef, { color: theme.colors.text }]}>{b.orderRef}</Text>
                      <Text style={[styles.blockerMeta, { color: theme.colors.statusWarning }]}>
                        {plural(b.blockedLines, t('line'), t('lines'))} short ·{' '}
                        {plural(b.shortfallUnits, t('unit'), t('units'))}
                      </Text>
                    </View>
                    <Text style={[styles.blockerBody, { color: theme.colors.textSecondary }]}>
                      {b.substitutable
                        ? 'Open the order to substitute the missing lines before packing.'
                        : 'Start picking to unlock substitution for the missing lines.'}
                    </Text>
                    <View style={styles.blockerActions}>
                      <Feather name="chevron-right" size={18} color={theme.colors.textMuted} />
                    </View>
                  </TouchableOpacity>
                );
              })}
            </>
          ) : null}

          <SectionHeader title={t('queue')} count={actionable.length} theme={theme} />
        </View>
      }
      ListEmptyComponent={
        <EmptyState icon="check-circle" title={t('emptyQueue')} body={t('emptyQueueSub')} theme={theme} />
      }
      renderItem={({ item }: { item: Row }) => {
        if (item.kind === 'lane') {
          return <SectionHeader title={stageLabel(item.stage)} count={item.count} theme={theme} />;
        }
        const id = String(item.order.id);
        return (
          <OrderCard
            order={item.order}
            availableOf={availableOf}
            progress={state.pickProgress[id]}
            theme={theme}
            pending={state.pendingOrders.has(id)}
            error={state.orderErrors[id] ?? null}
            onOpen={() => onOpen(id)}
            job={job}
            onPrimary={() => primaryFor(item.order)}
          />
        );
      }}
    />
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1 },
  content: { paddingBottom: 28 },
  stats: { borderWidth: StyleSheet.hairlineWidth, paddingHorizontal: 12, marginTop: 4 },
  blocker: { borderWidth: 1, borderLeftWidth: 4, padding: 10, marginBottom: 8 },
  blockerTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  blockerRef: { fontSize: 16, fontWeight: '800', letterSpacing: 0.6, fontVariant: ['tabular-nums'] },
  blockerMeta: { fontSize: 12, fontWeight: '700', fontVariant: ['tabular-nums'] },
  blockerBody: { fontSize: 12, marginTop: 4, lineHeight: 17 },
  blockerActions: { alignItems: 'flex-end', marginTop: 4 },
});
