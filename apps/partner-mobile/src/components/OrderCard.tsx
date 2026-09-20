/**
 * OrderCard — the merchant's order work unit.
 *
 * Scannable in seconds: reference + age lead, then status, item count and
 * value, then exactly one primary action when the merchant owns one.
 * Urgency carries an icon and a word, never colour alone.
 */
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import type { FaltuTheme } from '@faltu/web-tokens/rn';
import type { Order } from '@faltu/api-client';
import { DEFAULT_DELAY_MINUTES, elapsedSeconds, isDelayed, partnerTransition } from '../lib/orders';
import { orderRef, paisa, relativeAge } from '../lib/format';
import { humanizeEnum, t } from '../lib/strings';
import { useNow } from '../hooks/useNow';
import { Pill, toneColors, type Tone } from './ui';

const ACTIVE_STATUSES = new Set(['STORE_ACCEPTED', 'PICKING', 'PACKED', 'ASSIGNED', 'PICKED_UP', 'IN_TRANSIT']);

function statusTone(status: string): Tone {
  if (status === 'PAYMENT_CONFIRMED') return 'warning';
  if (status === 'RETURN_REQUESTED') return 'warning';
  if (status === 'DELIVERED' || status === 'SETTLED') return 'success';
  if (status === 'CANCELLED' || status === 'REJECTED' || status === 'FAILED_DELIVERY') return 'error';
  if (ACTIVE_STATUSES.has(status)) return 'info';
  return 'neutral';
}

export function OrderCard({
  order,
  theme,
  pending,
  error,
  onOpen,
  onAccept,
}: {
  order: Order;
  theme: FaltuTheme;
  pending?: boolean;
  error?: string | null;
  onOpen: () => void;
  onAccept: () => void;
}) {
  const status = String(order.status);
  const now = useNow(1000, true);
  const ageSeconds = elapsedSeconds(order.createdAt, now);
  const age = ageSeconds == null ? null : relativeAge(ageSeconds * 1000);
  const delayed = isDelayed(order, now, DEFAULT_DELAY_MINUTES);
  const items = order.items ?? [];
  const itemCount = items.reduce((n, it) => n + (it.quantity ?? 0), 0);
  const transition = partnerTransition(status);
  const tone = statusTone(status);
  const tc = toneColors(tone, theme.colors);

  return (
    <View
      style={[
        styles.card,
        {
          backgroundColor: theme.colors.surface,
          borderColor: delayed ? theme.colors.statusWarning : theme.colors.border,
          borderRadius: theme.radius.md,
          padding: theme.space.sm,
        },
      ]}
    >
      <TouchableOpacity
        activeOpacity={0.7}
        onPress={onOpen}
        accessibilityRole="button"
        accessibilityLabel={`Order ${orderRef(order.id)}, ${humanizeEnum(status)}, ${itemCount} items, ${paisa(order.totalPaisa)}${delayed ? ', running late' : ''}`}
      >
        {/* Reference + age: the two things a merchant reads first. */}
        <View style={styles.top}>
          <Text style={[styles.ref, { color: theme.colors.text }]}>{orderRef(order.id)}</Text>
          {age ? (
            <View style={styles.ageWrap}>
              <Feather name="clock" size={13} color={delayed ? theme.colors.statusWarning : theme.colors.textSecondary} />
              <Text
                style={[styles.age, { color: delayed ? theme.colors.statusWarning : theme.colors.text }]}
                accessibilityLabel={`${age} ago`}
              >
                {age}
              </Text>
            </View>
          ) : null}
        </View>

        <View style={styles.metaRow}>
          <Pill label={humanizeEnum(status)} tone={tone} icon={delayed ? 'alert-triangle' : undefined} theme={theme} small />
          <Text style={[styles.meta, { color: theme.colors.textMuted }]}>
            {itemCount} {t('items')} · {paisa(order.totalPaisa)}
          </Text>
        </View>

        {delayed ? (
          <View
            style={[styles.delayed, { backgroundColor: theme.colors.statusWarningSurface, borderRadius: theme.radius.sm }]}
            accessibilityLabel={`Running late, open for more than ${DEFAULT_DELAY_MINUTES} minutes`}
          >
            <Feather name="alert-triangle" size={13} color={theme.colors.statusWarning} />
            <Text style={[styles.delayedText, { color: theme.colors.statusWarning }]}>
              Running late · open over {DEFAULT_DELAY_MINUTES} min
            </Text>
          </View>
        ) : null}
      </TouchableOpacity>

      {error ? (
        <View
          style={[styles.error, { backgroundColor: theme.colors.statusErrorSurface, borderRadius: theme.radius.sm }]}
          accessibilityRole="alert"
          accessibilityLiveRegion="assertive"
        >
          <Feather name="alert-triangle" size={13} color={theme.colors.statusError} />
          <Text style={[styles.errorText, { color: theme.colors.statusError }]} numberOfLines={2}>
            {error}
          </Text>
        </View>
      ) : transition ? (
        <TouchableOpacity
          style={[
            styles.primaryBtn,
            {
              backgroundColor: pending ? theme.colors.surfaceHigh : theme.colors.accent,
              borderRadius: theme.radius.md,
              marginTop: theme.space.sm,
            },
          ]}
          activeOpacity={0.8}
          disabled={pending}
          onPress={onAccept}
          accessibilityRole="button"
          accessibilityState={{ disabled: !!pending, busy: !!pending }}
          accessibilityLabel={`${transition.action === 'accept' ? t('accept') : t('completeReturn')}, order ${orderRef(order.id)}`}
        >
          <Text
            style={[
              styles.primaryText,
              { color: pending ? theme.colors.textSecondary : theme.colors.textOnAccent },
            ]}
          >
            {pending
              ? t('accepting')
              : transition.action === 'accept'
                ? t('accept')
                : t('completeReturn')}
          </Text>
        </TouchableOpacity>
      ) : (
        <View style={styles.openRow}>
          <Text style={[styles.openText, { color: theme.colors.accent }]}>{t('orderRef')} details</Text>
          <Feather name="chevron-right" size={15} color={theme.colors.accent} />
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, marginBottom: 10 },
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  ref: { fontSize: 19, fontWeight: '800', letterSpacing: 0.8, fontVariant: ['tabular-nums'] },
  ageWrap: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  age: { fontSize: 15, fontWeight: '700', fontVariant: ['tabular-nums'] },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 6 },
  meta: { fontSize: 12, fontWeight: '600', fontVariant: ['tabular-nums'] },
  delayed: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 8, paddingVertical: 6, marginTop: 8 },
  delayedText: { fontSize: 12, fontWeight: '700', flexShrink: 1 },
  primaryBtn: { minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  primaryText: { fontSize: 16, fontWeight: '800', letterSpacing: 0.4 },
  openRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4, minHeight: 44, marginTop: 4 },
  openText: { fontSize: 14, fontWeight: '700' },
  error: { flexDirection: 'row', alignItems: 'center', gap: 6, padding: 8, marginTop: 8 },
  errorText: { flex: 1, fontSize: 12, fontWeight: '600' },
});
