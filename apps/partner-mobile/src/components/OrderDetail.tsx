/**
 * OrderDetail — what the merchant needs to prepare an order correctly.
 *
 * Hierarchy: reference + status → items (name, qty, modifiers, unit price) →
 * customer note → operational state → the one action the merchant owns.
 *
 * Actions are only rendered for statuses the partner actually owns; the
 * backend role matrix also permits picking/packing, but those belong to the
 * Picker and Kitchen surfaces.
 */
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import type { FaltuTheme } from '@faltu/web-tokens/rn';
import type { Order, OrderEvent, StoreProduct } from '@faltu/api-client';
import { elapsedSeconds, partnerTransition } from '../lib/orders';
import { orderRef, paisa, relativeAge, shortId } from '../lib/format';
import { humanizeEnum, t } from '../lib/strings';
import { useNow } from '../hooks/useNow';
import { EmptyState, Pill, SectionHeader, SkeletonList, toneColors } from './ui';

export interface ProductInfo {
  name: string;
  category?: string | null;
}

function modifierText(c: { name: string; value: string }): string {
  return c.name.toLowerCase() === c.value.toLowerCase() ? c.value : `${c.name}: ${c.value}`;
}

export function OrderDetail({
  order,
  products,
  events,
  eventsError,
  pending,
  error,
  theme,
  onBack,
  onAction,
  onReloadEvents,
}: {
  order: Order;
  products: Map<string, ProductInfo>;
  events: OrderEvent[] | null;
  eventsError: string | null;
  pending: boolean;
  error: string | null;
  theme: FaltuTheme;
  onBack: () => void;
  onAction: () => void;
  onReloadEvents: () => void;
}) {
  const now = useNow(1000, true);
  const status = String(order.status);
  const ageSeconds = elapsedSeconds(order.createdAt, now);
  const age = ageSeconds == null ? null : relativeAge(ageSeconds * 1000);
  const transition = partnerTransition(status);
  const items = order.items ?? [];
  const note = typeof order.deliveryNote === 'string' && order.deliveryNote.trim() ? order.deliveryNote.trim() : '';
  const prepStarted = typeof order.prepStartedAt === 'string' && order.prepStartedAt;
  const riderInvolved = ['ASSIGNED', 'PICKED_UP', 'IN_TRANSIT', 'DELIVERED'].includes(status);

  return (
    <ScrollView style={styles.wrap} contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
      <TouchableOpacity style={styles.back} onPress={onBack} accessibilityRole="button" accessibilityLabel={`Back to ${t('orders')}`}>
        <Feather name="arrow-left" size={18} color={theme.colors.text} />
        <Text style={[styles.backText, { color: theme.colors.text }]}>{t('backToOrders')}</Text>
      </TouchableOpacity>

      {/* Header: reference, status, age. */}
      <View style={[styles.header, { backgroundColor: theme.colors.surfaceHigh, borderColor: theme.colors.border, borderRadius: theme.radius.md }]}>
        <Text style={[styles.ref, { color: theme.colors.text }]} accessibilityRole="header">
          {orderRef(order.id)}
        </Text>
        <View style={styles.headerRow}>
          <Pill label={humanizeEnum(status)} tone={status === 'PAYMENT_CONFIRMED' ? 'warning' : 'info'} theme={theme} />
          {age ? <Text style={[styles.age, { color: theme.colors.textMuted }]}>{t('placed')} {age} {t('updatedAgo')}</Text> : null}
        </View>
        <Text style={[styles.total, { color: theme.colors.text }]}>{paisa(order.totalPaisa)}</Text>
      </View>

      {/* Items — the work itself. */}
      <SectionHeader title={t('items')} count={items.length} theme={theme} />
      {items.length === 0 ? (
        <EmptyState icon="package" title="No items on this order" body="The order has no recorded line items." theme={theme} />
      ) : (
        items.map((it, idx) => {
          const p = products.get(String(it.productId));
          const mods = Array.isArray(it.customizations) ? it.customizations : [];
          return (
            <View
              key={`${it.productId}-${idx}`}
              style={[styles.item, { backgroundColor: theme.colors.surface, borderColor: theme.colors.border, borderRadius: theme.radius.md }]}
            >
              <View style={styles.itemHead}>
                <Text style={[styles.qty, { color: theme.colors.text }]}>{it.quantity}×</Text>
                <View style={styles.itemMain}>
                  <Text style={[styles.itemName, { color: theme.colors.text }]} numberOfLines={2}>
                    {p?.name ?? shortId(String(it.productId))}
                  </Text>
                  {p?.category ? (
                    <Text style={[styles.itemMeta, { color: theme.colors.textMuted }]}>{p.category}</Text>
                  ) : null}
                </View>
                {it.unitPricePaisa != null ? (
                  <Text style={[styles.itemPrice, { color: theme.colors.textSecondary }]}>
                    {paisa(it.unitPricePaisa * it.quantity)}
                  </Text>
                ) : null}
              </View>

              {mods.length > 0 ? (
                <View style={styles.mods}>
                  {mods.map((m, mi) => (
                    <Pill key={`${m.name}-${mi}`} label={modifierText(m)} tone="warning" theme={theme} small />
                  ))}
                </View>
              ) : null}

              {it.substituteOfProductId ? (
                <View style={styles.subRow}>
                  <Feather name="repeat" size={12} color={theme.colors.statusInfo} />
                  <Text style={[styles.subText, { color: theme.colors.statusInfo }]}>
                    Substitute for {shortId(String(it.substituteOfProductId))}
                  </Text>
                </View>
              ) : null}
            </View>
          );
        })
      )}

      {/* Customer note — never buried. */}
      {note ? (
        <View
          style={[styles.note, { backgroundColor: theme.colors.statusInfoSurface, borderLeftColor: theme.colors.statusInfo, borderRadius: theme.radius.sm }]}
          accessibilityLabel={`${t('customerNote')}: ${note}`}
        >
          <Text style={[styles.noteLabel, { color: theme.colors.textSecondary }]}>{t('customerNote')}</Text>
          <Text style={[styles.noteBody, { color: theme.colors.text }]}>{note}</Text>
        </View>
      ) : null}

      {/* Operational state — only what the backend actually knows. */}
      <SectionHeader title={t('preparation')} theme={theme} />
      <View style={[styles.facts, { backgroundColor: theme.colors.surface, borderColor: theme.colors.border, borderRadius: theme.radius.md }]}>
        <Fact label={t('preparation')} value={prepStarted ? `${t('started')} · ${relativeAge(now - Date.parse(prepStarted))} ${t('updatedAgo')}` : t('notStarted')} theme={theme} />
        <Fact label={t('handoff')} value={riderInvolved ? `${t('rider')} · ${humanizeEnum(status)}` : t('notAssigned')} theme={theme} />
        <Fact label={t('status')} value={humanizeEnum(status)} theme={theme} last />
      </View>

      {/* History — the authoritative append-only trail. */}
      <SectionHeader title={t('timeline')} count={events?.length} theme={theme} />
      {eventsError ? (
        <View style={[styles.errorBox, { backgroundColor: theme.colors.statusErrorSurface, borderRadius: theme.radius.sm }]} accessibilityRole="alert">
          <Feather name="alert-triangle" size={14} color={theme.colors.statusError} />
          <Text style={[styles.errorText, { color: theme.colors.statusError }]}>{eventsError}</Text>
          <TouchableOpacity onPress={onReloadEvents} accessibilityRole="button" accessibilityLabel={t('retry')}>
            <Text style={[styles.retry, { color: theme.colors.statusError }]}>{t('retry')}</Text>
          </TouchableOpacity>
        </View>
      ) : events == null ? (
        <SkeletonList theme={theme} count={2} />
      ) : events.length === 0 ? (
        <EmptyState icon="clock" title={t('noEvents')} body={t('noEventsSub')} theme={theme} />
      ) : (
        <View accessibilityRole="list" accessibilityLabel={`${t('timeline')}, ${events.length}`}>
          {[...events]
            .sort((a, b) => (String(a.createdAt) < String(b.createdAt) ? 1 : -1))
            .map((e, idx) => (
              <View key={String(e.id ?? idx)} style={styles.event} accessibilityRole="listitem">
                <View style={[styles.dot, { backgroundColor: theme.colors.accent }]} />
                <View style={styles.eventBody}>
                  <Text style={[styles.eventTime, { color: theme.colors.textMuted }]}>
                    {new Date(String(e.createdAt)).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </Text>
                  <Text style={[styles.eventText, { color: theme.colors.text }]}>
                    {humanizeEnum(String(e.fromStatus))} → {humanizeEnum(String(e.toStatus))}
                  </Text>
                  {e.note ? <Text style={[styles.eventNote, { color: theme.colors.textSecondary }]}>{String(e.note)}</Text> : null}
                </View>
              </View>
            ))}
        </View>
      )}

      {/* The one action the merchant owns. */}
      {transition ? (
        <>
          <SectionHeader title={t('actionRequired')} theme={theme} />
          {error ? (
            <View style={[styles.errorBox, { backgroundColor: theme.colors.statusErrorSurface, borderRadius: theme.radius.sm }]} accessibilityRole="alert">
              <Feather name="alert-triangle" size={14} color={theme.colors.statusError} />
              <Text style={[styles.errorText, { color: theme.colors.statusError }]}>{error}</Text>
            </View>
          ) : null}
          <TouchableOpacity
            style={[
              styles.actionBtn,
              {
                backgroundColor: pending ? theme.colors.surfaceHigh : theme.colors.accent,
                borderRadius: theme.radius.md,
              },
            ]}
            activeOpacity={0.8}
            disabled={pending}
            onPress={onAction}
            accessibilityRole="button"
            accessibilityState={{ disabled: pending, busy: pending }}
            accessibilityLabel={transition.action === 'accept' ? t('accept') : t('completeReturn')}
          >
            <Text style={[styles.actionText, { color: pending ? theme.colors.textSecondary : theme.colors.textOnAccent }]}>
              {pending ? t('accepting') : transition.action === 'accept' ? t('accept') : t('completeReturn')}
            </Text>
          </TouchableOpacity>
        </>
      ) : null}
    </ScrollView>
  );
}

function Fact({ label, value, theme, last }: { label: string; value: string; theme: FaltuTheme; last?: boolean }) {
  return (
    <View
      style={[styles.fact, !last && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: theme.colors.border }]}
    >
      <Text style={[styles.factLabel, { color: theme.colors.textMuted }]}>{label}</Text>
      <Text style={[styles.factValue, { color: theme.colors.text }]} numberOfLines={2}>
        {value}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1 },
  content: { paddingBottom: 28 },
  back: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44, marginBottom: 8 },
  backText: { fontSize: 15, fontWeight: '700' },
  header: { borderWidth: 1, padding: 12, gap: 6 },
  ref: { fontSize: 24, fontWeight: '800', letterSpacing: 1, fontVariant: ['tabular-nums'] },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  age: { fontSize: 12, fontVariant: ['tabular-nums'] },
  total: { fontSize: 18, fontWeight: '800', fontVariant: ['tabular-nums'] },
  item: { borderWidth: StyleSheet.hairlineWidth, padding: 10, marginBottom: 8 },
  itemHead: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  qty: { fontSize: 17, fontWeight: '800', minWidth: 30, fontVariant: ['tabular-nums'] },
  itemMain: { flex: 1, minWidth: 0 },
  itemName: { fontSize: 15, fontWeight: '600', lineHeight: 20 },
  itemMeta: { fontSize: 11, marginTop: 2 },
  itemPrice: { fontSize: 14, fontWeight: '700', fontVariant: ['tabular-nums'] },
  mods: { flexDirection: 'row', flexWrap: 'wrap', gap: 4, marginTop: 6, marginLeft: 38 },
  subRow: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 6, marginLeft: 38 },
  subText: { fontSize: 11, fontWeight: '600' },
  note: { borderLeftWidth: 3, paddingHorizontal: 10, paddingVertical: 8, marginTop: 8 },
  noteLabel: { fontSize: 10, fontWeight: '800', letterSpacing: 0.6, textTransform: 'uppercase' },
  noteBody: { fontSize: 14, fontWeight: '600', marginTop: 3, lineHeight: 19 },
  facts: { borderWidth: StyleSheet.hairlineWidth, paddingHorizontal: 12 },
  fact: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10 },
  factLabel: { fontSize: 11, fontWeight: '800', letterSpacing: 0.4, textTransform: 'uppercase', minWidth: 86 },
  factValue: { fontSize: 13, fontWeight: '600', flex: 1 },
  event: { flexDirection: 'row', gap: 10, marginBottom: 10 },
  dot: { width: 8, height: 8, borderRadius: 4, marginTop: 6 },
  eventBody: { flex: 1, minWidth: 0 },
  eventTime: { fontSize: 11, fontVariant: ['tabular-nums'] },
  eventText: { fontSize: 14, fontWeight: '700', marginTop: 1 },
  eventNote: { fontSize: 12, marginTop: 2 },
  actionBtn: { minHeight: 52, alignItems: 'center', justifyContent: 'center' },
  actionText: { fontSize: 16, fontWeight: '800', letterSpacing: 0.4 },
  errorBox: { flexDirection: 'row', alignItems: 'center', gap: 6, padding: 8, marginBottom: 8 },
  errorText: { flex: 1, fontSize: 12, fontWeight: '600' },
  retry: { fontSize: 12, fontWeight: '800', textDecorationLine: 'underline' },
});
