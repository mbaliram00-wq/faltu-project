/**
 * FilterBar — one reusable filter control for the merchant's dense lists.
 *
 * Active state is a filled chip plus `accessibilityState.selected`, so it is
 * never colour-only. Screens must not each invent their own filter UI.
 */
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import type { FaltuTheme } from '@faltu/web-tokens/rn';
import { t } from '../lib/strings';

export interface FilterOption {
  value: string;
  label: string;
  count?: number;
}

export function FilterBar({
  options,
  value,
  onChange,
  theme,
  label,
  onClear,
}: {
  options: FilterOption[];
  value: string;
  onChange: (value: string) => void;
  theme: FaltuTheme;
  label: string;
  onClear?: () => void;
}) {
  const active = value !== '';
  return (
    <View accessibilityRole="tablist" accessibilityLabel={label}>
      <View style={styles.head}>
        <Text style={[styles.label, { color: theme.colors.textMuted }]}>{label}</Text>
        {active && onClear ? (
          <TouchableOpacity onPress={onClear} style={styles.clear} accessibilityRole="button" accessibilityLabel="Clear filter">
            <Feather name="x" size={12} color={theme.colors.textSecondary} />
            <Text style={[styles.clearText, { color: theme.colors.textSecondary }]}>Clear</Text>
          </TouchableOpacity>
        ) : null}
      </View>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
        {options.map((o) => {
          const selected = o.value === value;
          return (
            <TouchableOpacity
              key={o.value || '__all'}
              style={[
                styles.chip,
                {
                  borderRadius: theme.radius.full,
                  borderColor: selected ? theme.colors.accent : theme.colors.border,
                  backgroundColor: selected ? theme.colors.accent : theme.colors.surface,
                },
              ]}
              activeOpacity={0.7}
              onPress={() => onChange(o.value)}
              accessibilityRole="tab"
              accessibilityState={{ selected }}
              accessibilityLabel={`${o.label}${o.count != null ? `, ${o.count}` : ''}`}
            >
              <Text
                style={[styles.chipText, { color: selected ? theme.colors.textOnAccent : theme.colors.text }]}
                numberOfLines={1}
              >
                {o.label}
                {o.count != null ? ` ${o.count}` : ''}
              </Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>
      {active ? <Text style={styles.hidden}>{t('allItems')}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 },
  label: { fontSize: 10, fontWeight: '800', letterSpacing: 0.5, textTransform: 'uppercase' },
  clear: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 32, paddingHorizontal: 6 },
  clearText: { fontSize: 11, fontWeight: '700' },
  chips: { gap: 6, paddingRight: 12, paddingBottom: 2 },
  chip: { minHeight: 38, paddingHorizontal: 12, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  chipText: { fontSize: 12, fontWeight: '700' },
  hidden: { height: 0, opacity: 0 },
});
