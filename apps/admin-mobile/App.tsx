/**
 * Minimal Expo admin ops shell — Stage 1 API via @faltu/api-client.
 * Run: pnpm --filter @faltu/admin-mobile start
 * Token: paste JWT from `pnpm mint-token admin` (dev only).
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

// exports resolution (npm requires @scope/name; TS6+TS7 both reject it).
// Relative dist import = repo convention (exports → dist/), works in tsc+metro.
// Fix properly: rename package to @faltu/web-tokens, then revert to package import.
import { useFaltuTheme } from '@faltu/web-tokens/rn';
import {
  createApiClient,
  type Order,
  type Payment,
  type Notification,
  type DispatchQueueItem,
  type RiderLoad,
} from '@faltu/api-client';

const API_BASE =
  (typeof process !== 'undefined' && process.env?.EXPO_PUBLIC_API_URL) ||
  'http://localhost:3000';

const NEXT: Record<string, string> = {
  PAYMENT_CONFIRMED: 'STORE_ACCEPTED',
  STORE_ACCEPTED: 'PICKING',
  PICKING: 'PACKED',
  PACKED: 'ASSIGNED',
  ASSIGNED: 'PICKED_UP',
  PICKED_UP: 'IN_TRANSIT',
  IN_TRANSIT: 'DELIVERED',
};

export default function App() {
  const { colors, isDark } = useFaltuTheme({ dark: true });
  const styles = StyleSheet.create({
    root: { flex: 1, backgroundColor: colors.bg },
    title: {
      fontSize: 22,
      fontWeight: '700',
      color: colors.text,
      paddingHorizontal: 16,
      marginTop: 16,
    },
    muted: { color: colors.textMuted, marginTop: 4, fontSize: 13, paddingHorizontal: 16 },
    mutedPad: { color: colors.textMuted, marginTop: 4, fontSize: 13 },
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
    status: { marginTop: 8, color: colors.accent, minHeight: 20, paddingHorizontal: 16 },
    section: {
      marginTop: 16,
      marginBottom: 8,
      fontWeight: '700',
      color: colors.text,
      paddingHorizontal: 16,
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
    actions: { gap: 4, alignItems: 'flex-end', maxWidth: 130 },
    dangerBtn: {
      backgroundColor: colors.danger,
      borderRadius: 8,
      paddingVertical: 12,
      paddingHorizontal: 16,
    },
    dangerBtnText: { color: '#0f172a', textAlign: 'center', fontWeight: '600' },
  });

  const [token, setToken] = useState('');
  const [status, setStatus] = useState('');
  const [loading, setLoading] = useState(false);
  const [statusFilter, setStatusFilter] = useState('');
  const [orders, setOrders] = useState<Order[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [dispatchQueue, setDispatchQueue] = useState<DispatchQueueItem[]>([]);
  const [riderLoads, setRiderLoads] = useState<RiderLoad[]>([]);

  const api = useMemo(
    () =>
      createApiClient({
        baseUrl: API_BASE,
        getToken: () => token || null,
      }),
    [token],
  );

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const me = await api.me();
      setStatus(`role=${me.role} sub=${me.sub.slice(0, 8)}…`);
      const filter = statusFilter.trim() ? { status: statusFilter.trim() } : undefined;
      const [o, p, n, q, loads] = await Promise.all([
        api.listOrders(filter),
        api.listPayments(),
        api.listNotifications({ limit: 30 }).catch(() => [] as Notification[]),
        api.listDispatchQueue().catch(() => [] as DispatchQueueItem[]),
        api.listDispatchLoads().catch(() => [] as RiderLoad[]),
      ]);
      setOrders(o);
      setPayments(p);
      setNotifications(n);
      setDispatchQueue(q);
      setRiderLoads(loads);
    } catch (e) {
      setStatus(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, [api, statusFilter]);

  const cancel = useCallback(
    async (orderId: string) => {
      setLoading(true);
      try {
        await api.transitionOrderStatus(orderId, 'CANCELLED');
        setStatus(`Cancelled ${orderId.slice(0, 8)}…`);
        await load();
      } catch (e) {
        setStatus(e instanceof Error ? e.message : String(e));
        setLoading(false);
      }
    },
    [api, load],
  );

  const showEvents = useCallback(
    async (orderId: string) => {
      setLoading(true);
      try {
        const ev = await api.getOrderEvents(orderId);
        setStatus(ev.map((e) => `${e.fromStatus}→${e.toStatus}`).join(' · ') || '(no events)');
      } catch (e) {
        setStatus(e instanceof Error ? e.message : String(e));
      } finally {
        setLoading(false);
      }
    },
    [api],
  );

  const advanceToDelivered = useCallback(
    async (orderId: string) => {
      setLoading(true);
      try {
        let order = await api.getOrder(orderId);
        let guard = 0;
        while (String(order.status) !== 'DELIVERED' && guard++ < 12) {
          const next = NEXT[String(order.status)];
          if (!next) throw new Error(`Cannot advance from ${String(order.status)}`);
          order = await api.transitionOrderStatus(orderId, next);
        }
        setStatus(`Advanced ${orderId.slice(0, 8)}… → ${String(order.status)}`);
        await load();
      } catch (e) {
        setStatus(e instanceof Error ? e.message : String(e));
        setLoading(false);
      }
    },
    [api, load],
  );

  const refund = useCallback(
    async (paymentId: string) => {
      setLoading(true);
      try {
        await api.refundPayment(paymentId);
        setStatus(`Refunded ${paymentId.slice(0, 8)}…`);
        await load();
      } catch (e) {
        setStatus(e instanceof Error ? e.message : String(e));
        setLoading(false);
      }
    },
    [api, load],
  );

  const dispatchOnly = useCallback(
    async (orderId: string) => {
      setLoading(true);
      try {
        const a = await api.assignDispatch(orderId);
        setStatus(
          `Dispatched ${orderId.slice(0, 8)}… · rider ${String(a.riderId ?? '—').slice(0, 8)}`,
        );
        await load();
      } catch (e) {
        setStatus(e instanceof Error ? e.message : String(e));
        setLoading(false);
      }
    },
    [api, load],
  );

  const autoAssign = useCallback(async () => {
    setLoading(true);
    try {
      const r = await api.autoAssignDispatch();
      setStatus(`Auto-assigned ${r.count} order(s) (least-load)`);
      await load();
    } catch (e) {
      setStatus(e instanceof Error ? e.message : String(e));
      setLoading(false);
    }
  }, [api, load]);

  return (
    <SafeAreaView style={styles.root}>
      <StatusBar style={isDark ? 'light' : 'dark'} />
      <ScrollView contentContainerStyle={{ paddingBottom: 32 }}>
        <Text style={styles.title}>Faltu Admin Ops</Text>
        <Text style={styles.muted}>Stage 1 Expo · {API_BASE}</Text>

        <Text style={styles.label}>JWT (pnpm mint-token admin)</Text>
        <TextInput
          style={styles.input}
          multiline
          value={token}
          onChangeText={setToken}
          placeholder="eyJ…"
          autoCapitalize="none"
          placeholderTextColor={colors.textMuted}
        />
        <Text style={styles.label}>Order status filter</Text>
        <TextInput
          style={[styles.input, { minHeight: 40 }]}
          value={statusFilter}
          onChangeText={setStatusFilter}
          placeholder="PAYMENT_CONFIRMED"
          autoCapitalize="characters"
          placeholderTextColor={colors.textMuted}
        />
        <View style={styles.row}>
          <Button title="Load ops" onPress={() => void load()} />
        </View>

        {loading ? <ActivityIndicator style={{ marginTop: 12 }} /> : null}
        <Text style={styles.status}>{status}</Text>

        <Text style={styles.section}>Orders ({orders.length})</Text>
        <FlatList
          data={orders}
          scrollEnabled={false}
          keyExtractor={(o: Order) => String(o.id)}
          ListEmptyComponent={<Text style={styles.mutedPad}>No orders</Text>}
          renderItem={({ item }: { item: Order }) => (
            <View style={styles.card}>
              <View style={{ flex: 1 }}>
                <Text style={styles.mono}>{String(item.id).slice(0, 8)}…</Text>
                <Text style={styles.mutedPad}>
                  {String(item.status)} · {item.totalPaisa ?? '—'}p
                </Text>
              </View>
              <View style={styles.actions}>
                <Button
                  title="Events"
                  color={colors.textMuted}
                  onPress={() => void showEvents(String(item.id))}
                />
                {['CREATED','PENDING_PAYMENT','PAYMENT_CONFIRMED','STORE_ACCEPTED','PICKING','PACKED'].includes(String(item.status)) ? (
                  <TouchableOpacity
                    style={styles.dangerBtn}
                    onPress={() => void cancel(String(item.id))}
                  >
                    <Text style={styles.dangerBtnText}>Cancel</Text>
                  </TouchableOpacity>
                ) : null}
                <Button title="→ Delivered" onPress={() => void advanceToDelivered(String(item.id))} />
              </View>
            </View>
          )}
        />

        <Text style={styles.section}>Rider loads ({riderLoads.length})</Text>
        <FlatList
          data={riderLoads}
          scrollEnabled={false}
          keyExtractor={(r: RiderLoad) => r.riderId}
          ListEmptyComponent={<Text style={styles.mutedPad}>—</Text>}
          renderItem={({ item }: { item: RiderLoad }) => (
            <View style={styles.card}>
              <View style={{ flex: 1 }}>
                <Text style={styles.mono}>{item.riderId.slice(0, 8)}…</Text>
                <Text style={styles.mutedPad}>
                  active {item.active}
                  {item.distanceKm != null ? ` · ${item.distanceKm} km` : ''}
                </Text>
              </View>
            </View>
          )}
        />

        <View
          style={[
            styles.row,
            { justifyContent: 'space-between', alignItems: 'center', marginTop: 16 },
          ]}
        >
          <Text style={[styles.section, { marginTop: 0, marginBottom: 0, paddingHorizontal: 0 }]}>
            Dispatch ({dispatchQueue.length})
          </Text>
          <Button title="Auto-assign" onPress={() => void autoAssign()} />
        </View>
        <FlatList
          data={dispatchQueue}
          scrollEnabled={false}
          keyExtractor={(q: DispatchQueueItem) => String(q.id)}
          ListEmptyComponent={<Text style={styles.mutedPad}>Empty queue</Text>}
          renderItem={({ item }: { item: DispatchQueueItem }) => {
            const st = String(item.status);
            const rider = item.assignment?.riderId
              ? String(item.assignment.riderId).slice(0, 8)
              : '—';
            return (
              <View style={styles.card}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.mono}>{String(item.id).slice(0, 8)}…</Text>
                  <Text style={styles.mutedPad}>
                    {st} · rider {rider}…
                  </Text>
                </View>
                {st === 'PACKED' ? (
                  <Button title="Dispatch" onPress={() => void dispatchOnly(String(item.id))} />
                ) : null}
              </View>
            );
          }}
        />

        <Text style={styles.section}>Payments ({payments.length})</Text>
        <FlatList
          data={payments}
          scrollEnabled={false}
          keyExtractor={(p: Payment) => String(p.id)}
          ListEmptyComponent={<Text style={styles.mutedPad}>No payments</Text>}
          renderItem={({ item }: { item: Payment }) => (
            <View style={styles.card}>
              <View style={{ flex: 1 }}>
                <Text style={styles.mono}>{String(item.id).slice(0, 8)}…</Text>
                <Text style={styles.mutedPad}>
                  {String(item.status)} · {item.amountPaisa}p · ord{' '}
                  {String(item.orderId).slice(0, 8)}…
                </Text>
              </View>
              {String(item.status) === 'CONFIRMED' ? (
                <TouchableOpacity
                  style={styles.dangerBtn}
                  onPress={() => void refund(String(item.id))}
                >
                  <Text style={styles.dangerBtnText}>Refund</Text>
                </TouchableOpacity>
              ) : null}
            </View>
          )}
        />

        <Text style={styles.section}>Notifications ({notifications.length})</Text>
        <FlatList
          data={notifications}
          scrollEnabled={false}
          keyExtractor={(n: Notification) => String(n.id)}
          ListEmptyComponent={
            <Text style={styles.mutedPad}>No notifs (drive order status changes)</Text>
          }
          renderItem={({ item }: { item: Notification }) => (
            <View style={styles.card}>
              <View style={{ flex: 1 }}>
                <Text style={styles.mono}>
                  {item.title}
                  {item.read ? '' : ' · new'}
                </Text>
                <Text style={styles.mutedPad}>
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
