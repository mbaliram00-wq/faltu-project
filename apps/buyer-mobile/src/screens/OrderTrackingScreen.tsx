import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useNavigation, useRoute } from '@react-navigation/native';
import { useTheme } from '../theme/ThemeProvider';
import { type, MIN_TAP_TARGET } from '../theme/type';
import { useBuyerApi, errorMessage } from '../hooks/useBuyerApi';
import { TrackingTimelineView, trackingTimeline } from '../components/TrackingTimelineView';
import { EmptyStateView } from '../components/EmptyStateView';
import { SkeletonView } from '../components/SkeletonView';
import { ScreenHeader } from '../components/ScreenHeader';
import { formatPaisa } from '../components/PriceText';
import { maxContentWidth } from '../theme/adaptive';

export function OrderTrackingScreen() {
  const { colors, radius } = useTheme();
  const navigation = useNavigation();
  const orderId = String(useRoute<any>().params?.orderId ?? '');
  const api = useBuyerApi();
  const [status, setStatus] = useState('CREATED');
  const [events, setEvents] = useState<any[]>([]);
  const [rider, setRider] = useState<string | null>(null);
  const [cod, setCod] = useState<string | null>(null);
  const [proof, setProof] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    if (!orderId) return;
    try {
      const tl = await api.track(orderId);
      const current = tl.events?.[tl.events.length - 1]?.toStatus ?? tl.status ?? 'CREATED';
      setEvents(tl.events ?? []);
      setStatus(String(current));
      setError('');
    } catch (e) {
      setError(errorMessage(e));
    }
    try {
      const a = await api.getDispatchAssignment(orderId);
      if (a?.riderId) {
        const loc = await api.getDispatchLocation(a.riderId);
        setRider(`${loc.lat.toFixed(4)}, ${loc.lng.toFixed(4)}`);
      }
    } catch { setRider(null); }
    try {
      const c = await api.raw.getOrderCod(orderId);
      if (c?.outstandingPaisa) setCod(formatPaisa(c.outstandingPaisa));
    } catch { setCod(null); }
    try {
      const p = await api.raw.getDeliveryProof(orderId);
      if (p) setProof('Delivered · proof on file');
    } catch { setProof(null); }
  }, [api, orderId]);

  useEffect(() => { void load().finally(() => setLoading(false)); }, [load]);

  const styles = useMemo(() => makeStyles(colors), [colors]);

  return (
    <ScrollView
      style={styles.root}
      testID="order-tracking"
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); void load().finally(() => setRefreshing(false)); }} />}
    >
      <ScreenHeader title={orderId ? `Tracking · #${orderId.slice(0, 8)}` : 'Tracking'} onBack={() => navigation.goBack()} />
      <View style={[styles.badge, { backgroundColor: colors.statusInfoSurface }]}>
        <Text style={[type.label, { color: colors.statusInfo }]}>{status.replace(/_/g, ' ')}</Text>
      </View>
      {loading ? <SkeletonView blocks={[{ kind: 'text', widthRatio: 0.8, heightPx: 16 }, { kind: 'text', widthRatio: 1, heightPx: 80 }]} /> : null}
      {error && !events.length ? <EmptyStateView kind="offline" onCTA={() => void load()} /> : null}
      {events.length ? <TrackingTimelineView timeline={trackingTimeline(status, '~30 min')} /> : null}
      {rider ? (
        <View style={[styles.card, { borderRadius: radius.md }]}>
          <Feather name="navigation" size={16} color={colors.accent} />
          <Text style={[type.body, { color: colors.text, flex: 1 }]}>Rider on the way</Text>
        </View>
      ) : null}
      {cod ? <Text style={[type.caption, { color: colors.textSecondary, marginTop: 8 }]}>COD due {cod}</Text> : null}
      {proof ? <Text style={[type.caption, { color: colors.priceSavings, marginTop: 8 }]}>{proof}</Text> : null}
      {orderId ? (
        <TouchableOpacity onPress={() => (navigation as any).navigate('orderDetail', { orderId })} style={{ marginTop: 16, minHeight: MIN_TAP_TARGET, justifyContent: 'center' }} accessibilityRole="button">
          <Text style={[type.label, { color: colors.accent }]}>Order details</Text>
        </TouchableOpacity>
      ) : null}
    </ScrollView>
  );
}

function makeStyles(colors: ReturnType<typeof useTheme>['colors']) {
  return StyleSheet.create({
    root: { flex: 1, padding: 16, backgroundColor: colors.bgRaised, maxWidth: maxContentWidth(), alignSelf: 'center', width: '100%' },
    badge: { alignSelf: 'flex-start', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 8, marginBottom: 12 },
    card: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 12, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, marginTop: 12 },
  });
}
