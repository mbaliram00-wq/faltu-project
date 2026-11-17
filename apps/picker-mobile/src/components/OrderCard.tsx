/**
 * OrderCard — one unit of picker work.
 *
 * Reads in the 2-second test (§4): what order, how much, where it stands, and
 * whether anything is wrong. One primary action, or the blocked reason.
 */
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import type { FaltuTheme } from '@faltu/web-tokens/rn';
import type { Order } from '@faltu/api-client';
import { floorTransition, hasCompletePickProgress, keysFor, progressSummary, stageLabel, stageOf, summarisePick, type FloorJob, type ProgressMap } from '../lib/picking';
import { orderRef, plural, relativeAge } from '../lib/format';
import { t } from '../lib/strings';
import { useNow } from '../hooks/useNow';
import { Pill, toneColors, type Tone } from './ui';

const STAGE_TONE: Record<string, Tone> = {
  TO_START: 'warning',
  PICKING: 'accent',
  PACKED: 'success',
  OTHER: 'neutral',
};

export function OrderCard({
  order,
  availableOf,
  progress,
  theme,
  pending,
  error,
  onOpen,
  onPrimary,
  job = 'picker',
}: {
  order: Order;
  availableOf: (productId: string) => number;
  /** Device-local pick record, so the card agrees with the detail screen. */
  progress?: ProgressMap;
  theme: FaltuTheme;
  pending?: boolean;
  error?: string | null;
  onOpen: () => void;
  onPrimary: () => void;
  job?: FloorJob;
}) {
  const status = String(order.status);
  const stage = stageOf(status);
  const summary = summarisePick(order, availableOf, progress);
  const progressStats = progressSummary(summary.lines, keysFor(summary.lines), progress ?? {});
  const transition = floorTransition(status, job);
  const progressComplete = summary.lines.length === 0 || (progress !== undefined && hasCompletePickProgress(summary.lines, progress));
  const progressUnavailable = transition?.action === 'pack' && !progressComplete;
  const primaryLocked = Boolean(pending) || progressUnavailable;
  const tone = STAGE_TONE[stage] ?? 'neutral';
  const tc = toneColors(tone, theme.colors);
  const now = useNow(1000, true);
  const age = order.createdAt ? relativeAge(now - Date.parse(String(order.createdAt))) : null;
  // A shortfall is only actionable before the order is packed. On a PACKED
  // order it is history, not a warning, so it is not shown as one.
  const blocked =
    (summary.blocked.length > 0 || summary.shortPickedLines > 0) &&
    (stage === 'TO_START' || stage === 'PICKING');
  const unitsShort = plural(summary.shortfallUnits + summary.shortPickedUnits, t('unit'), t('units'));
  const linesShort = plural(summary.blocked.length + summary.shortPickedLines, t('line'), t('lines'));

  return (
    <View
      style={[
        styles.card,
        {
          backgroundColor: theme.colors.surface,
          borderColor: blocked ? theme.colors.statusWarning : theme.colors.border,
          borderRadius: theme.radius.md,
          padding: theme.space.sm,
        },
      ]}
    >
      <TouchableOpacity
        activeOpacity={0.7}
        onPress={onOpen}
        accessibilityRole="button"
        accessibilityLabel={`Order ${orderRef(order.id)}, ${stageLabel(stage)}, ${plural(summary.totalLines, t('line'), t('lines'))}, ${plural(summary.totalUnits, t('unit'), t('units'))}${blocked ? `, ${linesShort} cannot be fulfilled` : ''}`}
      >
        <View style={styles.top}>
          <Text style={[styles.ref, { color: theme.colors.text }]}>{orderRef(order.id)}</Text>
          {age ? (
            <View style={styles.ageWrap}>
              <Feather name="clock" size={13} color={theme.colors.textSecondary} />
              <Text style={[styles.age, { color: theme.colors.text }]}>{age}</Text>
            </View>
          ) : null}
        </View>

        <View style={styles.metaRow}>
          <Pill label={stageLabel(stage)} tone={tone} theme={theme} small />
          <Text style={[styles.meta, { color: theme.colors.textMuted }]}>
            {plural(summary.totalLines, t('line'), t('lines'))} · {plural(summary.totalUnits, t('unit'), t('units'))}
          </Text>
        </View>
        {stage === 'PICKING' && progress !== undefined && progressStats.totalLines > 0 ? (
          <View
            style={styles.progressWrap}
            accessibilityRole="progressbar"
            accessibilityLabel={`${t('recorded')} ${progressStats.handledLines} of ${progressStats.totalLines} lines, ${progressStats.percent} percent`}
            accessibilityValue={{ min: 0, max: 100, now: progressStats.percent }}
          >
            <View style={styles.progressHead}>
              <Text style={[styles.progressLabel, { color: theme.colors.text }]}>
                {t('recorded')} {progressStats.handledLines}/{progressStats.totalLines} lines
              </Text>
              <Text style={[styles.progressPercent, { color: theme.colors.textSecondary }]}>
                {progressStats.percent}%
              </Text>
            </View>
            <View style={[styles.progressTrack, { backgroundColor: theme.colors.surfaceHigh, borderRadius: theme.radius.sm }]}>
              <View
                style={[
                  styles.progressFill,
                  {
                    width: `${progressStats.percent}%`,
                    backgroundColor: progressStats.shortLines > 0 ? theme.colors.statusWarning : theme.colors.accent,
                    borderRadius: theme.radius.sm,
                  },
                ]}
              />
            </View>
            {progressStats.shortLines > 0 ? (
              <Text style={[styles.progressHint, { color: theme.colors.statusWarning }]}>
                {progressStats.shortLines} short · {progressStats.shortLines === 1 ? 'line needs review' : 'lines need review'}
              </Text>
            ) : null}
          </View>
        ) : null}
        {stage === 'PICKING' && progress !== undefined && !progressComplete ? (
          <Text style={[styles.progressHint, { color: theme.colors.statusWarning }]}>{t('progressIncomplete')}</Text>
        ) : stage === 'PICKING' && progress === undefined && !error ? (
          <Text style={[styles.progressHint, { color: theme.colors.textMuted }]}>{t('loadingProgress')}</Text>
        ) : null}

        {summary.substitutedLines > 0 ? (
          <View style={styles.subRow}>
            <Feather name="repeat" size={12} color={theme.colors.statusInfo} />
            <Text style={[styles.subText, { color: theme.colors.statusInfo }]}>
              {plural(summary.substitutedLines, 'line')} {t('substituted').toLowerCase()}
            </Text>
          </View>
        ) : null}
      </TouchableOpacity>

      {/* Blocked work is stated before the action, never hidden behind it. */}
      {blocked ? (
        <View
          style={[styles.blocked, { backgroundColor: theme.colors.statusWarningSurface, borderRadius: theme.radius.sm }]}
          accessibilityLabel={`Cannot pack: ${summary.blockReason}`}
        >
          <Feather name="alert-triangle" size={13} color={theme.colors.statusWarning} />
          <Text style={[styles.blockedText, { color: theme.colors.statusWarning }]} numberOfLines={2}>
            {linesShort} short · {unitsShort}
          </Text>
        </View>
      ) : null}

      {error ? (
        <View
          style={[styles.error, { backgroundColor: theme.colors.statusErrorSurface, borderRadius: theme.radius.sm }]}
          accessibilityRole="alert"
          accessibilityLiveRegion="assertive"
        >
          <Feather name="alert-triangle" size={13} color={theme.colors.statusError} />
          <Text style={[styles.errorText, { color: theme.colors.statusError }]} numberOfLines={2}>
            {error}
          </Text>
        </View>
      ) : transition ? (
        (() => {
          // Packing a blocked order must never look like the ordinary action.
          const override = transition.action === 'pack' && !summary.canPack;
          const label = primaryLocked
            ? pending
              ? transition.action === 'start' ? t('starting') : t('packing')
              : progress === undefined ? t('loadingProgress') : t('progressIncomplete')
            : transition.action === 'start'
              ? t('startPick')
              : override
                ? `${t('packAnyway')} (${unitsShort} short)`
                : t('markPacked');
          const bg = primaryLocked
            ? theme.colors.surfaceHigh
            : override
              ? theme.colors.statusError
              : theme.colors.accent;
          const fg = primaryLocked ? theme.colors.textSecondary : theme.colors.textOnAccent;
          return (
            <TouchableOpacity
              style={[styles.primaryBtn, { backgroundColor: bg, borderRadius: theme.radius.md, marginTop: theme.space.sm }]}
              activeOpacity={0.8}
              disabled={primaryLocked}
              onPress={onPrimary}
              accessibilityRole="button"
              accessibilityState={{ disabled: primaryLocked, busy: !!pending }}
              accessibilityLabel={`${label}, order ${orderRef(order.id)}`}
            >
              <Text style={[styles.primaryText, { color: fg }]}>{label}</Text>
            </TouchableOpacity>
          );
        })()
      ) : (
        <View style={styles.doneRow}>
          <Feather name="check-circle" size={14} color={theme.colors.statusSuccess} />
          <Text style={[styles.doneText, { color: theme.colors.statusSuccess }]}>
            {t('packed')} · waiting for a rider
          </Text>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, marginBottom: 10 },
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  ref: { fontSize: 19, fontWeight: '800', letterSpacing: 0.8, fontVariant: ['tabular-nums'] },
  ageWrap: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  age: { fontSize: 14, fontWeight: '700', fontVariant: ['tabular-nums'] },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 6 },
  meta: { fontSize: 12, fontWeight: '600', fontVariant: ['tabular-nums'] },
  progressWrap: { marginTop: 9, gap: 5 },
  progressHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  progressLabel: { fontSize: 12, fontWeight: '700', fontVariant: ['tabular-nums'] },
  progressPercent: { fontSize: 11, fontWeight: '800', fontVariant: ['tabular-nums'] },
  progressTrack: { height: 6, overflow: 'hidden' },
  progressFill: { height: 6 },
  progressHint: { fontSize: 11, fontWeight: '700' },
  subRow: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 5 },
  subText: { fontSize: 11, fontWeight: '600' },
  blocked: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 8, paddingVertical: 6, marginTop: 8 },
  blockedText: { fontSize: 12, fontWeight: '700', flexShrink: 1 },
  primaryBtn: { minHeight: 52, alignItems: 'center', justifyContent: 'center' },
  primaryText: { fontSize: 16, fontWeight: '800', letterSpacing: 0.4 },
  doneRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, minHeight: 44, marginTop: 4 },
  doneText: { fontSize: 14, fontWeight: '700' },
  error: { flexDirection: 'row', alignItems: 'center', gap: 6, padding: 8, marginTop: 8 },
  errorText: { flex: 1, fontSize: 12, fontWeight: '600' },
});
