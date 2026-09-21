/**
 * AnalyticsScreen — separated from the operational workflow.
 *
 * TRUTHFULNESS: there is no partner reporting endpoint. Everything here is
 * derived on-device from the orders already loaded, bucketed by the server's
 * own `createdAt`, and the screen says so. Today is labelled CURRENT; longer
 * ranges are HISTORICAL. No insight is claimed that the loaded window cannot
 * support — a range with no data says so instead of implying zero trade.
 */
import { useMemo, useState } from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import type { FaltuTheme } from '@faltu/web-tokens/rn';
import type { PartnerState } from '../hooks/usePartner';
import { availableOf } from '../hooks/usePartner';
import {
  bucketByDay,
  dayLabel,
  inPeriod,
  periodLabel,
  periodSnapshot,
  PERIODS,
  type Period,
} from '../lib/analytics';
import { stockCounts } from '../lib/catalog';
import { DEFAULT_DELAY_MINUTES } from '../lib/orders';
import { durationMinutes, paisa, storeRatingText } from '../lib/format';
import { t } from '../lib/strings';
import { useNow } from '../hooks/useNow';
import { EmptyState, SectionHeader, SkeletonList, StatRow, toneColors } from '../components/ui';

/** Simple, readable horizontal bar: value relative to the largest in the set. */
function Bar({
  label,
  value,
  max,
  theme,
  tone,
}: {
  label: string;
  value: number;
  max: number;
  theme: FaltuTheme;
  tone?: 'accent' | 'warning';
}) {
  const pct = max > 0 ? Math.max(0, Math.min(1, value / max)) : 0;
  const fg = tone === 'warning' ? theme.colors.statusWarning : theme.colors.accent;
  return (
    <View style={styles.barRow}>
      <Text style={[styles.barLabel, { color: theme.colors.textSecondary }]} numberOfLines={1}>
        {label}
      </Text>
      <View style={[styles.barTrack, { backgroundColor: theme.colors.surfaceLow, borderRadius: theme.radius.full }]}>
        <View style={[styles.barFill, { width: `${pct * 100}%`, backgroundColor: fg, borderRadius: theme.radius.full }]} />
      </View>
      <Text style={[styles.barValue, { color: theme.colors.text }]} accessibilityLabel={`${label}: ${value}`}>
        {value}
      </Text>
    </View>
  );
}

/**
 * Day series. Each day is a column; the tallest sets the scale. An accessible
 * textual summary accompanies the visual so the shape is not colour/size only.
 */
function DaySeries({
  buckets,
  theme,
}: {
  buckets: ReturnType<typeof bucketByDay>;
  theme: FaltuTheme;
}) {
  const max = Math.max(1, ...buckets.map((b) => b.orders));
  const summary = buckets
    .filter((b) => b.orders > 0)
    .map((b) => `${dayLabel(b.day)}: ${b.orders}`)
    .join(', ');

  return (
    <View style={styles.series} accessibilityLabel={summary ? `Orders per day. ${summary}` : 'No orders in this range'}>
      {buckets.map((b) => {
        const h = Math.max(3, Math.round((b.orders / max) * 56));
        const empty = b.orders === 0;
        return (
          <View key={b.day} style={styles.col}>
            <Text style={[styles.colValue, { color: empty ? theme.colors.textMuted : theme.colors.text }]}>
              {b.orders}
            </Text>
            <View
              style={[
                styles.colBar,
                {
                  height: h,
                  backgroundColor: empty ? theme.colors.surfaceLow : theme.colors.accent,
                  borderRadius: theme.radius.xs,
                },
              ]}
            />
            <Text style={[styles.colLabel, { color: theme.colors.textMuted }]} numberOfLines={1}>
              {dayLabel(b.day)}
            </Text>
          </View>
        );
      })}
    </View>
  );
}

export function AnalyticsScreen({ state, theme }: { state: PartnerState; theme: FaltuTheme }) {
  const now = useNow(1000, true);
  const [period, setPeriod] = useState<Period>('TODAY');
  const threshold = state.store?.slaMinutes ?? DEFAULT_DELAY_MINUTES;

  const snapshot = periodSnapshot(state.orders, period, now, threshold);
  const buckets = useMemo(() => bucketByDay(state.orders, period, now), [state.orders, period, now]);
  const counts = stockCounts(state.products, availableOf(state.inventory));

  const firstLoad = state.connected && state.lastLoadedAt == null && state.freshness !== 'OFFLINE';
  if (firstLoad) {
    return (
      <View style={styles.wrap}>
        <SkeletonList theme={theme} count={3} />
      </View>
    );
  }

  // Status distribution for the selected period.
  const byStatus = new Map<string, number>();
  for (const o of state.orders.filter((o) => inPeriod(o, period, now))) {
    const s = String(o.status);
    byStatus.set(s, (byStatus.get(s) ?? 0) + 1);
  }
  const distribution = [...byStatus.entries()].sort((a, b) => b[1] - a[1]);
  const maxStatus = distribution[0]?.[1] ?? 0;

  return (
    <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
      <View style={[styles.notice, { backgroundColor: theme.colors.statusInfoSurface, borderColor: theme.colors.border, borderRadius: theme.radius.sm }]}>
        <Feather name="info" size={13} color={theme.colors.statusInfo} />
        <Text style={[styles.noticeText, { color: theme.colors.textSecondary }]}>{t('analyticsDerived')}</Text>
      </View>

      {/* Period selector — CURRENT vs HISTORICAL is stated, not implied. */}
      <View style={styles.periodRow} accessibilityRole="tablist" accessibilityLabel="Analytics period">
        {PERIODS.map((p) => {
          const active = p === period;
          return (
            <TouchableOpacity
              key={p}
              style={[
                styles.periodChip,
                {
                  borderRadius: theme.radius.full,
                  borderColor: active ? theme.colors.accent : theme.colors.border,
                  backgroundColor: active ? theme.colors.accent : theme.colors.surface,
                },
              ]}
              activeOpacity={0.7}
              onPress={() => setPeriod(p)}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
              accessibilityLabel={`${periodLabel(p)}, ${p === 'TODAY' ? 'current' : 'historical'}`}
            >
              <Text style={[styles.periodText, { color: active ? theme.colors.textOnAccent : theme.colors.text }]}>
                {periodLabel(p)}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>
      <Text style={[styles.periodKind, { color: theme.colors.textMuted }]}>
        {snapshot.kind === 'CURRENT' ? 'Current — still in progress' : 'Historical — closed range'}
      </Text>

      {snapshot.orders === 0 ? (
        <EmptyState
          icon="bar-chart-2"
          title={t('noAnalytics')}
          body={`No orders were placed in this ${snapshot.days === 1 ? 'day' : `${snapshot.days}-day range`}, or they are older than the orders loaded on this device.`}
          theme={theme}
        />
      ) : (
        <>
          <SectionHeader title={periodLabel(period)} theme={theme} />
          <View style={[styles.card, { backgroundColor: theme.colors.surface, borderColor: theme.colors.border, borderRadius: theme.radius.md }]}>
            <StatRow label={t('orders')} value={String(snapshot.orders)} theme={theme} />
            <StatRow label={t('sales')} value={paisa(snapshot.salesPaisa)} theme={theme} />
            <StatRow label={t('avgOrder')} value={paisa(snapshot.avgOrderPaisa)} theme={theme} />
            <StatRow
              label="Completion"
              value={`${snapshot.completionRate}%`}
              theme={theme}
              hint={`${snapshot.completed} of ${snapshot.closed} closed`}
            />
            <StatRow
              label="Cancelled"
              value={String(snapshot.cancelled)}
              tone={snapshot.cancelled > 0 ? 'warning' : undefined}
              theme={theme}
            />
            <StatRow
              label={t('delayed')}
              value={String(snapshot.delayed)}
              tone={snapshot.delayed > 0 ? 'warning' : undefined}
              theme={theme}
              hint={`over ${durationMinutes(threshold)}`}
              last
            />
          </View>

          <SectionHeader title="Orders per day" theme={theme} />
          <View style={[styles.card, { backgroundColor: theme.colors.surface, borderColor: theme.colors.border, borderRadius: theme.radius.md }]}>
            <DaySeries buckets={buckets} theme={theme} />
          </View>

          <SectionHeader title="Orders by status" theme={theme} />
          <View style={[styles.card, { backgroundColor: theme.colors.surface, borderColor: theme.colors.border, borderRadius: theme.radius.md }]}>
            {distribution.map(([status, count]) => (
              <Bar
                key={status}
                label={status.replace(/_/g, ' ').toLowerCase()}
                value={count}
                max={maxStatus}
                theme={theme}
                tone={['CANCELLED', 'REJECTED', 'FAILED_DELIVERY'].includes(status) ? 'warning' : 'accent'}
              />
            ))}
          </View>
        </>
      )}

      <SectionHeader title={t('menu')} theme={theme} />
      <View style={[styles.card, { backgroundColor: theme.colors.surface, borderColor: theme.colors.border, borderRadius: theme.radius.md }]}>
        <StatRow label={t('inStock')} value={String(counts.ok)} tone="success" theme={theme} />
        <StatRow label={t('lowStock')} value={String(counts.low)} tone={counts.low > 0 ? 'warning' : undefined} theme={theme} />
        <StatRow label={t('outOfStock')} value={String(counts.out)} tone={counts.out > 0 ? 'error' : undefined} theme={theme} last />
      </View>

      <SectionHeader title={t('storeFacts')} theme={theme} />
      <View style={[styles.card, { backgroundColor: theme.colors.surface, borderColor: theme.colors.border, borderRadius: theme.radius.md }]}>
        <StatRow label={t('storeName')} value={String(state.store?.name ?? '—')} theme={theme} />
        <StatRow label={t('location')} value={String(state.store?.location ?? '—')} theme={theme} />
        <StatRow label={t('rating')} value={storeRatingText(state.store?.rating)} theme={theme} />
        <StatRow
          label="SLA"
          value={state.store?.slaMinutes != null ? durationMinutes(state.store.slaMinutes) : '—'}
          theme={theme}
          last
        />
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1 },
  content: { paddingBottom: 28 },
  notice: { flexDirection: 'row', gap: 8, borderWidth: 1, padding: 10, marginTop: 4 },
  noticeText: { flex: 1, fontSize: 11, lineHeight: 16 },
  periodRow: { flexDirection: 'row', gap: 6, marginTop: 12 },
  periodChip: { minHeight: 38, paddingHorizontal: 14, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  periodText: { fontSize: 12, fontWeight: '700' },
  periodKind: { fontSize: 11, marginTop: 6, marginBottom: 2 },
  card: { borderWidth: StyleSheet.hairlineWidth, paddingHorizontal: 12, paddingVertical: 4 },
  barRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 8 },
  barLabel: { fontSize: 11, fontWeight: '600', width: 96 },
  barTrack: { flex: 1, height: 10, overflow: 'hidden' },
  barFill: { height: 10 },
  barValue: { fontSize: 12, fontWeight: '800', minWidth: 28, textAlign: 'right', fontVariant: ['tabular-nums'] },
  series: { flexDirection: 'row', alignItems: 'flex-end', gap: 4, paddingVertical: 12, minHeight: 96 },
  col: { flex: 1, alignItems: 'center', gap: 4, minWidth: 0 },
  colValue: { fontSize: 10, fontWeight: '800', fontVariant: ['tabular-nums'] },
  colBar: { width: '70%' },
  colLabel: { fontSize: 9 },
});
