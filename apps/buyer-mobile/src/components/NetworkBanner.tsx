/**
 * NetworkBanner + useNetworkStatus.
 * Tracks three states: 'online' | 'slow' | 'offline'.
 * ponytail: ping-based only; real implementation would use NetInfo (@react-native-community/netinfo).
 */
import React, { useEffect, useState, useRef } from 'react';
import { AppState, StyleSheet, Text, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../theme/ThemeProvider';

export type NetworkState = 'online' | 'slow' | 'offline';

export function useNetworkStatus(): NetworkState {
  const [state, setState] = useState<NetworkState>('online');
  const startRef = useRef<number>(0);

  useEffect(() => {
    let mounted = true;
    const check = async () => {
      if (AppState.currentState !== 'active') return;
      startRef.current = Date.now();
      try {
        const r = await fetch('https://www.google.com/generate_204', { method: 'HEAD' });
        if (!mounted) return;
        const elapsed = Date.now() - startRef.current;
        if (r.status === 204 || r.ok) {
          setState(elapsed > 3000 ? 'slow' : 'online');
        } else {
          setState('offline');
        }
      } catch {
        if (mounted) setState('offline');
      }
    };
    check();
    const id = setInterval(check, 30_000);
    return () => { mounted = false; clearInterval(id); };
  }, []);

  return state;
}

interface NetworkBannerProps {
  state: NetworkState;
}

export function NetworkBanner({ state }: NetworkBannerProps) {
  const { colors, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const padTop = { paddingTop: insets.top + 6 };
  // networkSlow/networkOffline are bright in dark mode — dark text stays legible
  const onNetwork = isDark ? colors.textOnWarning : colors.textOnAccent;

  if (state === 'online') return null;

  if (state === 'slow') {
    return (
      <View
        style={[styles.banner, padTop, { backgroundColor: colors.networkSlow }]}
        accessibilityRole="alert"
        accessibilityLabel="Slow network connection"
        accessibilityLiveRegion="polite"
      >
        <Feather name="cloud-off" size={14} color={onNetwork} />
        <Text style={[styles.text, { color: onNetwork }]}>Slow connection — data may be delayed</Text>
      </View>
    );
  }

  return (
    <View
      style={[styles.banner, padTop, { backgroundColor: colors.networkOffline }]}
      accessibilityRole="alert"
      accessibilityLabel="No internet connection"
      accessibilityLiveRegion="assertive"
    >
      <Feather name="wifi-off" size={14} color={onNetwork} />
      <Text style={[styles.text, { color: onNetwork }]}>No internet connection</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  banner: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 6, paddingHorizontal: 12 },
  text: { fontSize: 13, fontWeight: '600' },
});
