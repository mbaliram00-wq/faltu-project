/**
 * InventoryScreen — restock queue. Low stock sorts first; the primary action
 * is a single +10 that shows per-row progress instead of blanking the list.
 */
import { useMemo } from 'react';
import { FlatList, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import type { FaltuTheme } from '@faltu/web-tokens/rn';
import type { StoreProduct } from '@faltu/api-client';
import { t, type Lang } from '../lib/strings';
import type { KitchenActions, KitchenState } from '../hooks/useKitchen';
import { EmptyState, ErrorState, Pill, SkeletonCard } from '../components/ui';

const LOW_STOCK_AT = 5;

export function InventoryScreen({
  state,
  actions,
  theme,
  lang,
}: {
  state: KitchenState;
  actions: KitchenActions;
  theme: FaltuTheme;
  lang: Lang;
}) {
  // Low stock first, then name — the restock queue, not the catalogue.
  const rows = useMemo(() => {
    return [...state.products].sort((a, b) => {
      const av = state.inventoryMap.get(String(a.id))?.available ?? 0;
      const bv = state.inventoryMap.get(String(b.id))?.available ?? 0;
      const aLow = av <= LOW_STOCK_AT ? 0 : 1;
      const bLow = bv <= LOW_STOCK_AT ? 0 : 1;
      if (aLow !== bLow) return aLow - bLow;
      return a.name.localeCompare(b.name);
    });
  }, [state.products, state.inventoryMap]);

  const firstLoad = state.loading.inventory && state.products.length === 0;
  if (firstLoad) {
    return (
      <View style={styles.wrap}>
        <SkeletonCard theme={theme} />
        <SkeletonCard theme={theme} />
      </View>
    );
  }

  if (state.errors.inventory && state.products.length === 0) {
    return (
      <ErrorState
        title={t('updateFailed', lang)}
        body={state.errors.inventory}
        theme={theme}
        lang={lang}
        onRetry={actions.refresh}
      />
    );
  }

  return (
    <FlatList
      data={rows}
      style={styles.list}
      contentContainerStyle={{ paddingBottom: 24 }}
      keyExtractor={(p: StoreProduct) => String(p.id)}
      accessibilityRole="list"
      accessibilityLabel={`Inventory, ${rows.length} products`}
      ListEmptyComponent={
        <EmptyState icon="package" title={t('noProducts', lang)} body={t('noProductsSub', lang)} theme={theme} />
      }
      renderItem={({ item }: { item: StoreProduct }) => {
        const inv = state.inventoryMap.get(String(item.id));
        const avail = inv?.available ?? 0;
        const low = avail <= LOW_STOCK_AT;
        const pending = state.restocking.has(String(item.id));
        return (
          <View
            style={[
              styles.row,
              {
                backgroundColor: theme.colors.surface,
                borderColor: theme.colors.border,
                borderRadius: theme.radius.md,
                padding: theme.space.sm,
              },
            ]}
          >
            <View style={styles.info}>
              <View style={styles.nameRow}>
                <Text style={[styles.name, { color: theme.colors.text }]} numberOfLines={2}>
                  {item.name}
                </Text>
                {low ? <Pill label={t('low', lang)} tone="warning" theme={theme} small /> : null}
              </View>
              <Text style={[styles.meta, { color: theme.colors.textMuted }]}>
                {t('available', lang)} {avail} · {t('reserved', lang)} {inv?.reserved ?? 0}
              </Text>
            </View>
            <TouchableOpacity
              style={[
                styles.action,
                {
                  backgroundColor: pending ? theme.colors.surfaceHigh : theme.colors.accent,
                  borderRadius: theme.radius.md,
                },
              ]}
              activeOpacity={0.8}
              disabled={pending}
              onPress={() => actions.restock(String(item.id))}
              accessibilityRole="button"
              accessibilityState={{ disabled: pending, busy: pending }}
              accessibilityLabel={`${t('restock', lang)} ${item.name}, plus 10`}
            >
              <Text
                style={[
                  styles.actionText,
                  { color: pending ? theme.colors.textSecondary : theme.colors.textOnAccent },
                ]}
              >
                {pending ? '…' : '+10'}
              </Text>
            </TouchableOpacity>
          </View>
        );
      }}
    />
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1 },
  list: { flex: 1 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: StyleSheet.hairlineWidth,
    marginBottom: 8,
  },
  info: { flex: 1 },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' },
  name: { fontSize: 15, fontWeight: '600', flexShrink: 1 },
  meta: { fontSize: 12, marginTop: 2, fontVariant: ['tabular-nums'] },
  action: { minHeight: 48, minWidth: 64, alignItems: 'center', justifyContent: 'center' },
  actionText: { fontSize: 16, fontWeight: '800' },
});
