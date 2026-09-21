/**
 * ActiveDelivery — the primary experience (§4, §9, §10).
 *
 * One phase at a time, one primary action, pinned in thumb reach. Everything
 * else is subordinate. Nothing on this screen claims a state the server has not
 * confirmed, and arrival waypoints are labelled as local.
 */
import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import type { FaltuTheme } from '@faltu/web-tokens/rn';
import type { Order, OrderEvent } from '@faltu/api-client';
import type { RiderActions, RiderState } from '../hooks/useRider';
import {
  elapsedSinceAssigned,
  nextStep,
  secondaryActions,
  timeBand,
  timelineIndex,
  type RiderAction,
} from '../lib/delivery';
import { orderRef, plural, relativeAge, shortId } from '../lib/format';
import { humanizeEnum, t } from '../lib/strings';
import { useNow } from '../hooks/useNow';
import { PhaseTimeline } from '../components/PhaseTimeline';
import { Notice, Pill, SectionHeader, SkeletonList, StatRow, toneColors } from '../components/ui';

function actionLabel(action: RiderAction): string {
  switch (action) {
    case 'navigatePickup':
      return t('navigatePickup');
    case 'navigateCustomer':
      return t('navigateCustomer');
    case 'arrivedPickup':
      return t('arrivedPickup');
    case 'arrivedCustomer':
      return t('arrivedCustomer');
    case 'confirmPickup':
      return t('confirmPickup');
    case 'startTransit':
      return t('startTransit');
    case 'confirmDelivery':
      return t('confirmDelivery');
    case 'reportFailed':
      return t('reportFailed');
  }
}

const ACTION_ICON: Record<RiderAction, React.ComponentProps<typeof Feather>['name']> = {
  navigatePickup: 'navigation',
  navigateCustomer: 'navigation',
  arrivedPickup: 'map-pin',
  arrivedCustomer: 'map-pin',
  confirmPickup: 'package',
  startTransit: 'truck',
  confirmDelivery: 'check-circle',
  reportFailed: 'alert-triangle',
};

export function ActiveDelivery({
  order,
  state,
  actions,
  theme,
  onOpenMaps,
}: {
  order: Order;
  state: RiderState;
  actions: RiderActions;
  theme: FaltuTheme;
  onOpenMaps: (query: string) => void;
}) {
  const now = useNow(1000, true);
  const [events, setEvents] = useState<OrderEvent[] | null>(null);
  const [eventsError, setEventsError] = useState<string | null>(null);

  const id = String(order.id);
  const step = nextStep(String(order.status), state.arrival);
  const secondary = secondaryActions(String(order.status), state.arrival);
  const band = timeBand(elapsedSinceAssigned(order, now));
  const elapsed = elapsedSinceAssigned(order, now);
  const items = order.items ?? [];
  const units = items.reduce((n, it) => n + (it.quantity ?? 0), 0);
  const toCustomer = step.phase === 'TO_CUSTOMER' || step.phase === 'AT_CUSTOMER';
  const customerAddress = typeof order.deliveryAddress === 'string' && order.deliveryAddress ? order.deliveryAddress : '';
  const pickupQuery = state.store?.location ?? state.store?.name ?? '';
  // The order read carries no customer address, so customer navigation is only
  // offered when one actually exists.
  const navQuery = toCustomer ? customerAddress : pickupQuery;
  const canNavigate = Boolean(navQuery);
  const busy = state.pending.size > 0;
  const error = state.actionErrors[id] ?? null;
  const bandTone = band === 'late' ? 'error' : band === 'attention' ? 'warning' : 'neutral';

  const loadEvents = () => {
    setEvents(null);
    setEventsError(null);
    void actions
      .loadOrderEvents(id)
      .then(setEvents)
      .catch((e) => setEventsError(e instanceof Error ? e.message : String(e)));
  };

  useEffect(() => {
    loadEvents();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  const mutationAt = state.lastMutationAt;
  useEffect(() => {
    if (mutationAt) loadEvents();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mutationAt]);

  const ref = orderRef(id);

  /** Local waypoints never touch the server; real transitions are confirmed. */
  const runAction = (action: RiderAction) => {
    switch (action) {
      case 'navigatePickup':
        if (pickupQuery) onOpenMaps(pickupQuery);
        return;
      case 'navigateCustomer':
        if (customerAddress) onOpenMaps(customerAddress);
        return;
      case 'arrivedPickup':
        actions.setArrival({ arrivedAtPickup: true });
        return;
      case 'arrivedCustomer':
        actions.setArrival({ arrivedAtCustomer: true });
        return;
      case 'confirmPickup':
        actions.request(
          'CONFIRM_PICKUP',
          { label: 'Order', value: ref, currentState: 'Assigned', proposed: 'Picked up' },
          () => actions.mutate.confirmPickup(id),
        );
        return;
      case 'startTransit':
        actions.request(
          'START_TRANSIT',
          { label: 'Order', value: ref, currentState: 'Picked up', proposed: 'In transit' },
          () => actions.mutate.startTransit(id),
        );
        return;
      case 'confirmDelivery':
        actions.request(
          'CONFIRM_DELIVERY',
          { label: 'Order', value: ref, currentState: 'In transit', proposed: 'Delivered' },
          () => actions.mutate.confirmDelivery(id),
        );
        return;
      case 'reportFailed':
        actions.request(
          'REPORT_FAILED',
          { label: 'Order', value: ref, currentState: 'In transit', proposed: 'Failed delivery' },
          () => actions.mutate.reportFailed(id),
        );
        return;
    }
  };

  return (
    <>
      <ScrollView style={styles.wrap} contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        {/* STATUS + TIME — the two things a rider checks first. */}
        <View style={[styles.header, { backgroundColor: theme.colors.surfaceHigh, borderColor: theme.colors.border, borderRadius: theme.radius.md }]}>
          <Text style={[styles.ref, { color: theme.colors.text }]} accessibilityRole="header">
            {ref}
          </Text>
          <View style={styles.headerRow}>
            <Pill
              label={step.phase === 'AT_PICKUP' ? t('atStore') : step.phase === 'AT_CUSTOMER' ? t('atCustomer') : humanizeEnum(String(order.status))}
              tone={step.phase === 'AT_CUSTOMER' ? 'success' : 'accent'}
              theme={theme}
            />
            {elapsed != null ? (
              <Pill
                label={`${elapsed} min ${t('elapsed')}`}
                tone={bandTone}
                icon={band === 'calm' ? 'clock' : 'alert-triangle'}
                theme={theme}
              />
            ) : null}
          </View>
          <Text style={[styles.counts, { color: theme.colors.text }]}>
            {plural(items.length, t('line'), t('lines'))} · {plural(units, t('unit'), t('units'))}
          </Text>
        </View>

        <SectionHeader title={t('timeline')} theme={theme} />
        <PhaseTimeline
          index={timelineIndex(String(order.status), state.arrival)}
          theme={theme}
          failed={['FAILED_DELIVERY', 'RETURNED'].includes(String(order.status))}
        />

        {/* DESTINATION — what the rider needs to find. */}
        <SectionHeader title={step.phase === 'TO_CUSTOMER' || step.phase === 'AT_CUSTOMER' ? t('customer') : t('store')} theme={theme} />
        <View style={[styles.dest, { backgroundColor: theme.colors.surface, borderColor: theme.colors.border, borderRadius: theme.radius.md }]}>
          {toCustomer ? (
            <>
              <Text style={[styles.destName, { color: theme.colors.text }]} numberOfLines={2}>
                {customerAddress || `${t('customer')} ${shortId(String(order.buyerId ?? order.userId ?? ''))}`}
              </Text>
              <Text style={[styles.destMeta, { color: theme.colors.textMuted }]}>
                {customerAddress
                  ? typeof order.deliveryNote === 'string' && order.deliveryNote
                    ? `Note: ${order.deliveryNote}`
                    : 'No delivery note'
                  : 'This order carries no customer address or phone number. Use support to reach them.'}
              </Text>
            </>
          ) : (
            <>
              <Text style={[styles.destName, { color: theme.colors.text }]} numberOfLines={2}>
                {state.store?.name ?? `${t('store')} ${shortId(String(order.storeId))}`}
              </Text>
              <Text style={[styles.destMeta, { color: theme.colors.textMuted }]} numberOfLines={2}>
                {state.store?.location ?? 'No store address on file'}
              </Text>
            </>
          )}
          <TouchableOpacity
            style={[
              styles.navBtn,
              {
                borderColor: canNavigate ? theme.colors.accent : theme.colors.borderStrong,
                borderRadius: theme.radius.md,
                opacity: canNavigate ? 1 : 0.6,
              },
            ]}
            activeOpacity={0.7}
            disabled={!canNavigate}
            onPress={() => runAction(toCustomer ? 'navigateCustomer' : 'navigatePickup')}
            accessibilityRole="button"
            accessibilityState={{ disabled: !canNavigate }}
            accessibilityLabel={canNavigate ? t('navigate') : t('noCoords')}
          >
            <Feather name="navigation" size={15} color={canNavigate ? theme.colors.accent : theme.colors.textMuted} />
            <Text style={[styles.navText, { color: canNavigate ? theme.colors.accent : theme.colors.textMuted }]}>
              {canNavigate ? t('navigate') : t('noCoords')}
            </Text>
          </TouchableOpacity>
        </View>

        {/* Items — what should be in the bag. */}
        <SectionHeader title={t('items')} count={items.length} theme={theme} />
        {items.map((it, idx) => {
          const p = state.products.get(String(it.productId));
          const mods = Array.isArray(it.customizations) ? it.customizations : [];
          return (
            <View
              key={`${it.productId}-${idx}`}
              style={[styles.item, { backgroundColor: theme.colors.surface, borderColor: theme.colors.border, borderRadius: theme.radius.md }]}
            >
              <Text style={[styles.qty, { color: theme.colors.text }]}>{it.quantity}×</Text>
              <View style={styles.itemMain}>
                <Text style={[styles.itemName, { color: theme.colors.text }]} numberOfLines={2}>
                  {p?.name ?? shortId(String(it.productId), 8)}
                </Text>
                {mods.length > 0 ? (
                  <Text style={[styles.itemMods, { color: theme.colors.statusWarning }]} numberOfLines={2}>
                    {mods.map((m) => (m.name.toLowerCase() === m.value.toLowerCase() ? m.value : `${m.name}: ${m.value}`)).join(' · ')}
                  </Text>
                ) : null}
                {it.substituteOfProductId ? (
                  <Text style={[styles.itemMods, { color: theme.colors.statusInfo }]}>
                    substitute for {shortId(String(it.substituteOfProductId), 8)}
                  </Text>
                ) : null}
              </View>
            </View>
          );
        })}

        <SectionHeader title={t('orderTotal')} theme={theme} />
        <View style={[styles.facts, { backgroundColor: theme.colors.surface, borderColor: theme.colors.border, borderRadius: theme.radius.md }]}>
          <StatRow label={t('orderTotal')} value={order.totalPaisa != null ? `₹${(Number(order.totalPaisa) / 100).toFixed(0)}` : '—'} theme={theme} />
          <StatRow label={t('delivery')} value={humanizeEnum(String(order.status))} theme={theme} last />
        </View>

        {/* Capability honesty — the rider should not look for controls that do not exist. */}
        <Notice icon="info" title="No customer phone in this view" body={t('contactUnavailableSub')} theme={theme} />
        <Notice icon="alert-triangle" title="No failure reason codes" body="The order API accepts a status but no reason, so a failed delivery is recorded without a code." theme={theme} />

        {error ? (
          <View style={[styles.errorBox, { backgroundColor: theme.colors.statusErrorSurface, borderRadius: theme.radius.sm }]} accessibilityRole="alert">
            <Feather name="alert-triangle" size={14} color={theme.colors.statusError} />
            <Text style={[styles.errorText, { color: theme.colors.statusError }]}>{error}</Text>
          </View>
        ) : null}

        <SectionHeader title={t('history')} count={events?.length} theme={theme} />
        {eventsError ? (
          <View style={[styles.errorBox, { backgroundColor: theme.colors.statusErrorSurface, borderRadius: theme.radius.sm }]} accessibilityRole="alert">
            <Feather name="alert-triangle" size={14} color={theme.colors.statusError} />
            <Text style={[styles.errorText, { color: theme.colors.statusError }]}>{eventsError}</Text>
            <TouchableOpacity onPress={loadEvents} accessibilityRole="button" accessibilityLabel={t('retry')}>
              <Text style={[styles.retry, { color: theme.colors.statusError }]}>{t('retry')}</Text>
            </TouchableOpacity>
          </View>
        ) : events == null ? (
          <SkeletonList theme={theme} count={2} />
        ) : (
          [...events]
            .sort((a, b) => (String(a.createdAt) < String(b.createdAt) ? 1 : -1))
            .map((e, idx) => (
              <View key={String(e.id ?? idx)} style={styles.event}>
                <Text style={[styles.eventTime, { color: theme.colors.textMuted }]}>
                  {new Date(String(e.createdAt)).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                </Text>
                <Text style={[styles.eventText, { color: theme.colors.text }]}>
                  {humanizeEnum(String(e.fromStatus))} → {humanizeEnum(String(e.toStatus))}
                </Text>
              </View>
            ))
        )}
      </ScrollView>

      {/* PRIMARY ACTION — pinned in thumb reach (§32). */}
      <View style={[styles.footer, { backgroundColor: theme.colors.surfaceHighest, borderTopColor: theme.colors.border }]}>
        {secondary.length > 0 ? (
          <View style={styles.secondaryRow}>
            {secondary.map((a) => {
              const danger = a === 'reportFailed';
              const tc = toneColors(danger ? 'error' : 'neutral', theme.colors);
              return (
                <TouchableOpacity
                  key={a}
                  style={[styles.secondaryBtn, { borderColor: tc.border, borderRadius: theme.radius.sm }]}
                  activeOpacity={0.7}
                  disabled={busy}
                  onPress={() => runAction(a)}
                  accessibilityRole="button"
                  accessibilityLabel={actionLabel(a)}
                >
                  <Feather name={ACTION_ICON[a]} size={13} color={tc.fg} />
                  <Text style={[styles.secondaryText, { color: tc.fg }]}>{actionLabel(a)}</Text>
                </TouchableOpacity>
              );
            })}
          </View>
        ) : null}

        {step.action ? (
          <TouchableOpacity
            style={[
              styles.primaryBtn,
              {
                backgroundColor: busy ? theme.colors.surfaceHigh : step.action === 'reportFailed' ? theme.colors.statusError : theme.colors.accent,
                borderRadius: theme.radius.md,
              },
            ]}
            activeOpacity={0.85}
            disabled={busy}
            onPress={() => runAction(step.action!)}
            accessibilityRole="button"
            accessibilityState={{ disabled: busy, busy }}
            accessibilityLabel={actionLabel(step.action)}
          >
            <Feather name={ACTION_ICON[step.action]} size={18} color={busy ? theme.colors.textSecondary : theme.colors.textOnAccent} />
            <Text style={[styles.primaryText, { color: busy ? theme.colors.textSecondary : theme.colors.textOnAccent }]}>
              {actionLabel(step.action)}
            </Text>
          </TouchableOpacity>
        ) : (
          <View style={styles.doneRow}>
            <Feather name="check-circle" size={18} color={theme.colors.statusSuccess} />
            <Text style={[styles.doneText, { color: theme.colors.statusSuccess }]}>{t('done')} · {humanizeEnum(String(order.status))}</Text>
          </View>
        )}
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1 },
  content: { paddingBottom: 24 },
  header: { borderWidth: 1, padding: 12, gap: 6, marginTop: 4 },
  ref: { fontSize: 26, fontWeight: '800', letterSpacing: 1, fontVariant: ['tabular-nums'] },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  counts: { fontSize: 15, fontWeight: '700', fontVariant: ['tabular-nums'] },
  dest: { borderWidth: 1, padding: 12, gap: 4 },
  destName: { fontSize: 18, fontWeight: '800', lineHeight: 24 },
  destMeta: { fontSize: 12, lineHeight: 17 },
  navBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, minHeight: 48, borderWidth: 1, marginTop: 6 },
  navText: { fontSize: 15, fontWeight: '800' },
  item: { flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: StyleSheet.hairlineWidth, padding: 10, marginBottom: 6 },
  qty: { fontSize: 17, fontWeight: '800', minWidth: 32, fontVariant: ['tabular-nums'] },
  itemMain: { flex: 1, minWidth: 0 },
  itemName: { fontSize: 15, fontWeight: '700', lineHeight: 20 },
  itemMods: { fontSize: 12, fontWeight: '600', marginTop: 2 },
  facts: { borderWidth: StyleSheet.hairlineWidth, paddingHorizontal: 12 },
  errorBox: { flexDirection: 'row', alignItems: 'center', gap: 6, padding: 8, marginTop: 8 },
  errorText: { flex: 1, fontSize: 12, fontWeight: '600' },
  retry: { fontSize: 12, fontWeight: '800', textDecorationLine: 'underline' },
  event: { flexDirection: 'row', gap: 10, paddingVertical: 4 },
  eventTime: { fontSize: 11, minWidth: 60, fontVariant: ['tabular-nums'] },
  eventText: { fontSize: 13, fontWeight: '600', flex: 1 },
  footer: { paddingHorizontal: 16, paddingVertical: 10, borderTopWidth: StyleSheet.hairlineWidth, gap: 8 },
  secondaryRow: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  secondaryBtn: { flexDirection: 'row', alignItems: 'center', gap: 5, minHeight: 44, borderWidth: 1, paddingHorizontal: 12, justifyContent: 'center' },
  secondaryText: { fontSize: 13, fontWeight: '700' },
  primaryBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, minHeight: 60, paddingHorizontal: 12 },
  primaryText: { fontSize: 18, fontWeight: '800', letterSpacing: 0.4 },
  doneRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, minHeight: 56 },
  doneText: { fontSize: 16, fontWeight: '800' },
});
