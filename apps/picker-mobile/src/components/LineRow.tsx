/**
 * LineRow — one order line as the picker sees it.
 *
 * The full row is the interaction target (§12): the picker is walking, so a
 * small isolated button is a miss waiting to happen. Stock on hand is shown
 * beside the quantity needed, because that is the only guidance the backend can
 * actually give — there is no aisle, shelf or bin in this catalogue.
 */
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import type { FaltuTheme } from '@faltu/web-tokens/rn';
import type { ResolvedLine } from '../lib/picking';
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
  name,
  category,
  theme,
  canSubstitute,
  busy,
  onSubstitute,
}: {
  line: ResolvedLine;
  name: string;
  category?: string | null;
  theme: FaltuTheme;
  /** The order is PICKING, so the server will accept a substitution. */
  canSubstitute: boolean;
  busy?: boolean;
  onSubstitute: () => void;
}) {
  const visual = ISSUE_VISUAL[line.issue];
  const tc = toneColors(visual.tone, theme.colors);
  const actionable = line.issue === 'SHORT' || line.issue === 'OUT_OF_STOCK';

  const body = (
    <View style={styles.inner}>
      {/* Identity: name first, then the numbers the picker acts on. */}
      <View style={styles.main}>
        <Text style={[styles.name, { color: theme.colors.text }]} numberOfLines={2}>
          {name}
        </Text>
        {category ? (
          <Text style={[styles.category, { color: theme.colors.textMuted }]} numberOfLines={1}>
            {category}
          </Text>
        ) : null}
        <View style={styles.numbers}>
          <Text style={[styles.need, { color: theme.colors.text }]}>
            {t('need')} {line.quantity}
          </Text>
          <Text style={[styles.onHand, { color: tc.fg }]}>
            {t('stockOnHand')} {line.available}
          </Text>
        </View>
        {line.substituted ? (
          <Text style={[styles.subOf, { color: theme.colors.textMuted }]} numberOfLines={1}>
            replaces {shortId(line.substituteOfProductId ?? '')}
          </Text>
        ) : null}
      </View>

      {/* Status: icon + word, never colour alone. */}
      <View style={styles.right}>
        <Pill label={visual.label} tone={visual.tone} icon={visual.icon} theme={theme} small />
        {actionable && canSubstitute ? (
          <View style={[styles.subBtn, { borderColor: theme.colors.accent, borderRadius: theme.radius.sm, opacity: busy ? 0.5 : 1 }]}>
            <Feather name="repeat" size={13} color={theme.colors.accent} />
            <Text style={[styles.subBtnText, { color: theme.colors.accent }]}>{t('substitute')}</Text>
          </View>
        ) : null}
        {actionable && !canSubstitute ? (
          <Text style={[styles.hint, { color: theme.colors.textMuted }]}>{t('startPick')}</Text>
        ) : null}
      </View>
    </View>
  );

  if (!actionable || !canSubstitute) {
    return (
      <View
        style={[styles.row, { backgroundColor: theme.colors.surface, borderColor: theme.colors.border, borderRadius: theme.radius.md }]}
        accessibilityLabel={`${name}, need ${line.quantity}, ${line.available} on hand, ${visual.label}`}
      >
        {body}
      </View>
    );
  }

  return (
    <TouchableOpacity
      style={[styles.row, { backgroundColor: theme.colors.surface, borderColor: tc.border, borderRadius: theme.radius.md }]}
      activeOpacity={0.7}
      onPress={onSubstitute}
      disabled={busy}
      accessibilityRole="button"
      accessibilityState={{ disabled: !!busy }}
      accessibilityLabel={`${name}, need ${line.quantity}, ${line.available} on hand, ${visual.label}. Tap to substitute.`}
    >
      {body}
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  row: { borderWidth: 1, padding: 10, marginBottom: 8, minHeight: 64, justifyContent: 'center' },
  inner: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  main: { flex: 1, minWidth: 0 },
  name: { fontSize: 15, fontWeight: '700', lineHeight: 20 },
  category: { fontSize: 11, marginTop: 1 },
  numbers: { flexDirection: 'row', gap: 12, marginTop: 5 },
  need: { fontSize: 13, fontWeight: '800', fontVariant: ['tabular-nums'] },
  onHand: { fontSize: 13, fontWeight: '700', fontVariant: ['tabular-nums'] },
  subOf: { fontSize: 10, marginTop: 3, fontVariant: ['tabular-nums'] },
  right: { alignItems: 'flex-end', gap: 6, flexShrink: 0 },
  subBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderWidth: 1,
    paddingHorizontal: 8,
    minHeight: 32,
    justifyContent: 'center',
  },
  subBtnText: { fontSize: 12, fontWeight: '800' },
  hint: { fontSize: 10, fontWeight: '600', maxWidth: 84, textAlign: 'right' },
});
