/**
 * HomeScreen — active delivery first, availability otherwise (§5).
 *
 * The screen answers, in order: am I online, do I have a delivery, what is the
 * next action, where do I go. When there is no active delivery it does not fill
 * the space with cards — it shows availability and waits.
 */
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import type { FaltuTheme } from '@faltu/web-tokens/rn';
import type { Order } from '@faltu/api-client';
import type { RiderActions, RiderState } from '../hooks/useRider';
import { isActiveDelivery, availabilityLabel } from '../lib/delivery';
import { orderRef, plural } from '../lib/format';
import { t } from '../lib/strings';
import { ActiveDelivery } from './ActiveDelivery';
import { EmptyState, ErrorState, SectionHeader, SkeletonList, StatRow, toneColors } from '../components/ui';

export function HomeScreen({
  state,
  actions,
  theme,
  onOpenMaps,
}: {
  state: RiderState;
  actions: RiderActions;
  theme: FaltuTheme;
  onOpenMaps: (query: string) => void;
}) {
  const active = state.myOrders.find((o) => isActiveDelivery(String(o.status))) ?? null;

  const firstLoad = state.connected && state.lastLoadedAt == null && state.freshness !== 'OFFLINE';
  if (firstLoad) {
    return (
      <View style={styles.wrap}>
        <SkeletonList theme={theme} count={3} />
      </View>
    );
  }

  if (state.freshness === 'OFFLINE' && state.myOrders.length === 0) {
    return (
      <ErrorState
        title={t('offline')}
        body="The app could not reach dispatch, so your assignment list is unavailable."
        recovery="Check your network and retry. A delivery already confirmed by the server is not lost."
        theme={theme}
        onRetry={actions.refresh}
      />
    );
  }

  // An active delivery owns the screen (§4).
  if (active) {
    return <ActiveDelivery order={active} state={state} actions={actions} theme={theme} onOpenMaps={onOpenMaps} />;
  }

  const online = state.availability === 'online';
  const tc = toneColors(online ? 'success' : 'neutral', theme.colors);
  const today = state.myOrders.filter((o) => String(o.status) === 'DELIVERED').length;
  const openOffers = state.offers.length;

  return (
    <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
      {/* AM I ONLINE? — the first question, answered with the control itself. */}
      <View
        style={[styles.status, { backgroundColor: tc.bg, borderColor: tc.border, borderRadius: theme.radius.md }]}
        accessibilityLabel={`${availabilityLabel(state.availability)}`}
      >
        <Feather name={online ? 'radio' : 'wifi-off'} size={22} color={tc.fg} />
        <View style={styles.statusText}>
          <Text style={[styles.statusTitle, { color: tc.fg }]}>{availabilityLabel(state.availability)}</Text>
          <Text style={[styles.statusBody, { color: theme.colors.textSecondary }]}>
            {online
              ? 'Dispatch will send offers to this device.'
              : 'Turn on to receive deliveries.'}
          </Text>
        </View>
      </View>

      <TouchableOpacity
        style={[
          styles.toggle,
          {
            backgroundColor: online ? theme.colors.surface : theme.colors.accent,
            borderColor: online ? theme.colors.borderStrong : theme.colors.accent,
            borderRadius: theme.radius.md,
          },
        ]}
        activeOpacity={0.85}
        onPress={() => actions.setAvailability(online ? 'offline' : 'online')}
        accessibilityRole="switch"
        accessibilityState={{ checked: online }}
        accessibilityLabel={online ? t('goOffline') : t('goOnline')}
      >
        <Text style={[styles.toggleText, { color: online ? theme.colors.text : theme.colors.textOnAccent }]}>
          {online ? t('goOffline') : t('goOnline')}
        </Text>
      </TouchableOpacity>

      <Text style={[styles.note, { color: theme.colors.textMuted }]}>
        Availability is a setting on this device. There is no server endpoint that records a rider as on
        or off duty, so the app never claims dispatch confirmed it.
      </Text>

      {/* WHAT SHOULD I DO? — the next thing, or a calm wait. */}
      {openOffers > 0 ? (
        <View style={[styles.alert, { backgroundColor: theme.colors.accentSoft, borderColor: theme.colors.accent, borderRadius: theme.radius.md }]}>
          <Feather name="bell" size={16} color={theme.colors.accent} />
          <Text style={[styles.alertText, { color: theme.colors.accent }]}>
            {plural(openOffers, 'offer')} waiting in the {t('offers')} tab
          </Text>
        </View>
      ) : (
        <EmptyState
          icon="truck"
          title={t('noActiveDelivery')}
          body={online ? t('waitingForOffersSub') : t('noActiveDeliverySub')}
          theme={theme}
        />
      )}

      <SectionHeader title="Today" theme={theme} />
      <View style={[styles.facts, { backgroundColor: theme.colors.surface, borderColor: theme.colors.border, borderRadius: theme.radius.md }]}>
        <StatRow label={t('deliveredCount')} value={String(today)} theme={theme} />
        <StatRow label={t('offers')} value={String(openOffers)} tone={openOffers > 0 ? 'accent' : undefined} theme={theme} />
        <StatRow label={t('assigned')} value={String(state.myJobs.length)} theme={theme} last />
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1 },
  content: { paddingBottom: 28 },
  status: { flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 1, padding: 14, marginTop: 4 },
  statusText: { flex: 1, minWidth: 0 },
  statusTitle: { fontSize: 18, fontWeight: '800' },
  statusBody: { fontSize: 12, marginTop: 3, lineHeight: 17 },
  toggle: { minHeight: 60, borderWidth: 1, alignItems: 'center', justifyContent: 'center', marginTop: 10 },
  toggleText: { fontSize: 18, fontWeight: '800', letterSpacing: 0.4 },
  note: { fontSize: 11, lineHeight: 16, marginTop: 8 },
  alert: { flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1, padding: 12, marginTop: 14 },
  alertText: { fontSize: 14, fontWeight: '700', flexShrink: 1 },
  facts: { borderWidth: StyleSheet.hairlineWidth, paddingHorizontal: 12 },
});
