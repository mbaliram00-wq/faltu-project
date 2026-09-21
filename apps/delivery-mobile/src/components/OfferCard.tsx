/**
 * OfferCard — a delivery offer, glanceable in one look (§7).
 *
 * The countdown is the server's own `expiresAt`, so it is real. Accept is the
 * largest control on the card and sits in thumb reach; decline is deliberately
 * smaller and subordinate.
 */
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import type { FaltuTheme } from '@faltu/web-tokens/rn';
import type { DispatchOffer, Order } from '@faltu/api-client';
import { countdown, orderRef, paisa, plural } from '../lib/format';
import { offerUrgencyLabel, offerView, type OfferUrgency } from '../lib/delivery';
import { t } from '../lib/strings';
import { useNow } from '../hooks/useNow';
import { Pill, toneColors, type Tone } from './ui';

const URGENCY_TONE: Record<OfferUrgency, Tone> = {
  calm: 'success',
  soon: 'warning',
  critical: 'error',
  expired: 'neutral',
};

export function OfferCard({
  offer,
  order,
  theme,
  busy,
  error,
  onAccept,
  onDecline,
}: {
  offer: DispatchOffer;
  order: Order | null;
  theme: FaltuTheme;
  busy?: boolean;
  error?: string | null;
  onAccept: () => void;
  onDecline: () => void;
}) {
  const now = useNow(1000, true);
  const view = offerView(offer, now);
  const tone = URGENCY_TONE[view.urgency];
  const tc = toneColors(tone, theme.colors);
  const items = order?.items ?? [];
  const units = items.reduce((n, it) => n + (it.quantity ?? 0), 0);

  return (
    <View
      style={[
        styles.card,
        {
          backgroundColor: theme.colors.surface,
          borderColor: view.expired ? theme.colors.border : tc.border,
          borderRadius: theme.radius.md,
          padding: theme.space.sm,
          opacity: view.expired ? 0.6 : 1,
        },
      ]}
    >
      <View style={styles.top}>
        <Text style={[styles.ref, { color: theme.colors.text }]}>{orderRef(offer.orderId)}</Text>
        <Pill
          label={`${offerUrgencyLabel(view.urgency)} · ${countdown(view.secondsLeft)}`}
          tone={tone}
          icon={view.urgency === 'critical' ? 'alert-triangle' : 'clock'}
          theme={theme}
        />
      </View>

      <Text style={[styles.meta, { color: theme.colors.textMuted }]}>
        {plural(items.length, t('line'), t('lines'))} · {plural(units, t('unit'), t('units'))}
        {order?.totalPaisa != null ? ` · ${paisa(order.totalPaisa)}` : ''}
      </Text>

      {order?.storeId ? (
        <Text style={[styles.meta, { color: theme.colors.textMuted }]} numberOfLines={1}>
          {t('store')} {String(order.storeId).slice(0, 8)}
        </Text>
      ) : null}

      {error ? (
        <View style={[styles.error, { backgroundColor: theme.colors.statusErrorSurface, borderRadius: theme.radius.sm }]} accessibilityRole="alert">
          <Feather name="alert-triangle" size={13} color={theme.colors.statusError} />
          <Text style={[styles.errorText, { color: theme.colors.statusError }]} numberOfLines={2}>
            {error}
          </Text>
        </View>
      ) : null}

      {/* Accept is the decision; decline is subordinate. */}
      <View style={styles.actions}>
        <TouchableOpacity
          style={[styles.decline, { borderColor: theme.colors.borderStrong, borderRadius: theme.radius.md }]}
          activeOpacity={0.7}
          disabled={busy || view.expired}
          onPress={onDecline}
          accessibilityRole="button"
          accessibilityState={{ disabled: !!busy || view.expired }}
          accessibilityLabel={`${t('decline')} ${orderRef(offer.orderId)}`}
        >
          <Text style={[styles.declineText, { color: theme.colors.textSecondary }]}>{t('decline')}</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[
            styles.accept,
            { backgroundColor: busy || view.expired ? theme.colors.surfaceHigh : theme.colors.accent, borderRadius: theme.radius.md },
          ]}
          activeOpacity={0.85}
          disabled={busy || view.expired}
          onPress={onAccept}
          accessibilityRole="button"
          accessibilityState={{ disabled: !!busy || view.expired, busy: !!busy }}
          accessibilityLabel={`${t('accept')} ${orderRef(offer.orderId)}`}
        >
          <Text style={[styles.acceptText, { color: busy || view.expired ? theme.colors.textMuted : theme.colors.textOnAccent }]}>
            {busy ? t('accepting') : view.expired ? t('expired') : t('accept')}
          </Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, marginBottom: 10 },
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  ref: { fontSize: 20, fontWeight: '800', letterSpacing: 0.8, fontVariant: ['tabular-nums'] },
  meta: { fontSize: 12, marginTop: 4, fontVariant: ['tabular-nums'] },
  actions: { flexDirection: 'row', gap: 8, marginTop: 12 },
  decline: { minHeight: 56, minWidth: 96, borderWidth: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12 },
  declineText: { fontSize: 15, fontWeight: '700' },
  accept: { flex: 1, minHeight: 56, alignItems: 'center', justifyContent: 'center' },
  acceptText: { fontSize: 17, fontWeight: '800', letterSpacing: 0.4 },
  error: { flexDirection: 'row', alignItems: 'center', gap: 6, padding: 8, marginTop: 8 },
  errorText: { flex: 1, fontSize: 12, fontWeight: '600' },
});
