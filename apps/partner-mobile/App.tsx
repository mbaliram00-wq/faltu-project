/**
 * Expo partner shell — full rebuild with 7 tabs.
 * Tabs: Dashboard · Orders · Dispatch · Inventory · Supply · Statements · Profile
 * Run: pnpm --filter @faltu/partner-mobile start
 * Token: paste JWT from `pnpm mint-token partner`
 */
import { useCallback, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Button,
  FlatList,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { Feather } from '@expo/vector-icons';
import {
  createApiClient,
  type AuthUser,
  type InventoryLevel,
  type Order,
  type StoreProduct,
  type DispatchQueueItem,
  type RiderLoad,
  type Notification,
} from '@faltu/api-client';
import { useFaltuTheme } from '@faltu/web-tokens/rn';

const API_BASE =
  (typeof process !== 'undefined' && process.env?.EXPO_PUBLIC_API_URL) ||
  'http://localhost:3000';
const DEMO_STORE = '22222222-2222-4222-8222-222222222222';

type Tab = 'dashboard' | 'orders' | 'dispatch' | 'inventory' | 'supply' | 'statements' | 'profile';

const TABS: { key: Tab; label: string; icon: React.ComponentProps<typeof Feather>['name'] }[] = [
  { key: 'dashboard', label: 'Dashboard', icon: 'layout' },
  { key: 'orders', label: 'Orders', icon: 'package' },
  { key: 'dispatch', label: 'Dispatch', icon: 'truck' },
  { key: 'inventory', label: 'Inventory', icon: 'list' },
  { key: 'supply', label: 'Supply', icon: 'download' },
  { key: 'statements', label: 'Settlements', icon: 'file-text' },
  { key: 'profile', label: 'Profile', icon: 'user' },
];

function paisa(n: number): string { return `₹${(n / 100).toFixed(0)}`; }
function short(id: string): string { return id.slice(0, 8); }

function orderAction(status: string): { label: string; to: string } | null {
  if (status === 'PAYMENT_CONFIRMED') return { label: 'Accept', to: 'STORE_ACCEPTED' };
  if (status === 'PACKED' || status === 'STORE_ACCEPTED') return { label: 'Assign', to: 'ASSIGNED' };
  return null;
}

export default function App() {
  const { colors, space, radius, isDark } = useFaltuTheme({ dark: true });

  const styles = useMemo(() => StyleSheet.create({
    root: { flex: 1, backgroundColor: colors.bg },
    scroll: { flex: 1, padding: space.md },
    title: { fontSize: 22, fontWeight: '700', color: colors.text },
    muted: { color: colors.textMuted, marginTop: 4, fontSize: 13 },
    label: { marginTop: 12, fontWeight: '600', color: colors.textSecondary },
    input: {
      borderWidth: 1, borderColor: colors.borderStrong, borderRadius: radius.md,
      padding: space.xs, minHeight: 64, marginTop: 4,
      backgroundColor: colors.surface, color: colors.text, fontSize: 12,
    },
    row: { marginTop: 8, flexDirection: 'row' as const, gap: 8, alignItems: 'flex-start' as const },
    status: { marginTop: 8, color: colors.accent, minHeight: 20, fontSize: 12 },
    section: { marginTop: 16, marginBottom: 8, fontWeight: '700' as const, color: colors.text, fontSize: 14 },
    card: {
      flexDirection: 'row' as const, alignItems: 'center', gap: 8,
      paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.border,
    },
    mono: { fontWeight: '600' as const, color: colors.text, fontFamily: 'monospace', fontSize: 13 },
    productName: { fontWeight: '600' as const, color: colors.text },
    actions: { gap: 4, alignItems: 'flex-end' as const },
    emptyState: { alignItems: 'center', justifyContent: 'center', paddingVertical: 32, gap: 8 },
    emptyStateText: { color: colors.textMuted, fontSize: 14, textAlign: 'center' as const },
    emptyStateSubtext: { color: colors.textMuted, fontSize: 12, textAlign: 'center' as const },
    fillBtn: {
      borderRadius: radius.md, paddingVertical: 10, paddingHorizontal: 14,
      alignItems: 'center',
    },
    fillBtnText: { color: isDark ? '#0f172a' : '#ffffff', fontWeight: '600' as const, textAlign: 'center' as const, fontSize: 12 },
    bentoRow: { flexDirection: 'row' as const, gap: 8, marginTop: 8 },
    bentoCard: {
      flex: 1, backgroundColor: colors.surface, borderRadius: radius.md,
      padding: space.md, borderWidth: 1, borderColor: colors.borderStrong,
    },
    bentoLabel: { fontSize: 11, color: colors.textMuted },
    bentoValue: { fontSize: 20, fontWeight: '700' as const, color: colors.text, marginTop: 4 },
    lowStockBadge: {
      backgroundColor: colors.statusError, borderRadius: radius.full,
      paddingHorizontal: 6, paddingVertical: 2, alignSelf: 'flex-start' as const, marginTop: 4,
    },
    lowStockText: { color: '#fff', fontSize: 10, fontWeight: '700' as const },
    pendingBadge: {
      backgroundColor: colors.statusWarning, borderRadius: radius.full,
      paddingHorizontal: 6, paddingVertical: 2, alignSelf: 'flex-start' as const, marginTop: 4,
    },
    pendingText: { color: '#0f172a', fontSize: 10, fontWeight: '700' as const },
    tabBar: {
      flexDirection: 'row' as const, borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: colors.border, backgroundColor: colors.surface, height: 56,
    },
    tab: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingVertical: 6, gap: 2 },
    tabLabel: { fontSize: 10, fontWeight: '500' as const },
    tabBadge: {
      position: 'absolute', top: 2, right: '25%', minWidth: 16, height: 16,
      borderRadius: 8, backgroundColor: colors.danger, color: '#fff',
      fontSize: 9, fontWeight: '700' as const, textAlign: 'center' as const,
      lineHeight: 16, paddingHorizontal: 4, overflow: 'hidden' as const,
    },
    profileRow: {
      flexDirection: 'row' as const, justifyContent: 'space-between', paddingVertical: 10,
      borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border,
    },
    profileLabel: { color: colors.text, fontSize: 14 },
    profileValue: { color: colors.textMuted, fontSize: 14 },
    faqItem: {
      paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.border,
    },
    faqQ: { fontWeight: '600' as const, color: colors.text, fontSize: 13 },
    faqA: { color: colors.textMuted, fontSize: 12, marginTop: 2 },
    detailRow: { flexDirection: 'row' as const, justifyContent: 'space-between', paddingVertical: 6 },
    detailLabel: { color: colors.textMuted, fontSize: 13 },
    detailValue: { color: colors.text, fontSize: 13, fontWeight: '500' as const },
    dangerBtn: {
      backgroundColor: colors.danger, borderRadius: radius.md,
      paddingVertical: 10, paddingHorizontal: 14,
    },
    dangerBtnText: { color: '#0f172a', textAlign: 'center' as const, fontWeight: '600' as const, fontSize: 12 },
  }), [colors, isDark]);

  const tabStyles = useMemo(() => StyleSheet.create({
    tabBar: {
      flexDirection: 'row' as const, borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: colors.border, backgroundColor: colors.surface, height: 56,
    },
    tab: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingVertical: 6, gap: 2 },
    tabLabel: { fontSize: 10, fontWeight: '500' as const },
    tabBadge: {
      position: 'absolute', top: 2, right: '25%', minWidth: 16, height: 16,
      borderRadius: 8, backgroundColor: colors.danger, color: '#fff',
      fontSize: 9, fontWeight: '700' as const, textAlign: 'center' as const,
      lineHeight: 16, paddingHorizontal: 4, overflow: 'hidden' as const,
    },
  }), [colors]);

  const [token, setToken] = useState('');
  const [status, setStatus] = useState('');
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [storeId, setStoreId] = useState(DEMO_STORE);
  const [me, setMe] = useState<AuthUser | null>(null);
  const [orders, setOrders] = useState<Order[]>([]);
  const [products, setProducts] = useState<StoreProduct[]>([]);
  const [inventory, setInventory] = useState<InventoryLevel[]>([]);
  const [dispatchQueue, setDispatchQueue] = useState<DispatchQueueItem[]>([]);
  const [riderLoads, setRiderLoads] = useState<RiderLoad[]>([]);
  const [activeTab, setActiveTab] = useState<Tab>('dashboard');
  const [supplyOrders, setSupplyOrders] = useState<{ id: string; supplierId: string; status: string; grossPaisa: number; netPaisa: number; createdAt: string }[]>([]);
  const [statements, setStatements] = useState<{ id: string; cycleStart: string; cycleEnd: string; grossPaisa: number; netPaisa: number; deductionsPaisa: number; status: string }[]>([]);
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [selectedOrder, setSelectedOrder] = useState<Order | null>(null);

  const api = useMemo(
    () => createApiClient({ baseUrl: API_BASE, getToken: () => token || null }),
    [token],
  );

  const lowStockCount = useMemo(
    () => products.filter((p) => { const inv = inventory.find((i) => String(i.productId) === String(p.id)); return (inv?.available ?? 0) > 0 && (inv?.available ?? 0) < 5; }).length,
    [products, inventory],
  );

  const supplyPendingCount = useMemo(
    () => supplyOrders.filter((s) => s.status === 'PENDING').length,
    [supplyOrders],
  );

  const unreadCount = useMemo(
    () => notifications.filter((n) => !n.read).length,
    [notifications],
  );

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const u = await api.me();
      setMe(u);
      const sid = (u.storeId as string | undefined) || DEMO_STORE;
      setStoreId(sid);
      setStatus(`role=${u.role} store=${short(sid)}…`);
      const [o, p, inv, q, loads] = await Promise.all([
        api.listOrders(),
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
      try { setSupplyOrders(await api.listSupplyOrders()); } catch (e) { setStatus(prev => prev ? `${prev}; supply: ${String(e)}` : `Supply: ${String(e)}`); }
      try { setStatements(await api.listSupplierStatements()); } catch (e) { setStatus(prev => prev ? `${prev}; statements: ${String(e)}` : `Statements: ${String(e)}`); }
      try { setNotifications(await api.listNotifications({ limit: 40 })); } catch (e) { setStatus(prev => prev ? `${prev}; notifs: ${String(e)}` : `Notifs: ${String(e)}`); }
    } catch (e) {
      setStatus(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, [api]);

  const onRefresh = useCallback(() => {
    setRefreshing(true);
    void load().finally(() => setRefreshing(false));
  }, [load]);

  const advance = useCallback(
    async (orderId: string, to: string) => {
      setLoading(true);
      try {
        let target = to;
        if (to === 'ASSIGNED') {
          let o = await api.getOrder(orderId);
          const walk: string[] = [];
          if (String(o.status) === 'STORE_ACCEPTED') walk.push('PICKING', 'PACKED');
          else if (String(o.status) === 'PICKING') walk.push('PACKED');
          for (const step of walk) {
            o = await api.transitionOrderStatus(orderId, step);
          }
          if (String(o.status) === 'PACKED' || String(o.status) === 'ASSIGNED') {
            const a = await api.assignDispatch(orderId);
            target = `ASSIGNED · rider ${String(a.riderId ?? '—').slice(0, 8)}`;
          } else {
            target = String(o.status);
          }
        } else {
          await api.transitionOrderStatus(orderId, to);
        }
        const [o, q] = await Promise.all([
          api.listOrders(),
          api.listDispatchQueue().catch(() => [] as DispatchQueueItem[]),
        ]);
        setOrders(o);
        setDispatchQueue(q);
        setStatus(`${target} · ${short(orderId)}…`);
      } catch (e) {
        setStatus(e instanceof Error ? e.message : String(e));
      } finally {
        setLoading(false);
      }
    },
    [api],
  );

  const dispatchOnly = useCallback(
    async (orderId: string) => {
      setLoading(true);
      try {
        const a = await api.assignDispatch(orderId);
        const [o, q] = await Promise.all([
          api.listOrders(),
          api.listDispatchQueue().catch(() => [] as DispatchQueueItem[]),
        ]);
        setOrders(o);
        setDispatchQueue(q);
        setStatus(`Dispatched ${short(orderId)}… · rider ${String(a.riderId ?? '—').slice(0, 8)}`);
      } catch (e) {
        setStatus(e instanceof Error ? e.message : String(e));
      } finally {
        setLoading(false);
      }
    },
    [api],
  );

  const autoAssign = useCallback(async () => {
    setLoading(true);
    try {
      const r = await api.autoAssignDispatch();
      const [o, q] = await Promise.all([
        api.listOrders(),
        api.listDispatchQueue().catch(() => [] as DispatchQueueItem[]),
      ]);
      setOrders(o);
      setDispatchQueue(q);
      setStatus(`Auto-assigned ${r.count} order(s)`);
    } catch (e) {
      setStatus(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, [api]);

  const restock = useCallback(
    async (productId: string) => {
      setLoading(true);
      try {
        await api.restockInventory(storeId, productId, 10);
        setInventory(await api.listStoreInventory(storeId));
        setStatus(`Restocked +10 · ${short(productId)}…`);
      } catch (e) {
        setStatus(e instanceof Error ? e.message : String(e));
      } finally {
        setLoading(false);
      }
    },
    [api, storeId],
  );

  const transitionSupply = useCallback(
    async (id: string, to: 'ACCEPTED' | 'REJECTED' | 'FULFILLED') => {
      setLoading(true);
      try {
        await api.transitionSupplyOrder(id, to);
        setSupplyOrders(await api.listSupplyOrders());
        setStatus(`Supply ${to.toLowerCase()} · ${short(id)}…`);
      } catch (e) {
        setStatus(e instanceof Error ? e.message : String(e));
      } finally {
        setLoading(false);
      }
    },
    [api],
  );

  const invFor = (productId: string) =>
    inventory.find((i) => String(i.productId) === String(productId));

  const renderEmpty = (iconName: React.ComponentProps<typeof Feather>['name'], title: string, sub: string) => (
    <View style={styles.emptyState}>
      <Feather name={iconName} size={48} color={colors.textMuted} />
      <Text style={styles.emptyStateText}>{title}</Text>
      <Text style={styles.emptyStateSubtext}>{sub}</Text>
    </View>
  );

  const renderDashboard = () => {
    const totalRevenue = orders.reduce((sum, o) => sum + (typeof o.totalPaisa === 'number' ? o.totalPaisa : 0), 0);
    const avgOrder = orders.length > 0 ? Math.round(totalRevenue / orders.length) : 0;
    return (
      <ScrollView
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
        contentContainerStyle={{ paddingBottom: 16 }}
      >
        <Text style={styles.section}>Today</Text>
        <View style={styles.bentoRow}>
          <View style={styles.bentoCard}>
            <Text style={styles.bentoLabel}>Orders</Text>
            <Text style={styles.bentoValue}>{orders.length}</Text>
          </View>
          <View style={styles.bentoCard}>
            <Text style={styles.bentoLabel}>Revenue</Text>
            <Text style={styles.bentoValue}>{paisa(totalRevenue)}</Text>
          </View>
          <View style={styles.bentoCard}>
            <Text style={styles.bentoLabel}>Avg order</Text>
            <Text style={styles.bentoValue}>{orders.length > 0 ? paisa(avgOrder) : '—'}</Text>
          </View>
        </View>
        <Text style={styles.section}>Quick actions</Text>
        <View style={styles.row}>
          <TouchableOpacity style={styles.fillBtn} activeOpacity={0.7} onPress={() => void autoAssign()}>
            <Text style={styles.fillBtnText}>Auto-assign</Text>
          </TouchableOpacity>
        </View>
        <Text style={styles.section}>Recent orders</Text>
        {orders.length === 0
          ? renderEmpty('layout', 'No orders yet', 'Incoming orders will appear here')
          : orders.slice(0, 5).map((o) => (
            <View key={String(o.id)} style={styles.card}>
              <View style={{ flex: 1 }}>
                <Text style={styles.mono}>{short(String(o.id))}…</Text>
                <Text style={styles.muted}>{String(o.status)} · {typeof o.totalPaisa === 'number' ? paisa(o.totalPaisa) : '—'}</Text>
              </View>
            </View>
          ))
        }
      </ScrollView>
    );
  };

  const renderOrders = () => {
    if (selectedOrder) {
      const o = selectedOrder;
      const st = String(o.status);
      const action = orderAction(st);
      return (
        <ScrollView
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
          contentContainerStyle={{ paddingBottom: 16 }}
        >
          <TouchableOpacity onPress={() => setSelectedOrder(null)} style={{ marginBottom: 8 }}>
            <Text style={[styles.muted, { color: colors.accent }]}>← Back to orders</Text>
          </TouchableOpacity>
          <Text style={styles.section}>Order {short(String(o.id))}…</Text>
          <View style={styles.detailRow}><Text style={styles.detailLabel}>Status</Text><Text style={styles.detailValue}>{st}</Text></View>
          <View style={styles.detailRow}><Text style={styles.detailLabel}>Total</Text><Text style={styles.detailValue}>{typeof o.totalPaisa === 'number' ? paisa(o.totalPaisa) : '—'}</Text></View>
          <View style={styles.detailRow}><Text style={styles.detailLabel}>Store</Text><Text style={styles.detailValue}>{short(String(o.storeId))}…</Text></View>
          <View style={styles.detailRow}><Text style={styles.detailLabel}>Customer</Text><Text style={styles.detailValue}>{short(String(o.userId))}…</Text></View>
          {o.items ? (
            <>
              <Text style={styles.section}>Items ({o.items.length})</Text>
              {o.items.map((it, idx) => (
                <View key={idx} style={styles.card}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.mono}>{short(String(it.productId))}…</Text>
                    <Text style={styles.muted}>× {it.quantity}{it.substituteOfProductId ? ' (substitute)' : ''}</Text>
                  </View>
                </View>
              ))}
            </>
          ) : null}
          <View style={styles.row}>
            {action ? <Button title={action.label} onPress={() => void advance(String(o.id), action.to)} /> : null}
          </View>
        </ScrollView>
      );
    }
    return (
      <FlatList
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
        data={orders}
        keyExtractor={(o: Order) => String(o.id)}
        ListEmptyComponent={renderEmpty('package', 'No orders', 'Incoming orders will appear here')}
        renderItem={({ item }: { item: Order }) => {
          const st = String(item.status);
          const action = orderAction(st);
          const n = item.items?.length ?? 0;
          return (
            <TouchableOpacity style={styles.card} activeOpacity={0.7} onPress={() => setSelectedOrder(item)}>
              <View style={{ flex: 1 }}>
                <Text style={styles.mono}>{short(String(item.id))}…</Text>
                <Text style={styles.muted}>{st} · {typeof item.totalPaisa === 'number' ? paisa(item.totalPaisa) : '—'} · {n} line(s)</Text>
              </View>
              {action ? <Button title={action.label} onPress={() => void advance(String(item.id), action.to)} /> : null}
            </TouchableOpacity>
          );
        }}
      />
    );
  };

  const renderDispatch = () => (
    <ScrollView
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
      contentContainerStyle={{ paddingBottom: 16 }}
    >
      <Text style={styles.section}>Rider loads ({riderLoads.length})</Text>
      {riderLoads.length === 0
        ? renderEmpty('truck', 'No riders active', 'Riders will appear when online')
        : riderLoads.map((r) => (
          <View key={r.riderId} style={styles.card}>
            <View style={{ flex: 1 }}>
              <Text style={styles.mono}>{short(r.riderId)}…</Text>
              <Text style={styles.muted}>active {r.active}{r.distanceKm != null ? ` · ${r.distanceKm} km` : ''}</Text>
            </View>
          </View>
        ))
      }
      <View style={[styles.row, { justifyContent: 'space-between', alignItems: 'center' }]}>
        <Text style={styles.section}>Dispatch queue ({dispatchQueue.length})</Text>
        <TouchableOpacity style={styles.fillBtn} activeOpacity={0.7} onPress={() => void autoAssign()}>
          <Text style={styles.fillBtnText}>Auto-assign</Text>
        </TouchableOpacity>
      </View>
      {dispatchQueue.length === 0
        ? renderEmpty('truck', 'Empty queue', 'Pack orders first, then dispatch')
        : dispatchQueue.map((q) => {
          const st = String(q.status);
          const rider = q.assignment?.riderId ? String(q.assignment.riderId).slice(0, 8) : '—';
          return (
            <View key={String(q.id)} style={styles.card}>
              <View style={{ flex: 1 }}>
                <Text style={styles.mono}>{short(String(q.id))}…</Text>
                <Text style={styles.muted}>{st} · rider {rider}…</Text>
              </View>
              {st === 'PACKED' ? <Button title="Dispatch" onPress={() => void dispatchOnly(String(q.id))} /> : null}
            </View>
          );
        })
      }
    </ScrollView>
  );

  const renderInventory = () => (
    <FlatList
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
      data={products}
      keyExtractor={(p: StoreProduct) => String(p.id)}
      ListEmptyComponent={renderEmpty('list', 'No products', 'Load partner token to see inventory')}
      renderItem={({ item }: { item: StoreProduct }) => {
        const inv = invFor(String(item.id));
        const avail = inv?.available ?? 0;
        const isLow = avail > 0 && avail < 5;
        return (
          <View style={styles.card}>
            <View style={{ flex: 1 }}>
              <Text style={styles.productName}>{item.name}</Text>
              <Text style={styles.muted}>avail {avail} · rsvd {inv?.reserved ?? 0}</Text>
              {isLow ? (
                <View style={styles.lowStockBadge}>
                  <Text style={styles.lowStockText}>LOW STOCK</Text>
                </View>
              ) : null}
            </View>
            <TouchableOpacity style={styles.fillBtn} activeOpacity={0.7} onPress={() => void restock(String(item.id))}>
              <Text style={styles.fillBtnText}>+10</Text>
            </TouchableOpacity>
          </View>
        );
      }}
    />
  );

  const renderSupply = () => (
    <FlatList
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
      data={supplyOrders}
      keyExtractor={(s: { id: string }) => s.id}
      ListEmptyComponent={renderEmpty('download', 'No supply orders', 'Supply orders from suppliers appear here')}
      renderItem={({ item }: { item: { id: string; supplierId: string; status: string; grossPaisa: number; netPaisa: number; createdAt: string } }) => (
        <View style={styles.card}>
          <View style={{ flex: 1 }}>
            <Text style={styles.mono}>{short(item.id)}…</Text>
            <Text style={styles.muted}>{item.status} · {paisa(item.netPaisa)}</Text>
            {item.status === 'PENDING' ? (
              <View style={styles.pendingBadge}>
                <Text style={styles.pendingText}>PENDING</Text>
              </View>
            ) : null}
          </View>
          {item.status === 'PENDING' ? (
            <View style={{ flexDirection: 'row', gap: 4 }}>
              <TouchableOpacity style={styles.fillBtn} activeOpacity={0.7} onPress={() => void transitionSupply(item.id, 'ACCEPTED')}>
                <Text style={styles.fillBtnText}>Accept</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.dangerBtn} activeOpacity={0.7} onPress={() => void transitionSupply(item.id, 'REJECTED')}>
                <Text style={styles.dangerBtnText}>Reject</Text>
              </TouchableOpacity>
            </View>
          ) : item.status === 'ACCEPTED' ? (
            <TouchableOpacity style={styles.fillBtn} activeOpacity={0.7} onPress={() => void transitionSupply(item.id, 'FULFILLED')}>
              <Text style={styles.fillBtnText}>Fulfill</Text>
            </TouchableOpacity>
          ) : null}
        </View>
      )}
    />
  );

  const renderStatements = () => (
    <FlatList
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
      data={statements}
      keyExtractor={(s: { id: string }) => s.id}
      ListEmptyComponent={renderEmpty('file-text', 'No statements yet', 'Settlement statements will appear here')}
      renderItem={({ item }: { item: { id: string; cycleStart: string; cycleEnd: string; grossPaisa: number; netPaisa: number; deductionsPaisa: number; status: string } }) => (
        <View style={styles.card}>
          <View style={{ flex: 1 }}>
            <Text style={styles.mono}>{short(item.id)}…</Text>
            <Text style={styles.muted}>{item.cycleStart.slice(0, 10)} → {item.cycleEnd.slice(0, 10)}</Text>
            <Text style={styles.muted}>gross {paisa(item.grossPaisa)} · net {paisa(item.netPaisa)} · {item.status}</Text>
          </View>
        </View>
      )}
    />
  );

  const renderProfile = () => (
    <ScrollView
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
      contentContainerStyle={{ paddingBottom: 16 }}
    >
      <Text style={styles.section}>Account</Text>
      <View style={styles.profileRow}><Text style={styles.profileLabel}>User ID</Text><Text style={styles.profileValue}>{me ? short(me.sub) : '—'}</Text></View>
      <View style={styles.profileRow}><Text style={styles.profileLabel}>Role</Text><Text style={styles.profileValue}>{me?.role ?? '—'}</Text></View>
      <View style={styles.profileRow}><Text style={styles.profileLabel}>Store ID</Text><Text style={styles.profileValue}>{short(storeId)}…</Text></View>

      <Text style={styles.section}>Settings</Text>
      <View style={styles.profileRow}>
        <Text style={styles.profileLabel}>Notifications</Text>
        <Text style={[styles.profileValue, { color: colors.statusSuccess }]}>ON</Text>
      </View>
      <View style={styles.profileRow}>
        <Text style={styles.profileLabel}>Sound</Text>
        <Text style={[styles.profileValue, { color: colors.statusSuccess }]}>ON</Text>
      </View>

      <Text style={styles.section}>Help & Support</Text>
      <View style={styles.faqItem}>
        <Text style={styles.faqQ}>How do I accept an order?</Text>
        <Text style={styles.faqA}>Go to Orders tab and tap "Accept" on pending orders.</Text>
      </View>
      <View style={styles.faqItem}>
        <Text style={styles.faqQ}>How do I dispatch an order?</Text>
        <Text style={styles.faqA}>Pack the order first, then go to Dispatch tab and tap "Dispatch" or "Auto-assign".</Text>
      </View>
      <View style={styles.faqItem}>
        <Text style={styles.faqQ}>How do I restock inventory?</Text>
        <Text style={styles.faqA}>Go to Inventory tab and tap "+10" on any product.</Text>
      </View>
      <View style={styles.faqItem}>
        <Text style={styles.faqQ}>How do I accept supply orders?</Text>
        <Text style={styles.faqA}>Go to Supply tab and tap "Accept" on pending supply orders.</Text>
      </View>
      <View style={styles.faqItem}>
        <Text style={styles.faqQ}>How are settlements calculated?</Text>
        <Text style={styles.faqA}>Gross revenue minus platform fees and deductions. Check Settlements tab.</Text>
      </View>
      <View style={styles.faqItem}>
        <Text style={styles.faqQ}>How do I contact support?</Text>
        <Text style={styles.faqA}>Email: support@faltu.app</Text>
      </View>
    </ScrollView>
  );

  const tabContent = {
    dashboard: renderDashboard,
    orders: renderOrders,
    dispatch: renderDispatch,
    inventory: renderInventory,
    supply: renderSupply,
    statements: renderStatements,
    profile: renderProfile,
  };

  return (
    <SafeAreaView>
      <View style={styles.root}>
        <StatusBar style={isDark ? 'light' : 'dark'} />
        <View style={{ padding: space.md, paddingBottom: 0 }}>
          <Text style={styles.title}>Faltu Partner</Text>
          <Text style={styles.muted}>Stage 1 Expo · {API_BASE}</Text>
          <Text style={styles.label}>JWT (pnpm mint-token partner)</Text>
          <TextInput
            style={styles.input}
            multiline
            value={token}
            onChangeText={setToken}
            placeholder="eyJ…"
            autoCapitalize="none"
            placeholderTextColor={colors.textMuted}
            accessibilityLabel="JWT authentication token"
          />
          <View style={styles.row}>
            <Button title="Load store" onPress={() => void load()} />
          </View>
          {loading ? <ActivityIndicator style={{ marginTop: 8 }} /> : null}
          <Text style={styles.status}>{status}</Text>
        </View>

        <View style={{ flex: 1, padding: space.md, paddingBottom: 0 }}>
          {activeTab === 'dashboard' && renderDashboard()}
          {activeTab === 'orders' && renderOrders()}
          {activeTab === 'dispatch' && renderDispatch()}
          {activeTab === 'inventory' && renderInventory()}
          {activeTab === 'supply' && renderSupply()}
          {activeTab === 'statements' && renderStatements()}
          {activeTab === 'profile' && renderProfile()}
        </View>

        <View style={tabStyles.tabBar} accessibilityRole="tablist">
          {TABS.map((tab) => {
            const badge =
              tab.key === 'inventory' && lowStockCount > 0 ? lowStockCount :
              tab.key === 'supply' && supplyPendingCount > 0 ? supplyPendingCount :
              tab.key === 'profile' && unreadCount > 0 ? unreadCount :
              undefined;
            return (
              <TouchableOpacity
                key={tab.key}
                style={tabStyles.tab}
                activeOpacity={0.7}
                onPress={() => { setSelectedOrder(null); setActiveTab(tab.key); }}
                accessibilityRole="tab"
                accessibilityLabel={tab.label}
                accessibilityState={{ selected: activeTab === tab.key }}
              >
                <Feather name={tab.icon} size={20} color={activeTab === tab.key ? colors.accent : colors.textMuted} />
                <Text style={[tabStyles.tabLabel, { color: activeTab === tab.key ? colors.accent : colors.textMuted }]}>
                  {tab.label}
                </Text>
                {badge ? <Text style={tabStyles.tabBadge}>{badge}</Text> : null}
              </TouchableOpacity>
            );
          })}
        </View>
      </View>
    </SafeAreaView>
  );
}
