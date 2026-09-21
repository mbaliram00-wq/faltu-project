/**
 * BoardScreen — the KDS. Lanes New → Preparing → Ready, one action per card.
 *
 * Phone: one virtualised list (lane headers inline) so a 50+ order rush stays
 * smooth. Wide (tablet / landscape): lanes become side-by-side columns — more
 * simultaneous orders, no rotating a portrait layout.
 */
import { useMemo } from 'react';
import { FlatList, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import type { FaltuTheme } from '@faltu/web-tokens/rn';
import type { Order } from '@faltu/api-client';
import { groupLanes, type KdsBucket } from '../lib/kds-board';
import { laneLabel, t, type Lang } from '../lib/strings';
import type { KitchenActions, KitchenState } from '../hooks/useKitchen';
import { OrderCard } from '../components/OrderCard';
import { EmptyState, ErrorState, SectionHeader, SkeletonCard } from '../components/ui';

const OPEN_STATUSES = ['PAYMENT_CONFIRMED', 'STORE_ACCEPTED', 'PICKING', 'PACKED'];

type Row =
  | { kind: 'lane'; key: string; bucket: KdsBucket; count: number }
  | { kind: 'order'; key: string; order: Order };

export function BoardScreen({
  state,
  actions,
  theme,
  lang,
  wide,
}: {
  state: KitchenState;
  actions: KitchenActions;
  theme: FaltuTheme;
  lang: Lang;
  wide: boolean;
}) {
  const visible = useMemo(
    () =>
      state.focusOpen
        ? state.orders.filter((o) => OPEN_STATUSES.includes(String(o.status)))
        : state.orders,
    [state.orders, state.focusOpen],
  );

  const lanes = useMemo(
    () => groupLanes(visible, { includeOther: !state.focusOpen }),
    [visible, state.focusOpen],
  );

  const rows = useMemo<Row[]>(() => {
    const out: Row[] = [];
    for (const lane of lanes) {
      out.push({ kind: 'lane', key: `lane-${lane.bucket}`, bucket: lane.bucket, count: lane.orders.length });
      for (const order of lane.orders) out.push({ kind: 'order', key: String(order.id), order });
    }
    return out;
  }, [lanes]);

  const card = (order: Order) => {
    const id = String(order.id);
    return (
      <OrderCard
        order={order}
        products={state.productMap}
        theme={theme}
        lang={lang}
        pending={state.pendingOrders.has(id)}
        error={state.orderErrors[id] ?? null}
        onAdvance={actions.advance}
      />
    );
  };

  const toolbar = (
    <View>
      <View style={styles.toolbar}>
        <Text style={[styles.count, { color: theme.colors.text }]}>
          {visible.length} {t('orders', lang)}
        </Text>
        <TouchableOpacity
          style={[styles.toggle, { borderColor: theme.colors.borderStrong, borderRadius: theme.radius.sm }]}
          activeOpacity={0.7}
          onPress={() => actions.setFocusOpen(!state.focusOpen)}
          accessibilityRole="button"
          accessibilityLabel={state.focusOpen ? t('showAll', lang) : t('focusOpen', lang)}
        >
          <Feather name={state.focusOpen ? 'maximize-2' : 'filter'} size={13} color={theme.colors.text} />
          <Text style={[styles.toggleText, { color: theme.colors.text }]}>
            {state.focusOpen ? t('showAll', lang) : t('focusOpen', lang)}
          </Text>
        </TouchableOpacity>
      </View>

      {state.newOrderCount > 0 ? (
        <TouchableOpacity
          style={[styles.newBanner, { backgroundColor: theme.colors.accentSoft, borderRadius: theme.radius.sm }]}
          activeOpacity={0.7}
          onPress={actions.clearNewOrders}
          accessibilityRole="button"
          accessibilityLiveRegion="assertive"
          accessibilityLabel={`${state.newOrderCount} new orders. Tap to dismiss.`}
        >
          <Feather name="bell" size={14} color={theme.colors.accent} />
          <Text style={[styles.newBannerText, { color: theme.colors.accent }]}>
            {state.newOrderCount} {t('laneNew', lang)}
          </Text>
          <Feather name="x" size={14} color={theme.colors.accent} />
        </TouchableOpacity>
      ) : null}
    </View>
  );

  const firstLoad = state.loading.board && state.orders.length === 0 && state.lastLoadedAt == null;

  if (firstLoad) {
    return (
      <View style={styles.wrap}>
        {toolbar}
        <SkeletonCard theme={theme} />
        <SkeletonCard theme={theme} />
        <SkeletonCard theme={theme} />
      </View>
    );
  }

  if (state.errors.board && state.orders.length === 0) {
    return (
      <ErrorState
        title={t('orderUpdateFailed', lang)}
        body={state.errors.board}
        theme={theme}
        lang={lang}
        onRetry={actions.refresh}
      />
    );
  }

  if (wide) {
    return (
      <View style={styles.wrap}>
        {toolbar}
        <View style={styles.columns}>
          {lanes.map((lane) => (
            <View key={lane.bucket} style={styles.column}>
              <SectionHeader title={laneLabel(lane.bucket, lang)} count={lane.orders.length} theme={theme} />
              <FlatList
                data={lane.orders}
                keyExtractor={(o: Order) => String(o.id)}
                showsVerticalScrollIndicator={false}
                contentContainerStyle={{ paddingBottom: 24 }}
                accessibilityRole="list"
                accessibilityLabel={`${laneLabel(lane.bucket, lang)} lane, ${lane.orders.length} orders`}
                renderItem={({ item }: { item: Order }) => card(item)}
              />
            </View>
          ))}
          {lanes.length === 0 ? (
            <View style={styles.column}>
              <EmptyState icon="check-circle" title={t('noOrders', lang)} body={t('noOrdersSub', lang)} theme={theme} />
            </View>
          ) : null}
        </View>
      </View>
    );
  }

  return (
    <FlatList
      data={rows}
      style={styles.list}
      contentContainerStyle={{ paddingBottom: 24 }}
      keyExtractor={(r: Row) => r.key}
      accessibilityRole="list"
      accessibilityLabel={`Order board, ${visible.length} orders`}
      ListHeaderComponent={toolbar}
      ListEmptyComponent={
        <EmptyState icon="check-circle" title={t('noOrders', lang)} body={t('noOrdersSub', lang)} theme={theme} />
      }
      renderItem={({ item }: { item: Row }) =>
        item.kind === 'lane' ? (
          <SectionHeader title={laneLabel(item.bucket, lang)} count={item.count} theme={theme} />
        ) : (
          card(item.order)
        )
      }
    />
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1 },
  list: { flex: 1 },
  columns: { flex: 1, flexDirection: 'row', gap: 12 },
  column: { flex: 1, minWidth: 0 },
  toolbar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginBottom: 4,
  },
  count: { fontSize: 13, fontWeight: '700' },
  toggle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 44,
    paddingHorizontal: 12,
    borderWidth: 1,
  },
  toggleText: { fontSize: 13, fontWeight: '600' },
  newBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 8,
    marginBottom: 4,
  },
  newBannerText: { fontSize: 13, fontWeight: '800' },
});
