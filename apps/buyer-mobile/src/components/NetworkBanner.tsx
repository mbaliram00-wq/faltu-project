/**
 * NetworkBanner + useNetworkStatus.
 * The probe reports reachability of Faltu's API, not general internet connectivity.
 * A failed API health check can mean no network, DNS/TLS trouble, or an unavailable backend.
 */
import React, { useEffect, useRef, useState } from 'react';
import { AppState, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useTheme } from '../theme/ThemeProvider';
import { MIN_TAP_TARGET } from '../theme/type';
import { probeApiHealth, type NetworkState } from '../infrastructure/networkProbe';
import { useLocale } from '../i18n/LocaleProvider';

export type { NetworkState } from '../infrastructure/networkProbe';

export function useNetworkStatus(retryToken = 0): NetworkState {
  const [state, setState] = useState<NetworkState>('online');
  const inFlightRef = useRef<Promise<NetworkState> | null>(null);

  useEffect(() => {
    let mounted = true;
    let checking = false;

    const check = async () => {
      if (!mounted || AppState.currentState !== 'active' || checking) return;
      checking = true;
      try {
        // A retry invalidates the prior effect but does not start a second
        // concurrent probe. Wait for it, then execute the newest retry.
        const previous = inFlightRef.current;
        if (previous) {
          await previous;
          if (inFlightRef.current === previous) inFlightRef.current = null;
        }
        if (!mounted || AppState.currentState !== 'active') return;
        const request = probeApiHealth();
        inFlightRef.current = request;
        try {
          const next = await request;
          if (mounted && AppState.currentState === 'active') setState(next);
        } finally {
          if (inFlightRef.current === request) inFlightRef.current = null;
        }
      } finally {
        checking = false;
      }
    };

    void check();
    const intervalId = setInterval(() => { void check(); }, 30_000);
    const appStateSubscription = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') void check();
    });

    return () => {
      mounted = false;
      clearInterval(intervalId);
      appStateSubscription.remove();
    };
  }, [retryToken]);

  return state;
}

interface NetworkBannerProps {
  state: NetworkState;
  onRetry?: () => void;
}

export function NetworkBanner({ state, onRetry }: NetworkBannerProps) {
  const { colors, isDark } = useTheme();
  const { t } = useLocale();
  const padTop = { paddingTop: 6 };
  // networkSlow/networkOffline are bright in dark mode — dark text stays legible
  const onNetwork = isDark ? colors.textOnWarning : colors.textOnAccent;

  if (state === 'online') return null;

  const retryAction = onRetry ? (
    <TouchableOpacity
      onPress={onRetry}
      testID="network-retry"
      accessibilityRole="button"
      accessibilityLabel={t('network.retry')}
      style={styles.retryButton}
    >
      <Text style={[styles.retryText, { color: onNetwork }]}>{t('network.retry')}</Text>
    </TouchableOpacity>
  ) : null;

  if (state === 'slow') {
    return (
      <View
        style={[styles.banner, padTop, { backgroundColor: colors.networkSlow }]}
        accessibilityRole="alert"
        accessibilityLabel={t('network.slow')}
        accessibilityLiveRegion="polite"
      >
        <Feather name="cloud-off" size={14} color={onNetwork}  importantForAccessibility="no" />
        <Text style={[styles.text, { color: onNetwork }]}>{t('network.slow')}</Text>
        {retryAction}
      </View>
    );
  }

  return (
    <View
      style={[styles.banner, padTop, { backgroundColor: colors.networkOffline }]}
      accessibilityRole="alert"
      accessibilityLabel={t('network.unreachable')}
      accessibilityLiveRegion="assertive"
    >
      <Feather name="cloud-off" size={14} color={onNetwork}  importantForAccessibility="no" />
      <Text style={[styles.text, { color: onNetwork }]}>{t('network.unreachable')}</Text>
      {retryAction}
    </View>
  );
}

const styles = StyleSheet.create({
  banner: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 6, paddingHorizontal: 12 },
  text: { fontSize: 13, fontWeight: '600', flexShrink: 1 },
  retryButton: { minHeight: MIN_TAP_TARGET, minWidth: MIN_TAP_TARGET, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 8 },
  retryText: { fontSize: 13, fontWeight: '800', textDecorationLine: 'underline' },
});
