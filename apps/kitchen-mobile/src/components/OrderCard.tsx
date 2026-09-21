/**
 * OrderCard — the KDS work unit. Scannable at arm's length, one primary action.
 *
 * Hierarchy (§5): ORDER ID + TIME → items → modifiers → note → status → action.
 * Nothing here is colour-only: every urgency state also carries an icon + label.
 */
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import type { FaltuTheme } from '@faltu/web-tokens/rn';
import type { Order } from '@faltu/api-client';
import {
  ageAnchor,
  bucketOf,
  classifyDelay,
  delayLabel,
  elapsedSeconds,
  formatElapsed,
  nextTransition,
  type DelayThresholds,
} from '../lib/kds-board';
import { formatCustomization, normalizeCustomizations } from '../lib/customizations';
import { actionLabel, t, type Lang } from '../lib/strings';
import { useNow } from '../hooks/useNow';
import { bandVisual, Pill, toneColors, type Tone } from './ui';

export interface ProductInfo {
  name: string;
  /** Store-declared veg flag; `undefined` = unknown, never rendered as non-veg. */
  veg?: boolean;
}

interface OrderCardProps {
  order: Order;
  products: Map<string, ProductInfo>;
  theme: FaltuTheme;
  lang: Lang;
  thresholds?: DelayThresholds;
  /** A transition for this order is in flight — the action shows Updating… */
  pending?: boolean;
  /** Last failed action message for this order. */
  error?: string | null;
  onAdvance: (orderId: string, to: string) => void;
}

const STATUS_TONE: Record<string, Tone> = {
  PAYMENT_CONFIRMED: 'warning',
  STORE_ACCEPTED: 'info',
  PICKING: 'info',
  PACKED: 'success',
};

export function OrderCard({
  order,
  products,
  theme,
  lang,
  thresholds,
  pending,
  error,
  onAdvance,
}: OrderCardProps) {
  const status = String(order.status);
  const bucket = bucketOf(status);
  const id = String(order.id);
  const shortId = id.slice(0, 6).toUpperCase();

  // Each card owns its clock so a tick repaints one card, not the board.
  const ticking = bucket !== 'OTHER';
  const now = useNow(1000, ticking);

  const anchor = ageAnchor(status, order);
  const seconds = elapsedSeconds(anchor, now);
  const minutes = seconds == null ? 0 : Math.floor(seconds / 60);
  const band = bucket === 'OTHER' ? 'NORMAL' : classifyDelay(minutes, thresholds);
  const bandLabel = delayLabel(band);
  const visual = bandVisual(band, theme.colors);
  const bandTone = toneColors(visual.tone, theme.colors);

  const items = order.items ?? [];
  const itemCount = items.reduce((n, it) => n + (it.quantity ?? 0), 0);
  const transition = nextTransition(status);
  const note = typeof order.deliveryNote === 'string' && order.deliveryNote.trim() ? order.deliveryNote.trim() : '';

  const timerText = formatElapsed(seconds);
  const statusTone = STATUS_TONE[status] ?? 'neutral';

  return (
    <View
      style={[
        styles.card,
        {
          backgroundColor: theme.colors.surface,
          borderColor: band === 'NORMAL' ? theme.colors.border : bandTone.border,
          borderRadius: theme.radius.md,
          padding: theme.space.sm,
        },
      ]}
      accessible={false}
    >
      {/* 1 — identity + time. The two things read first. */}
      <View style={styles.topRow}>
        <Text style={[styles.orderId, { color: theme.colors.text }]} accessibilityLabel={`Order ${shortId}`}>
          #{shortId}
        </Text>
        <View style={styles.topRight}>
          {timerText ? (
            <View style={styles.timerWrap}>
              <Feather name="clock" size={14} color={theme.colors.textSecondary} />
              <Text
                style={[styles.timer, { color: theme.colors.text }]}
                accessibilityLabel={`${timerText} elapsed`}
              >
                {timerText}
              </Text>
            </View>
          ) : null}
          {bandLabel ? <Pill label={bandLabel} tone={visual.tone} icon={visual.icon} theme={theme} /> : null}
        </View>
      </View>

      {/* 2 — status + item count, subordinate to the id. */}
      <View style={styles.metaRow}>
        <Pill label={status.replace(/_/g, ' ')} tone={statusTone} theme={theme} small />
        <Text style={[styles.meta, { color: theme.colors.textMuted }]}>
          {itemCount} {t('items', lang)}
        </Text>
      </View>

      {/* 3 — the work itself. */}
      <View style={[styles.divider, { backgroundColor: theme.colors.border }]} />
      {items.map((it, idx) => {
        const p = products.get(String(it.productId));
        const mods = normalizeCustomizations(it.customizations);
        return (
          <View key={`${it.productId}-${idx}`} style={styles.item}>
            <View style={styles.itemHead}>
              <Text style={[styles.qty, { color: theme.colors.text }]}>{it.quantity}×</Text>
              <Text style={[styles.itemName, { color: theme.colors.text }]} numberOfLines={2}>
                {p?.name ?? String(it.productId).slice(0, 8)}
              </Text>
              {p?.veg === true ? (
                <View
                  style={[styles.veg, { borderColor: theme.colors.statusSuccess }]}
                  accessibilityLabel="Vegetarian"
                >
                  <View style={[styles.vegDot, { backgroundColor: theme.colors.statusSuccess }]} />
                </View>
              ) : null}
            </View>
            {mods.length ? (
              <View style={styles.mods}>
                {mods.map((m, mi) => (
                  <Pill
                    key={`${m.name}-${mi}`}
                    label={formatCustomization(m)}
                    tone="warning"
                    theme={theme}
                    small
                  />
                ))}
              </View>
            ) : null}
          </View>
        );
      })}

      {/* 4 — the customer's own words. Never small grey text.
          ponytail: currently never fires from a board read — `GET /orders`
          returns no `deliveryNote` (it is written to Redis via
          PATCH /orders/:id/note but not merged into order reads). Wired so the
          moment the list endpoint merges it, the kitchen sees it. */}
      {note ? (
        <View
          style={[
            styles.note,
            {
              backgroundColor: theme.colors.statusInfoSurface,
              borderLeftColor: theme.colors.statusInfo,
              borderRadius: theme.radius.sm,
            },
          ]}
          accessibilityLabel={`Customer note: ${note}`}
        >
          <Text style={[styles.noteLabel, { color: theme.colors.textSecondary }]}>
            {t('customerNote', lang)}
          </Text>
          <Text style={[styles.noteBody, { color: theme.colors.text }]}>{note}</Text>
        </View>
      ) : null}

      {/* 5 — exactly one primary action, or the terminal state. */}
      {error ? (
        <View
          style={[styles.errorRow, { backgroundColor: theme.colors.statusErrorSurface, borderRadius: theme.radius.sm }]}
          accessibilityRole="alert"
          accessibilityLiveRegion="assertive"
        >
          <Feather name="alert-triangle" size={14} color={theme.colors.statusError} />
          <Text style={[styles.errorText, { color: theme.colors.statusError }]} numberOfLines={2}>
            {t('orderUpdateFailed', lang)} — {error}
          </Text>
          {transition ? (
            <TouchableOpacity
              onPress={() => onAdvance(id, transition.to)}
              style={styles.errorRetry}
              accessibilityRole="button"
              accessibilityLabel={t('retry', lang)}
            >
              <Text style={[styles.errorRetryText, { color: theme.colors.statusError }]}>
                {t('retry', lang)}
              </Text>
            </TouchableOpacity>
          ) : null}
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
          onPress={() => onAdvance(id, transition.to)}
          accessibilityRole="button"
          accessibilityState={{ disabled: !!pending, busy: !!pending }}
          accessibilityLabel={`${actionLabel(transition.action, lang)}, order ${shortId}`}
        >
          {pending ? (
            <Text style={[styles.primaryText, { color: theme.colors.textSecondary }]}>
              {t('updating', lang)}
            </Text>
          ) : (
            <Text style={[styles.primaryText, { color: theme.colors.textOnAccent }]}>
              {actionLabel(transition.action, lang)}
            </Text>
          )}
        </TouchableOpacity>
      ) : bucket === 'READY' ? (
        <View
          style={[
            styles.readyRow,
            { backgroundColor: theme.colors.statusSuccessSurface, borderRadius: theme.radius.sm, marginTop: theme.space.sm },
          ]}
          accessibilityLabel={`${t('ready', lang)} — ${t('waiting', lang)} ${timerText}`}
        >
          <Feather name="check-circle" size={16} color={theme.colors.statusSuccess} />
          <Text style={[styles.readyText, { color: theme.colors.statusSuccess }]}>
            {t('ready', lang)}
            {timerText ? ` · ${t('waiting', lang)} ${timerText}` : ''}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, marginBottom: 10 },
  topRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  topRight: { flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1 },
  orderId: { fontSize: 20, fontWeight: '800', letterSpacing: 1, fontVariant: ['tabular-nums'] },
  timerWrap: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  timer: { fontSize: 16, fontWeight: '700', fontVariant: ['tabular-nums'] },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 6 },
  meta: { fontSize: 12, fontWeight: '600' },
  divider: { height: StyleSheet.hairlineWidth, marginVertical: 8 },
  item: { marginBottom: 6 },
  itemHead: { flexDirection: 'row', alignItems: 'flex-start', gap: 6 },
  qty: { fontSize: 16, fontWeight: '800', minWidth: 28, fontVariant: ['tabular-nums'] },
  itemName: { flex: 1, fontSize: 15, fontWeight: '600', lineHeight: 20 },
  veg: {
    width: 14,
    height: 14,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 3,
  },
  vegDot: { width: 6, height: 6, borderRadius: 3 },
  mods: { flexDirection: 'row', flexWrap: 'wrap', gap: 4, marginTop: 4, marginLeft: 28 },
  note: { borderLeftWidth: 3, paddingHorizontal: 8, paddingVertical: 6, marginTop: 4 },
  noteLabel: { fontSize: 10, fontWeight: '800', letterSpacing: 0.6, textTransform: 'uppercase' },
  noteBody: { fontSize: 14, fontWeight: '600', marginTop: 2, lineHeight: 19 },
  primaryBtn: { minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  primaryText: { fontSize: 16, fontWeight: '800', letterSpacing: 0.5 },
  readyRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, minHeight: 44 },
  readyText: { fontSize: 15, fontWeight: '700' },
  errorRow: { flexDirection: 'row', alignItems: 'center', gap: 6, padding: 8, marginTop: 8, flexWrap: 'wrap' },
  errorText: { flex: 1, fontSize: 12, fontWeight: '600' },
  errorRetry: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 8 },
  errorRetryText: { fontSize: 13, fontWeight: '800', textDecorationLine: 'underline' },
});
