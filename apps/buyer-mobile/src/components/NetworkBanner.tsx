/**
 * NetworkBanner + useNetworkStatus.
 * The probe reports reachability of Faltu's API, not general internet connectivity.
 * A failed API health check can mean no network, DNS/TLS trouble, or an unavailable backend.
 */
import React, { useEffect, useRef, useState } from 'react';
import { AppState, StyleSheet, Text, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useTheme } from '../theme/ThemeProvider';
import { probeApiHealth, type NetworkState } from '../infrastructure/networkProbe';

export type { NetworkState } from '../infrastructure/networkProbe';

export function useNetworkStatus(): NetworkState {
  const [state, setState] = useState<NetworkState>('online');
  const inFlightRef = useRef(false);

  useEffect(() => {
    let mounted = true;

    const check = async () => {
      if (!mounted || AppState.currentState !== 'active' || inFlightRef.current) return;

      inFlightRef.current = true;
      try {
        const next = await probeApiHealth();
        if (mounted) setState(next);
      } finally {
        inFlightRef.current = false;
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
  }, []);

  return state;
}

interface NetworkBannerProps {
  state: NetworkState;
}

export function NetworkBanner({ state }: NetworkBannerProps) {
  const { colors, isDark } = useTheme();
  const padTop = { paddingTop: 6 };
  // networkSlow/networkOffline are bright in dark mode — dark text stays legible
  const onNetwork = isDark ? colors.textOnWarning : colors.textOnAccent;

  if (state === 'online') return null;

  if (state === 'slow') {
    return (
      <View
        style={[styles.banner, padTop, { backgroundColor: colors.networkSlow }]}
        accessibilityRole="alert"
        accessibilityLabel="Slow connection to Faltu"
        accessibilityLiveRegion="polite"
      >
        <Feather name="cloud-off" size={14} color={onNetwork} />
        <Text style={[styles.text, { color: onNetwork }]}>Faltu is responding slowly — updates may be delayed</Text>
      </View>
    );
  }

  return (
    <View
      style={[styles.banner, padTop, { backgroundColor: colors.networkOffline }]}
      accessibilityRole="alert"
      accessibilityLabel="Faltu services are temporarily unreachable"
      accessibilityLiveRegion="assertive"
    >
      <Feather name="wifi-off" size={14} color={onNetwork} />
      <Text style={[styles.text, { color: onNetwork }]}>Can't reach Faltu right now. Retry shortly.</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  banner: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 6, paddingHorizontal: 12 },
  text: { fontSize: 13, fontWeight: '600' },
});
