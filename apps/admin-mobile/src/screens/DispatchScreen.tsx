/**
 * DispatchScreen — the rider-matching queue.
 *
 * Assignment is an *important* action, not a destructive one: it earns a
 * confirmation that states the impact, but the sheet stays primary-toned and
 * says the action is correctable by re-dispatching.
 */
import { FlatList, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import type { FaltuTheme } from '@faltu/web-tokens/rn';
import type { DispatchQueueItem, RiderLoad } from '@faltu/api-client';
import type { AdminActions, AdminState } from '../hooks/useAdmin';
import { shortId } from '../lib/format';
import { humanizeEnum, t } from '../lib/strings';
import { DataRow, EmptyState, Pill, SectionHeader, SkeletonList } from '../components/ui';

export function DispatchScreen({
  state,
  actions,
  theme,
}: {
  state: AdminState;
  actions: AdminActions;
  theme: FaltuTheme;
}) {
  const firstLoad = state.connected && state.lastLoadedAt == null && state.freshness !== 'OFFLINE';
  if (firstLoad) {
    return (
      <View style={styles.wrap}>
        <SkeletonList theme={theme} count={4} />
      </View>
    );
  }

  const backlog = state.dispatchQueue.filter((q) => String(q.status) === 'PACKED');

  return (
    <FlatList
      data={state.dispatchQueue}
      style={styles.wrap}
      contentContainerStyle={styles.content}
      keyExtractor={(q: DispatchQueueItem) => String(q.id)}
      accessibilityRole="list"
      accessibilityLabel={`Dispatch queue, ${state.dispatchQueue.length}`}
      ListHeaderComponent={
        <View>
          <SectionHeader
            title={t('dispatch')}
            count={state.dispatchQueue.length}
            theme={theme}
            right={
              <TouchableOpacity
                style={[styles.autoBtn, { borderColor: theme.colors.borderStrong, borderRadius: theme.radius.md }]}
                activeOpacity={0.7}
                onPress={() =>
                  actions.request(
                    'AUTO_ASSIGN',
                    { label: 'Queue', value: `${backlog.length} packed`, currentState: 'Unassigned', proposed: 'Matched to riders' },
                    () => actions.mutate.autoAssign(),
                  )
                }
                accessibilityRole="button"
                accessibilityLabel="Auto-assign the packed queue"
              >
                <Feather name="zap" size={13} color={theme.colors.text} />
                <Text style={[styles.autoText, { color: theme.colors.text }]}>Auto-assign</Text>
              </TouchableOpacity>
            }
          />
          {backlog.length > 0 ? (
            <Pill
              label={`${backlog.length} waiting for a rider`}
              tone="warning"
              icon="clock"
              theme={theme}
            />
          ) : null}
        </View>
      }
      ListEmptyComponent={
        <EmptyState icon="truck" title={t('emptyDispatch')} body={t('emptyDispatchSub')} theme={theme} />
      }
      ListFooterComponent={<RiderLoads loads={state.riderLoads} theme={theme} />}
      renderItem={({ item }: { item: DispatchQueueItem }) => {
        const status = String(item.status);
        const rider = item.assignment?.riderId ? String(item.assignment.riderId) : null;
        const assignable = status === 'PACKED' && !rider;
        return (
          <DataRow
            theme={theme}
            primary={`#${shortId(String(item.id), 6).toUpperCase()}`}
            secondary={rider ? `Rider ${shortId(rider)}` : humanizeEnum(status)}
            meta={rider ? 'assigned' : 'unassigned'}
            accessibilityLabel={`Order ${shortId(String(item.id))}, ${status}${rider ? `, rider ${shortId(rider)}` : ', unassigned'}`}
            right={
              assignable ? (
                <TouchableOpacity
                  style={[styles.assignBtn, { borderColor: theme.colors.accent, borderRadius: theme.radius.sm }]}
                  activeOpacity={0.7}
                  onPress={() =>
                    actions.request(
                      'ASSIGN_RIDER',
                      { label: 'Order', value: shortId(String(item.id)), currentState: 'Unassigned', proposed: 'Offered to best rider' },
                      () => actions.mutate.assignDispatch(String(item.id)),
                    )
                  }
                  accessibilityRole="button"
                  accessibilityLabel={`Assign a rider to order ${shortId(String(item.id))}`}
                >
                  <Text style={[styles.assignText, { color: theme.colors.accent }]}>Assign</Text>
                </TouchableOpacity>
              ) : (
                <Pill label={rider ? 'ASSIGNED' : humanizeEnum(status)} tone={rider ? 'success' : 'neutral'} theme={theme} small />
              )
            }
          />
        );
      }}
    />
  );
}

function RiderLoads({ loads, theme }: { loads: RiderLoad[]; theme: FaltuTheme }) {
  return (
    <View>
      <SectionHeader title="Rider load" count={loads.length} theme={theme} />
      {loads.length === 0 ? (
        <DataRow primary="No riders online" secondary="Riders appear here as they come online." theme={theme} />
      ) : (
        loads.slice(0, 12).map((r) => (
          <DataRow
            key={String(r.riderId)}
            theme={theme}
            primary={shortId(String(r.riderId))}
            secondary={`${r.active} active${r.distanceKm != null ? ` · ${r.distanceKm} km` : ''}`}
            meta={r.vehicleType ?? undefined}
            accessibilityLabel={`Rider ${shortId(String(r.riderId))}, ${r.active} active orders`}
            right={<Pill label={r.active > 0 ? 'BUSY' : 'IDLE'} tone={r.active > 0 ? 'warning' : 'success'} theme={theme} small />}
          />
        ))
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1 },
  content: { paddingBottom: 28 },
  autoBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 44,
    paddingHorizontal: 12,
    borderWidth: 1,
  },
  autoText: { fontSize: 13, fontWeight: '700' },
  assignBtn: { minHeight: 44, minWidth: 76, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  assignText: { fontSize: 13, fontWeight: '800' },
});
