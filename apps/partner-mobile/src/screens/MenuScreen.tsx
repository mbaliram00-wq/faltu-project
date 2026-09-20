/**
 * MenuScreen — the merchant catalogue and its stock.
 *
 * TRUTHFULNESS: the partner API exposes the catalogue read-only plus a stock
 * restock endpoint. There is no product write endpoint and no availability
 * flag, so this screen manages *stock* and says plainly that item editing is
 * not available here rather than showing dead edit buttons.
 *
 * The frequent action is one tap; bulk restock exists because the per-item
 * endpoint does — it is a real sequence of calls, not a simulated batch.
 */
import { useMemo, useState } from 'react';
import { FlatList, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import type { FaltuTheme } from '@faltu/web-tokens/rn';
import type { StoreProduct } from '@faltu/api-client';
import { availableOf, type PartnerActions, type PartnerState } from '../hooks/usePartner';
import {
  matchesQuery,
  needsRestock,
  sortForRestock,
  stockBand,
  stockCounts,
  stockLabel,
} from '../lib/catalog';
import { paisa, plural, shortId } from '../lib/format';
import { t } from '../lib/strings';
import { FilterBar } from '../components/FilterBar';
import { EmptyState, Pill, SectionHeader, SkeletonList, toneColors, type Tone } from '../components/ui';

const BAND_TONE: Record<string, Tone> = { OUT: 'error', LOW: 'warning', OK: 'success' };
const SMALL_QTY = 10;
const LARGE_QTY = 50;

export function MenuScreen({
  state,
  actions,
  theme,
}: {
  state: PartnerState;
  actions: PartnerActions;
  theme: FaltuTheme;
}) {
  const [query, setQuery] = useState('');
  const [band, setBand] = useState('');
  const [selectMode, setSelectMode] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(() => new Set());

  const available = availableOf(state.inventory);
  const counts = stockCounts(state.products, available);
  const restockQueue = useMemo(() => needsRestock(state.products, available), [state.products, available]);

  const options = [
    { value: '', label: t('allItems'), count: counts.total },
    { value: 'OUT', label: t('outOfStock'), count: counts.out },
    { value: 'LOW', label: t('lowStock'), count: counts.low },
    { value: 'OK', label: t('inStock'), count: counts.ok },
  ];

  const rows = useMemo(() => {
    const ordered = sortForRestock(state.products, available);
    return ordered.filter((p) => {
      if (band && stockBand(available(String(p.id))) !== band) return false;
      return matchesQuery(p, query);
    });
  }, [state.products, available, band, query]);

  const toggle = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const exitSelect = () => {
    setSelectMode(false);
    setSelected(new Set());
  };

  const firstLoad = state.connected && state.lastLoadedAt == null && state.freshness !== 'OFFLINE';
  if (firstLoad) {
    return (
      <View style={styles.wrap}>
        <SkeletonList theme={theme} count={5} />
      </View>
    );
  }

  return (
    <View style={styles.wrap}>
      <FlatList
        data={rows}
        style={styles.wrap}
        contentContainerStyle={[styles.content, selectMode && styles.contentWithBar]}
        keyExtractor={(p: StoreProduct) => String(p.id)}
        accessibilityRole="list"
        accessibilityLabel={`Menu, ${rows.length} items`}
        ListHeaderComponent={
          <View>
            <View style={styles.searchRow}>
              <TextInput
                style={[
                  styles.input,
                  {
                    borderColor: theme.colors.borderStrong,
                    borderRadius: theme.radius.md,
                    backgroundColor: theme.colors.surface,
                    color: theme.colors.text,
                  },
                ]}
                value={query}
                onChangeText={setQuery}
                placeholder={t('searchMenu')}
                autoCapitalize="none"
                autoCorrect={false}
                placeholderTextColor={theme.colors.textMuted}
                accessibilityLabel={t('searchMenu')}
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

            <FilterBar
              options={options}
              value={band}
              onChange={setBand}
              onClear={() => setBand('')}
              theme={theme}
              label={t('status')}
            />

            {/* Bulk restock is offered only when there is a queue to work. */}
            {restockQueue.length > 0 ? (
              <View style={styles.bulkRow}>
                {selectMode ? (
                  <>
                    <TouchableOpacity
                      style={[styles.bulkBtn, { borderColor: theme.colors.borderStrong, borderRadius: theme.radius.md }]}
                      activeOpacity={0.7}
                      onPress={() => setSelected(new Set(restockQueue.map((p) => String(p.id))))}
                      accessibilityRole="button"
                      accessibilityLabel={`Select all ${restockQueue.length} items needing restock`}
                    >
                      <Text style={[styles.bulkText, { color: theme.colors.text }]}>
                        Select all {restockQueue.length}
                      </Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[styles.bulkBtn, { borderColor: theme.colors.borderStrong, borderRadius: theme.radius.md }]}
                      activeOpacity={0.7}
                      onPress={exitSelect}
                      accessibilityRole="button"
                      accessibilityLabel="Cancel selection"
                    >
                      <Text style={[styles.bulkText, { color: theme.colors.text }]}>{t('cancel')}</Text>
                    </TouchableOpacity>
                  </>
                ) : (
                  <TouchableOpacity
                    style={[styles.bulkBtn, { borderColor: theme.colors.accent, borderRadius: theme.radius.md }]}
                    activeOpacity={0.7}
                    onPress={() => setSelectMode(true)}
                    accessibilityRole="button"
                    accessibilityLabel={`Restock several items. ${restockQueue.length} need attention.`}
                  >
                    <Feather name="check-square" size={14} color={theme.colors.accent} />
                    <Text style={[styles.bulkText, { color: theme.colors.accent }]}>
                      Restock several ({restockQueue.length})
                    </Text>
                  </TouchableOpacity>
                )}
              </View>
            ) : null}

            <View style={[styles.notice, { backgroundColor: theme.colors.statusInfoSurface, borderColor: theme.colors.border, borderRadius: theme.radius.sm }]}>
              <Feather name="info" size={13} color={theme.colors.statusInfo} />
              <View style={styles.noticeText}>
                <Text style={[styles.noticeTitle, { color: theme.colors.textSecondary }]}>{t('catalogReadOnly')}</Text>
                <Text style={[styles.noticeBody, { color: theme.colors.textMuted }]}>{t('catalogReadOnlySub')}</Text>
              </View>
            </View>

            <SectionHeader title={t('menu')} count={rows.length} theme={theme} />
          </View>
        }
        ListEmptyComponent={
          state.products.length === 0 ? (
            <EmptyState icon="list" title={t('noMenu')} body={t('noMenuSub')} theme={theme} />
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
          const avail = available(id);
          const itemBand = stockBand(avail);
          const tone = BAND_TONE[itemBand] ?? 'neutral';
          const pending = state.restocking.has(id);
          const tc = toneColors(tone, theme.colors);
          const isSelected = selected.has(id);

          return (
            <View
              style={[
                styles.row,
                {
                  backgroundColor: isSelected ? theme.colors.accentSoft : theme.colors.surface,
                  borderColor: isSelected ? theme.colors.accent : theme.colors.border,
                  borderRadius: theme.radius.md,
                },
              ]}
            >
              {selectMode ? (
                <TouchableOpacity
                  style={[styles.check, { borderColor: isSelected ? theme.colors.accent : theme.colors.borderStrong, borderRadius: theme.radius.xs, backgroundColor: isSelected ? theme.colors.accent : 'transparent' }]}
                  onPress={() => toggle(id)}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: isSelected }}
                  accessibilityLabel={`${item.name}, ${isSelected ? 'selected' : 'not selected'}`}
                >
                  {isSelected ? <Feather name="check" size={14} color={theme.colors.textOnAccent} /> : null}
                </TouchableOpacity>
              ) : null}

              <View style={styles.rowMain}>
                <Text style={[styles.name, { color: theme.colors.text }]} numberOfLines={2}>
                  {item.name}
                </Text>
                <View style={styles.metaRow}>
                  <Text style={[styles.price, { color: theme.colors.textSecondary }]}>{paisa(item.pricePaisa)}</Text>
                  {item.category ? (
                    <Text style={[styles.cat, { color: theme.colors.textMuted }]} numberOfLines={1}>
                      {item.category}
                    </Text>
                  ) : null}
                </View>
                <View style={styles.bandRow}>
                  <View style={[styles.bandDot, { backgroundColor: tc.fg }]} />
                  <Text style={[styles.bandText, { color: tc.fg }]} accessibilityLabel={`${stockLabel(itemBand)}, ${avail} available`}>
                    {stockLabel(itemBand)} · {avail}
                  </Text>
                </View>
              </View>

              {!selectMode ? (
                <View style={styles.qtyGroup}>
                  {[SMALL_QTY, LARGE_QTY].map((qty) => (
                    <TouchableOpacity
                      key={qty}
                      style={[
                        styles.restockBtn,
                        {
                          borderColor: theme.colors.accent,
                          borderRadius: theme.radius.sm,
                          backgroundColor: pending ? theme.colors.surfaceHigh : 'transparent',
                        },
                      ]}
                      activeOpacity={0.7}
                      disabled={pending}
                      onPress={() =>
                        actions.request(
                          'RESTOCK',
                          {
                            label: 'Item',
                            value: String(item.name),
                            currentState: `${avail} available`,
                            proposed: `${avail + qty} available`,
                          },
                          () => actions.mutate.restock(id, qty),
                        )
                      }
                      accessibilityRole="button"
                      accessibilityState={{ disabled: pending, busy: pending }}
                      accessibilityLabel={`Restock ${item.name} by ${qty}`}
                    >
                      <Text style={[styles.restockText, { color: theme.colors.accent }]}>{pending ? '…' : `+${qty}`}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              ) : null}
            </View>
          );
        }}
        ListFooterComponent={
          state.products.length > 0 ? (
            <Text style={[styles.footer, { color: theme.colors.textMuted }]}>
              {counts.out} out · {counts.low} low · {counts.ok} in stock
            </Text>
          ) : null
        }
      />

      {/* Sticky bulk bar — stays in thumb reach while the list scrolls. */}
      {selectMode ? (
        <View
          style={[
            styles.bulkBar,
            { backgroundColor: theme.colors.surfaceHighest, borderTopColor: theme.colors.border },
          ]}
        >
          <Text style={[styles.bulkCount, { color: theme.colors.text }]}>
            {plural(selected.size, 'item')} selected
          </Text>
          <TouchableOpacity
            style={[
              styles.bulkAction,
              {
                backgroundColor: selected.size === 0 ? theme.colors.surfaceHigh : theme.colors.accent,
                borderRadius: theme.radius.md,
              },
            ]}
            activeOpacity={0.8}
            disabled={selected.size === 0}
            onPress={() =>
              actions.request(
                'RESTOCK_BULK',
                {
                  label: 'Items',
                  value: `${plural(selected.size, 'item')} selected`,
                  currentState: 'Low or out of stock',
                  proposed: `+${SMALL_QTY} each`,
                },
                () =>
                  actions.mutate.restockMany(
                    [...selected].map((productId) => ({ productId, quantity: SMALL_QTY })),
                  ),
              )
            }
            accessibilityRole="button"
            accessibilityState={{ disabled: selected.size === 0 }}
            accessibilityLabel={`Restock ${selected.size} selected items by ${SMALL_QTY} each`}
          >
            <Text
              style={[
                styles.bulkActionText,
                { color: selected.size === 0 ? theme.colors.textMuted : theme.colors.textOnAccent },
              ]}
            >
              Restock +{SMALL_QTY}
            </Text>
          </TouchableOpacity>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1 },
  content: { paddingBottom: 28 },
  contentWithBar: { paddingBottom: 96 },
  searchRow: { flexDirection: 'row', gap: 8, alignItems: 'center', marginTop: 4, marginBottom: 10 },
  input: { flex: 1, minHeight: 48, borderWidth: 1, paddingHorizontal: 12, fontSize: 14 },
  iconBtn: { minHeight: 48, minWidth: 48, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  bulkRow: { flexDirection: 'row', gap: 8, marginBottom: 8, flexWrap: 'wrap' },
  bulkBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 44,
    paddingHorizontal: 12,
    borderWidth: 1,
  },
  bulkText: { fontSize: 13, fontWeight: '700' },
  notice: { flexDirection: 'row', gap: 8, borderWidth: 1, padding: 10, marginTop: 4 },
  noticeText: { flex: 1, minWidth: 0 },
  noticeTitle: { fontSize: 12, fontWeight: '700' },
  noticeBody: { fontSize: 11, marginTop: 2, lineHeight: 15 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 10,
    marginBottom: 8,
  },
  check: { width: 26, height: 26, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  rowMain: { flex: 1, minWidth: 0 },
  name: { fontSize: 15, fontWeight: '600', lineHeight: 20 },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 3 },
  price: { fontSize: 13, fontWeight: '700', fontVariant: ['tabular-nums'] },
  cat: { fontSize: 11, flexShrink: 1 },
  bandRow: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 4 },
  bandDot: { width: 7, height: 7, borderRadius: 4 },
  bandText: { fontSize: 11, fontWeight: '700' },
  qtyGroup: { flexDirection: 'row', gap: 6 },
  restockBtn: { minHeight: 48, minWidth: 52, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  restockText: { fontSize: 14, fontWeight: '800' },
  footer: { textAlign: 'center', fontSize: 11, marginTop: 8, fontVariant: ['tabular-nums'] },
  bulkBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  bulkCount: { fontSize: 13, fontWeight: '700' },
  bulkAction: { minHeight: 48, minWidth: 140, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16 },
  bulkActionText: { fontSize: 15, fontWeight: '800' },
});
