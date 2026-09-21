/**
 * LineRow — one order line as the picker sees it.
 *
 * Numbers first: how many are needed, how many are in the bag, how many the
 * shelf claims to hold. Stock on hand is the only guidance the backend can
 * actually give — there is no aisle, shelf or bin in this catalogue.
 *
 * The row is NOT one big button. It carries a quantity stepper, and a stepper
 * nested inside a press target fires the wrong control while the picker walks
 * (§12). So the row is a plain container and every control is its own 44pt
 * target.
 */
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import type { FaltuTheme } from '@faltu/web-tokens/rn';
import type { LineProgress, ResolvedLine } from '../lib/picking';
import { shortId } from '../lib/format';
import { t } from '../lib/strings';
import { Pill, toneColors, type Tone } from './ui';

const ISSUE_VISUAL: Record<ResolvedLine['issue'], { tone: Tone; label: string; icon: React.ComponentProps<typeof Feather>['name'] }> = {
  OK: { tone: 'success', label: t('inStock'), icon: 'check' },
  SUBSTITUTED: { tone: 'info', label: t('substituted'), icon: 'repeat' },
  SHORT: { tone: 'warning', label: t('short'), icon: 'alert-triangle' },
  OUT_OF_STOCK: { tone: 'error', label: t('outOfStock'), icon: 'x-circle' },
};

export function LineRow({
  line,
  progress,
  onRecord,
  name,
  category,
  theme,
  canPick,
  canSubstitute,
  busy,
  onSubstitute,
}: {
  line: ResolvedLine;
  /** Units this picker recorded for this line. Absent until they count it. */
  progress?: LineProgress;
  onRecord?: (pickedQty: number) => void;
  name: string;
  category?: string | null;
  theme: FaltuTheme;
  /** The order is PICKING, so units may be recorded. */
  canPick: boolean;
  /** The order is PICKING, so the server will accept a substitution. */
  canSubstitute: boolean;
  busy?: boolean;
  onSubstitute: () => void;
}) {
  const visual = ISSUE_VISUAL[line.issue];
  const tc = toneColors(visual.tone, theme.colors);
  const actionable = line.issue === 'SHORT' || line.issue === 'OUT_OF_STOCK';

  const picked = progress?.pickedQty ?? 0;
  const left = Math.max(0, line.quantity - picked);
  // The catalogue said the stock was there, so a short count here is a
  // shelf-vs-system mismatch — the surprising case, so it is called out.
  const mismatch = progress != null && picked < line.quantity && line.issue === 'OK';

  const set = (n: number) => onRecord?.(Math.max(0, Math.min(999, n)));

  return (
    <View
      style={[
        styles.row,
        {
          backgroundColor: theme.colors.surface,
          borderColor: mismatch ? theme.colors.statusWarning : theme.colors.border,
          borderRadius: theme.radius.md,
        },
      ]}
      accessibilityLabel={`${name}, need ${line.quantity}, ${picked} picked, ${line.available} on hand, ${visual.label}${mismatch ? `, ${t('pickedShort')}` : ''}`}
    >
      <View style={styles.top}>
        <View style={styles.main}>
          <Text style={[styles.name, { color: theme.colors.text }]} numberOfLines={2}>
            {name}
          </Text>
          {category ? (
            <Text style={[styles.category, { color: theme.colors.textMuted }]} numberOfLines={1}>
              {category}
            </Text>
          ) : null}
        </View>

        {/* Status: icon + word, never colour alone. */}
        <View style={styles.right}>
          <Pill label={visual.label} tone={visual.tone} icon={visual.icon} theme={theme} small />
          {mismatch ? <Pill label={t('pickedShort')} tone="warning" icon="alert-triangle" theme={theme} small /> : null}
        </View>
      </View>

      <View style={styles.numbers}>
        <Text style={[styles.need, { color: theme.colors.text }]}>
          {t('need')} {line.quantity}
        </Text>
        <Text style={[styles.picked, { color: mismatch ? theme.colors.statusWarning : tc.fg }]}>
          {t('picked')} {picked}
        </Text>
        {canPick && left > 0 ? (
          <Text style={[styles.left, { color: theme.colors.textSecondary }]}>
            {t('left')} {left}
          </Text>
        ) : null}
        <Text style={[styles.onHand, { color: theme.colors.textMuted }]}>
          {t('stockOnHand')} {line.available}
        </Text>
      </View>

      {line.substituted ? (
        <Text style={[styles.subOf, { color: theme.colors.textMuted }]} numberOfLines={1}>
          replaces {shortId(line.substituteOfProductId ?? '')}
        </Text>
      ) : null}

      {canPick ? (
        <View style={styles.controls}>
          <View style={[styles.stepper, { borderColor: theme.colors.border, borderRadius: theme.radius.sm }]}>
            <TouchableOpacity
              style={styles.stepBtn}
              onPress={() => set(picked - 1)}
              disabled={picked <= 0}
              accessibilityRole="button"
              accessibilityLabel={`One fewer ${name}`}
              accessibilityState={{ disabled: picked <= 0 }}
            >
              <Feather name="minus" size={18} color={picked <= 0 ? theme.colors.textMuted : theme.colors.text} />
            </TouchableOpacity>
            <Text style={[styles.count, { color: theme.colors.text }]} accessibilityLabel={`${picked} picked`}>
              {picked}
            </Text>
            <TouchableOpacity
              style={styles.stepBtn}
              onPress={() => set(picked + 1)}
              accessibilityRole="button"
              accessibilityLabel={`One more ${name}`}
            >
              <Feather name="plus" size={18} color={theme.colors.text} />
            </TouchableOpacity>
          </View>

          <TouchableOpacity
            style={[
              styles.allBtn,
              {
                borderColor: picked === line.quantity && line.quantity > 0 ? theme.colors.accent : theme.colors.border,
                backgroundColor: picked === line.quantity && line.quantity > 0 ? tc.bg : 'transparent',
                borderRadius: theme.radius.sm,
              },
            ]}
            onPress={() => set(line.quantity)}
            accessibilityRole="button"
            accessibilityLabel={`All ${line.quantity} ${name} — mark fully picked`}
          >
            <Feather name="check" size={14} color={picked === line.quantity ? theme.colors.accent : theme.colors.textSecondary} />
            <Text style={[styles.allText, { color: picked === line.quantity ? theme.colors.accent : theme.colors.textSecondary }]}>
              {t('pickAll')}
            </Text>
          </TouchableOpacity>

          {actionable && canSubstitute ? (
            <TouchableOpacity
              style={[styles.subBtn, { borderColor: theme.colors.accent, borderRadius: theme.radius.sm, opacity: busy ? 0.5 : 1 }]}
              onPress={onSubstitute}
              disabled={busy}
              accessibilityRole="button"
              accessibilityState={{ disabled: !!busy }}
              accessibilityLabel={`Substitute ${name}`}
            >
              <Feather name="repeat" size={14} color={theme.colors.accent} />
              <Text style={[styles.subBtnText, { color: theme.colors.accent }]}>{t('substitute')}</Text>
            </TouchableOpacity>
          ) : null}
        </View>
      ) : actionable ? (
        <Text style={[styles.hint, { color: theme.colors.textMuted }]}>{t('startPick')}</Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { borderWidth: 1, padding: 10, marginBottom: 8 },
  top: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  main: { flex: 1, minWidth: 0 },
  name: { fontSize: 15, fontWeight: '700', lineHeight: 20 },
  category: { fontSize: 11, marginTop: 1 },
  numbers: { flexDirection: 'row', gap: 12, marginTop: 6, flexWrap: 'wrap' },
  need: { fontSize: 13, fontWeight: '800', fontVariant: ['tabular-nums'] },
  picked: { fontSize: 13, fontWeight: '800', fontVariant: ['tabular-nums'] },
  left: { fontSize: 13, fontWeight: '700', fontVariant: ['tabular-nums'] },
  onHand: { fontSize: 13, fontWeight: '600', fontVariant: ['tabular-nums'] },
  subOf: { fontSize: 10, marginTop: 3, fontVariant: ['tabular-nums'] },
  right: { alignItems: 'flex-end', gap: 4, flexShrink: 0 },
  controls: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 8, flexWrap: 'wrap' },
  stepper: { flexDirection: 'row', alignItems: 'center', borderWidth: 1 },
  stepBtn: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  count: { minWidth: 32, textAlign: 'center', fontSize: 16, fontWeight: '800', fontVariant: ['tabular-nums'] },
  allBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderWidth: 1,
    paddingHorizontal: 10,
    minHeight: 44,
    justifyContent: 'center',
  },
  allText: { fontSize: 13, fontWeight: '800' },
  subBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderWidth: 1,
    paddingHorizontal: 10,
    minHeight: 44,
    justifyContent: 'center',
  },
  subBtnText: { fontSize: 13, fontWeight: '800' },
  hint: { fontSize: 11, fontWeight: '600', marginTop: 6 },
});
