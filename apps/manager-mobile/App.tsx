/**
 * Manager ops shell — full rebuild with 6 tabs.
 * Tabs: Dashboard · Orders · Dispatch · Stock · Payments · Config
 * Run: pnpm --filter @faltu/manager-mobile start
 * Token: paste JWT from `pnpm mint-token manager` (dev only).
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
import { useFaltuTheme } from '@faltu/web-tokens/rn';
import {
  createApiClient,
  type InventoryLevel,
  type Order,
  type StoreProduct,
  type DispatchQueueItem,
  type RiderLoad,
  type Payment,
  type ReturnRequest,
  type FeatureFlag,
  type PromoCode,
  type CityConfig,
} from '@faltu/api-client';

const API_BASE =
  (typeof process !== 'undefined' && process.env?.EXPO_PUBLIC_API_URL) ||
  'http://localhost:3000';
const DEMO_STORE = '22222222-2222-4222-8222-222222222222';

function paisa(n: number): string { return `₹${(n / 100).toFixed(0)}`; }
function short(id: string): string { return id.slice(0, 8); }

type Tab = 'dashboard' | 'orders' | 'dispatch' | 'stock' | 'payments' | 'config';

const TABS: { key: Tab; label: string; icon: React.ComponentProps<typeof Feather>['name'] }[] = [
  { key: 'dashboard', label: 'Dashboard', icon: 'layout' },
  { key: 'orders', label: 'Orders', icon: 'package' },
  { key: 'dispatch', label: 'Dispatch', icon: 'truck' },
  { key: 'stock', label: 'Stock', icon: 'list' },
  { key: 'payments', label: 'Payments', icon: 'credit-card' },
  { key: 'config', label: 'Config', icon: 'settings' },
];

export default function App() {
  const { colors, space, radius, isDark } = useFaltuTheme({ dark: true });

  const s = useMemo(() => StyleSheet.create({
    root: { flex: 1, backgroundColor: colors.bg },
    scroll: { flex: 1, padding: space.md },
    title: { fontSize: 22, fontWeight: '700', color: colors.text },
    muted: { color: colors.textMuted, marginTop: 4, fontSize: 13 },
    label: { marginTop: 12, fontWeight: '600', color: colors.textSecondary },
    input: {
      borderWidth: 1, borderColor: colors.borderStrong, borderRadius: radius.md,
      padding: space.xs, minHeight: 48, marginTop: 4,
      backgroundColor: colors.surface, color: colors.text, fontSize: 12,
    },
    row: { marginTop: 8, flexDirection: 'row', gap: 8, alignItems: 'flex-start' },
    status: { marginTop: 6, color: colors.accent, minHeight: 16, fontSize: 11 },
    section: { marginTop: 16, marginBottom: 8, fontWeight: '700', color: colors.text, fontSize: 14 },
    card: {
      flexDirection: 'row', alignItems: 'center', gap: 8,
      paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.border,
    },
    mono: { fontWeight: '600', color: colors.text, fontFamily: 'monospace', fontSize: 12 },
    actions: { gap: 4, alignItems: 'flex-end', maxWidth: 120 },
    dangerBtn: { backgroundColor: colors.danger, borderRadius: radius.md, paddingVertical: 8, paddingHorizontal: 12 },
    dangerBtnText: { color: '#0f172a', textAlign: 'center', fontWeight: '600', fontSize: 11 },
    fillBtn: {
      borderRadius: radius.md, paddingVertical: 10, paddingHorizontal: 14,
      alignItems: 'center',
    },
    fillBtnText: { color: isDark ? '#0f172a' : '#ffffff', fontWeight: '600', textAlign: 'center', fontSize: 12 },
    accentBtn: { backgroundColor: colors.accent, borderRadius: radius.md, paddingVertical: 8, paddingHorizontal: 12 },
    accentBtnText: { color: '#0f172a', textAlign: 'center', fontWeight: '600', fontSize: 11 },
    emptyState: { alignItems: 'center', justifyContent: 'center', paddingVertical: 32, gap: 8 },
    emptyStateText: { color: colors.textMuted, fontSize: 14, textAlign: 'center' },
    emptyStateSubtext: { color: colors.textMuted, fontSize: 12, textAlign: 'center' },
    bentoRow: { flexDirection: 'row', gap: 8, marginTop: 8 },
    bentoCard: {
      flex: 1, backgroundColor: colors.surface, borderRadius: radius.md,
      padding: space.md, borderWidth: 1, borderColor: colors.borderStrong,
    },
    bentoLabel: { fontSize: 11, color: colors.textMuted },
    bentoValue: { fontSize: 20, fontWeight: '700', color: colors.text, marginTop: 4 },
    tabBar: {
      flexDirection: 'row', borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: colors.border, backgroundColor: colors.surface, height: 56,
    },
    tab: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingVertical: 6, gap: 2 },
    tabLabel: { fontSize: 10, fontWeight: '500' },
    tabBadge: {
      position: 'absolute', top: 2, right: '25%', minWidth: 16, height: 16,
      borderRadius: 8, backgroundColor: colors.danger, color: '#fff',
      fontSize: 9, fontWeight: '700', textAlign: 'center',
      lineHeight: 16, paddingHorizontal: 4, overflow: 'hidden',
    },
    lowStock: { backgroundColor: colors.statusWarning, borderRadius: radius.sm, paddingHorizontal: 6, paddingVertical: 2 },
    lowStockText: { color: '#0f172a', fontSize: 9, fontWeight: '700' },
    pill: {
      borderRadius: radius.sm, paddingVertical: 4, paddingHorizontal: 8,
      backgroundColor: colors.surface, marginRight: 6, marginBottom: 4,
    },
    pillText: { fontSize: 11, color: colors.text },
  }), [colors, space, radius, isDark]);

  const [token, setToken] = useState('');
  const [status, setStatus] = useState('');
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [activeTab, setActiveTab] = useState<Tab>('dashboard');
  const [storeId, setStoreId] = useState(DEMO_STORE);
  const [statusFilter, setStatusFilter] = useState('');
  const [me, setMe] = useState<{ sub: string; role: string; storeId?: string } | null>(null);

  const [orders, setOrders] = useState<Order[]>([]);
  const [products, setProducts] = useState<StoreProduct[]>([]);
  const [inventory, setInventory] = useState<InventoryLevel[]>([]);
  const [dispatchQueue, setDispatchQueue] = useState<DispatchQueueItem[]>([]);
  const [riderLoads, setRiderLoads] = useState<RiderLoad[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [returns, setReturns] = useState<ReturnRequest[]>([]);
  const [flags, setFlags] = useState<FeatureFlag[]>([]);
  const [promos, setPromos] = useState<PromoCode[]>([]);
  const [cities, setCities] = useState<CityConfig[]>([]);

  const api = useMemo(
    () => createApiClient({ baseUrl: API_BASE, getToken: () => token || null }),
    [token],
  );

  const lowStockCount = useMemo(
    () => products.filter((p) => {
      const inv = inventory.find((i) => String(i.productId) === String(p.id));
      return (inv?.available ?? 0) <= 5;
    }).length,
    [products, inventory],
  );

  const pendingPayments = useMemo(
    () => payments.filter((p) => p.status === 'PENDING').length,
    [payments],
  );

  const withLoading = useCallback(async <T,>(fn: () => Promise<T>): Promise<T | undefined> => {
    setLoading(true);
    try {
      return await fn();
    } catch (e) {
      setStatus(e instanceof Error ? e.message : String(e));
      return undefined;
    } finally {
      setLoading(false);
    }
  }, []);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const u = await api.me();
      setMe(u);
      const sid = (u.storeId as string | undefined) || DEMO_STORE;
      setStoreId(sid);
      setStatus(`role=${u.role} store=${short(sid)}…`);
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

  const onRefresh = useCallback(() => {
    setRefreshing(true);
    void loadAll().finally(() => setRefreshing(false));
  }, [loadAll]);

  const loadPayments = useCallback(async () => {
    await withLoading(async () => {
      const p = await api.listPayments();
      setPayments(p);
      setStatus(`Payments: ${p.length}`);
    });
  }, [api, withLoading]);

  const loadReturns = useCallback(async () => {
    await withLoading(async () => {
      const r = await api.listReturnRequests();
      setReturns(r);
      setStatus(`Returns: ${r.length}`);
    });
  }, [api, withLoading]);

  const loadConfig = useCallback(async () => {
    await withLoading(async () => {
      const [f, p, c] = await Promise.all([
        api.listFlags(),
        api.listPromos({ includeDisabled: true }).catch(() => [] as PromoCode[]),
        api.listCities().catch(() => [] as CityConfig[]),
      ]);
      setFlags(f);
      setPromos(p);
      setCities(c);
      setStatus(`Flags: ${f.length} · Promos: ${p.length} · Cities: ${c.length}`);
    });
  }, [api, withLoading]);

  const dispatchOnly = useCallback(async (orderId: string) => {
    await withLoading(async () => {
      const a = await api.assignDispatch(orderId);
      setStatus(`Dispatched ${short(orderId)} · rider ${short(String(a.riderId ?? '—'))}`);
      await loadAll();
    });
  }, [api, loadAll, withLoading]);

  const autoAssign = useCallback(async () => {
    await withLoading(async () => {
      const r = await api.autoAssignDispatch();
      setStatus(`Auto-assigned ${r.count} order(s)`);
      await loadAll();
    });
  }, [api, loadAll, withLoading]);

  const cancel = useCallback(async (orderId: string) => {
    await withLoading(async () => {
      await api.transitionOrderStatus(orderId, 'CANCELLED');
      setStatus(`Cancelled ${short(orderId)}`);
      await loadAll();
    });
  }, [api, loadAll, withLoading]);

  const markReturned = useCallback(async (orderId: string) => {
    await withLoading(async () => {
      await api.transitionOrderStatus(orderId, 'RETURNED');
      setStatus(`Returned ${short(orderId)} (stock released)`);
      await loadAll();
    });
  }, [api, loadAll, withLoading]);

  const restock = useCallback(async (productId: string) => {
    await withLoading(async () => {
      await api.restockInventory(storeId, productId, 10);
      setInventory(await api.listStoreInventory(storeId));
      setStatus(`Restocked +10 · ${short(productId)}`);
    });
  }, [api, storeId, withLoading]);

  const confirmPayment = useCallback(async (paymentId: string) => {
    await withLoading(async () => {
      await api.confirmPayment(paymentId, `manual-${Date.now()}`);
      setStatus(`Confirmed ${short(paymentId)}`);
      await loadPayments();
    });
  }, [api, loadPayments, withLoading]);

  const inspectReturn = useCallback(async (id: string, verified: boolean) => {
    await withLoading(async () => {
      await api.inspectReturnRequest(id, { verified });
      setStatus(`Return ${short(id)} ${verified ? 'approved' : 'rejected'}`);
      await loadReturns();
    });
  }, [api, loadReturns, withLoading]);

  const renderEmpty = (iconName: React.ComponentProps<typeof Feather>['name'], title: string, sub: string) => (
    <View style={s.emptyState}>
      <Feather name={iconName} size={48} color={colors.textMuted} />
      <Text style={s.emptyStateText}>{title}</Text>
      <Text style={s.emptyStateSubtext}>{sub}</Text>
    </View>
  );

  const renderDashboard = () => {
    const activeDeliveries = orders.filter((o) => ['ASSIGNED', 'PICKED_UP', 'IN_TRANSIT'].includes(String(o.status))).length;
    const packed = dispatchQueue.filter((q) => String(q.status) === 'PACKED').length;
    return (
      <ScrollView
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
        contentContainerStyle={{ paddingBottom: 16 }}
      >
        <Text style={s.section}>Store overview</Text>
        <View style={s.bentoRow}>
          <View style={s.bentoCard}>
            <Text style={s.bentoLabel}>Orders</Text>
            <Text style={s.bentoValue}>{orders.length}</Text>
          </View>
          <View style={s.bentoCard}>
            <Text style={s.bentoLabel}>Active</Text>
            <Text style={s.bentoValue}>{activeDeliveries}</Text>
          </View>
        </View>
        <View style={[s.bentoRow, { marginTop: 8 }]}>
          <View style={s.bentoCard}>
            <Text style={s.bentoLabel}>Packed</Text>
            <Text style={[s.bentoValue, { color: packed > 0 ? colors.statusWarning : colors.text }]}>{packed}</Text>
          </View>
          <View style={s.bentoCard}>
            <Text style={s.bentoLabel}>Low stock</Text>
            <Text style={[s.bentoValue, { color: lowStockCount > 0 ? colors.danger : colors.text }]}>{lowStockCount}</Text>
          </View>
        </View>
        <View style={[s.bentoRow, { marginTop: 8 }]}>
          <View style={s.bentoCard}>
            <Text style={s.bentoLabel}>Products</Text>
            <Text style={s.bentoValue}>{products.length}</Text>
          </View>
          <View style={s.bentoCard}>
            <Text style={s.bentoLabel}>Pending ₹</Text>
            <Text style={[s.bentoValue, { color: pendingPayments > 0 ? colors.statusWarning : colors.text }]}>{pendingPayments}</Text>
          </View>
        </View>
        <Text style={s.section}>Quick actions</Text>
        <View style={s.row}>
          <TouchableOpacity style={s.fillBtn} activeOpacity={0.7} onPress={() => void autoAssign()}>
            <Text style={s.fillBtnText}>Auto-assign</Text>
          </TouchableOpacity>
        </View>
      </ScrollView>
    );
  };

  const renderOrders = () => (
    <ScrollView
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
      contentContainerStyle={{ paddingBottom: 16 }}
    >
      <Text style={s.label}>Status filter</Text>
      <TextInput
        style={[s.input, { minHeight: 36 }]}
        value={statusFilter}
        onChangeText={setStatusFilter}
        placeholder="PAYMENT_CONFIRMED"
        autoCapitalize="characters"
        placeholderTextColor={colors.textMuted}
      />
      <View style={s.row}>
        <TouchableOpacity style={s.fillBtn} activeOpacity={0.7} onPress={() => void loadAll()}>
          <Text style={s.fillBtnText}>Load</Text>
        </TouchableOpacity>
      </View>
      <Text style={s.section}>Orders ({orders.length})</Text>
      {orders.length === 0
        ? renderEmpty('package', 'No orders', 'Load to see orders')
        : orders.map((o) => {
          const st = String(o.status);
          return (
            <View key={String(o.id)} style={s.card}>
              <View style={{ flex: 1 }}>
                <Text style={s.mono}>{short(String(o.id))}…</Text>
                <Text style={s.muted}>{st} · {typeof o.totalPaisa === 'number' ? paisa(o.totalPaisa) : '—'}</Text>
              </View>
              <View style={s.actions}>
                {st === 'FAILED_DELIVERY' ? (
                  <TouchableOpacity style={s.accentBtn} onPress={() => void markReturned(String(o.id))}>
                    <Text style={s.accentBtnText}>Returned</Text>
                  </TouchableOpacity>
                ) : null}
                <TouchableOpacity style={s.dangerBtn} onPress={() => void cancel(String(o.id))}>
                  <Text style={s.dangerBtnText}>Cancel</Text>
                </TouchableOpacity>
              </View>
            </View>
          );
        })
      }
    </ScrollView>
  );

  const renderDispatch = () => (
    <ScrollView
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
      contentContainerStyle={{ paddingBottom: 16 }}
    >
      <Text style={s.section}>Rider loads ({riderLoads.length})</Text>
      {riderLoads.length === 0
        ? renderEmpty('truck', 'No riders active', 'Riders appear when online')
        : riderLoads.map((r) => (
          <View key={r.riderId} style={s.card}>
            <View style={{ flex: 1 }}>
              <Text style={s.mono}>{short(r.riderId)}…</Text>
              <Text style={s.muted}>active {r.active}{r.distanceKm != null ? ` · ${r.distanceKm}km` : ''}{r.vehicleType ? ` · ${r.vehicleType}` : ''}</Text>
            </View>
          </View>
        ))
      }
      <View style={[s.row, { justifyContent: 'space-between', alignItems: 'center' }]}>
        <Text style={s.section}>Queue ({dispatchQueue.length})</Text>
        <TouchableOpacity style={s.fillBtn} activeOpacity={0.7} onPress={() => void autoAssign()}>
          <Text style={s.fillBtnText}>Auto-assign</Text>
        </TouchableOpacity>
      </View>
      {dispatchQueue.length === 0
        ? renderEmpty('truck', 'Empty queue', 'Pack orders first, then dispatch')
        : dispatchQueue.map((q) => {
          const st = String(q.status);
          const rider = q.assignment?.riderId ? short(String(q.assignment.riderId)) : '—';
          return (
            <View key={String(q.id)} style={s.card}>
              <View style={{ flex: 1 }}>
                <Text style={s.mono}>{short(String(q.id))}…</Text>
                <Text style={s.muted}>{st} · rider {rider}…</Text>
              </View>
              {st === 'PACKED' ? (
                <TouchableOpacity style={s.fillBtn} activeOpacity={0.7} onPress={() => void dispatchOnly(String(q.id))}>
                  <Text style={s.fillBtnText}>Dispatch</Text>
                </TouchableOpacity>
              ) : null}
            </View>
          );
        })
      }
    </ScrollView>
  );

  const renderStock = () => (
    <ScrollView
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
      contentContainerStyle={{ paddingBottom: 16 }}
    >
      <Text style={s.section}>Stock ({products.length})</Text>
      {products.length === 0
        ? renderEmpty('list', 'No products', 'Load manager token')
        : products.map((p) => {
          const inv = inventory.find((i) => String(i.productId) === String(p.id));
          const avail = inv?.available ?? 0;
          const isLow = avail <= 5;
          return (
            <View key={String(p.id)} style={s.card}>
              <View style={{ flex: 1 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <Text style={[s.mono, { fontFamily: undefined }]}>{p.name}</Text>
                  {isLow ? (
                    <View style={s.lowStock}>
                      <Text style={s.lowStockText}>LOW</Text>
                    </View>
                  ) : null}
                </View>
                <Text style={s.muted}>avail {avail} · rsvd {inv?.reserved ?? 0}</Text>
              </View>
              <TouchableOpacity style={s.fillBtn} activeOpacity={0.7} onPress={() => void restock(String(p.id))}>
                <Text style={s.fillBtnText}>+10</Text>
              </TouchableOpacity>
            </View>
          );
        })
      }
    </ScrollView>
  );

  const renderPayments = () => (
    <ScrollView
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
      contentContainerStyle={{ paddingBottom: 16 }}
    >
      <View style={[s.row, { justifyContent: 'space-between', alignItems: 'center' }]}>
        <Text style={s.section}>Payments ({payments.length})</Text>
        <TouchableOpacity style={s.fillBtn} activeOpacity={0.7} onPress={() => void loadPayments()}>
          <Text style={s.fillBtnText}>Load</Text>
        </TouchableOpacity>
      </View>
      {payments.length === 0
        ? renderEmpty('credit-card', 'No payments', 'Load to see payments')
        : payments.map((p) => (
          <View key={String(p.id)} style={s.card}>
            <View style={{ flex: 1 }}>
              <Text style={s.mono}>{short(String(p.id))}…</Text>
              <Text style={s.muted}>{String(p.status)} · {paisa(p.amountPaisa)} · ord {short(String(p.orderId))}…</Text>
            </View>
            {p.status === 'PENDING' && !p.gatewayTxId ? (
              <TouchableOpacity style={s.accentBtn} onPress={() => void confirmPayment(String(p.id))}>
                <Text style={s.accentBtnText}>Confirm</Text>
              </TouchableOpacity>
            ) : null}
          </View>
        ))
      }
      <View style={[s.row, { justifyContent: 'space-between', alignItems: 'center' }]}>
        <Text style={s.section}>Returns ({returns.length})</Text>
        <TouchableOpacity style={s.fillBtn} activeOpacity={0.7} onPress={() => void loadReturns()}>
          <Text style={s.fillBtnText}>Load</Text>
        </TouchableOpacity>
      </View>
      {returns.length === 0
        ? renderEmpty('rotate-ccw', 'No returns', 'Load to see returns')
        : returns.map((r) => {
          const canInspect = r.status === 'PENDING' && r.verified === null;
          return (
            <View key={r.id} style={s.card}>
              <View style={{ flex: 1 }}>
                <Text style={s.mono}>{short(r.id)}… · {r.status}</Text>
                <Text style={s.muted}>ord {short(r.orderId)}… · {r.reasonCode}</Text>
              </View>
              <View style={s.actions}>
                {canInspect ? (
                  <>
                    <TouchableOpacity style={s.accentBtn} onPress={() => void inspectReturn(r.id, true)}>
                      <Text style={s.accentBtnText}>Approve</Text>
                    </TouchableOpacity>
                    <TouchableOpacity style={s.dangerBtn} onPress={() => void inspectReturn(r.id, false)}>
                      <Text style={s.dangerBtnText}>Reject</Text>
                    </TouchableOpacity>
                  </>
                ) : null}
              </View>
            </View>
          );
        })
      }
    </ScrollView>
  );

  const renderConfig = () => (
    <ScrollView
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
      contentContainerStyle={{ paddingBottom: 16 }}
    >
      <View style={[s.row, { justifyContent: 'space-between', alignItems: 'center' }]}>
        <Text style={s.section}>Config</Text>
        <TouchableOpacity style={s.fillBtn} activeOpacity={0.7} onPress={() => void loadConfig()}>
          <Text style={s.fillBtnText}>Load</Text>
        </TouchableOpacity>
      </View>
      <Text style={s.label}>Feature flags ({flags.length})</Text>
      {flags.length === 0
        ? renderEmpty('toggle-right', 'No flags loaded', 'Tap Load to fetch')
        : flags.map((f) => (
          <View key={f.key} style={s.card}>
            <View style={{ flex: 1 }}>
              <Text style={s.mono}>{f.key}</Text>
              <Text style={s.muted}>{f.description ?? '—'} · {f.enabled ? 'ON' : 'OFF'}{f.killSwitch ? ' · KILLED' : ''}</Text>
            </View>
          </View>
        ))
      }
      <Text style={s.label}>Promos ({promos.length})</Text>
      {promos.length === 0
        ? renderEmpty('tag', 'No promos loaded', 'Tap Load to fetch')
        : promos.map((p) => (
          <View key={p.code} style={s.card}>
            <View style={{ flex: 1 }}>
              <Text style={s.mono}>{p.code}</Text>
              <Text style={s.muted}>{p.kind} · {p.discountPaisa > 0 ? paisa(p.discountPaisa) : (p.discountPercent ?? 0) > 0 ? `${p.discountPercent}%` : '—'} · {p.enabled ? 'ON' : 'OFF'}</Text>
            </View>
          </View>
        ))
      }
      <Text style={s.label}>Cities ({cities.length})</Text>
      {cities.length === 0
        ? renderEmpty('map', 'No cities loaded', 'Tap Load to fetch')
        : cities.map((c) => (
          <View key={c.slug} style={s.card}>
            <View style={{ flex: 1 }}>
              <Text style={s.mono}>{c.slug}</Text>
              <Text style={s.muted}>fee {paisa(c.deliveryFeePaisa)} · sla {c.slaMinutes}m · {c.openLocal}–{c.closeLocal}</Text>
            </View>
          </View>
        ))
      }
    </ScrollView>
  );

  const tabContent: Record<Tab, () => React.ReactNode> = {
    dashboard: renderDashboard,
    orders: renderOrders,
    dispatch: renderDispatch,
    stock: renderStock,
    payments: renderPayments,
    config: renderConfig,
  };

  return (
    <SafeAreaView>
      <View style={s.root}>
        <StatusBar style={isDark ? 'light' : 'dark'} />
        <View style={{ padding: space.md, paddingBottom: 0 }}>
          <Text style={s.title}>Faltu Manager</Text>
          <Text style={s.muted}>{API_BASE}</Text>
          <Text style={s.label}>JWT (pnpm mint-token manager)</Text>
          <TextInput
            style={s.input}
            multiline
            value={token}
            onChangeText={setToken}
            placeholder="pnpm mint-token manager"
            autoCapitalize="none"
            placeholderTextColor={colors.textMuted}
            accessibilityLabel="JWT authentication token"
          />
          <View style={s.row}>
            <Button title="Load" onPress={() => void loadAll()} />
          </View>
          {loading ? <ActivityIndicator style={{ marginTop: 6 }} /> : null}
          <Text style={s.status}>{status}</Text>
        </View>

        <View style={{ flex: 1, padding: space.md, paddingBottom: 0 }}>
          {tabContent[activeTab]()}
        </View>

        <View style={s.tabBar} accessibilityRole="tablist">
          {TABS.map((tab) => {
            const badge =
              tab.key === 'stock' && lowStockCount > 0 ? lowStockCount :
              tab.key === 'payments' && pendingPayments > 0 ? pendingPayments :
              undefined;
            return (
              <TouchableOpacity
                key={tab.key}
                style={s.tab}
                activeOpacity={0.7}
                onPress={() => setActiveTab(tab.key)}
                accessibilityRole="tab"
                accessibilityLabel={tab.label}
                accessibilityState={{ selected: activeTab === tab.key }}
              >
                <Feather name={tab.icon} size={20} color={activeTab === tab.key ? colors.accent : colors.textMuted} />
                <Text style={[s.tabLabel, { color: activeTab === tab.key ? colors.accent : colors.textMuted }]}>
                  {tab.label}
                </Text>
                {badge ? <Text style={s.tabBadge}>{badge}</Text> : null}
              </TouchableOpacity>
            );
          })}
        </View>
      </View>
    </SafeAreaView>
  );
}
