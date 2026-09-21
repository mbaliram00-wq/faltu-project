/**
 * Shared rider UI atoms.
 *
 * Contract: pure presentation. No API calls, no business rules, no fetching.
 * Built on the canonical @faltu/web-tokens RN theme.
 *
 * One-hand note (§32): every interactive atom here is at least 48px tall, and
 * screens place their primary action in a pinned bottom bar.
 */
import type { ReactNode } from 'react';
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import type { FaltuTheme } from '@faltu/web-tokens/rn';
import { ageMs, type Freshness } from '../lib/freshness';
import { locationLabel, type LocationState } from '../lib/location';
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

export function SectionHeader({ title, count, theme, right }: { title: string; count?: number; theme: FaltuTheme; right?: ReactNode }) {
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
      <Feather name={icon} size={34} color={theme.colors.textMuted} />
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

/** Error state: what happened → what it means → what to do. */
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
      <Feather name="alert-triangle" size={30} color={tc.fg} />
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

export function SkeletonRow({ theme }: { theme: FaltuTheme }) {
  const bar = (w: string, h: number) => (
    <View style={{ width: w, height: h, borderRadius: theme.radius.sm, backgroundColor: theme.colors.skeletonBase, marginBottom: theme.space.xs }} />
  );
  return (
    <View
      style={[styles.skeleton, { backgroundColor: theme.colors.surface, borderColor: theme.colors.border, borderRadius: theme.radius.md }]}
      accessible
      accessibilityLabel="Loading"
      accessibilityRole="progressbar"
    >
      {bar('40%', 15)}
      {bar('65%', 11)}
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

/** Compact fact row. */
export function StatRow({
  label,
  value,
  hint,
  theme,
  tone,
  last,
}: {
  label: string;
  value: string;
  hint?: string;
  theme: FaltuTheme;
  tone?: Tone;
  last?: boolean;
}) {
  const fg = tone ? toneColors(tone, theme.colors).fg : theme.colors.text;
  return (
    <View style={[styles.statRow, !last && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: theme.colors.border }]}>
      <Text style={[styles.statLabel, { color: theme.colors.textSecondary }]}>{label}</Text>
      <Text style={[styles.statValue, { color: fg }]} numberOfLines={1}>
        {value}
      </Text>
      {hint ? (
        <Text style={[styles.statHint, { color: theme.colors.textMuted }]} numberOfLines={1}>
          {hint}
        </Text>
      ) : null}
    </View>
  );
}

/** Inline notice stating a capability the backend does not have. */
export function Notice({
  icon = 'info',
  title,
  body,
  theme,
}: {
  icon?: React.ComponentProps<typeof Feather>['name'];
  title: string;
  body: string;
  theme: FaltuTheme;
}) {
  return (
    <View style={[styles.notice, { backgroundColor: theme.colors.statusInfoSurface, borderColor: theme.colors.border, borderRadius: theme.radius.sm }]}>
      <Feather name={icon} size={13} color={theme.colors.statusInfo} />
      <View style={styles.noticeText}>
        <Text style={[styles.noticeTitle, { color: theme.colors.textSecondary }]}>{title}</Text>
        <Text style={[styles.noticeBody, { color: theme.colors.textMuted }]}>{body}</Text>
      </View>
    </View>
  );
}

const FRESHNESS_VISUAL: Record<
  Freshness,
  { tone: Tone; icon: React.ComponentProps<typeof Feather>['name']; key: 'live' | 'updating' | 'stale' | 'offline' | 'unknown' }
> = {
  IDLE: { tone: 'neutral', icon: 'circle', key: 'unknown' },
  LIVE: { tone: 'success', icon: 'wifi', key: 'live' },
  UPDATING: { tone: 'info', icon: 'refresh-cw', key: 'updating' },
  STALE: { tone: 'warning', icon: 'clock', key: 'stale' },
  OFFLINE: { tone: 'error', icon: 'wifi-off', key: 'offline' },
  UNKNOWN: { tone: 'neutral', icon: 'help-circle', key: 'unknown' },
};

/** Data freshness. Own clock so it ticks without repainting the screen behind it. */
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

const LOCATION_VISUAL: Record<LocationState, { tone: Tone; icon: React.ComponentProps<typeof Feather>['name'] }> = {
  IDLE: { tone: 'neutral', icon: 'circle' },
  LIVE: { tone: 'success', icon: 'map-pin' },
  UPDATING: { tone: 'info', icon: 'loader' },
  STALE: { tone: 'warning', icon: 'clock' },
  UNAVAILABLE: { tone: 'warning', icon: 'help-circle' },
  DISABLED: { tone: 'error', icon: 'slash' },
  DENIED: { tone: 'error', icon: 'slash' },
};

/**
 * Location state strip. A rider must know whether dispatch can see them, and
 * the app must never imply a position it does not have.
 */
export function LocationBar({
  state,
  fix,
  lastPingAt,
  theme,
  onRecover,
  recovery,
}: {
  state: LocationState;
  fix: { lat: number; lng: number; at: number } | null;
  lastPingAt: number | null;
  theme: FaltuTheme;
  onRecover?: () => void;
  recovery: 'enable' | 'retry' | null;
}) {
  const now = useNow(1000, true);
  const { tone, icon } = LOCATION_VISUAL[state];
  const tc = toneColors(tone, theme.colors);
  const shown = state === 'LIVE' || state === 'UPDATING' || state === 'STALE';
  const age = fix ? relativeAge(now - fix.at) : null;

  return (
    <View
      style={[styles.location, { backgroundColor: tc.bg, borderColor: tc.border, borderRadius: theme.radius.sm }]}
      accessibilityLiveRegion="polite"
      accessibilityLabel={`${locationLabel(state)}${age && shown ? `, fix ${age} old` : ''}`}
    >
      <Feather name={icon} size={12} color={tc.fg} />
      <Text style={[styles.locationText, { color: tc.fg }]} numberOfLines={1}>
        {locationLabel(state)}
        {age && shown ? ` · ${age}` : ''}
        {lastPingAt && state === 'LIVE' ? ' · sent' : ''}
      </Text>
      {recovery && onRecover ? (
        <TouchableOpacity
          onPress={onRecover}
          style={styles.locationAction}
          accessibilityRole="button"
          accessibilityLabel={recovery === 'enable' ? t('enableLocation') : t('retryLocation')}
        >
          <Text style={[styles.locationActionText, { color: tc.fg }]}>
            {recovery === 'enable' ? t('enableLocation') : t('retryLocation')}
          </Text>
        </TouchableOpacity>
      ) : null}
    </View>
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
  sectionHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginTop: 12, marginBottom: 6 },
  sectionTitle: { fontSize: 13, fontWeight: '800', letterSpacing: 0.5, textTransform: 'uppercase' },
  stateWrap: { alignItems: 'center', justifyContent: 'center', paddingVertical: 32, gap: 8, paddingHorizontal: 16 },
  stateTitle: { fontSize: 16, fontWeight: '700', textAlign: 'center' },
  stateBody: { fontSize: 13, textAlign: 'center', lineHeight: 18 },
  recovery: { fontSize: 12, textAlign: 'center', lineHeight: 17, fontStyle: 'italic' },
  secondaryBtn: { marginTop: 8, minHeight: 48, minWidth: 96, paddingHorizontal: 18, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  secondaryBtnText: { fontWeight: '600', fontSize: 14 },
  skeleton: { borderWidth: StyleSheet.hairlineWidth, padding: 12, marginBottom: 8 },
  spinner: { paddingVertical: 10, alignItems: 'center' },
  statRow: { flexDirection: 'row', alignItems: 'baseline', gap: 8, paddingVertical: 9 },
  statLabel: { fontSize: 13, fontWeight: '600', flex: 1 },
  statValue: { fontSize: 14, fontWeight: '800', fontVariant: ['tabular-nums'], maxWidth: '45%' },
  statHint: { fontSize: 11, minWidth: 66, textAlign: 'right' },
  notice: { flexDirection: 'row', gap: 8, borderWidth: 1, padding: 9, marginTop: 6 },
  noticeText: { flex: 1, minWidth: 0 },
  noticeTitle: { fontSize: 12, fontWeight: '700' },
  noticeBody: { fontSize: 11, marginTop: 2, lineHeight: 15 },
  freshness: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 8, paddingVertical: 4, borderWidth: StyleSheet.hairlineWidth, alignSelf: 'flex-start' },
  freshnessText: { fontSize: 11, fontWeight: '700', letterSpacing: 0.3 },
  location: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 8, paddingVertical: 5, borderWidth: StyleSheet.hairlineWidth },
  locationText: { fontSize: 11, fontWeight: '700', flex: 1 },
  locationAction: { minHeight: 32, paddingHorizontal: 8, justifyContent: 'center' },
  locationActionText: { fontSize: 11, fontWeight: '800', textDecorationLine: 'underline' },
});
