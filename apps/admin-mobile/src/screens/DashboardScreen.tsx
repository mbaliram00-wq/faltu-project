/**
 * DashboardScreen — the operational command center (§4).
 *
 * Priority order, top to bottom:
 *   incidents → system health → requires action → operations → recent activity
 *
 * Normal conditions stay calm (one compact line, no KPI wall). Critical
 * conditions lead the screen. No metric is shown that an admin cannot act on.
 */
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import type { FaltuTheme } from '@faltu/web-tokens/rn';
import type { AdminActions, AdminState, Surface } from '../hooks/useAdmin';
import { durationMinutes, paisa, plural } from '../lib/format';
import { t } from '../lib/strings';
import { HealthPanel, IncidentCard } from '../components/HealthPanel';
import { DataRow, EmptyState, Pill, SectionHeader, SkeletonList, toneColors } from '../components/ui';

export function DashboardScreen({
  state,
  actions,
  theme,
  onNavigate,
  onOpenOrder,
}: {
  state: AdminState;
  actions: AdminActions;
  theme: FaltuTheme;
  onNavigate: (surface: Surface) => void;
  /** Drill from an incident member straight into that order. */
  onOpenOrder?: (orderId: string) => void;
}) {
  const { health, metrics: m } = state;
  const loading = state.connected && state.lastLoadedAt == null && state.freshness !== 'OFFLINE';

  const pendingReturns = state.returns.filter((r) => String(r.status) === 'PENDING');
  const stuck = health.incidents.filter((i) => i.refKind === 'order');
  const dispatchBacklog = state.dispatchQueue.filter((q) => String(q.status) === 'PACKED');
  const unread = state.notifications.filter((n) => !n.read);

  if (loading) {
    return (
      <View style={styles.wrap}>
        <SkeletonList theme={theme} count={3} />
      </View>
    );
  }

  return (
    <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
      {/* 1 — INCIDENTS. Lead when critical; a calm single line when not. */}
      {health.incidents.length > 0 ? (
        <>
          <SectionHeader
            title={t('incidents')}
            count={health.incidents.length}
            theme={theme}
            right={
              health.counts.CRITICAL > 0 ? (
                <Pill label={`${health.counts.CRITICAL} ${t('critical').toUpperCase()}`} tone="error" icon="alert-octagon" theme={theme} small />
              ) : null
            }
          />
          {health.incidents.map((inc) => (
            <IncidentCard
              key={inc.id}
              incident={inc}
              theme={theme}
              onPress={(i) => (i.refKind === 'order' ? onNavigate('orders') : onNavigate('system'))}
              onOpenMember={onOpenOrder}
            />
          ))}
        </>
      ) : (
        <View
          style={[styles.calm, { backgroundColor: theme.colors.statusSuccessSurface, borderColor: theme.colors.statusSuccess, borderRadius: theme.radius.md }]}
          accessibilityLabel={`${t('noIncidents')}. ${t('noIncidentsSub')}`}
        >
          <Feather name="check-circle" size={16} color={theme.colors.statusSuccess} />
          <View style={styles.calmText}>
            <Text style={[styles.calmTitle, { color: theme.colors.statusSuccess }]}>{t('noIncidents')}</Text>
            <Text style={[styles.calmBody, { color: theme.colors.textSecondary }]}>{t('noIncidentsSub')}</Text>
          </View>
        </View>
      )}

      {/* 2 — SYSTEM HEALTH. */}
      <SectionHeader title={t('systemHealth')} theme={theme} />
      <HealthPanel snapshot={health} theme={theme} />

      {/* 3 — REQUIRES ACTION. Only queues with work in them. */}
      <SectionHeader title={t('requiresAction')} theme={theme} />
      {pendingReturns.length === 0 && stuck.length === 0 && dispatchBacklog.length === 0 ? (
        <DataRow
          primary={t('noAction')}
          secondary={t('noActionSub')}
          theme={theme}
          right={<Feather name="check" size={16} color={theme.colors.statusSuccess} />}
        />
      ) : (
        <>
          {stuck.length > 0 ? (
            <DataRow
              primary={`${plural(stuck.length, 'order')} stuck`}
              secondary={`Past ${health.incidents.length ? 'the breach threshold' : 'SLA'} — review the timeline`}
              theme={theme}
              tone="warning"
              onPress={() => onNavigate('orders')}
              right={<Feather name="chevron-right" size={18} color={theme.colors.textMuted} />}
            />
          ) : null}
          {pendingReturns.length > 0 ? (
            <DataRow
              primary={`${plural(pendingReturns.length, 'return')} to review`}
              secondary="Buyer refund requests awaiting a decision"
              theme={theme}
              tone="warning"
              onPress={() => onNavigate('ops')}
              right={<Feather name="chevron-right" size={18} color={theme.colors.textMuted} />}
            />
          ) : null}
          {dispatchBacklog.length > 0 ? (
            <DataRow
              primary={`${plural(dispatchBacklog.length, 'order')} waiting for a rider`}
              secondary="Packed and unassigned"
              theme={theme}
              onPress={() => onNavigate('dispatch')}
              right={<Feather name="chevron-right" size={18} color={theme.colors.textMuted} />}
            />
          ) : null}
        </>
      )}

      {/* 4 — OPERATIONS. Compact facts, not a card wall. */}
      <SectionHeader title={t('operations')} theme={theme} />
      <View style={[styles.ops, { backgroundColor: theme.colors.surface, borderColor: theme.colors.border, borderRadius: theme.radius.md }]}>
        <OpsRow
          label="Order velocity"
          value={m ? `${m.velocity.perMinute}` : '—'}
          hint={`per min · ${m ? m.velocity.windowMinutes : '—'}m window`}
          theme={theme}
        />
        <OpsRow
          label="Rider supply"
          value={m?.fleet ? `${m.fleet.availableRiders}/${m.fleet.poolSize}` : '—'}
          hint="idle / pool"
          theme={theme}
          tone={m?.fleet && m.fleet.poolSize > 0 && m.fleet.availableRiders === 0 ? 'warning' : undefined}
        />
        <OpsRow
          label="Surge"
          value={m?.fleet ? `×${m.fleet.surgeMultiplier}` : '—'}
          hint="multiplier"
          theme={theme}
          tone={m?.fleet && m.fleet.surgeMultiplier >= 2 ? 'warning' : undefined}
        />
        <OpsRow
          label="Stuck orders"
          value={state.breaches.length ? `${state.breaches.length}` : '0'}
          hint={state.breaches.length ? `worst ${durationMinutes(Math.max(...state.breaches.map((b) => b.minutesStuck)))}` : 'within threshold'}
          theme={theme}
          tone={state.breaches.length ? 'warning' : undefined}
          last
        />
      </View>

      {/* 5 — RECENT ACTIVITY. */}
      <SectionHeader
        title="Recent activity"
        count={unread.length > 0 ? unread.length : undefined}
        theme={theme}
        right={
          <TouchableOpacity onPress={() => onNavigate('ops')} accessibilityRole="button" accessibilityLabel={t('ops')}>
            <Text style={[styles.link, { color: theme.colors.accent }]}>{t('ops')}</Text>
          </TouchableOpacity>
        }
      />
      {state.notifications.length === 0 ? (
        <EmptyState icon="bell" title={t('emptyAlerts')} body={t('emptyAlertsSub')} theme={theme} />
      ) : (
        state.notifications.slice(0, 4).map((n) => (
          <DataRow
            key={String(n.id)}
            primary={String(n.title)}
            secondary={String(n.body)}
            meta={String(n.type)}
            theme={theme}
            tone={n.read ? undefined : 'accent'}
            right={n.read ? undefined : <Pill label="NEW" tone="accent" theme={theme} small />}
          />
        ))
      )}

      <View style={styles.footer}>
        <Text style={[styles.footerText, { color: theme.colors.textMuted }]}>
          {paisa(state.payments.filter((p) => String(p.status) === 'CONFIRMED').reduce((s, p) => s + (p.amountPaisa ?? 0), 0))} confirmed
          {' · '}
          {plural(state.orders.length, 'order')} loaded
        </Text>
      </View>
    </ScrollView>
  );
}

function OpsRow({
  label,
  value,
  hint,
  theme,
  last,
  tone,
}: {
  label: string;
  value: string;
  hint: string;
  theme: FaltuTheme;
  last?: boolean;
  tone?: 'warning';
}) {
  const fg = tone === 'warning' ? theme.colors.statusWarning : theme.colors.text;
  return (
    <View style={[styles.opsRow, !last && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: theme.colors.border }]}>
      <Text style={[styles.opsLabel, { color: theme.colors.textSecondary }]}>{label}</Text>
      <Text style={[styles.opsValue, { color: fg }]} numberOfLines={1}>
        {value}
      </Text>
      <Text style={[styles.opsHint, { color: theme.colors.textMuted }]} numberOfLines={1}>
        {hint}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1 },
  content: { paddingBottom: 28 },
  calm: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, borderWidth: 1, padding: 10, marginTop: 4 },
  calmText: { flex: 1, minWidth: 0 },
  calmTitle: { fontSize: 14, fontWeight: '800' },
  calmBody: { fontSize: 12, marginTop: 2, lineHeight: 16 },
  ops: { borderWidth: StyleSheet.hairlineWidth, paddingHorizontal: 12 },
  opsRow: { flexDirection: 'row', alignItems: 'baseline', gap: 8, paddingVertical: 10 },
  opsLabel: { fontSize: 13, fontWeight: '600', flex: 1 },
  opsValue: { fontSize: 15, fontWeight: '800', fontVariant: ['tabular-nums'], maxWidth: '45%' },
  opsHint: { fontSize: 11, minWidth: 74, textAlign: 'right' },
  link: { fontSize: 12, fontWeight: '800' },
  footer: { marginTop: 16, alignItems: 'center' },
  footerText: { fontSize: 11, fontVariant: ['tabular-nums'] },
});
