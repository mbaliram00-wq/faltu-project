/**
 * FiltersSheet — sort + filter bottom sheet for Search and category listings.
 * Global Search sends these server-side (exact ordering + counts); store
 * listings apply them client-side over the loaded page.
 */
import React, { useMemo, useState } from 'react';
import { Modal, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useTheme } from '../theme/ThemeProvider';
import { useLocale } from '../i18n/LocaleProvider';
import { type, MIN_TAP_TARGET } from '../theme/type';

import { type SortKey, type Filters, DEFAULT_FILTERS } from '../utils/applyFilters';
export type { SortKey, Filters };
export { DEFAULT_FILTERS, applyFilters } from '../utils/applyFilters';

const SORTS: { key: SortKey; labelKey: string }[] = [
  { key: 'relevance', labelKey: 'filters.relevance' },
  { key: 'price_asc', labelKey: 'filters.priceLowHigh' },
  { key: 'price_desc', labelKey: 'filters.priceHighLow' },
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
  const { t } = useLocale();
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
    () => [50, 100, 300, 500].map((amount) => ({
      label: t('filters.underAmount').replace('{amount}', String(amount)),
      value: amount * 100,
    })),
    [t],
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
      <Text style={[type.label, { color: active ? colors.textOnAccentPrimary : colors.text }]}>{label}</Text>
    </TouchableOpacity>
  );

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={[styles.overlay, { backgroundColor: colors.scrim }]} accessibilityViewIsModal>
        <View style={[styles.sheet, { backgroundColor: colors.surface, borderColor: colors.border, borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl }]}>
          <View style={styles.header}>
            <Text style={[type.section, { color: colors.text }]}>{t('search.sortAndFilter')}</Text>
            <TouchableOpacity onPress={onClose} style={styles.closeBtn} accessibilityRole="button" accessibilityLabel={t('category.closeFilters')}>
              <Feather name="x" size={18} color={colors.textMuted} />
            </TouchableOpacity>
          </View>

          <ScrollView contentContainerStyle={{ gap: space.md, paddingBottom: space.md }}>
            <View>
              <Text style={[type.label, { color: colors.textMuted, marginBottom: 6 }]}>{t('filters.sortBy')}</Text>
              <View style={styles.wrap}>
                {SORTS.map((s) => chip(t(s.labelKey), draft.sort === s.key, () => setDraft({ ...draft, sort: s.key })))}
              </View>
            </View>

            <View>
              <Text style={[type.label, { color: colors.textMuted, marginBottom: 6 }]}>{t('filters.preferences')}</Text>
              <View style={styles.wrap}>
                {chip(t('filters.inStock'), draft.inStockOnly, () => setDraft({ ...draft, inStockOnly: !draft.inStockOnly }))}
              </View>
            </View>

            <View>
              <Text style={[type.label, { color: colors.textMuted, marginBottom: 6 }]}>{t('filters.price')}</Text>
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
                <Text style={[type.label, { color: colors.textMuted, marginBottom: 6 }]}>{t('filters.brand')}</Text>
                <View style={styles.wrap}>
                  {brands.slice(0, 12).map((b) =>
                    chip(b, draft.brands.includes(b), () =>
                      setDraft({
                        ...draft,
                        // Radio: one brand at a time (server filter is single-valued).
                        brands: draft.brands.includes(b) ? [] : [b],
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
              accessibilityLabel={t('category.resetFilters')}
            >
              <Text style={[type.label, { color: colors.textSecondary }]}>{t('category.resetFilters')}</Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => { onApply(draft); onClose(); }}
              style={[styles.applyBtn, { backgroundColor: colors.accent, borderRadius: radius.sm }]}
              accessibilityRole="button"
              accessibilityLabel={t('category.applyFilters')}
            >
              <Text style={[type.bodyStrong, { color: colors.textOnAccentPrimary }]}>{t('filters.apply')}</Text>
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
