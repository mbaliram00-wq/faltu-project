/**
 * HistoryScreen — completed, failed and returned deliveries (§28).
 *
 * Deliberately NOT an earnings dashboard: there is no payout endpoint in this
 * client, so no rupee figure is shown. The order total is what the customer
 * paid, not what the rider earned.
 */
import { FlatList, StyleSheet, Text, View } from 'react-native';
import type { FaltuTheme } from '@faltu/web-tokens/rn';
import type { Order } from '@faltu/api-client';
import type { RiderState } from '../hooks/useRider';
import { isClosedDelivery } from '../lib/delivery';
import { orderRef, relativeAge } from '../lib/format';
import { humanizeEnum, t } from '../lib/strings';
import { useNow } from '../hooks/useNow';
import { EmptyState, Notice, Pill, SectionHeader, SkeletonList, toneColors, type Tone } from '../components/ui';

function statusTone(status: string): Tone {
  if (status === 'DELIVERED') return 'success';
  if (status === 'FAILED_DELIVERY' || status === 'CANCELLED') return 'error';
  if (status === 'RETURNED') return 'warning';
  return 'neutral';
}

export function HistoryScreen({ state, theme }: { state: RiderState; theme: FaltuTheme }) {
  const now = useNow(30_000, true);
  const closed = state.myOrders
    .filter((o) => isClosedDelivery(String(o.status)))
    .sort((a, b) => (String(a.updatedAt ?? a.createdAt ?? '') < String(b.updatedAt ?? b.createdAt ?? '') ? 1 : -1));

  const firstLoad = state.connected && state.lastLoadedAt == null && state.freshness !== 'OFFLINE';
  if (firstLoad) {
    return (
      <View style={styles.wrap}>
        <SkeletonList theme={theme} count={4} />
      </View>
    );
  }

  const delivered = closed.filter((o) => String(o.status) === 'DELIVERED').length;

  return (
    <FlatList
      data={closed}
      style={styles.wrap}
      contentContainerStyle={styles.content}
      keyExtractor={(o: Order) => String(o.id)}
      accessibilityRole="list"
      accessibilityLabel={`${t('history')}, ${closed.length} deliveries`}
      ListHeaderComponent={
        <View>
          <SectionHeader title={t('history')} count={closed.length} theme={theme} />
          {closed.length > 0 ? (
            <Pill label={`${delivered} ${t('delivered').toLowerCase()}`} tone="success" icon="check-circle" theme={theme} />
          ) : null}
          <Notice icon="info" title={t('earningsUnavailable')} body={t('earningsUnavailableSub')} theme={theme} />
        </View>
      }
      ListEmptyComponent={<EmptyState icon="clipboard" title={t('noHistory')} body={t('noHistorySub')} theme={theme} />}
      renderItem={({ item }: { item: Order }) => {
        const status = String(item.status);
        const tone = statusTone(status);
        const tc = toneColors(tone, theme.colors);
        const when = item.updatedAt ?? item.createdAt;
        return (
          <View
            style={[styles.row, { backgroundColor: theme.colors.surface, borderColor: theme.colors.border, borderRadius: theme.radius.md }]}
            accessibilityLabel={`${orderRef(item.id)}, ${status}, ${when ? relativeAge(now - Date.parse(String(when))) + ' ago' : ''}`}
          >
            <View style={styles.main}>
              <Text style={[styles.ref, { color: theme.colors.text }]}>{orderRef(item.id)}</Text>
              <Text style={[styles.meta, { color: theme.colors.textMuted }]}>
                {when ? `${relativeAge(now - Date.parse(String(when)))} ago` : '—'}
                {item.items?.length ? ` · ${item.items.length} lines` : ''}
              </Text>
            </View>
            <Pill label={humanizeEnum(status)} tone={tone} theme={theme} small />
          </View>
        );
      }}
    />
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1 },
  content: { paddingBottom: 28 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: StyleSheet.hairlineWidth, padding: 10, marginBottom: 8 },
  main: { flex: 1, minWidth: 0 },
  ref: { fontSize: 16, fontWeight: '800', letterSpacing: 0.5, fontVariant: ['tabular-nums'] },
  meta: { fontSize: 11, marginTop: 3, fontVariant: ['tabular-nums'] },
});
