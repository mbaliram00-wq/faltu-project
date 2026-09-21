/**
 * ConfigScreen — the configuration center (§18, §19).
 *
 * Typed controls, not raw JSON. Every row states its scope, and a platform-wide
 * change is marked GLOBAL so an admin can never mistake it for a facility tweak.
 * Changes route through the confirmation sheet, which spells out the blast
 * radius before the request is sent.
 */
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import type { FaltuTheme } from '@faltu/web-tokens/rn';
import type { AdminActions, AdminState } from '../hooks/useAdmin';
import { paisa } from '../lib/format';
import { t } from '../lib/strings';
import { DataRow, EmptyState, Pill, ScopeBadge, SectionHeader, SkeletonList, toneColors } from '../components/ui';

export function ConfigScreen({
  state,
  actions,
  theme,
}: {
  state: AdminState;
  actions: AdminActions;
  theme: FaltuTheme;
}) {
  const loading = state.loading.config && state.flags.length === 0;

  return (
    <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
      <View style={styles.scopeRow}>
        <ScopeBadge scope="GLOBAL" theme={theme} />
        <Text style={[styles.scopeNote, { color: theme.colors.textMuted }]}>
          Changes here affect every city and facility.
        </Text>
      </View>

      <SectionHeader title="Feature flags" count={state.flags.length} theme={theme} />
      {loading ? (
        <SkeletonList theme={theme} count={3} />
      ) : state.flags.length === 0 ? (
        <EmptyState
          icon="toggle-right"
          title={t('emptyFlags')}
          body={t('emptyFlagsSub')}
          theme={theme}
          actionLabel={t('refresh')}
          onAction={() => actions.loadSurface('config')}
        />
      ) : (
        state.flags.map((f) => (
          <FlagRow
            key={f.key}
            flagKey={String(f.key)}
            description={f.description ?? undefined}
            enabled={!!f.enabled}
            theme={theme}
            onToggle={() =>
              actions.request(
                f.enabled ? 'FLAG_DISABLE' : 'FLAG_ENABLE',
                {
                  label: 'Flag',
                  value: String(f.key),
                  currentState: f.enabled ? 'Enabled' : 'Disabled',
                  proposed: f.enabled ? 'Disabled' : 'Enabled',
                },
                () => actions.mutate.setFlagEnabled(String(f.key), !f.enabled),
              )
            }
          />
        ))
      )}

      <SectionHeader title="Cities" count={state.cities.length} theme={theme} />
      {state.cities.length === 0 ? (
        <EmptyState
          icon="map"
          title="No cities loaded"
          body="City configuration drives delivery fees, SLAs and serviceability."
          theme={theme}
          actionLabel={t('refresh')}
          onAction={() => actions.loadSurface('config')}
        />
      ) : (
        state.cities.map((c) => (
          <DataRow
            key={String(c.slug)}
            theme={theme}
            primary={String(c.slug)}
            secondary={`fee ${paisa(c.deliveryFeePaisa)} · SLA ${c.slaMinutes} min · radius ${c.radiusKm} km`}
            accessibilityLabel={`City ${c.slug}, delivery fee ${paisa(c.deliveryFeePaisa)}, SLA ${c.slaMinutes} minutes`}
            right={<ScopeBadge scope="CITY" theme={theme} />}
          />
        ))
      )}

      <SectionHeader title="Promos" count={state.promos.length} theme={theme} />
      {state.promos.length === 0 ? (
        <EmptyState
          icon="tag"
          title="No promos loaded"
          body="Active and disabled promo codes appear here."
          theme={theme}
          actionLabel={t('refresh')}
          onAction={() => actions.loadSurface('config')}
        />
      ) : (
        state.promos.map((p) => (
          <DataRow
            key={String(p.code)}
            theme={theme}
            primary={String(p.code)}
            secondary={`${String(p.kind)} · ${p.discountPaisa != null ? paisa(p.discountPaisa) : p.discountPercent != null ? `${p.discountPercent}%` : '—'}`}
            accessibilityLabel={`Promo ${p.code}, ${p.enabled ? 'enabled' : 'disabled'}`}
            right={
              <View style={styles.rightGroup}>
                <Pill label={p.enabled ? 'ON' : 'OFF'} tone={p.enabled ? 'success' : 'neutral'} theme={theme} small />
                <ToggleButton
                  label={p.enabled ? 'Disable' : 'Enable'}
                  destructive={p.enabled}
                  theme={theme}
                  onPress={() =>
                    actions.request(
                      p.enabled ? 'PROMO_DISABLE' : 'PROMO_ENABLE',
                      {
                        label: 'Promo',
                        value: String(p.code),
                        currentState: p.enabled ? 'Redeemable' : 'Disabled',
                        proposed: p.enabled ? 'Disabled' : 'Redeemable',
                      },
                      () => actions.mutate.setPromoEnabled(String(p.code), !p.enabled),
                    )
                  }
                />
              </View>
            }
          />
        ))
      )}
    </ScrollView>
  );
}

function FlagRow({
  flagKey,
  description,
  enabled,
  theme,
  onToggle,
}: {
  flagKey: string;
  description?: string;
  enabled: boolean;
  theme: FaltuTheme;
  onToggle: () => void;
}) {
  return (
    <DataRow
      theme={theme}
      primary={flagKey}
      secondary={description}
      meta={enabled ? 'On for its rollout scope' : 'Off for all users'}
      accessibilityLabel={`Flag ${flagKey}, ${enabled ? 'enabled' : 'disabled'}`}
      right={
        <View style={styles.rightGroup}>
          <Pill label={enabled ? 'ON' : 'OFF'} tone={enabled ? 'success' : 'neutral'} theme={theme} small />
          <ToggleButton label={enabled ? 'Disable' : 'Enable'} destructive={enabled} theme={theme} onPress={onToggle} />
        </View>
      }
    />
  );
}

/**
 * A typed control (§18). Destructive direction is outlined in the danger tone;
 * the enable direction uses the primary accent. Never a bare one-tap toggle.
 */
function ToggleButton({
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
  const tc = toneColors(destructive ? 'error' : 'accent', theme.colors);
  return (
    <TouchableOpacity
      style={[styles.toggle, { borderColor: tc.border, borderRadius: theme.radius.sm }]}
      activeOpacity={0.7}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
    >
      <Text style={[styles.toggleText, { color: tc.fg }]}>{label}</Text>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  content: { paddingBottom: 28 },
  scopeRow: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginTop: 4 },
  scopeNote: { fontSize: 11, flexShrink: 1 },
  rightGroup: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  toggle: { minHeight: 44, minWidth: 76, borderWidth: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 10 },
  toggleText: { fontSize: 13, fontWeight: '800' },
});
