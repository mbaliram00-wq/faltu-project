/**
 * DashboardScreen — the merchant's command center.
 *
 * Priority order, top to bottom:
 *   store → action required → today's snapshot → recent orders
 *
 * Nothing is shown that the merchant cannot act on, and the action list is
 * derived from real data only: when there is nothing to do it collapses to one
 * calm line rather than manufacturing alerts.
 */
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import type { FaltuTheme } from '@faltu/web-tokens/rn';
import type { Order } from '@faltu/api-client';
import type { PartnerActions, PartnerState, Surface } from '../hooks/usePartner';
import { deriveRequirements, todaySnapshot, DEFAULT_DELAY_MINUTES } from '../lib/orders';
import { stockCounts } from '../lib/catalog';
import { availableOf } from '../hooks/usePartner';
import { orderRef, paisa, plural, storeRatingText } from '../lib/format';
import { humanizeEnum, t } from '../lib/strings';
import { useNow } from '../hooks/useNow';
import { DataRow, EmptyState, Pill, SectionHeader, SkeletonList, StatRow, toneColors, type Tone } from '../components/ui';

const SEVERITY_TONE: Record<string, Tone> = { HIGH: 'error', MEDIUM: 'warning', LOW: 'info' };

export function DashboardScreen({
  state,
  actions,
  theme,
  onNavigate,
}: {
  state: PartnerState;
  actions: PartnerActions;
  theme: FaltuTheme;
  onNavigate: (surface: Surface, orderId?: string) => void;
}) {
  const now = useNow(1000, true);
  const available = availableOf(state.inventory);
  const counts = stockCounts(state.products, available);
  const requirements = deriveRequirements({
    orders: state.orders,
    outOfStock: counts.out,
    lowStock: counts.low,
    now,
    delayThresholdMinutes: state.store?.slaMinutes ?? DEFAULT_DELAY_MINUTES,
  });
  const snapshot = todaySnapshot(state.orders, now, state.store?.slaMinutes ?? DEFAULT_DELAY_MINUTES);

  const firstLoad = state.connected && state.lastLoadedAt == null && state.freshness !== 'OFFLINE';
  if (firstLoad) {
    return (
      <View style={styles.wrap}>
        <SkeletonList theme={theme} count={4} />
      </View>
    );
  }

  return (
    <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
      {/* STORE — identity and, when the backend supplies it, open state. */}
      <View
        style={[styles.store, { backgroundColor: theme.colors.surface, borderColor: theme.colors.border, borderRadius: theme.radius.md }]}
      >
        <View style={styles.storeHead}>
          <View style={styles.storeMain}>
            <Text style={[styles.storeName, { color: theme.colors.text }]} numberOfLines={1}>
              {state.store?.name ?? t('storeLabel')}
            </Text>
            {state.store?.location ? (
              <Text style={[styles.storeLoc, { color: theme.colors.textMuted }]} numberOfLines={1}>
                {state.store.location}
              </Text>
            ) : null}
          </View>
          {state.store?.openNow != null ? (
            <Pill
              label={state.store.openNow ? 'OPEN' : 'CLOSED'}
              tone={state.store.openNow ? 'success' : 'error'}
              icon={state.store.openNow ? 'unlock' : 'lock'}
              theme={theme}
            />
          ) : null}
        </View>
        <View style={styles.storeMeta}>
          {state.store?.rating != null ? (
            <Text style={[styles.storeMetaText, { color: theme.colors.textSecondary }]}>
              ★ {storeRatingText(state.store.rating)}
            </Text>
          ) : null}
          {state.store?.slaMinutes != null ? (
            <Text style={[styles.storeMetaText, { color: theme.colors.textSecondary }]}>
              SLA {state.store.slaMinutes} min
            </Text>
          ) : null}
          {state.store?.prepMinutes != null ? (
            <Text style={[styles.storeMetaText, { color: theme.colors.textSecondary }]}>
              prep {state.store.prepMinutes} min
            </Text>
          ) : null}
        </View>
      </View>

      {/* ACTION REQUIRED — leads the screen when there is work. */}
      {requirements.length > 0 ? (
        <>
          <SectionHeader title={t('actionRequired')} count={requirements.length} theme={theme} />
          {requirements.map((r) => {
            const tone = SEVERITY_TONE[r.severity] ?? 'neutral';
            const tc = toneColors(tone, theme.colors);
            return (
              <TouchableOpacity
                key={r.id}
                style={[
                  styles.req,
                  {
                    backgroundColor: theme.colors.surface,
                    borderColor: tc.border,
                    borderRadius: theme.radius.md,
                    borderLeftColor: tc.fg,
                  },
                ]}
                activeOpacity={0.7}
                onPress={() => onNavigate(r.target, r.orderId)}
                accessibilityRole="button"
                accessibilityLabel={`${r.severity} ${t('actionRequired')}: ${r.title}. ${r.detail}`}
              >
                <View style={styles.reqHead}>
                  <Pill label={r.severity} tone={tone} icon="alert-triangle" theme={theme} small />
                  <Feather name="chevron-right" size={18} color={theme.colors.textMuted} />
                </View>
                <Text style={[styles.reqTitle, { color: theme.colors.text }]}>{r.title}</Text>
                <Text style={[styles.reqDetail, { color: theme.colors.textSecondary }]}>{r.detail}</Text>
              </TouchableOpacity>
            );
          })}
        </>
      ) : (
        <View
          style={[styles.calm, { backgroundColor: theme.colors.statusSuccessSurface, borderColor: theme.colors.statusSuccess, borderRadius: theme.radius.md }]}
          accessibilityLabel={`${t('allClear')}. ${t('allClearSub')}`}
        >
          <Feather name="check-circle" size={16} color={theme.colors.statusSuccess} />
          <View style={styles.calmText}>
            <Text style={[styles.calmTitle, { color: theme.colors.statusSuccess }]}>{t('allClear')}</Text>
            <Text style={[styles.calmBody, { color: theme.colors.textSecondary }]}>{t('allClearSub')}</Text>
          </View>
        </View>
      )}

      {/* TODAY — operational facts, not a KPI wall. */}
      <SectionHeader title={t('today')} theme={theme} />
      <View style={[styles.stats, { backgroundColor: theme.colors.surface, borderColor: theme.colors.border, borderRadius: theme.radius.md }]}>
        <StatRow label={t('orders')} value={String(snapshot.orders)} theme={theme} />
        <StatRow label={t('sales')} value={paisa(snapshot.salesPaisa)} theme={theme} />
        <StatRow label={t('avgOrder')} value={snapshot.orders ? paisa(snapshot.avgOrderPaisa) : '—'} theme={theme} />
        <StatRow
          label={t('awaitingAcceptance')}
          value={String(snapshot.awaitingAcceptance)}
          tone={snapshot.awaitingAcceptance > 0 ? 'warning' : undefined}
          theme={theme}
        />
        <StatRow label={t('active')} value={String(snapshot.active)} theme={theme} />
        <StatRow
          label={t('delayed')}
          value={String(snapshot.delayed)}
          tone={snapshot.delayed > 0 ? 'warning' : undefined}
          theme={theme}
        />
        <StatRow label={t('completed')} value={String(snapshot.completed)} theme={theme} last />
      </View>

      {/* RECENT ORDERS — the five the merchant is most likely to want. */}
      <SectionHeader
        title={t('recentOrders')}
        count={state.orders.length || undefined}
        theme={theme}
        right={
          <TouchableOpacity onPress={() => onNavigate('orders')} accessibilityRole="button" accessibilityLabel={t('viewAll')}>
            <Text style={[styles.link, { color: theme.colors.accent }]}>{t('viewAll')}</Text>
          </TouchableOpacity>
        }
      />
      {state.orders.length === 0 ? (
        <EmptyState icon="package" title={t('emptyOrders')} body={t('emptyOrdersSub')} theme={theme} />
      ) : (
        state.orders.slice(0, 5).map((o: Order) => (
          <DataRow
            key={String(o.id)}
            theme={theme}
            primary={orderRef(o.id)}
            secondary={humanizeEnum(String(o.status))}
            meta={`${paisa(o.totalPaisa)} · ${plural(o.items?.length ?? 0, 'line')}`}
            onPress={() => onNavigate('orders', String(o.id))}
            accessibilityLabel={`Order ${orderRef(o.id)}, ${o.status}`}
            right={<Feather name="chevron-right" size={18} color={theme.colors.textMuted} />}
          />
        ))
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1 },
  content: { paddingBottom: 28 },
  store: { borderWidth: 1, padding: 12, gap: 6, marginTop: 4 },
  storeHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  storeMain: { flex: 1, minWidth: 0 },
  storeName: { fontSize: 19, fontWeight: '800' },
  storeLoc: { fontSize: 12, marginTop: 2 },
  storeMeta: { flexDirection: 'row', gap: 12, flexWrap: 'wrap' },
  storeMetaText: { fontSize: 12, fontWeight: '600' },
  req: { borderWidth: 1, borderLeftWidth: 4, padding: 12, marginBottom: 8, gap: 4 },
  reqHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  reqTitle: { fontSize: 15, fontWeight: '700', marginTop: 2 },
  reqDetail: { fontSize: 12, lineHeight: 17 },
  calm: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, borderWidth: 1, padding: 10, marginTop: 4 },
  calmText: { flex: 1, minWidth: 0 },
  calmTitle: { fontSize: 14, fontWeight: '800' },
  calmBody: { fontSize: 12, marginTop: 2, lineHeight: 16 },
  stats: { borderWidth: StyleSheet.hairlineWidth, paddingHorizontal: 12 },
  link: { fontSize: 12, fontWeight: '800' },
});
