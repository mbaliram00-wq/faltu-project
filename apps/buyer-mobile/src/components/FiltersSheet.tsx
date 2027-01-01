/**
 * FiltersSheet — sort + filter bottom sheet for Search and category listings.
 * Global Search sends these server-side (exact ordering + counts); store
 * listings apply them client-side over the loaded page.
 */
import React, { useMemo, useState } from 'react';
import { Modal, ScrollView, StyleSheet, Text, TouchableOpacity, useWindowDimensions, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../theme/ThemeProvider';
import { useLocale } from '../i18n/LocaleProvider';
import { useReducedMotion } from '../hooks/useReducedMotion';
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
  const reduceMotion = useReducedMotion();
  const { width, fontScale } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const compact = width <= 360 || fontScale >= 1.3;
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

  // A server-filtered page can omit the currently selected brand.
  const visibleBrands = useMemo(() => [...new Set([...draft.brands, ...brands])].slice(0, 12), [draft.brands, brands]);

  const chip = (label: string, active: boolean, onPress: () => void, role: 'radio' | 'checkbox') => (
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
      accessibilityRole={role}
      accessibilityState={role === 'radio' ? { selected: active, checked: active } : { checked: active }}
      accessibilityLabel={label}
    >
      <Text style={[type.label, { color: active ? colors.textOnAccentPrimary : colors.text }]}>{label}</Text>
    </TouchableOpacity>
  );

  return (
    <Modal visible={visible} transparent animationType={reduceMotion ? 'none' : 'slide'} onRequestClose={onClose}>
      <View style={[styles.overlay, { backgroundColor: colors.scrim }]} accessibilityViewIsModal>
        <View style={[styles.sheet, { backgroundColor: colors.surface, borderColor: colors.border, borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl, paddingBottom: Math.max(insets.bottom, 16) }]}>
          <View style={styles.header}>
            <Text style={[type.section, { color: colors.text, flex: 1 }]} accessibilityRole="header">{t('search.sortAndFilter')}</Text>
            <TouchableOpacity onPress={onClose} style={styles.closeBtn} accessibilityRole="button" accessibilityLabel={t('category.closeFilters')}>
              <Feather name="x" size={18} color={colors.textMuted}  importantForAccessibility="no" />
            </TouchableOpacity>
          </View>

          <ScrollView style={{ flexShrink: 1 }} contentContainerStyle={{ gap: space.md, paddingBottom: space.md }} keyboardShouldPersistTaps="handled">
            <View>
              <Text style={[type.label, { color: colors.textMuted, marginBottom: 6 }]}>{t('filters.sortBy')}</Text>
              <View style={styles.wrap}>
                {SORTS.map((s) => chip(t(s.labelKey), draft.sort === s.key, () => setDraft((prev) => ({ ...prev, sort: s.key })), 'radio'))}
              </View>
            </View>

            <View>
              <Text style={[type.label, { color: colors.textMuted, marginBottom: 6 }]}>{t('filters.preferences')}</Text>
              <View style={styles.wrap}>
                {chip(t('filters.inStock'), draft.inStockOnly, () => setDraft((prev) => ({ ...prev, inStockOnly: !prev.inStockOnly })), 'checkbox')}
              </View>
            </View>

            <View>
              <Text style={[type.label, { color: colors.textMuted, marginBottom: 6 }]}>{t('filters.price')}</Text>
              <View style={styles.wrap}>
                {pricePresets.map((p) =>
                  chip(p.label, draft.maxPricePaisa === p.value, () =>
                    setDraft((prev) => ({ ...prev, maxPricePaisa: prev.maxPricePaisa === p.value ? null : p.value })), 'checkbox'),
                )}
              </View>
            </View>

            {visibleBrands.length > 0 ? (
              <View>
                <Text style={[type.label, { color: colors.textMuted, marginBottom: 6 }]}>{t('filters.brand')}</Text>
                <View style={styles.wrap}>
                  {visibleBrands.map((b) =>
                    chip(b, draft.brands.includes(b), () =>
                      setDraft((prev) => ({
                        ...prev,
                        // Radio: one brand at a time (server filter is single-valued).
                        brands: prev.brands.includes(b) ? [] : [b],
                      })), 'radio'),
                  )}
                </View>
              </View>
            ) : null}
          </ScrollView>

          <View style={[styles.footer, compact && styles.footerStack, { borderTopColor: colors.border, gap: space.sm }]}>
            <TouchableOpacity
              onPress={() => setDraft(DEFAULT_FILTERS)}
              style={[styles.resetBtn, compact && styles.stackedAction, { borderColor: colors.border, borderRadius: radius.sm }]}
              accessibilityRole="button"
              accessibilityLabel={t('category.resetFilters')}
            >
              <Text style={[type.label, { color: colors.textSecondary, textAlign: 'center' }]}>{t('category.resetFilters')}</Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => { onApply(draft); onClose(); }}
              style={[styles.applyBtn, compact && styles.stackedAction, { backgroundColor: colors.accent, borderRadius: radius.sm }]}
              accessibilityRole="button"
              accessibilityLabel={t('category.applyFilters')}
            >
              <Text style={[type.bodyStrong, { color: colors.textOnAccentPrimary, textAlign: 'center' }]}>{t('filters.apply')}</Text>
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
  chip: { minHeight: MIN_TAP_TARGET, minWidth: MIN_TAP_TARGET, justifyContent: 'center', paddingHorizontal: 14, paddingVertical: 6, borderWidth: 1, maxWidth: '100%' },
  footer: { flexDirection: 'row', paddingTop: 12, borderTopWidth: 1, marginTop: 8 },
  footerStack: { flexDirection: 'column' },
  stackedAction: { flex: 0, width: '100%' },
  resetBtn: { flex: 1, padding: 8, minHeight: MIN_TAP_TARGET + 4, alignItems: 'center', justifyContent: 'center', borderWidth: 1 },
  applyBtn: { flex: 2, padding: 8, minHeight: MIN_TAP_TARGET + 4, alignItems: 'center', justifyContent: 'center' },
});
