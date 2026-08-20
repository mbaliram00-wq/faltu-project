/**
 * Minimal Expo manager shell — Stage 1 API via @faltu/api-client.
 * Run: pnpm --filter @faltu/manager-mobile start
 * Token: paste JWT from `pnpm mint-token manager` (dev only).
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
import {
  createApiClient,
  type InventoryLevel,
  type Order,
  type StoreProduct,
  type DispatchQueueItem,
  type RiderLoad,
} from '@faltu/api-client';

// relative import to built dist instead of '@faltu/modules/web-tokens/rn'
import { useFaltuTheme } from '@faltu/web-tokens/rn';

const API_BASE =
  (typeof process !== 'undefined' && process.env?.EXPO_PUBLIC_API_URL) ||
  'http://localhost:3000';
const DEMO_STORE = '22222222-2222-4222-8222-222222222222';

export default function App() {
  const { colors, isDark } = useFaltuTheme({ dark: true });
  const styles = useMemo(() => createStyles(colors), [colors]);

  const [token, setToken] = useState('');
  const [status, setStatus] = useState('');
  const [loading, setLoading] = useState(false);
  const [storeId, setStoreId] = useState(DEMO_STORE);
  const [statusFilter, setStatusFilter] = useState('');
  const [orders, setOrders] = useState<Order[]>([]);
  const [products, setProducts] = useState<StoreProduct[]>([]);
  const [inventory, setInventory] = useState<InventoryLevel[]>([]);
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
      const sid = (me.storeId as string | undefined) || DEMO_STORE;
      setStoreId(sid);
      setStatus(`role=${me.role} store=${sid.slice(0, 8)}…`);
      const filter = statusFilter.trim() ? { status: statusFilter.trim() } : undefined;
      const [o, p, inv, q, loads] = await Promise.all([
        api.listOrders(filter),
        api.listStoreProducts(sid),
        api.listStoreInventory(sid),
        api.listDispatchQueue().catch(() => [] as DispatchQueueItem[]),
        api.listDispatchLoads().catch(() => [] as RiderLoad[]),
      ]);
      setOrders(o);
      setProducts(p);
      setInventory(inv);
      setDispatchQueue(q);
      setRiderLoads(loads);
    } catch (e) {
      setStatus(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, [api, statusFilter]);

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
      setStatus(`Auto-assigned ${r.count} order(s)`);
      await load();
    } catch (e) {
      setStatus(e instanceof Error ? e.message : String(e));
      setLoading(false);
    }
  }, [api, load]);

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

  const markReturned = useCallback(
    async (orderId: string) => {
      setLoading(true);
      try {
        await api.transitionOrderStatus(orderId, 'RETURNED');
        setStatus(`Returned ${orderId.slice(0, 8)}… (stock released)`);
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
        setStatus(
          ev.map((e) => `${e.fromStatus}→${e.toStatus}`).join(' · ') || '(no events)',
        );
      } catch (e) {
        setStatus(e instanceof Error ? e.message : String(e));
      } finally {
        setLoading(false);
      }
    },
    [api],
  );

  const restock = useCallback(
    async (productId: string) => {
      setLoading(true);
      try {
        await api.restockInventory(storeId, productId, 10);
        setInventory(await api.listStoreInventory(storeId));
        setStatus(`Restocked +10 · ${productId.slice(0, 8)}…`);
      } catch (e) {
        setStatus(e instanceof Error ? e.message : String(e));
      } finally {
        setLoading(false);
      }
    },
    [api, storeId],
  );

  const invFor = (productId: string) =>
    inventory.find((i) => String(i.productId) === String(productId));

  return (
    <SafeAreaView style={styles.root}>
      <StatusBar style={isDark ? 'light' : 'dark'} />
      <Text style={styles.title}>Faltu Manager</Text>
      <Text style={styles.muted}>Stage 1 Expo · control · {API_BASE}</Text>

      <Text style={styles.label}>JWT (pnpm mint-token manager)</Text>
      <TextInput
        style={styles.input}
        multiline
        value={token}
        onChangeText={setToken}
        placeholder="eyJ…"
        autoCapitalize="none"
        placeholderTextColor={colors.textMuted}
      />
      <Text style={styles.label}>Status filter (optional)</Text>
      <TextInput
        style={[styles.input, { minHeight: 40 }]}
        value={statusFilter}
        onChangeText={setStatusFilter}
        placeholder="PAYMENT_CONFIRMED"
        autoCapitalize="characters"
        placeholderTextColor={colors.textMuted}
      />
      <View style={styles.row}>
        <Button title="Load store" onPress={() => void load()} />
      </View>

      {loading ? <ActivityIndicator style={{ marginTop: 12 }} /> : null}
      <Text style={styles.status}>{status}</Text>

      <Text style={styles.section}>Orders ({orders.length})</Text>
      <FlatList
        style={{ maxHeight: 260 }}
        data={orders}
        keyExtractor={(o: Order) => String(o.id)}
        ListEmptyComponent={<Text style={styles.muted}>No orders</Text>}
        renderItem={({ item }: { item: Order }) => {
          const st = String(item.status);
          return (
            <View style={styles.card}>
              <View style={{ flex: 1 }}>
                <Text style={styles.mono}>{String(item.id).slice(0, 8)}…</Text>
                <Text style={styles.muted}>
                  {st} · {item.totalPaisa ?? '—'}p
                </Text>
              </View>
              <View style={styles.actions}>
                {st === 'FAILED_DELIVERY' ? (
                  <Button title="Returned" onPress={() => void markReturned(String(item.id))} />
                ) : null}
                <Button
                  title="Events"
                  color={colors.textMuted}
                  onPress={() => void showEvents(String(item.id))}
                />
                <TouchableOpacity
                  style={styles.dangerBtn}
                  onPress={() => void cancel(String(item.id))}
                >
                  <Text style={styles.dangerBtnText}>Cancel</Text>
                </TouchableOpacity>
              </View>
            </View>
          );
        }}
      />

      <Text style={styles.section}>Rider loads ({riderLoads.length})</Text>
      <FlatList
        style={{ maxHeight: 80 }}
        data={riderLoads}
        keyExtractor={(r: RiderLoad) => r.riderId}
        ListEmptyComponent={<Text style={styles.muted}>—</Text>}
        renderItem={({ item }: { item: RiderLoad }) => (
          <View style={styles.card}>
            <View style={{ flex: 1 }}>
              <Text style={styles.mono}>{item.riderId.slice(0, 8)}…</Text>
              <Text style={styles.muted}>
                active {item.active}
                {item.distanceKm != null ? ` · ${item.distanceKm} km` : ''}
              </Text>
            </View>
          </View>
        )}
      />

      <View style={[styles.row, { justifyContent: 'space-between', alignItems: 'center' }]}>
        <Text style={styles.section}>Dispatch queue ({dispatchQueue.length})</Text>
        <Button title="Auto-assign" onPress={() => void autoAssign()} />
      </View>
      <FlatList
        style={{ maxHeight: 160 }}
        data={dispatchQueue}
        keyExtractor={(q: DispatchQueueItem) => String(q.id)}
        ListEmptyComponent={<Text style={styles.muted}>Empty</Text>}
        renderItem={({ item }: { item: DispatchQueueItem }) => {
          const st = String(item.status);
          const rider = item.assignment?.riderId
            ? String(item.assignment.riderId).slice(0, 8)
            : '—';
          return (
            <View style={styles.card}>
              <View style={{ flex: 1 }}>
                <Text style={styles.mono}>{String(item.id).slice(0, 8)}…</Text>
                <Text style={styles.muted}>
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

      <Text style={styles.section}>Stock</Text>
      <FlatList
        data={products}
        keyExtractor={(p: StoreProduct) => String(p.id)}
        ListEmptyComponent={<Text style={styles.muted}>Load manager token</Text>}
        renderItem={({ item }: { item: StoreProduct }) => {
          const inv = invFor(String(item.id));
          return (
            <View style={styles.card}>
              <View style={{ flex: 1 }}>
                <Text style={styles.productName}>{item.name}</Text>
                <Text style={styles.muted}>
                  avail {inv?.available ?? 0} · rsvd {inv?.reserved ?? 0}
                </Text>
              </View>
              <Button title="+10" onPress={() => void restock(String(item.id))} />
            </View>
          );
        }}
      />
    </SafeAreaView>
  );
}

function createStyles(colors: ReturnType<typeof useFaltuTheme>['colors']) {
  return StyleSheet.create({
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
    mono: { fontWeight: '600', color: colors.text, fontFamily: 'monospace' },
    productName: { fontWeight: '600', color: colors.text },
    actions: { gap: 4, alignItems: 'flex-end', maxWidth: 120 },
    dangerBtn: {
      backgroundColor: colors.danger,
      borderRadius: 8,
      paddingVertical: 12,
      paddingHorizontal: 16,
    },
    dangerBtnText: { color: '#0f172a', textAlign: 'center', fontWeight: '600' },
  });
}