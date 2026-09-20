/**
 * ConnectionBar — always-visible freshness strip.
 *
 * A KDS must never present stale operational data as current. This is the one
 * place that says whether the board is live, reconnecting, stale or offline,
 * and how old the last successful load is.
 */
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import type { FaltuTheme } from '@faltu/web-tokens/rn';
import { ageSeconds, type ConnectionState } from '../lib/connection';
import { t, type Lang } from '../lib/strings';
import { useNow } from '../hooks/useNow';
import { toneColors, type Tone } from './ui';

const VISUAL: Record<ConnectionState, { tone: Tone; icon: React.ComponentProps<typeof Feather>['name'] }> = {
  IDLE: { tone: 'neutral', icon: 'circle' },
  LIVE: { tone: 'success', icon: 'wifi' },
  RECONNECTING: { tone: 'warning', icon: 'refresh-cw' },
  STALE: { tone: 'warning', icon: 'clock' },
  OFFLINE: { tone: 'error', icon: 'wifi-off' },
};

function label(state: ConnectionState, lang: Lang): string {
  switch (state) {
    case 'LIVE':
      return t('live', lang);
    case 'RECONNECTING':
      return t('reconnecting', lang);
    case 'STALE':
      return t('stale', lang);
    case 'OFFLINE':
      return t('offline', lang);
    default:
      return '';
  }
}

export function ConnectionBar({
  state,
  lastLoadedAt,
  theme,
  lang,
  onRefresh,
  refreshing,
}: {
  state: ConnectionState;
  lastLoadedAt: number | null;
  theme: FaltuTheme;
  lang: Lang;
  onRefresh: () => void;
  refreshing: boolean;
}) {
  // Own clock: freshness must tick without repainting the order board.
  const now = useNow(1000, true);
  const age = ageSeconds(lastLoadedAt, now);
  const { tone, icon } = VISUAL[state];
  const tc = toneColors(tone, theme.colors);
  const showAge = age != null && state !== 'LIVE';

  return (
    <TouchableOpacity
      style={[
        styles.bar,
        {
          backgroundColor: tc.bg,
          borderColor: tc.border,
          borderRadius: theme.radius.sm,
        },
      ]}
      activeOpacity={0.7}
      onPress={onRefresh}
      disabled={refreshing}
      accessibilityRole="button"
      accessibilityLabel={`${label(state, lang)}${showAge ? `, ${t('updatedAgo', lang)} ${age}s` : ''}. ${t('retry', lang)}`}
      accessibilityLiveRegion="polite"
    >
      <Feather name={icon} size={12} color={tc.fg} />
      <Text style={[styles.text, { color: tc.fg }]}>
        {label(state, lang)}
        {showAge ? ` · ${t('updatedAgo', lang)} ${age}s` : ''}
      </Text>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderWidth: StyleSheet.hairlineWidth,
    alignSelf: 'flex-start',
  },
  text: { fontSize: 11, fontWeight: '700', letterSpacing: 0.3 },
});
