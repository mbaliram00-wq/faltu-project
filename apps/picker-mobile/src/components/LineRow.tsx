/**
 * LineRow — one order line as the picker sees it.
 *
 * Numbers first: how many are needed, how many are in the bag, how many the
 * shelf claims to hold, and where on the shelf when the catalogue sets it.
 *
 * The row is NOT one big button. It carries a quantity stepper, and a stepper
 * nested inside a press target fires the wrong control while the picker walks
 * (§12). So the row is a plain container and every control is its own 44pt
 * target.
 */
import { Image, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import type { FaltuTheme } from '@faltu/web-tokens/rn';
import { clampPickedQty, type LineProgress, type ResolvedLine } from '../lib/picking';
import { shortId } from '../lib/format';
import { t } from '../lib/strings';
import { Pill, toneColors, type Tone } from './ui';

const ISSUE_VISUAL: Record<ResolvedLine['issue'], { tone: Tone; label: string; icon: React.ComponentProps<typeof Feather>['name'] }> = {
  OK: { tone: 'success', label: t('inStock'), icon: 'check' },
  SUBSTITUTED: { tone: 'info', label: t('substituted'), icon: 'repeat' },
  SHORT: { tone: 'warning', label: t('short'), icon: 'alert-triangle' },
  OUT_OF_STOCK: { tone: 'error', label: t('outOfStock'), icon: 'x-circle' },
};

/** Short-pick reasons, in picker-facing order (same codes the API accepts). */
const REASON_CHIPS: Array<{ code: 'DAMAGED' | 'EXPIRED' | 'NOT_STOCKED'; label: 'damaged' | 'expired' | 'notStocked' }> = [
  { code: 'DAMAGED', label: 'damaged' },
  { code: 'EXPIRED', label: 'expired' },
  { code: 'NOT_STOCKED', label: 'notStocked' },
];
const REASON_LABEL: Record<string, 'damaged' | 'expired' | 'notStocked'> = {
  DAMAGED: 'damaged',
  EXPIRED: 'expired',
  NOT_STOCKED: 'notStocked',
};
const REASON_ICON: Record<'damaged' | 'expired' | 'notStocked', React.ComponentProps<typeof Feather>['name']> = {
  damaged: 'alert-triangle',
  expired: 'clock',
  notStocked: 'package',
};

export function LineRow({
  line,
  progress,
  onRecord,
  name,
  category,
  brand,
  packSize,
  location,
  imageUrl,
  theme,
  canPick,
  canStartPick = true,
  progressReady = true,
  canSubstitute,
  busy,
  onSubstitute,
  onScan,
  /** Rendered as an accent card — used for the one line being worked. */
  active,
}: {
  line: ResolvedLine;
  /** Units the server recorded for this line. Absent until they count it. */
  progress?: LineProgress;
  onRecord?: (pickedQty: number, reason?: 'DAMAGED' | 'EXPIRED' | 'NOT_STOCKED') => void;
  name: string;
  category?: string | null;
  /** Brand line under the name; pack size sits next to it. */
  brand?: string | null;
  packSize?: string | null;
  /** Shelf location, or null — null says "location unknown", never invents one. */
  location?: string | null;
  imageUrl?: string | null;
  theme: FaltuTheme;
  /** The order is PICKING and this account is the picker, so units may be recorded. */
  canPick: boolean;
  /** Picker-only hint shown while an order is waiting to start. */
  canStartPick?: boolean;
  /** Server picklist loaded successfully; never write over an assumed zero. */
  progressReady?: boolean;
  /** The order is PICKING, so the server will accept a substitution. */
  canSubstitute: boolean;
  busy?: boolean;
  onSubstitute: () => void;
  onScan?: () => void;
  /** Marks the active card — the line the picker is on right now. */
  active?: boolean;
}) {
  const visual = ISSUE_VISUAL[line.issue];
  const tc = toneColors(visual.tone, theme.colors);
  // Two different problems, both needing a decision before the bag closes:
//   1. the catalogue said the stock is not there  → SHORT / OUT_OF_STOCK
//   2. the shelf did not hold what the catalogue promised → the picker
//      recorded fewer units than ordered
// The second is the common grocery case, so it must offer substitution too.
const shortByCatalogue = line.issue === 'SHORT' || line.issue === 'OUT_OF_STOCK';

  const known = progressReady && progress != null;
  const picked = progress?.pickedQty ?? 0;
  const left = known ? Math.max(0, line.quantity - picked) : null;
  // The catalogue said the stock was there, so a short count here is a
  // shelf-vs-system mismatch — the surprising case, so it is called out.
  const mismatch = known && picked < line.quantity && line.issue === 'OK';
  /** Short in any sense, including a picker-confirmed short pick. */
  const needsDecision = shortByCatalogue || (known && picked < line.quantity && (picked > 0 || progress?.reason != null));

  // Clamp to what the order actually needs — the server clamps too, but the UI
  // must never offer a number the order cannot accept.
  const set = (n: number, reason?: 'DAMAGED' | 'EXPIRED' | 'NOT_STOCKED') =>
    onRecord?.(clampPickedQty(line.quantity, n), reason);

  const shownReason = progress?.reason != null ? REASON_LABEL[progress.reason] : null;

  return (
    <View
      style={[
        styles.row,
        {
          // Active = accent border on the normal surface. Never an accent fill:
          // green is reserved for "done", and this card is work still to do.
          backgroundColor: theme.colors.surface,
          borderColor: active
            ? theme.colors.accent
            : mismatch
              ? theme.colors.statusWarning
              : theme.colors.border,
          borderLeftWidth: active ? 4 : 1,
          borderRadius: theme.radius.md,
        },
      ]}
      accessibilityLabel={`${name}, need ${line.quantity}, ${known ? `${picked} picked` : 'pick progress not loaded'}, ${line.available} on hand, ${visual.label}${mismatch ? `, ${t('pickedShort')}` : ''}`}
    >
      <View style={styles.top}>
        {imageUrl ? (
          <Image source={{ uri: imageUrl }} style={styles.thumb} accessibilityIgnoresInvertColors />
        ) : null}
        <View style={styles.main}>
          <Text style={[styles.name, { color: theme.colors.text }]} numberOfLines={2}>
            {name}
          </Text>
          {/* Brand + pack size identify the exact SKU; category is orientation only. */}
          {brand || packSize || category ? (
            <Text style={[styles.category, { color: theme.colors.textMuted }]} numberOfLines={1}>
              {[brand, packSize, category].filter(Boolean).join(' · ')}
            </Text>
          ) : null}
          {/* Never invent an aisle: no location means saying so. */}
          {canPick ? (
            <Text style={[styles.location, { color: theme.colors.textSecondary }]} numberOfLines={1}>
              {location ? `${t('shelf')} ${location}` : t('locationUnknown')}
            </Text>
          ) : null}
        </View>

        {/* Status: icon + word, never colour alone. */}
        <View style={styles.right}>
          <Pill label={visual.label} tone={visual.tone} icon={visual.icon} theme={theme} small />
          {mismatch ? <Pill label={t('pickedShort')} tone="warning" icon="alert-triangle" theme={theme} small /> : null}
          {shownReason ? <Pill label={t(shownReason)} tone="warning" icon={REASON_ICON[shownReason]} theme={theme} small /> : null}
        </View>
      </View>

      <View style={styles.numbers}>
        <Text style={[styles.need, { color: theme.colors.text }]}>
          {t('need')} {line.quantity}
        </Text>
        <Text style={[styles.picked, { color: mismatch ? theme.colors.statusWarning : tc.fg }]}>
          {t('picked')} {known ? picked : '—'}
        </Text>
        {canPick && known && left !== null && left > 0 ? (
          <Text style={[styles.left, { color: theme.colors.textSecondary }]}>
            {t('left')} {left}
          </Text>
        ) : null}
        <Text style={[styles.onHand, { color: theme.colors.textMuted }]}>
          {t('stockOnHand')} {line.available}
        </Text>
      </View>

      {line.substituted ? (
        <Text style={[styles.subOf, { color: theme.colors.textSecondary }]} numberOfLines={1}>
          replaces {shortId(line.substituteOfProductId ?? '')}
        </Text>
      ) : null}

      {canPick && known ? (
        <View style={styles.controls}>
          <View style={[styles.stepper, { borderColor: theme.colors.border, borderRadius: theme.radius.sm }]}>
            <TouchableOpacity
              style={styles.stepBtn}
              onPress={() => set(picked - 1)}
              disabled={busy || picked <= 0}
              accessibilityRole="button"
              accessibilityLabel={`One fewer ${name}`}
              accessibilityState={{ disabled: !!busy || picked <= 0 }}
            >
              <Feather name="minus" size={18} color={busy || picked <= 0 ? theme.colors.textMuted : theme.colors.text} />
            </TouchableOpacity>
            <Text
              style={[styles.count, { color: theme.colors.text }]}
              accessibilityLabel={`${picked} picked`}
              // The write lands server-side before the number moves, so this is
              // the only confirmation a screen-reader user gets on the picker's
              // most frequent action.
              accessibilityLiveRegion="polite"
            >
              {picked}
            </Text>
            <TouchableOpacity
              style={styles.stepBtn}
              onPress={() => set(picked + 1)}
              accessibilityRole="button"
              disabled={busy}
              accessibilityLabel={`One more ${name}`}
              accessibilityState={{ disabled: !!busy }}
            >
              <Feather name="plus" size={18} color={busy ? theme.colors.textMuted : theme.colors.text} />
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
            disabled={busy}
            accessibilityRole="button"
            accessibilityLabel={`All ${line.quantity} ${name} — mark fully picked`}
            accessibilityState={{ disabled: !!busy }}
          >
            <Feather name="check" size={14} color={picked === line.quantity ? theme.colors.accent : theme.colors.textSecondary} />
            <Text style={[styles.allText, { color: busy ? theme.colors.textMuted : picked === line.quantity ? theme.colors.accent : theme.colors.textSecondary }]}>
              {t('pickAll')}
            </Text>
          </TouchableOpacity>

          {/* Scan is the primary path on the active card; substitution stays secondary. */}
          {onScan && picked < line.quantity ? (
            <TouchableOpacity
              style={[
                styles.scanBtn,
                { backgroundColor: busy ? theme.colors.surfaceHigh : theme.colors.accent, borderRadius: theme.radius.sm },
              ]}
              onPress={onScan}
              disabled={busy}
              accessibilityRole="button"
              accessibilityState={{ disabled: !!busy }}
              accessibilityLabel={t('scanItem')}
            >
              <Feather name="maximize" size={14} color={busy ? theme.colors.textMuted : theme.colors.textOnAccent} />
              <Text style={[styles.subBtnText, { color: busy ? theme.colors.textMuted : theme.colors.textOnAccent }]}>
                {t('scanItem')}
              </Text>
            </TouchableOpacity>
          ) : null}

          {needsDecision && canSubstitute ? (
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
      ) : canPick ? (
        <Text style={[styles.hint, { color: theme.colors.textMuted }]}>{progressReady ? t('lineProgressUnavailable') : t('loadingProgress')}</Text>
      ) : canStartPick && needsDecision ? (
        <Text style={[styles.hint, { color: theme.colors.textMuted }]}>{t('startPick')}</Text>
      ) : null}

      {canPick && picked < line.quantity ? (
        <View style={styles.reasons}>
          {REASON_CHIPS.map((r) => {
            const on = progress?.reason === r.code;
            return (
              <TouchableOpacity
                key={r.code}
                style={[styles.reasonChip, { borderColor: on ? theme.colors.statusWarning : theme.colors.border }]}
                onPress={() => set(picked, r.code)}
                disabled={busy}
                accessibilityRole="button"
                accessibilityState={{ disabled: !!busy, selected: on }}
                accessibilityLabel={`${t(r.label)} ${name} — why this line is short`}
              >
                <Text style={[styles.reasonText, { color: on ? theme.colors.statusWarning : theme.colors.textMuted }]}>
                  {t(r.label)}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { borderWidth: 1, padding: 10, marginBottom: 8 },
  top: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  main: { flex: 1, minWidth: 0 },
  thumb: { width: 44, height: 44, borderRadius: 6, backgroundColor: 'transparent' },
  name: { fontSize: 15, fontWeight: '700', lineHeight: 20 },
  category: { fontSize: 11, marginTop: 1 },
  location: { fontSize: 12, fontWeight: '700', marginTop: 3 },
  numbers: { flexDirection: 'row', gap: 12, marginTop: 6, flexWrap: 'wrap' },
  need: { fontSize: 13, fontWeight: '800', fontVariant: ['tabular-nums'] },
  picked: { fontSize: 13, fontWeight: '800', fontVariant: ['tabular-nums'] },
  left: { fontSize: 13, fontWeight: '700', fontVariant: ['tabular-nums'] },
  onHand: { fontSize: 13, fontWeight: '600', fontVariant: ['tabular-nums'] },
  subOf: { fontSize: 12, marginTop: 3, fontVariant: ['tabular-nums'] },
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
  reasons: { flexDirection: 'row', gap: 6, marginTop: 6, flexWrap: 'wrap' },
  reasonChip: {
    borderWidth: 1,
    paddingHorizontal: 10,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 6,
  },
  reasonText: { fontSize: 12, fontWeight: '700' },
  scanBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 14,
    minHeight: 44,
    justifyContent: 'center',
  },
  hint: { fontSize: 11, fontWeight: '600', marginTop: 6 },
});
