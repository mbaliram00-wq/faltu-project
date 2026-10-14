/**
 * ProfileScreen — who the picker is and which store they are working.
 *
 * Deliberately thin: a picker opens this to confirm the store, not to configure
 * the app.
 */
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import type { FaltuTheme } from '@faltu/web-tokens/rn';
import { availableLookup, type PickerState } from '../hooks/usePicker';
import { shortId } from '../lib/format';
import { t } from '../lib/strings';
import { SectionHeader, SkeletonList, StatRow } from '../components/ui';

export function ProfileScreen({ state, theme }: { state: PickerState; theme: FaltuTheme }) {
  const firstLoad = state.connected && state.lastLoadedAt == null && state.freshness !== 'OFFLINE';
  if (firstLoad) {
    return (
      <View style={styles.wrap}>
        <SkeletonList theme={theme} count={3} />
      </View>
    );
  }

  const availableOf = availableLookup(state.inventory);
  const totalStock = state.products.reduce((sum, p) => sum + availableOf(String(p.id)), 0);
  const lowCount = state.products.filter((p) => availableOf(String(p.id)) <= 5).length;
  const barcodedCount = state.products.filter((p) => p.barcode).length;

  return (
    <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
      <View style={styles.header}>
        <View style={[styles.avatar, { backgroundColor: theme.colors.accent }]}>
          <Feather name="user" size={28} color={theme.colors.textOnAccent} />
        </View>
        <View style={styles.headerText}>
          <Text style={[styles.name, { color: theme.colors.text }]} numberOfLines={1}>
            {String(state.me?.sub ? shortId(String(state.me.sub), 12) : '—')}
          </Text>
          <Text style={[styles.muted, { color: theme.colors.textMuted }]}>{t('role')}: {String(state.me?.role ?? '—')}</Text>
        </View>
      </View>

      <SectionHeader title={t('storeLabel')} theme={theme} />
      <View style={[styles.card, { backgroundColor: theme.colors.surface, borderColor: theme.colors.border, borderRadius: theme.radius.md }]}>
        <StatRow label="Store" value={String(state.store?.name ?? '—')} theme={theme} />
        <StatRow label={t('storeId')} value={shortId(state.storeId, 12)} theme={theme} />
        <StatRow label={t('totalStock')} value={`${totalStock}`} hint="units on hand" theme={theme} />
        <StatRow label={t('lowStock')} value={String(lowCount)} tone={lowCount > 0 ? 'warning' : undefined} theme={theme} last />
      </View>

      {/*
          States what this build can actually do, from the catalogue it loaded —
          not a fixed claim. A store with no barcodes gets the honest answer.
        */}
      <SectionHeader title="Capabilities" theme={theme} />
      <StatRow
        label={t('scannableItems')}
        value={`${barcodedCount}/${state.products.length}`}
        hint={t('confirmRest')}
        theme={theme}
        last
      />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1 },
  content: { paddingBottom: 28 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 8 },
  avatar: { width: 56, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center' },
  headerText: { flex: 1, minWidth: 0 },
  name: { fontSize: 18, fontWeight: '800' },
  muted: { fontSize: 12, marginTop: 3 },
  card: { borderWidth: StyleSheet.hairlineWidth, paddingHorizontal: 12 },
});
