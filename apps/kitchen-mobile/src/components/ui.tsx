/**
 * Shared KDS primitives — built on @faltu/web-tokens RN theme, not a parallel
 * design system. Everything operational (order cards) composes these.
 */
import type { ReactNode } from 'react';
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import type { FaltuTheme } from '@faltu/web-tokens/rn';
import { t, type Lang } from '../lib/strings';
import type { DelayBand } from '../lib/kds-board';

export type Tone = 'neutral' | 'success' | 'warning' | 'error' | 'info' | 'accent';

export interface ToneColors {
  fg: string;
  bg: string;
  border: string;
}

export function toneColors(tone: Tone, c: FaltuTheme['colors']): ToneColors {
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

/** Delay band → tone + icon. Urgency is icon + label + colour, never colour alone. */
export function bandVisual(
  band: DelayBand,
  c: FaltuTheme['colors'],
): { tone: Tone; icon: React.ComponentProps<typeof Feather>['name'] } {
  switch (band) {
    case 'CRITICAL':
      return { tone: 'error', icon: 'alert-octagon' };
    case 'DELAYED':
      return { tone: 'warning', icon: 'alert-triangle' };
    case 'AT_RISK':
      return { tone: 'warning', icon: 'alert-circle' };
    default:
      return { tone: 'neutral', icon: 'clock' };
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
      style={[
        styles.pill,
        { backgroundColor: tc.bg, borderColor: tc.border, borderRadius: theme.radius.sm },
      ]}
      accessible
      accessibilityLabel={label}
    >
      {icon ? <Feather name={icon} size={small ? 10 : 12} color={tc.fg} /> : null}
      <Text
        style={[
          styles.pillText,
          { color: tc.fg, fontSize: small ? 10 : 11 },
        ]}
        numberOfLines={1}
      >
        {label}
      </Text>
    </View>
  );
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
      <Feather name={icon} size={40} color={theme.colors.textMuted} />
      <Text style={[styles.stateTitle, { color: theme.colors.text }]}>{title}</Text>
      <Text style={[styles.stateBody, { color: theme.colors.textMuted }]}>{body}</Text>
      {actionLabel && onAction ? (
        <TouchableOpacity
          style={[
            styles.secondaryBtn,
            { borderColor: theme.colors.borderStrong, borderRadius: theme.radius.md },
          ]}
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

/** Actionable error — always names what happened and offers the next safe action. */
export function ErrorState({
  title,
  body,
  theme,
  lang,
  onRetry,
}: {
  title: string;
  body: string;
  theme: FaltuTheme;
  lang: Lang;
  onRetry: () => void;
}) {
  const tc = toneColors('error', theme.colors);
  return (
    <View style={styles.stateWrap} accessibilityRole="alert" accessibilityLiveRegion="assertive">
      <Feather name="alert-triangle" size={36} color={tc.fg} />
      <Text style={[styles.stateTitle, { color: theme.colors.text }]}>{title}</Text>
      <Text style={[styles.stateBody, { color: theme.colors.textMuted }]}>{body}</Text>
      <TouchableOpacity
        style={[
          styles.secondaryBtn,
          { borderColor: theme.colors.borderStrong, borderRadius: theme.radius.md },
        ]}
        activeOpacity={0.7}
        onPress={onRetry}
        accessibilityRole="button"
        accessibilityLabel={t('retry', lang)}
      >
        <Text style={[styles.secondaryBtnText, { color: theme.colors.text }]}>{t('retry', lang)}</Text>
      </TouchableOpacity>
    </View>
  );
}

/** Board-shaped skeleton — reserved space, no full-screen spinner. */
export function SkeletonCard({ theme }: { theme: FaltuTheme }) {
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
        styles.skeleton,
        {
          backgroundColor: theme.colors.surface,
          borderColor: theme.colors.border,
          borderRadius: theme.radius.md,
          padding: theme.space.sm,
        },
      ]}
      accessible
      accessibilityLabel="Loading orders"
      accessibilityRole="progressbar"
    >
      {bar('45%', 16)}
      {bar('70%', 12)}
      {bar('90%', 12)}
      {bar('60%', 12)}
    </View>
  );
}

export function Spinner({ theme, label }: { theme: FaltuTheme; label?: string }) {
  return (
    <View style={styles.inlineSpinner} accessibilityRole="progressbar" accessibilityLabel={label ?? 'Loading'}>
      <ActivityIndicator size="small" color={theme.colors.accent} />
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
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginTop: 12,
    marginBottom: 6,
  },
  sectionTitle: { fontSize: 15, fontWeight: '800', letterSpacing: 0.4, textTransform: 'uppercase' },
  stateWrap: { alignItems: 'center', justifyContent: 'center', paddingVertical: 36, gap: 8 },
  stateTitle: { fontSize: 16, fontWeight: '700', textAlign: 'center' },
  stateBody: { fontSize: 13, textAlign: 'center', lineHeight: 18, paddingHorizontal: 16 },
  secondaryBtn: {
    marginTop: 8,
    minHeight: 44,
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryBtnText: { fontWeight: '600', fontSize: 14 },
  skeleton: { borderWidth: StyleSheet.hairlineWidth, marginBottom: 10 },
  inlineSpinner: { paddingVertical: 8, alignItems: 'center' },
});
