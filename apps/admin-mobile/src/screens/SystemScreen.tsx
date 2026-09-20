/**
 * SystemScreen — service health detail plus the global facility/SKU lookup.
 *
 * This is where a *system-wide* admin inspects infrastructure. Store inventory
 * restock is a facility-scope action and is marked as such (§26) — the boundary
 * against Manager/Partner surfaces is stated, not blurred.
 */
import { useState } from 'react';
import { ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import type { FaltuTheme } from '@faltu/web-tokens/rn';
import type { AdminActions, AdminState } from '../hooks/useAdmin';
import { shortId } from '../lib/format';
import { t } from '../lib/strings';
import { HealthPanel } from '../components/HealthPanel';
import { DataRow, EmptyState, Pill, ScopeBadge, SectionHeader, SkeletonList, toneColors } from '../components/ui';

export function SystemScreen({
  state,
  actions,
  theme,
}: {
  state: AdminState;
  actions: AdminActions;
  theme: FaltuTheme;
}) {
  const [storeQuery, setStoreQuery] = useState('');
  const [storeId, setStoreId] = useState('');

  return (
    <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
      <SectionHeader title={t('systemHealth')} theme={theme} />
      <HealthPanel snapshot={state.health} theme={theme} />

      <SectionHeader title="Surge zones" count={state.metrics?.topSurgeZones.length ?? 0} theme={theme} />
      {!state.metrics ? (
        <DataRow primary="Metrics unavailable" secondary="The /ops/metrics endpoint did not answer." theme={theme} />
      ) : state.metrics.topSurgeZones.length === 0 ? (
        <DataRow primary="No surge zones" secondary="Demand and supply are balanced across zones." theme={theme} />
      ) : (
        state.metrics.topSurgeZones.slice(0, 6).map((z) => (
          <DataRow
            key={String(z.cell)}
            theme={theme}
            primary={`Zone ${shortId(String(z.cell), 10)}`}
            secondary={`demand ${z.demand} · supply ${z.supply}`}
            accessibilityLabel={`Zone ${z.cell}, demand ${z.demand}, supply ${z.supply}, multiplier ${z.multiplier}`}
            right={<Pill label={`×${z.multiplier}`} tone={z.multiplier >= 2 ? 'warning' : 'neutral'} theme={theme} small />}
          />
        ))
      )}

      <SectionHeader title="Facilities" count={state.stores.length} theme={theme} />
      <View style={styles.searchRow}>
        <TextInput
          style={[styles.input, { borderColor: theme.colors.borderStrong, borderRadius: theme.radius.md, backgroundColor: theme.colors.surface, color: theme.colors.text }]}
          value={storeQuery}
          onChangeText={setStoreQuery}
          placeholder="Store name…"
          autoCapitalize="none"
          autoCorrect={false}
          placeholderTextColor={theme.colors.textMuted}
          accessibilityLabel="Search facilities by name"
          onSubmitEditing={() => actions.loadStores(storeQuery)}
          returnKeyType="search"
        />
        <TouchableOpacity
          style={[styles.searchBtn, { borderColor: theme.colors.borderStrong, borderRadius: theme.radius.md }]}
          activeOpacity={0.7}
          onPress={() => actions.loadStores(storeQuery)}
          accessibilityRole="button"
          accessibilityLabel={t('search')}
        >
          <Feather name="search" size={16} color={theme.colors.text} />
        </TouchableOpacity>
      </View>

      {state.loading.system && state.stores.length === 0 ? (
        <SkeletonList theme={theme} count={3} />
      ) : state.stores.length === 0 ? (
        <EmptyState
          icon="shopping-bag"
          title="No facilities"
          body="Search to list stores, or clear the query to load them all."
          theme={theme}
          actionLabel="Load all"
          onAction={() => actions.loadStores('')}
        />
      ) : (
        state.stores.slice(0, 12).map((s) => (
          <DataRow
            key={String(s.id)}
            theme={theme}
            primary={String(s.name ?? shortId(String(s.id)))}
            secondary={s.location ? String(s.location) : shortId(String(s.id))}
            meta={s.rating != null ? `rating ${s.rating}` : undefined}
            accessibilityLabel={`Facility ${s.name}`}
            right={<ScopeBadge scope="FACILITY" theme={theme} />}
            onPress={() => actions.loadInventory(String(s.id))}
          />
        ))
      )}

      <SectionHeader title="Inventory" theme={theme} />
      <View style={styles.scopeRow}>
        <ScopeBadge scope="FACILITY" theme={theme} />
        <Text style={[styles.scopeNote, { color: theme.colors.textMuted }]}>
          Restock affects one facility. Store ownership belongs to the Partner surface.
        </Text>
      </View>
      <View style={styles.searchRow}>
        <TextInput
          style={[styles.input, { borderColor: theme.colors.borderStrong, borderRadius: theme.radius.md, backgroundColor: theme.colors.surface, color: theme.colors.text }]}
          value={storeId}
          onChangeText={setStoreId}
          placeholder="Facility id…"
          autoCapitalize="none"
          autoCorrect={false}
          placeholderTextColor={theme.colors.textMuted}
          accessibilityLabel="Facility id"
          onSubmitEditing={() => actions.loadInventory(storeId)}
          returnKeyType="search"
        />
        <TouchableOpacity
          style={[styles.searchBtn, { borderColor: theme.colors.borderStrong, borderRadius: theme.radius.md }]}
          activeOpacity={0.7}
          onPress={() => actions.loadInventory(storeId)}
          accessibilityRole="button"
          accessibilityLabel="Load inventory"
        >
          <Feather name="list" size={16} color={theme.colors.text} />
        </TouchableOpacity>
      </View>

      {state.inventory.length === 0 ? (
        <EmptyState
          icon="list"
          title="No inventory loaded"
          body="Pick a facility above, or paste its id to inspect stock."
          theme={theme}
        />
      ) : (
        state.inventory.slice(0, 15).map((inv) => (
          <DataRow
            key={String(inv.productId)}
            theme={theme}
            primary={shortId(String(inv.productId))}
            secondary={`available ${inv.available} · reserved ${inv.reserved} · consumed ${inv.consumed ?? 0}`}
            tone={inv.available <= 5 ? 'warning' : undefined}
            accessibilityLabel={`Product ${shortId(String(inv.productId))}, ${inv.available} available`}
            right={
              <TouchableOpacity
                style={[styles.restockBtn, { borderColor: theme.colors.accent, borderRadius: theme.radius.sm }]}
                activeOpacity={0.7}
                onPress={() =>
                  actions.request(
                    'RESTOCK',
                    {
                      label: 'Product',
                      value: shortId(String(inv.productId)),
                      currentState: `${inv.available} available`,
                      proposed: `${inv.available + 10} available`,
                    },
                    () => actions.mutate.restock(state.inventoryStoreId, String(inv.productId), 10),
                  )
                }
                accessibilityRole="button"
                accessibilityLabel={`Restock ${shortId(String(inv.productId))} by 10`}
              >
                <Text style={[styles.restockText, { color: theme.colors.accent }]}>+10</Text>
              </TouchableOpacity>
            }
          />
        ))
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { paddingBottom: 28 },
  searchRow: { flexDirection: 'row', gap: 8, alignItems: 'center', marginBottom: 8 },
  input: { flex: 1, minHeight: 48, borderWidth: 1, paddingHorizontal: 12, fontSize: 14 },
  searchBtn: { minHeight: 48, minWidth: 48, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  restockBtn: { minHeight: 44, minWidth: 56, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  restockText: { fontSize: 14, fontWeight: '800' },
  scopeRow: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 8 },
  scopeNote: { fontSize: 11, flexShrink: 1 },
});
