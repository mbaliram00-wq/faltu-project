/**
 * ProfileScreen — rider identity, vehicle, welfare and support.
 *
 * Deliberately thin: a rider opens this to check their vehicle or reach
 * support, not to configure an app.
 */
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import type { FaltuTheme } from '@faltu/web-tokens/rn';
import type { RiderActions, RiderState } from '../hooks/useRider';
import { paisa, shortId } from '../lib/format';
import { t } from '../lib/strings';
import { Notice, SectionHeader, SkeletonList, StatRow, toneColors } from '../components/ui';

const VEHICLES = ['bike', 'scooter', 'car', 'bicycle'] as const;

export function ProfileScreen({
  state,
  actions,
  theme,
}: {
  state: RiderState;
  actions: RiderActions;
  theme: FaltuTheme;
}) {
  const firstLoad = state.connected && state.lastLoadedAt == null && state.freshness !== 'OFFLINE';
  if (firstLoad) {
    return (
      <View style={styles.wrap}>
        <SkeletonList theme={theme} count={3} />
      </View>
    );
  }

  return (
    <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
      <SectionHeader title="Rider" theme={theme} />
      <View style={[styles.card, { backgroundColor: theme.colors.surface, borderColor: theme.colors.border, borderRadius: theme.radius.md }]}>
        <StatRow label={t('riderId')} value={state.me?.sub ? shortId(String(state.me.sub), 12) : '—'} theme={theme} />
        <StatRow label={t('role')} value={String(state.me?.role ?? '—')} theme={theme} />
        <StatRow label={t('vehicle')} value={state.vehicle || 'Not set'} theme={theme} last />
      </View>

      <SectionHeader title={t('vehicle')} theme={theme} />
      <View style={styles.vehicles}>
        {VEHICLES.map((v) => {
          const selected = state.vehicle === v;
          const tc = toneColors(selected ? 'accent' : 'neutral', theme.colors);
          return (
            <TouchableOpacity
              key={v}
              style={[styles.vehicle, { borderColor: tc.border, backgroundColor: selected ? theme.colors.accent : theme.colors.surface, borderRadius: theme.radius.sm }]}
              activeOpacity={0.7}
              onPress={() => actions.setVehicle(v)}
              accessibilityRole="radio"
              accessibilityState={{ selected }}
              accessibilityLabel={v}
            >
              <Text style={[styles.vehicleText, { color: selected ? theme.colors.textOnAccent : theme.colors.text }]}>{v}</Text>
            </TouchableOpacity>
          );
        })}
      </View>
      <Text style={[styles.note, { color: theme.colors.textMuted }]}>
        Sent with each location ping so dispatch can match you to the right load.
      </Text>

      {state.welfare ? (
        <>
          <SectionHeader title={t('welfare')} theme={theme} />
          <View style={[styles.card, { backgroundColor: theme.colors.surface, borderColor: theme.colors.border, borderRadius: theme.radius.md }]}>
            <StatRow label="Rides" value={String(state.welfare.totalRides)} theme={theme} />
            <StatRow label="Welfare contribution" value={paisa(state.welfare.totalPaisa)} theme={theme} />
            {state.welfare.quarters.slice(0, 3).map((q, i) => (
              <StatRow
                key={q.quarter}
                label={q.quarter}
                value={`${q.rides} rides · ${paisa(q.feePaisa)}`}
                theme={theme}
                last={i === Math.min(2, state.welfare!.quarters.length - 1)}
              />
            ))}
          </View>
        </>
      ) : null}

      <SectionHeader title={t('support')} theme={theme} />
      <Notice icon="mail" title="support@faltu.app" body={t('supportHint')} theme={theme} />
      <Notice icon="info" title="What this app can do" body={t('capabilityNote')} theme={theme} />

      <TouchableOpacity
        style={[styles.disconnect, { borderColor: theme.colors.borderStrong, borderRadius: theme.radius.md }]}
        activeOpacity={0.7}
        onPress={actions.disconnect}
        accessibilityRole="button"
        accessibilityLabel={t('disconnect')}
      >
        <Feather name="log-out" size={15} color={theme.colors.text} />
        <Text style={[styles.disconnectText, { color: theme.colors.text }]}>{t('disconnect')}</Text>
      </TouchableOpacity>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1 },
  content: { paddingBottom: 28 },
  card: { borderWidth: StyleSheet.hairlineWidth, paddingHorizontal: 12 },
  vehicles: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  vehicle: { minHeight: 48, minWidth: 84, borderWidth: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12 },
  vehicleText: { fontSize: 14, fontWeight: '700' },
  note: { fontSize: 11, marginTop: 8, lineHeight: 16 },
  disconnect: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, minHeight: 52, borderWidth: 1, marginTop: 20 },
  disconnectText: { fontSize: 15, fontWeight: '700' },
});
