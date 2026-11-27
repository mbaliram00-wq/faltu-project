/**
 * StockScreen — the store's stock list.
 *
 * Replaces the old separate Catalog and Low Stock tabs, which showed the same
 * product list with the same stock numbers. One list, one filter, one search.
 *
 * TRUTHFULNESS: the catalogue is read-only through the partner API and exposes
 * stock quantity rather than an availability flag, so this screen manages stock
 * and says so rather than showing dead edit controls.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import type { FaltuTheme } from '@faltu/web-tokens/rn';
import type { StoreProduct } from '@faltu/api-client';
import { availableLookup, type PickerActions, type PickerState } from '../hooks/usePicker';
import { paisa } from '../lib/format';
import { presentPickerStockLevel } from '../lib/stock-presentation';
import { matchesStockProductSearch } from '../lib/stock-search';
import { t } from '../lib/strings';
import { FilterBar } from '../components/FilterBar';
import { EmptyState, SectionHeader, SkeletonList, toneColors, type Tone } from '../components/ui';

const LOW_STOCK_AT = 5;
const RESTOCK_QTY = 10;

type Band = 'OUT' | 'LOW' | 'OK';

const BAND_TONE: Record<Band, Tone> = { OUT: 'error', LOW: 'warning', OK: 'success' };
const BAND_LABEL: Record<Band, string> = { OUT: t('outOfStock'), LOW: t('lowStock'), OK: t('inStock') };

export function StockScreen({
  state,
  actions,
  theme,
}: {
  state: PickerState;
  actions: PickerActions;
  theme: FaltuTheme;
}) {
  const [query, setQuery] = useState('');
  const [band, setBand] = useState('');
  const previousStoreId = useRef(state.storeId);
  const availableOf = useMemo(() => availableLookup(state.inventory), [state.inventory]);

  useEffect(() => {
    if (previousStoreId.current === state.storeId) return;
    previousStoreId.current = state.storeId;
    setQuery('');
    setBand('');
  }, [state.storeId]);

  const counts = useMemo(() => {
    const c = { total: state.products.length, OUT: 0, LOW: 0, OK: 0 };
    if (!state.inventoryLoaded) return c;
    for (const p of state.products) {
      const level = presentPickerStockLevel(true, availableOf(String(p.id)), LOW_STOCK_AT);
      if (level.known) c[level.band] += 1;
    }
    return c;
  }, [state.products, availableOf, state.inventoryLoaded]);

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return state.products
      .filter((p) => {
        const level = presentPickerStockLevel(state.inventoryLoaded, availableOf(String(p.id)), LOW_STOCK_AT);
        if (state.inventoryLoaded && band && level.band !== band) return false;
        return matchesStockProductSearch(p, q);
      })
      // Restock queue order: out first, then low, then healthy.
      .sort((a, b) => {
        const rank = { OUT: 0, LOW: 1, OK: 2 };
        const aLevel = presentPickerStockLevel(state.inventoryLoaded, availableOf(String(a.id)), LOW_STOCK_AT);
        const bLevel = presentPickerStockLevel(state.inventoryLoaded, availableOf(String(b.id)), LOW_STOCK_AT);
        // Unknown levels sort after confirmed stock; they are never treated as OUT.
        const ra = aLevel.known ? rank[aLevel.band] : 3;
        const rb = bLevel.known ? rank[bLevel.band] : 3;
        if (ra !== rb) return ra - rb;
        return String(a.name).localeCompare(String(b.name));
      });
  }, [state.products, availableOf, band, query, state.inventoryLoaded]);

  const firstLoad = state.connected && state.lastLoadedAt == null && !state.errors.stock && !state.stockLevelsError && state.freshness !== 'OFFLINE';
  if (firstLoad) {
    return (
      <View style={styles.wrap}>
        <SkeletonList theme={theme} count={5} />
      </View>
    );
  }

  return (
    <FlatList
      data={rows}
      style={styles.wrap}
      contentContainerStyle={styles.content}
      keyExtractor={(p: StoreProduct) => String(p.id)}
      accessibilityRole="list"
      accessibilityLabel={`Stock, ${rows.length} items`}
      ListHeaderComponent={
        <View>
          {!state.inventoryLoaded ? (
            <View
              style={[styles.stockNotice, { backgroundColor: theme.colors.statusWarningSurface, borderColor: theme.colors.statusWarning, borderRadius: theme.radius.md }]}
              accessibilityRole="alert"
            >
              <Text style={[styles.noticeTitle, { color: theme.colors.statusWarning }]}>Stock levels not confirmed</Text>
              <Text style={[styles.noticeBody, { color: theme.colors.textSecondary }]}>
                {state.stockLevelsError ?? 'Inventory has not loaded for this session. Do not treat unknown quantities as zero.'}
              </Text>
              <TouchableOpacity onPress={actions.refresh} style={styles.retryTarget} disabled={state.refreshing} accessibilityRole="button" accessibilityState={{ disabled: state.refreshing, busy: state.refreshing }} accessibilityLabel="Retry stock refresh">
                <Text style={[styles.noticeAction, { color: theme.colors.accent }]}>Retry stock refresh</Text>
              </TouchableOpacity>
            </View>
          ) : state.stockLevelsError ? (
            <View
              style={[styles.stockNotice, { backgroundColor: theme.colors.statusWarningSurface, borderColor: theme.colors.statusWarning, borderRadius: theme.radius.md }]}
              accessibilityRole="alert"
            >
              <Text style={[styles.noticeTitle, { color: theme.colors.statusWarning }]}>Showing last confirmed stock</Text>
              <Text style={[styles.noticeBody, { color: theme.colors.textSecondary }]}>
                {state.stockLevelsError}. Stock changes are disabled until a refresh succeeds.
              </Text>
              <TouchableOpacity onPress={actions.refresh} style={styles.retryTarget} disabled={state.refreshing} accessibilityRole="button" accessibilityState={{ disabled: state.refreshing, busy: state.refreshing }} accessibilityLabel="Retry stock refresh">
                <Text style={[styles.noticeAction, { color: theme.colors.accent }]}>Retry stock refresh</Text>
              </TouchableOpacity>
            </View>
          ) : null}
          {state.errors.stock ? (
            <View
              style={[styles.stockNotice, { backgroundColor: theme.colors.statusInfoSurface, borderColor: theme.colors.statusInfo, borderRadius: theme.radius.md }]}
              accessibilityLiveRegion="polite"
            >
              <Text style={[styles.noticeTitle, { color: theme.colors.statusInfo }]}>Product list may be stale</Text>
              <Text style={[styles.noticeBody, { color: theme.colors.textSecondary }]}>{state.errors.stock}</Text>
            </View>
          ) : null}
          <View style={styles.searchRow}>
            <TextInput
              style={[styles.input, { borderColor: theme.colors.borderStrong, borderRadius: theme.radius.md, backgroundColor: theme.colors.surface, color: theme.colors.text }]}
              value={query}
              onChangeText={setQuery}
              placeholder={t('searchStock')}
              autoCapitalize="none"
              autoCorrect={false}
              placeholderTextColor={theme.colors.textMuted}
              accessibilityLabel={t('searchStock')}
              returnKeyType="search"
            />
            {query ? (
              <TouchableOpacity
                style={[styles.iconBtn, { borderColor: theme.colors.borderStrong, borderRadius: theme.radius.md }]}
                onPress={() => setQuery('')}
                accessibilityRole="button"
                accessibilityLabel="Clear search"
              >
                <Feather name="x" size={16} color={theme.colors.text} />
              </TouchableOpacity>
            ) : null}
          </View>

          {state.inventoryLoaded ? (
            <FilterBar
              options={[
                { value: '', label: t('allItems'), count: counts.total },
                { value: 'OUT', label: t('outOfStock'), count: counts.OUT },
                { value: 'LOW', label: t('lowStock'), count: counts.LOW },
                { value: 'OK', label: t('inStock'), count: counts.OK },
              ]}
              value={band}
              onChange={setBand}
              onClear={() => setBand('')}
              theme={theme}
              label={t('stock')}
            />
          ) : null}

          <SectionHeader title={t('stock')} count={rows.length} theme={theme} />
        </View>
      }
      ListEmptyComponent={
        state.refreshing ? <SkeletonList theme={theme} count={3} /> : state.products.length === 0 ? (
          state.errors.stock || state.stockLevelsError ? (
            <EmptyState icon="alert-triangle" title="Could not load stock" body={state.stockLevelsError ?? state.errors.stock ?? 'Refresh to retry.'} theme={theme} actionLabel="Retry" onAction={actions.refresh} />
          ) : (
            <EmptyState icon="list" title={t('noStock')} body={t('noStockSub')} theme={theme} />
          )
        ) : (
          <EmptyState
            icon="search"
            title={t('noSearchResults')}
            body={t('noSearchResultsSub')}
            theme={theme}
            actionLabel="Clear filters"
            onAction={() => {
              setQuery('');
              setBand('');
            }}
          />
        )
      }
      renderItem={({ item }: { item: StoreProduct }) => {
        const id = String(item.id);
        const level = presentPickerStockLevel(state.inventoryLoaded, availableOf(id), LOW_STOCK_AT);
        const b = level.band;
        const tc = toneColors(b ? BAND_TONE[b] : 'warning', theme.colors);
        const pending = state.restocking.has(id);
        const canRestock = level.known && !state.stockLevelsError && !pending;
        return (
          <View style={[styles.row, { backgroundColor: theme.colors.surface, borderColor: theme.colors.border, borderRadius: theme.radius.md }]}>
            <View style={styles.rowMain}>
              <Text style={[styles.name, { color: theme.colors.text }]} numberOfLines={2}>
                {item.name}
              </Text>
              <View style={styles.metaRow}>
                <Text style={[styles.price, { color: theme.colors.textSecondary }]}>{paisa(item.pricePaisa)}</Text>
                {item.category ? (
                  <Text style={[styles.category, { color: theme.colors.textMuted }]} numberOfLines={1}>
                    {item.category}
                  </Text>
                ) : null}
              </View>
              <View style={styles.bandRow}>
                <View style={[styles.dot, { backgroundColor: tc.fg }]} />
                <Text
                  style={[styles.bandText, { color: tc.fg }]}
                  accessibilityLabel={level.known ? `${BAND_LABEL[level.band]}, ${level.available} available` : 'Stock unavailable'}
                >
                  {level.known ? `${BAND_LABEL[level.band]} · ${level.available}` : 'Stock unavailable'}
                </Text>
              </View>
            </View>

            <TouchableOpacity
              style={[
                styles.restockBtn,
                {
                  borderColor: canRestock ? theme.colors.accent : theme.colors.border,
                  borderRadius: theme.radius.sm,
                  backgroundColor: pending ? theme.colors.surfaceHigh : 'transparent',
                },
              ]}
              activeOpacity={0.7}
              disabled={!canRestock}
              onPress={() => {
                if (!level.known || !canRestock) return;
                actions.request(
                  'RESTOCK',
                  { label: 'Item', value: String(item.name), currentState: `${level.available} on hand`, proposed: `${level.available + RESTOCK_QTY} on hand` },
                  () => actions.mutate.restock(id, RESTOCK_QTY),
                );
              }}
              accessibilityRole="button"
              accessibilityState={{ disabled: !canRestock, busy: pending }}
              accessibilityLabel={canRestock ? `${t('restock')} ${item.name} by ${RESTOCK_QTY}` : `Restock unavailable for ${item.name} until stock levels are confirmed`}
            >
              <Text style={[styles.restockText, { color: canRestock ? theme.colors.accent : theme.colors.textMuted }]}>{pending ? '…' : canRestock ? `+${RESTOCK_QTY}` : '—'}</Text>
            </TouchableOpacity>
          </View>
        );
      }}
      ListFooterComponent={
        state.products.length > 0 ? (
          <Text style={[styles.footer, { color: theme.colors.textMuted }]}>
            {state.inventoryLoaded
              ? `${counts.OUT} out · ${counts.LOW} low · ${counts.OK} in stock`
              : 'Stock totals unavailable until inventory loads'}
          </Text>
        ) : null
      }
    />
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1 },
  content: { paddingBottom: 28 },
  stockNotice: { borderWidth: 1, padding: 10, marginBottom: 10, gap: 4 },
  noticeTitle: { fontSize: 12, fontWeight: '800' },
  noticeBody: { fontSize: 12, lineHeight: 17 },
  retryTarget: { minHeight: 48, minWidth: 48, justifyContent: 'center' },
  noticeAction: { fontSize: 12, fontWeight: '800', textAlignVertical: 'center' },
  searchRow: { flexDirection: 'row', gap: 8, alignItems: 'center', marginTop: 4, marginBottom: 10 },
  input: { flex: 1, minHeight: 48, borderWidth: 1, paddingHorizontal: 12, fontSize: 14 },
  iconBtn: { minHeight: 48, minWidth: 48, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: StyleSheet.hairlineWidth, padding: 10, marginBottom: 8 },
  rowMain: { flex: 1, minWidth: 0 },
  name: { fontSize: 15, fontWeight: '700', lineHeight: 20 },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 3 },
  price: { fontSize: 13, fontWeight: '700', fontVariant: ['tabular-nums'] },
  category: { fontSize: 11, flexShrink: 1 },
  bandRow: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 4 },
  dot: { width: 7, height: 7, borderRadius: 4 },
  bandText: { fontSize: 12, fontWeight: '700', fontVariant: ['tabular-nums'] },
  restockBtn: { minHeight: 48, minWidth: 58, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  restockText: { fontSize: 15, fontWeight: '800' },
  footer: { textAlign: 'center', fontSize: 11, marginTop: 8, fontVariant: ['tabular-nums'] },
});
