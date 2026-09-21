/**
 * OpsScreen — the work queues: returns, payments, notifications.
 *
 * Money-moving actions (refund a payment, refund a return) are destructive and
 * always go through the confirmation sheet. Notifications are read-only.
 */
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import type { FaltuTheme } from '@faltu/web-tokens/rn';
import type { AdminActions, AdminState } from '../hooks/useAdmin';
import { paisa, shortId } from '../lib/format';
import { humanizeEnum, t } from '../lib/strings';
import { DataRow, EmptyState, Pill, ScopeBadge, SectionHeader, SkeletonList, toneColors } from '../components/ui';

export function OpsScreen({
  state,
  actions,
  theme,
}: {
  state: AdminState;
  actions: AdminActions;
  theme: FaltuTheme;
}) {
  const loading = state.connected && state.lastLoadedAt == null && state.freshness !== 'OFFLINE';
  if (loading) {
    return (
      <View style={styles.wrap}>
        <SkeletonList theme={theme} count={4} />
      </View>
    );
  }

  const pending = state.returns.filter((r) => String(r.status) === 'PENDING');
  const resolved = state.returns.filter((r) => String(r.status) !== 'PENDING');
  const confirmedPayments = state.payments.filter((p) => String(p.status) === 'CONFIRMED');

  return (
    <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
      <View style={styles.scopeRow}>
        <ScopeBadge scope="GLOBAL" theme={theme} />
        <Text style={[styles.scopeNote, { color: theme.colors.textMuted }]}>
          Refunds move real money and are recorded against your account.
        </Text>
      </View>

      {/* RETURNS — action queue first. */}
      <SectionHeader title="Returns to review" count={pending.length} theme={theme} />
      {pending.length === 0 ? (
        <EmptyState icon="rotate-ccw" title={t('emptyReturns')} body={t('emptyReturnsSub')} theme={theme} />
      ) : (
        pending.map((r) => (
          <DataRow
            key={String(r.id)}
            theme={theme}
            tone="warning"
            primary={`Order #${shortId(String(r.orderId), 6).toUpperCase()}`}
            secondary={`${humanizeEnum(String(r.reasonCode))} · return ${shortId(String(r.id))}`}
            accessibilityLabel={`Return for order ${shortId(String(r.orderId))}, reason ${r.reasonCode}`}
            right={
              <View style={styles.actions}>
                <ActionBtn
                  label="Refund"
                  destructive
                  theme={theme}
                  onPress={() =>
                    actions.request(
                      'REFUND_RETURN',
                      {
                        label: 'Return',
                        value: shortId(String(r.id)),
                        currentState: 'Pending',
                        proposed: 'Refunded',
                      },
                      () => actions.mutate.resolveReturn(String(r.id), 'REFUND'),
                    )
                  }
                />
                <ActionBtn
                  label="Reject"
                  theme={theme}
                  onPress={() =>
                    actions.request(
                      'REJECT_RETURN',
                      {
                        label: 'Return',
                        value: shortId(String(r.id)),
                        currentState: 'Pending',
                        proposed: 'Rejected',
                      },
                      () => actions.mutate.resolveReturn(String(r.id), 'REJECTED'),
                    )
                  }
                />
              </View>
            }
          />
        ))
      )}

      {resolved.length > 0 ? (
        <>
          <SectionHeader title="Resolved returns" count={resolved.length} theme={theme} />
          {resolved.slice(0, 8).map((r) => (
            <DataRow
              key={String(r.id)}
              theme={theme}
              primary={`Order #${shortId(String(r.orderId), 6).toUpperCase()}`}
              secondary={humanizeEnum(String(r.status))}
              meta={shortId(String(r.id))}
              right={<Pill label={humanizeEnum(String(r.status))} tone="neutral" theme={theme} small />}
            />
          ))}
        </>
      ) : null}

      {/* PAYMENTS — refundable only. */}
      <SectionHeader title="Payments" count={confirmedPayments.length} theme={theme} />
      {confirmedPayments.length === 0 ? (
        <EmptyState icon="credit-card" title={t('emptyPayments')} body={t('emptyPaymentsSub')} theme={theme} />
      ) : (
        confirmedPayments.slice(0, 12).map((p) => (
          <DataRow
            key={String(p.id)}
            theme={theme}
            primary={paisa(p.amountPaisa ?? 0)}
            secondary={`order #${shortId(String(p.orderId), 6).toUpperCase()}`}
            meta={`payment ${shortId(String(p.id))}`}
            accessibilityLabel={`Confirmed payment ${paisa(p.amountPaisa ?? 0)} for order ${shortId(String(p.orderId))}`}
            right={
              <ActionBtn
                label="Refund"
                destructive
                theme={theme}
                onPress={() =>
                  actions.request(
                    'REFUND_PAYMENT',
                    {
                      label: 'Payment',
                      value: `${shortId(String(p.id))} · ${paisa(p.amountPaisa ?? 0)}`,
                      currentState: 'Confirmed',
                      proposed: 'Refunded',
                    },
                    () => actions.mutate.refundPayment(String(p.id)),
                  )
                }
              />
            }
          />
        ))
      )}

      {/* NOTIFICATIONS — read-only system feed. */}
      <SectionHeader title="Notifications" count={state.notifications.length} theme={theme} />
      {state.notifications.length === 0 ? (
        <EmptyState icon="bell" title={t('emptyAlerts')} body={t('emptyAlertsSub')} theme={theme} />
      ) : (
        state.notifications.slice(0, 12).map((n) => (
          <DataRow
            key={String(n.id)}
            theme={theme}
            primary={String(n.title)}
            secondary={String(n.body)}
            meta={`${String(n.type)} · ${shortId(String(n.userId))}`}
            tone={n.read ? undefined : 'accent'}
            right={n.read ? undefined : <Pill label="NEW" tone="accent" theme={theme} small />}
          />
        ))
      )}
    </ScrollView>
  );
}

function ActionBtn({
  label,
  destructive,
  theme,
  onPress,
}: {
  label: string;
  destructive?: boolean;
  theme: FaltuTheme;
  onPress: () => void;
}) {
  const tc = toneColors(destructive ? 'error' : 'neutral', theme.colors);
  return (
    <TouchableOpacity
      style={[styles.actionBtn, { borderColor: tc.border, borderRadius: theme.radius.sm }]}
      activeOpacity={0.7}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
    >
      <Text style={[styles.actionText, { color: tc.fg }]}>{label}</Text>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1 },
  content: { paddingBottom: 28 },
  scopeRow: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginTop: 4 },
  scopeNote: { fontSize: 11, flexShrink: 1 },
  actions: { flexDirection: 'row', gap: 6 },
  actionBtn: { minHeight: 44, minWidth: 68, borderWidth: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8 },
  actionText: { fontSize: 13, fontWeight: '800' },
});
