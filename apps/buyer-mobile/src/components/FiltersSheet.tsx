/**
 * FiltersSheet — sort + filter bottom sheet for Search and category listings.
 * Client-side over the loaded page (server has no filter params yet).
 */
import React, { useMemo, useState } from 'react';
import { Modal, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useTheme } from '../theme/ThemeProvider';
import { type, MIN_TAP_TARGET } from '../theme/type';

import { type SortKey, type Filters, DEFAULT_FILTERS } from '../utils/applyFilters';
export type { SortKey, Filters };
export { DEFAULT_FILTERS, applyFilters } from '../utils/applyFilters';

const SORTS: { key: SortKey; label: string }[] = [
  { key: 'relevance', label: 'Relevance' },
  { key: 'price_asc', label: 'Price: low to high' },
  { key: 'price_desc', label: 'Price: high to low' },
  { key: 'discount', label: 'Discount' },
  { key: 'rating', label: 'Rating' },
];

interface FiltersSheetProps {
  visible: boolean;
  filters: Filters;
  brands: string[];
  onApply: (filters: Filters) => void;
  onClose: () => void;
}

export function FiltersSheet({ visible, filters, brands, onApply, onClose }: FiltersSheetProps) {
  const { colors, radius, space } = useTheme();
  const [draft, setDraft] = useState<Filters>(filters);

  // Re-sync draft whenever the sheet opens.
  const [wasVisible, setWasVisible] = useState(false);
  if (visible && !wasVisible) {
    setWasVisible(true);
    setDraft(filters);
  } else if (!visible && wasVisible) {
    setWasVisible(false);
  }

  const pricePresets = useMemo(
    () => [
      { label: 'Under ₹50', value: 5000 },
      { label: 'Under ₹100', value: 10000 },
      { label: 'Under ₹300', value: 30000 },
      { label: 'Under ₹500', value: 50000 },
    ],
    [],
  );

  const chip = (label: string, active: boolean, onPress: () => void) => (
    <TouchableOpacity
      key={label}
      onPress={onPress}
      style={[
        styles.chip,
        {
          backgroundColor: active ? colors.accent : colors.surface,
          borderColor: active ? colors.accent : colors.border,
          borderRadius: radius.full,
        },
      ]}
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      accessibilityLabel={label}
    >
      <Text style={[type.label, { color: active ? colors.textOnAccent : colors.text }]}>{label}</Text>
    </TouchableOpacity>
  );

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={[styles.overlay, { backgroundColor: colors.scrim }]} accessibilityViewIsModal>
        <View style={[styles.sheet, { backgroundColor: colors.surface, borderColor: colors.border, borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl }]}>
          <View style={styles.header}>
            <Text style={[type.section, { color: colors.text }]}>Sort & filter</Text>
            <TouchableOpacity onPress={onClose} style={styles.closeBtn} accessibilityRole="button" accessibilityLabel="Close filters">
              <Feather name="x" size={18} color={colors.textMuted} />
            </TouchableOpacity>
          </View>

          <ScrollView contentContainerStyle={{ gap: space.md, paddingBottom: space.md }}>
            <View>
              <Text style={[type.label, { color: colors.textMuted, marginBottom: 6 }]}>Sort by</Text>
              <View style={styles.wrap}>
                {SORTS.map((s) => chip(s.label, draft.sort === s.key, () => setDraft({ ...draft, sort: s.key })))}
              </View>
            </View>

            <View>
              <Text style={[type.label, { color: colors.textMuted, marginBottom: 6 }]}>Preferences</Text>
              <View style={styles.wrap}>
                {chip('Veg only', draft.vegOnly, () => setDraft({ ...draft, vegOnly: !draft.vegOnly }))}
                {chip('In stock', draft.inStockOnly, () => setDraft({ ...draft, inStockOnly: !draft.inStockOnly }))}
                {[4, 3].map((r) => chip(`${r}★ & above`, draft.minRating === r, () => setDraft({ ...draft, minRating: draft.minRating === r ? null : r })))}
              </View>
            </View>

            <View>
              <Text style={[type.label, { color: colors.textMuted, marginBottom: 6 }]}>Price</Text>
              <View style={styles.wrap}>
                {pricePresets.map((p) =>
                  chip(p.label, draft.maxPricePaisa === p.value, () =>
                    setDraft({ ...draft, maxPricePaisa: draft.maxPricePaisa === p.value ? null : p.value }),
                  ),
                )}
              </View>
            </View>

            {brands.length > 0 ? (
              <View>
                <Text style={[type.label, { color: colors.textMuted, marginBottom: 6 }]}>Brand</Text>
                <View style={styles.wrap}>
                  {brands.slice(0, 12).map((b) =>
                    chip(b, draft.brands.includes(b), () =>
                      setDraft({
                        ...draft,
                        brands: draft.brands.includes(b) ? draft.brands.filter((x) => x !== b) : [...draft.brands, b],
                      }),
                    ),
                  )}
                </View>
              </View>
            ) : null}
          </ScrollView>

          <View style={[styles.footer, { borderTopColor: colors.border, gap: space.sm }]}>
            <TouchableOpacity
              onPress={() => setDraft(DEFAULT_FILTERS)}
              style={[styles.resetBtn, { borderColor: colors.border, borderRadius: radius.sm }]}
              accessibilityRole="button"
              accessibilityLabel="Reset filters"
            >
              <Text style={[type.label, { color: colors.textSecondary }]}>Reset</Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => { onApply(draft); onClose(); }}
              style={[styles.applyBtn, { backgroundColor: colors.accent, borderRadius: radius.sm }]}
              accessibilityRole="button"
              accessibilityLabel="Apply filters"
            >
              <Text style={[type.bodyStrong, { color: colors.textOnAccent }]}>Apply</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, justifyContent: 'flex-end' },
  sheet: { maxHeight: '82%', padding: 16, borderWidth: 1 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 },
  closeBtn: { width: MIN_TAP_TARGET, height: MIN_TAP_TARGET, alignItems: 'center', justifyContent: 'center', marginRight: -12 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { minHeight: 40, justifyContent: 'center', paddingHorizontal: 14, borderWidth: 1 },
  footer: { flexDirection: 'row', paddingTop: 12, borderTopWidth: 1, marginTop: 8 },
  resetBtn: { flex: 1, minHeight: MIN_TAP_TARGET + 4, alignItems: 'center', justifyContent: 'center', borderWidth: 1 },
  applyBtn: { flex: 2, minHeight: MIN_TAP_TARGET + 4, alignItems: 'center', justifyContent: 'center' },
});
