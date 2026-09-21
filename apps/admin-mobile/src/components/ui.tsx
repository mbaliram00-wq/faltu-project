/**
 * Shared admin UI atoms.
 *
 * Contract (§49): pure presentation. No API calls, no business rules, no
 * fetching. Feature components and screens own composition.
 *
 * Built on the canonical @faltu/web-tokens RN theme — no parallel design
 * system, no hardcoded colours or radii.
 */
import type { ReactNode } from 'react';
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import type { FaltuTheme } from '@faltu/web-tokens/rn';
import { ageMs, type Freshness } from '../lib/freshness';
import { relativeAge } from '../lib/format';
import { t } from '../lib/strings';
import { useNow } from '../hooks/useNow';

export type Tone = 'neutral' | 'success' | 'warning' | 'error' | 'info' | 'accent';

export function toneColors(tone: Tone, c: FaltuTheme['colors']): { fg: string; bg: string; border: string } {
  switch (tone) {
    case 'success':
      return { fg: c.statusSuccess, bg: c.statusSuccessSurface, border: c.statusSuccess };
    case 'warning':
      return { fg: c.statusWarning, bg: c.statusWarningSurface, border: c.statusWarning };
    case 'error':
      return { fg: c.statusError, bg: c.statusErrorSurface, border: c.statusError };
    case 'info':
      return { fg: c.statusInfo, bg: c.statusInfoSurface, border: c.border };
    case 'accent':
      return { fg: c.accent, bg: c.accentSoft, border: c.accent };
    default:
      return { fg: c.textSecondary, bg: c.surfaceLow, border: c.border };
  }
}

export function Pill({
  label,
  tone = 'neutral',
  icon,
  theme,
  small,
}: {
  label: string;
  tone?: Tone;
  icon?: React.ComponentProps<typeof Feather>['name'];
  theme: FaltuTheme;
  small?: boolean;
}) {
  const tc = toneColors(tone, theme.colors);
  return (
    <View
      style={[styles.pill, { backgroundColor: tc.bg, borderColor: tc.border, borderRadius: theme.radius.sm }]}
      accessible
      accessibilityLabel={label}
    >
      {icon ? <Feather name={icon} size={small ? 10 : 12} color={tc.fg} /> : null}
      <Text style={[styles.pillText, { color: tc.fg, fontSize: small ? 10 : 11 }]} numberOfLines={1}>
        {label}
      </Text>
    </View>
  );
}

/**
 * Persistent scope marker (§26). An admin must never wonder whether they are
 * changing one facility or the whole platform.
 */
export function ScopeBadge({ scope, theme }: { scope: 'GLOBAL' | 'CITY' | 'FACILITY' | 'SERVICE'; theme: FaltuTheme }) {
  const tone: Tone = scope === 'GLOBAL' ? 'warning' : scope === 'SERVICE' ? 'info' : 'neutral';
  const icon: React.ComponentProps<typeof Feather>['name'] =
    scope === 'GLOBAL' ? 'globe' : scope === 'CITY' ? 'map-pin' : scope === 'FACILITY' ? 'home' : 'layers';
  return <Pill label={`${t('scopeLabel')}: ${scope}`} tone={tone} icon={icon} theme={theme} small />;
}

export function SectionHeader({
  title,
  count,
  theme,
  right,
}: {
  title: string;
  count?: number;
  theme: FaltuTheme;
  right?: ReactNode;
}) {
  return (
    <View style={styles.sectionHeader} accessibilityRole="header">
      <Text style={[styles.sectionTitle, { color: theme.colors.text }]}>
        {title}
        {count != null ? ` · ${count}` : ''}
      </Text>
      {right}
    </View>
  );
}

/**
 * Dense operational row (§11). Summary-first; the caller drills down.
 * Identity stays on the leading edge, metadata is subordinate.
 */
export function DataRow({
  primary,
  secondary,
  meta,
  right,
  onPress,
  theme,
  accessibilityLabel,
  tone,
}: {
  primary: string;
  secondary?: string;
  meta?: string;
  right?: ReactNode;
  onPress?: () => void;
  theme: FaltuTheme;
  accessibilityLabel?: string;
  tone?: Tone;
}) {
  const tc = tone ? toneColors(tone, theme.colors) : null;
  const body = (
    <View style={styles.rowInner}>
      <View style={styles.rowMain}>
        <Text style={[styles.rowPrimary, { color: theme.colors.text }]} numberOfLines={1}>
          {primary}
        </Text>
        {secondary ? (
          <Text style={[styles.rowSecondary, { color: theme.colors.textSecondary }]} numberOfLines={2}>
            {secondary}
          </Text>
        ) : null}
        {meta ? (
          <Text style={[styles.rowMeta, { color: theme.colors.textMuted }]} numberOfLines={1}>
            {meta}
          </Text>
        ) : null}
      </View>
      {right ? <View style={styles.rowRight}>{right}</View> : null}
    </View>
  );

  const shell = [
    styles.row,
    {
      backgroundColor: theme.colors.surface,
      borderColor: tc ? tc.border : theme.colors.border,
      borderRadius: theme.radius.md,
    },
  ];

  if (!onPress) {
    return (
      <View style={shell} accessibilityLabel={accessibilityLabel}>
        {body}
      </View>
    );
  }
  return (
    <TouchableOpacity
      style={shell}
      activeOpacity={0.7}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? primary}
    >
      {body}
    </TouchableOpacity>
  );
}

export function EmptyState({
  icon,
  title,
  body,
  theme,
  actionLabel,
  onAction,
}: {
  icon: React.ComponentProps<typeof Feather>['name'];
  title: string;
  body: string;
  theme: FaltuTheme;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <View style={styles.stateWrap}>
      <Feather name={icon} size={38} color={theme.colors.textMuted} />
      <Text style={[styles.stateTitle, { color: theme.colors.text }]}>{title}</Text>
      <Text style={[styles.stateBody, { color: theme.colors.textMuted }]}>{body}</Text>
      {actionLabel && onAction ? (
        <TouchableOpacity
          style={[styles.secondaryBtn, { borderColor: theme.colors.borderStrong, borderRadius: theme.radius.md }]}
          activeOpacity={0.7}
          onPress={onAction}
          accessibilityRole="button"
          accessibilityLabel={actionLabel}
        >
          <Text style={[styles.secondaryBtnText, { color: theme.colors.text }]}>{actionLabel}</Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

/**
 * Error state (§29): what happened → what it means → what to do.
 * `recovery` is mandatory so no failure dead-ends.
 */
export function ErrorState({
  title,
  body,
  recovery,
  theme,
  onRetry,
  retryLabel,
}: {
  title: string;
  body: string;
  recovery: string;
  theme: FaltuTheme;
  onRetry?: () => void;
  retryLabel?: string;
}) {
  const tc = toneColors('error', theme.colors);
  return (
    <View style={styles.stateWrap} accessibilityRole="alert" accessibilityLiveRegion="assertive">
      <Feather name="alert-triangle" size={34} color={tc.fg} />
      <Text style={[styles.stateTitle, { color: theme.colors.text }]}>{title}</Text>
      <Text style={[styles.stateBody, { color: theme.colors.textMuted }]}>{body}</Text>
      <Text style={[styles.recovery, { color: theme.colors.textSecondary }]}>{recovery}</Text>
      {onRetry ? (
        <TouchableOpacity
          style={[styles.secondaryBtn, { borderColor: theme.colors.borderStrong, borderRadius: theme.radius.md }]}
          activeOpacity={0.7}
          onPress={onRetry}
          accessibilityRole="button"
          accessibilityLabel={retryLabel ?? t('retry')}
        >
          <Text style={[styles.secondaryBtnText, { color: theme.colors.text }]}>{retryLabel ?? t('retry')}</Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

/** Layout-matched skeleton — reserves space so nothing shifts on load. */
export function SkeletonRow({ theme }: { theme: FaltuTheme }) {
  const bar = (w: string, h: number) => (
    <View
      style={{
        width: w,
        height: h,
        borderRadius: theme.radius.sm,
        backgroundColor: theme.colors.skeletonBase,
        marginBottom: theme.space.xs,
      }}
    />
  );
  return (
    <View
      style={[
        styles.row,
        {
          backgroundColor: theme.colors.surface,
          borderColor: theme.colors.border,
          borderRadius: theme.radius.md,
        },
      ]}
      accessible
      accessibilityLabel="Loading"
      accessibilityRole="progressbar"
    >
      {bar('45%', 14)}
      {bar('70%', 11)}
    </View>
  );
}

export function SkeletonList({ theme, count = 3 }: { theme: FaltuTheme; count?: number }) {
  return (
    <View>
      {Array.from({ length: count }, (_, i) => (
        <SkeletonRow key={i} theme={theme} />
      ))}
    </View>
  );
}

export function Spinner({ theme, label }: { theme: FaltuTheme; label?: string }) {
  return (
    <View style={styles.spinner} accessibilityRole="progressbar" accessibilityLabel={label ?? 'Loading'}>
      <ActivityIndicator size="small" color={theme.colors.accent} />
    </View>
  );
}

const FRESHNESS_VISUAL: Record<Freshness, { tone: Tone; icon: React.ComponentProps<typeof Feather>['name']; key: 'live' | 'updating' | 'stale' | 'offline' | 'unknown' }> = {
  IDLE: { tone: 'neutral', icon: 'circle', key: 'unknown' },
  LIVE: { tone: 'success', icon: 'wifi', key: 'live' },
  UPDATING: { tone: 'info', icon: 'refresh-cw', key: 'updating' },
  STALE: { tone: 'warning', icon: 'clock', key: 'stale' },
  OFFLINE: { tone: 'error', icon: 'wifi-off', key: 'offline' },
  UNKNOWN: { tone: 'neutral', icon: 'help-circle', key: 'unknown' },
};

/**
 * Freshness strip (§6 / §30). Subtle but unmistakable: the console never
 * presents stale administrative data as current. Own clock so it ticks
 * without repainting the screen behind it.
 */
export function FreshnessBar({
  state,
  lastLoadedAt,
  theme,
  onRefresh,
  refreshing,
}: {
  state: Freshness;
  lastLoadedAt: number | null;
  theme: FaltuTheme;
  onRefresh: () => void;
  refreshing: boolean;
}) {
  const now = useNow(1000, true);
  const age = ageMs(lastLoadedAt, now);
  const { tone, icon, key } = FRESHNESS_VISUAL[state];
  const tc = toneColors(tone, theme.colors);
  const showAge = age != null && state !== 'LIVE';

  return (
    <TouchableOpacity
      style={[styles.freshness, { backgroundColor: tc.bg, borderColor: tc.border, borderRadius: theme.radius.sm }]}
      activeOpacity={0.7}
      onPress={onRefresh}
      disabled={refreshing}
      accessibilityRole="button"
      accessibilityLiveRegion="polite"
      accessibilityLabel={`${t(key)}${showAge ? `, ${t('updatedAgo')} ${relativeAge(age)}` : ''}. ${t('refresh')}`}
    >
      <Feather name={icon} size={12} color={tc.fg} />
      <Text style={[styles.freshnessText, { color: tc.fg }]}>
        {t(key)}
        {showAge ? ` · ${t('updatedAgo')} ${relativeAge(age)}` : ''}
      </Text>
    </TouchableOpacity>
  );
}

export const styles = StyleSheet.create({
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderWidth: StyleSheet.hairlineWidth,
    alignSelf: 'flex-start',
  },
  pillText: { fontWeight: '700', letterSpacing: 0.3 },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginTop: 14,
    marginBottom: 6,
  },
  sectionTitle: { fontSize: 14, fontWeight: '800', letterSpacing: 0.4, textTransform: 'uppercase' },
  row: {
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: 8,
    minHeight: 56,
    justifyContent: 'center',
  },
  rowInner: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  rowMain: { flex: 1, minWidth: 0 },
  rowPrimary: { fontSize: 15, fontWeight: '700', fontVariant: ['tabular-nums'] },
  rowSecondary: { fontSize: 13, marginTop: 2, lineHeight: 18 },
  rowMeta: { fontSize: 11, marginTop: 3, fontVariant: ['tabular-nums'] },
  rowRight: { flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 0 },
  stateWrap: { alignItems: 'center', justifyContent: 'center', paddingVertical: 34, gap: 8, paddingHorizontal: 16 },
  stateTitle: { fontSize: 16, fontWeight: '700', textAlign: 'center' },
  stateBody: { fontSize: 13, textAlign: 'center', lineHeight: 18 },
  recovery: { fontSize: 12, textAlign: 'center', lineHeight: 17, fontStyle: 'italic' },
  secondaryBtn: {
    marginTop: 8,
    minHeight: 48,
    minWidth: 96,
    paddingHorizontal: 18,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryBtnText: { fontWeight: '600', fontSize: 14 },
  spinner: { paddingVertical: 10, alignItems: 'center' },
  freshness: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderWidth: StyleSheet.hairlineWidth,
    alignSelf: 'flex-start',
  },
  freshnessText: { fontSize: 11, fontWeight: '700', letterSpacing: 0.3 },
});
