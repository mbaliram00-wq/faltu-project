/**
 * Minimal Expo support CS shell — Stage 1 API via @faltu/api-client.
 * Run: pnpm --filter @faltu/support-mobile start
 * Token: paste JWT from `pnpm mint-token support` (dev only).
 */
// shims.d.ts ambient-declares react-native without touchables; augment so
// themed pressables typecheck (shells keep loose component typing).
declare module 'react-native' {
  export const TouchableOpacity: import('react').ComponentType<Record<string, unknown>>;
}

import { useCallback, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Button,
  FlatList,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import {
  createApiClient,
  type Order,
  type OrderEvent,
  type Payment,
  type Notification,
  type DispatchQueueItem,
  type RiderLoad,
} from '@faltu/api-client';
import { useFaltuTheme } from '@faltu/web-tokens/rn';

const API_BASE =
  (typeof process !== 'undefined' && process.env?.EXPO_PUBLIC_API_URL) ||
  'http://localhost:3000';
const DEMO_RIDER = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

type RefundAdvice = { score: number; verdict: string; triggeredRules: string[] };

export default function App() {
  const { colors, isDark } = useFaltuTheme({ dark: true });
  const [token, setToken] = useState('');
  const [status, setStatus] = useState('');
  const [loading, setLoading] = useState(false);
  const [orderIdInput, setOrderIdInput] = useState('');
  const [order, setOrder] = useState<Order | null>(null);
  const [events, setEvents] = useState<OrderEvent[]>([]);
  const [payment, setPayment] = useState<Payment | null>(null);
  const [advice, setAdvice] = useState<RefundAdvice | null>(null);
  const [recent, setRecent] = useState<Order[]>([]);
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [riderIdInput, setRiderIdInput] = useState(DEMO_RIDER);
  const [riderJobs, setRiderJobs] = useState<DispatchQueueItem[]>([]);
  const [riderLoads, setRiderLoads] = useState<RiderLoad[]>([]);

  const api = useMemo(
    () =>
      createApiClient({
        baseUrl: API_BASE,
        getToken: () => token || null,
      }),
    [token],
  );

  const loadRecent = useCallback(async () => {
    setLoading(true);
    try {
      const me = await api.me();
      setStatus(`role=${me.role}`);
      setRecent(await api.listOrders());
      try {
        setNotifications(await api.listNotifications({ limit: 20 }));
      } catch {
        setNotifications([]);
      }
      try {
        setRiderLoads(await api.listDispatchLoads());
      } catch {
        setRiderLoads([]);
      }
    } catch (e) {
      setStatus(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, [api]);

  const lookupRider = useCallback(async () => {
    const id = riderIdInput.trim();
    if (!id) return;
    setLoading(true);
    try {
      const jobs = await api.listMyDispatchAssignments(id);
      setRiderJobs(jobs);
      setStatus(`Rider ${id.slice(0, 8)}… · ${jobs.length} active job(s)`);
    } catch (e) {
      setStatus(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, [api, riderIdInput]);

  const lookup = useCallback(
    async (id: string) => {
      const oid = id.trim();
      if (!oid) return;
      setLoading(true);
      setOrderIdInput(oid);
      try {
        const o = await api.getOrder(oid);
        setOrder(o);
        setEvents(await api.getOrderEvents(oid));
        try {
          const pay = await api.getPaymentByOrder(oid);
          setPayment(pay);
          if (pay.status === 'CONFIRMED' || pay.status === 'REFUNDED') {
            setAdvice(
              (await api.getRefundAdvice(String(pay.id), 'Customer support case')) as RefundAdvice,
            );
          } else {
            setAdvice(null);
          }
        } catch {
          setPayment(null);
          setAdvice(null);
        }
        setStatus(`Loaded ${oid.slice(0, 8)}… · ${String(o.status)}`);
      } catch (e) {
        setStatus(e instanceof Error ? e.message : String(e));
      } finally {
        setLoading(false);
      }
    },
    [api],
  );

  const cancel = useCallback(async () => {
    if (!order) return;
    setLoading(true);
    try {
      await api.transitionOrderStatus(String(order.id), 'CANCELLED');
      await lookup(String(order.id));
      setStatus('Cancelled');
    } catch (e) {
      setStatus(e instanceof Error ? e.message : String(e));
      setLoading(false);
    }
  }, [api, order, lookup]);

  const refund = useCallback(async () => {
    if (!payment || !order) return;
    setLoading(true);
    try {
      await api.refundPayment(String(payment.id));
      await lookup(String(order.id));
      setStatus('Refunded');
    } catch (e) {
      setStatus(e instanceof Error ? e.message : String(e));
      setLoading(false);
    }
  }, [api, payment, order, lookup]);

  const cancelAndRefund = useCallback(async () => {
    if (!order) return;
    const id = String(order.id);
    setLoading(true);
    try {
      try {
        await api.transitionOrderStatus(id, 'CANCELLED');
      } catch {
        /* already cancelled or illegal */
      }
      const pay = await api.getPaymentByOrder(id);
      if (pay.status === 'CONFIRMED' || pay.status === 'REFUNDED') {
        await api.refundPayment(String(pay.id));
      }
      await lookup(id);
      setStatus('Cancel + refund attempted');
    } catch (e) {
      setStatus(e instanceof Error ? e.message : String(e));
      setLoading(false);
    }
  }, [api, order, lookup]);

  const styles = StyleSheet.create({
    root: { flex: 1, backgroundColor: colors.bg },
    title: { fontSize: 22, fontWeight: '700', color: colors.text, paddingHorizontal: 16, marginTop: 16 },
    muted: { color: colors.textMuted, marginTop: 4, fontSize: 13, paddingHorizontal: 16 },
    label: {
      marginTop: 12,
      fontWeight: '600',
      color: colors.textSecondary,
      paddingHorizontal: 16,
    },
    input: {
      borderWidth: 1,
      borderColor: colors.borderStrong,
      borderRadius: 8,
      padding: 8,
      minHeight: 64,
      marginTop: 4,
      marginHorizontal: 16,
      backgroundColor: colors.surface,
      color: colors.text,
      fontSize: 12,
    },
    row: { marginTop: 8, marginHorizontal: 16, alignItems: 'flex-start' },
    rowWrap: {
      marginTop: 8,
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 8,
      paddingHorizontal: 16,
    },
    status: { marginTop: 8, color: colors.accent, minHeight: 20, paddingHorizontal: 16 },
    section: {
      marginTop: 16,
      marginBottom: 8,
      fontWeight: '700',
      color: colors.text,
      paddingHorizontal: 16,
    },
    panel: {
      marginTop: 8,
      marginHorizontal: 16,
      padding: 12,
      backgroundColor: colors.surface,
      borderRadius: 8,
      borderWidth: 1,
      borderColor: colors.border,
    },
    card: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      paddingVertical: 10,
      paddingHorizontal: 16,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.border,
    },
    mono: { fontWeight: '600', color: colors.text, fontFamily: 'monospace' },
    dangerBtn: {
      backgroundColor: colors.danger,
      borderRadius: 8,
      paddingVertical: 12,
      paddingHorizontal: 16,
    },
    dangerBtnText: { color: '#0f172a', textAlign: 'center', fontWeight: '600' },
  });

  return (
    <SafeAreaView style={styles.root}>
      <StatusBar style={isDark ? 'light' : 'dark'} />
      <ScrollView contentContainerStyle={{ paddingBottom: 32 }}>
        <Text style={styles.title}>Faltu Support</Text>
        <Text style={styles.muted}>Stage 1 Expo · CS · {API_BASE}</Text>

        <Text style={styles.label}>JWT (pnpm mint-token support)</Text>
        <TextInput
          style={styles.input}
          multiline
          value={token}
          onChangeText={setToken}
          placeholder="eyJ…"
          autoCapitalize="none"
          placeholderTextColor={colors.textMuted}
        />
        <View style={styles.row}>
          <Button title="Load recent" onPress={() => void loadRecent()} />
        </View>

        <Text style={styles.label}>Order UUID</Text>
        <TextInput
          style={[styles.input, { minHeight: 40 }]}
          value={orderIdInput}
          onChangeText={setOrderIdInput}
          placeholder="order uuid"
          autoCapitalize="none"
          placeholderTextColor={colors.textMuted}
        />
        <View style={styles.row}>
          <Button title="Lookup" onPress={() => void lookup(orderIdInput)} />
        </View>

        <Text style={styles.section}>Rider loads ({riderLoads.length})</Text>
        <FlatList
          data={riderLoads}
          scrollEnabled={false}
          keyExtractor={(r: RiderLoad) => r.riderId}
          ListEmptyComponent={<Text style={styles.muted}>Load support token</Text>}
          renderItem={({ item }: { item: RiderLoad }) => (
            <View style={styles.card}>
              <View style={{ flex: 1 }}>
                <Text style={styles.mono}>{item.riderId.slice(0, 8)}…</Text>
                <Text style={styles.muted}>
                  active {item.active}
                  {item.distanceKm != null ? ` · ${item.distanceKm} km` : ''}
                </Text>
              </View>
              <Button
                title="Jobs"
                onPress={() => {
                  setRiderIdInput(item.riderId);
                  void (async () => {
                    setLoading(true);
                    try {
                      const jobs = await api.listMyDispatchAssignments(item.riderId);
                      setRiderJobs(jobs);
                      setStatus(`Rider ${item.riderId.slice(0, 8)}… · ${jobs.length}`);
                    } catch (e) {
                      setStatus(e instanceof Error ? e.message : String(e));
                    } finally {
                      setLoading(false);
                    }
                  })();
                }}
              />
            </View>
          )}
        />

        <Text style={styles.label}>Rider UUID (jobs)</Text>
        <TextInput
          style={[styles.input, { minHeight: 40 }]}
          value={riderIdInput}
          onChangeText={setRiderIdInput}
          placeholder="rider uuid"
          autoCapitalize="none"
          placeholderTextColor={colors.textMuted}
        />
        <View style={styles.row}>
          <Button title="Lookup jobs" onPress={() => void lookupRider()} />
        </View>
        {riderJobs.length ? (
          <FlatList
            data={riderJobs}
            scrollEnabled={false}
            keyExtractor={(j: DispatchQueueItem) => String(j.id)}
            renderItem={({ item }: { item: DispatchQueueItem }) => (
              <View style={styles.card}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.mono}>{String(item.id).slice(0, 8)}…</Text>
                  <Text style={styles.muted}>
                    {String(item.status)} · {item.totalPaisa ?? '—'}p
                  </Text>
                </View>
              </View>
            )}
          />
        ) : null}

        {loading ? <ActivityIndicator style={{ marginTop: 12 }} /> : null}
        <Text style={styles.status}>{status}</Text>

        {order ? (
          <View style={styles.panel}>
            <Text style={styles.section}>
              Order {String(order.id).slice(0, 8)}… · {String(order.status)} ·{' '}
              {order.totalPaisa ?? '—'}p
            </Text>
            <View style={styles.rowWrap}>
              <TouchableOpacity style={styles.dangerBtn} onPress={() => void cancel()}>
                <Text style={styles.dangerBtnText}>Cancel</Text>
              </TouchableOpacity>
              {payment ? (
                <>
                  <TouchableOpacity style={styles.dangerBtn} onPress={() => void refund()}>
                    <Text style={styles.dangerBtnText}>Refund</Text>
                  </TouchableOpacity>
                  <Button title="Cancel+refund" onPress={() => void cancelAndRefund()} />
                </>
              ) : null}
            </View>
            {payment ? (
              <Text style={styles.muted}>
                Payment {String(payment.id).slice(0, 8)}… · {String(payment.status)} ·{' '}
                {payment.amountPaisa}p
              </Text>
            ) : (
              <Text style={styles.muted}>No payment row</Text>
            )}
            {advice ? (
              <Text style={styles.muted}>
                Advice: {advice.verdict} (score {advice.score}){' '}
                {advice.triggeredRules.join(', ') || 'no rules'}
              </Text>
            ) : null}
            <Text style={[styles.section, { marginTop: 12 }]}>Events</Text>
            {events.length ? (
              events.map((e, i) => (
                <Text key={i} style={styles.muted}>
                  {e.fromStatus} → {e.toStatus}
                </Text>
              ))
            ) : (
              <Text style={styles.muted}>none</Text>
            )}
          </View>
        ) : null}

        <Text style={styles.section}>Recent ({recent.length})</Text>
        <FlatList
          data={recent.slice(0, 30)}
          scrollEnabled={false}
          keyExtractor={(o: Order) => String(o.id)}
          ListEmptyComponent={<Text style={styles.muted}>Load support token</Text>}
          renderItem={({ item }: { item: Order }) => (
            <View style={styles.card}>
              <View style={{ flex: 1 }}>
                <Text style={styles.mono}>{String(item.id).slice(0, 8)}…</Text>
                <Text style={styles.muted}>
                  {String(item.status)} · {item.totalPaisa ?? '—'}p
                </Text>
              </View>
              <Button title="Open" onPress={() => void lookup(String(item.id))} />
            </View>
          )}
        />

        <Text style={styles.section}>Notifications ({notifications.length})</Text>
        <FlatList
          data={notifications}
          scrollEnabled={false}
          keyExtractor={(n: Notification) => String(n.id)}
          ListEmptyComponent={<Text style={styles.muted}>No global notifs yet</Text>}
          renderItem={({ item }: { item: Notification }) => (
            <View style={styles.card}>
              <View style={{ flex: 1 }}>
                <Text style={styles.mono}>
                  {item.title}
                  {item.read ? '' : ' · new'}
                </Text>
                <Text style={styles.muted}>
                  {String(item.userId).slice(0, 8)}… · {item.body}
                </Text>
              </View>
            </View>
          )}
        />
      </ScrollView>
    </SafeAreaView>
  );
}
