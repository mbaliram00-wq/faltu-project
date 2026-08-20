/**
 * Minimal Expo delivery (rider) shell — Stage 1 API via @faltu/api-client.
 * Run: pnpm --filter @faltu/delivery-mobile start
 * Token: paste JWT from `pnpm mint-token rider` (dev only).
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
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { createApiClient, type Order, type DispatchQueueItem } from '@faltu/api-client';

// tsc/node for 3-segment scoped packages (@faltu/modules + exports-only pkg, no
// "main"). dist file = same module the exports map points to; Metro resolves it.
// Real fix: 2-segment pkg name or tsconfig paths entry.
import { useFaltuTheme } from '@faltu/web-tokens/rn';

const API_BASE =
  (typeof process !== 'undefined' && process.env?.EXPO_PUBLIC_API_URL) ||
  'http://localhost:3000';

function nextAction(status: string): { label: string; to: string } | null {
  if (status === 'ASSIGNED') return { label: 'Pick up', to: 'PICKED_UP' };
  if (status === 'PICKED_UP') return { label: 'In transit', to: 'IN_TRANSIT' };
  if (status === 'IN_TRANSIT') return { label: 'Delivered', to: 'DELIVERED' };
  return null;
}

export default function App() {
  const { colors, isDark } = useFaltuTheme({ dark: true });
  const styles = StyleSheet.create({
    root: { flex: 1, padding: 16, backgroundColor: colors.bg },
    title: { fontSize: 22, fontWeight: '700', color: colors.text },
    muted: { color: colors.textMuted, marginTop: 4, fontSize: 13 },
    label: { marginTop: 12, fontWeight: '600', color: colors.textSecondary },
    input: {
      borderWidth: 1,
      borderColor: colors.borderStrong,
      borderRadius: 8,
      padding: 8,
      minHeight: 64,
      marginTop: 4,
      backgroundColor: colors.surface,
      color: colors.text,
      fontSize: 12,
    },
    row: { marginTop: 8, alignItems: 'flex-start' },
    status: { marginTop: 8, color: colors.accent, minHeight: 20 },
    section: { marginTop: 16, marginBottom: 8, fontWeight: '700', color: colors.text },
    card: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      paddingVertical: 10,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.border,
    },
    orderId: { fontWeight: '600', color: colors.text, fontFamily: 'monospace' },
    actions: { gap: 4, alignItems: 'flex-end' },
    dangerBtn: {
      backgroundColor: colors.danger,
      borderRadius: 8,
      paddingVertical: 12,
      paddingHorizontal: 16,
    },
    dangerBtnText: { color: '#0f172a', textAlign: 'center', fontWeight: '600' },
    badge: {
      color: colors.statusSuccess,
      fontWeight: '600',
      fontSize: 12,
      paddingHorizontal: 8,
    },
  });
  const [token, setToken] = useState('');
  const [status, setStatus] = useState('');
  const [loading, setLoading] = useState(false);
  const [riderId, setRiderId] = useState('');
  const [orders, setOrders] = useState<Order[]>([]);
  const [dispatchQueue, setDispatchQueue] = useState<DispatchQueueItem[]>([]);
  const [myJobs, setMyJobs] = useState<DispatchQueueItem[]>([]);

  const api = useMemo(
    () =>
      createApiClient({
        baseUrl: API_BASE,
        getToken: () => token || null,
      }),
    [token],
  );

  const reloadLists = useCallback(async () => {
    const [list, q, mine] = await Promise.all([
      api.listOrders(),
      api.listDispatchQueue().catch(() => [] as DispatchQueueItem[]),
      api.listMyDispatchAssignments().catch(() => [] as DispatchQueueItem[]),
    ]);
    setOrders(list);
    setDispatchQueue(q);
    setMyJobs(mine);
  }, [api]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const me = await api.me();
      setRiderId(me.sub);
      setStatus(`role=${me.role} sub=${me.sub.slice(0, 8)}…`);
      await reloadLists();
    } catch (e) {
      setStatus(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, [api, reloadLists]);

  const advance = useCallback(
    async (orderId: string, to: string) => {
      setLoading(true);
      try {
        await api.transitionOrderStatus(orderId, to);
        await reloadLists();
        setStatus(`${to} · ${orderId.slice(0, 8)}…`);
      } catch (e) {
        setStatus(e instanceof Error ? e.message : String(e));
      } finally {
        setLoading(false);
      }
    },
    [api, reloadLists],
  );

  const failDelivery = useCallback(
    async (orderId: string) => {
      setLoading(true);
      try {
        await api.transitionOrderStatus(orderId, 'FAILED_DELIVERY');
        await reloadLists();
        setStatus(`FAILED_DELIVERY · ${orderId.slice(0, 8)}…`);
      } catch (e) {
        setStatus(e instanceof Error ? e.message : String(e));
      } finally {
        setLoading(false);
      }
    },
    [api, reloadLists],
  );

  const active = orders.filter((o) =>
    ['ASSIGNED', 'PICKED_UP', 'IN_TRANSIT'].includes(String(o.status)),
  );

  return (
    <SafeAreaView style={styles.root}>
      <StatusBar style={isDark ? 'light' : 'dark'} />
      <Text style={styles.title}>Faltu Delivery</Text>
      <Text style={styles.muted}>Stage 1 Expo · rider · {API_BASE}</Text>

      <Text style={styles.label}>JWT (pnpm mint-token rider)</Text>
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
        <Button title="Load orders" onPress={() => void load()} />
        <Button
          title="Share location"
          color={colors.textMuted}
          onPress={() => {
            void (async () => {
              setLoading(true);
              try {
                // Demo coords near store (Gurgaon Sec 29)
                const loc = await api.updateDispatchLocation(28.461, 77.028);
                setStatus(`Location ${loc.lat.toFixed(3)}, ${loc.lng.toFixed(3)}`);
              } catch (e) {
                setStatus(e instanceof Error ? e.message : String(e));
              } finally {
                setLoading(false);
              }
            })();
          }}
        />
      </View>

      {loading ? <ActivityIndicator style={{ marginTop: 12 }} /> : null}
      <Text style={styles.status}>{status}</Text>

      <Text style={styles.section}>My jobs ({myJobs.length})</Text>
      <Text style={styles.muted}>GET /dispatch/my-assignments</Text>
      <FlatList
        style={{ maxHeight: 120 }}
        data={myJobs}
        keyExtractor={(q: DispatchQueueItem) => String(q.id)}
        ListEmptyComponent={<Text style={styles.muted}>No active jobs for you</Text>}
        renderItem={({ item }: { item: DispatchQueueItem }) => (
          <View style={styles.card}>
            <View style={{ flex: 1 }}>
              <Text style={styles.orderId}>{String(item.id).slice(0, 8)}…</Text>
              <Text style={styles.muted}>
                {String(item.status)} · {item.totalPaisa ?? '—'}p
              </Text>
            </View>
          </View>
        )}
      />

      <Text style={styles.section}>Dispatch board ({dispatchQueue.length})</Text>
      <FlatList
        style={{ maxHeight: 140 }}
        data={dispatchQueue}
        keyExtractor={(q: DispatchQueueItem) => String(q.id)}
        ListEmptyComponent={<Text style={styles.muted}>No packed/assigned jobs</Text>}
        renderItem={({ item }: { item: DispatchQueueItem }) => {
          const isMine = item.assignment?.riderId === riderId;
          const rid = item.assignment?.riderId
            ? String(item.assignment.riderId).slice(0, 8)
            : '—';
          return (
            <View style={styles.card}>
              <View style={{ flex: 1 }}>
                <Text style={styles.orderId}>
                  {String(item.id).slice(0, 8)}…{isMine ? ' · you' : ''}
                </Text>
                <Text style={styles.muted}>
                  {String(item.status)} · rider {rid}…
                </Text>
              </View>
            </View>
          );
        }}
      />

      <Text style={styles.section}>
        Active ({active.length}) · all ({orders.length})
      </Text>
      <FlatList
        data={orders}
        keyExtractor={(o: Order) => String(o.id)}
        ListEmptyComponent={
          <Text style={styles.muted}>Load rider token to see store queue</Text>
        }
        renderItem={({ item }: { item: Order }) => {
          const st = String(item.status);
          const action = nextAction(st);
          const asg = dispatchQueue.find((q) => String(q.id) === String(item.id));
          const rid = asg?.assignment?.riderId
            ? String(asg.assignment.riderId).slice(0, 8)
            : '—';
          return (
            <View style={styles.card}>
              <View style={{ flex: 1 }}>
                <Text style={styles.orderId}>{String(item.id).slice(0, 8)}…</Text>
                <Text style={styles.muted}>
                  {st} · {item.totalPaisa ?? '—'}p · asg {rid}…
                </Text>
              </View>
              <View style={styles.actions}>
                {action ? (
                  <Button
                    title={action.label}
                    onPress={() => void advance(String(item.id), action.to)}
                  />
                ) : null}
                {st === 'IN_TRANSIT' ? (
                  <TouchableOpacity
                    style={styles.dangerBtn}
                    onPress={() => void failDelivery(String(item.id))}
                  >
                    <Text style={styles.dangerBtnText}>Failed</Text>
                  </TouchableOpacity>
                ) : null}
                {st === 'FAILED_DELIVERY' ? (
                  <Button
                    title="Returned"
                    onPress={() => void advance(String(item.id), 'RETURNED')}
                  />
                ) : null}
                {st === 'DELIVERED' || st === 'RETURNED' ? (
                  <Text style={styles.badge}>done</Text>
                ) : null}
              </View>
            </View>
          );
        }}
      />
    </SafeAreaView>
  );
}
