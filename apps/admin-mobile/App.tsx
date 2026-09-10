/**
 * Admin ops shell — full rebuild with 7 tabs.
 * Tabs: Dashboard · Orders · Dispatch · Stores · Inventory · Config · Ops
 * Run: pnpm --filter @faltu/admin-mobile start
 * Token: paste JWT from `pnpm mint-token admin` (dev only).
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
  type Order,
  type Payment,
  type Notification,
  type DispatchQueueItem,
  type RiderLoad,
  type Store,
  type InventoryLevel,
  type FeatureFlag,
  type ReturnRequest,
  type CityConfig,
  type PromoCode,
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

function paisa(n: number): string { return `₹${(n / 100).toFixed(0)}`; }
function short(id: string): string { return id.slice(0, 8); }

type Tab = 'dashboard' | 'orders' | 'dispatch' | 'stores' | 'inventory' | 'config' | 'ops';

const TABS: { key: Tab; label: string; icon: React.ComponentProps<typeof Feather>['name'] }[] = [
  { key: 'dashboard', label: 'Dashboard', icon: 'layout' },
  { key: 'orders', label: 'Orders', icon: 'package' },
  { key: 'dispatch', label: 'Dispatch', icon: 'truck' },
  { key: 'stores', label: 'Stores', icon: 'shopping-bag' },
  { key: 'inventory', label: 'Inventory', icon: 'list' },
  { key: 'config', label: 'Config', icon: 'settings' },
  { key: 'ops', label: 'Ops', icon: 'tool' },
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
    profileRow: {
      flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 10,
      borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border,
    },
    profileLabel: { color: colors.text, fontSize: 14 },
    profileValue: { color: colors.textMuted, fontSize: 14 },
    faqItem: {
      paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.border,
    },
    faqQ: { fontWeight: '600', color: colors.text, fontSize: 13 },
    faqA: { color: colors.textMuted, fontSize: 12, marginTop: 2 },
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
  const [statusFilter, setStatusFilter] = useState('');
  const [me, setMe] = useState<{ sub: string; role: string } | null>(null);

  const [orders, setOrders] = useState<Order[]>([]);
  const [dispatchQueue, setDispatchQueue] = useState<DispatchQueueItem[]>([]);
  const [riderLoads, setRiderLoads] = useState<RiderLoad[]>([]);
  const [stores, setStores] = useState<Store[]>([]);
  const [storeQuery, setStoreQuery] = useState('');
  const [invStoreId, setInvStoreId] = useState('');
  const [inventory, setInventory] = useState<InventoryLevel[]>([]);
  const [flags, setFlags] = useState<FeatureFlag[]>([]);
  const [returns, setReturns] = useState<ReturnRequest[]>([]);
  const [cities, setCities] = useState<CityConfig[]>([]);
  const [promos, setPromos] = useState<PromoCode[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [notifications, setNotifications] = useState<Notification[]>([]);

  const api = useMemo(
    () => createApiClient({ baseUrl: API_BASE, getToken: () => token || null }),
    [token],
  );

  const unreadCount = useMemo(
    () => notifications.filter((n) => !n.read).length,
    [notifications],
  );

  const pendingReturns = useMemo(
    () => returns.filter((r) => r.status === 'PENDING').length,
    [returns],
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
      setStatus(`role=${u.role} · ${short(u.sub)}…`);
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

  const onRefresh = useCallback(() => {
    setRefreshing(true);
    void loadAll().finally(() => setRefreshing(false));
  }, [loadAll]);

  const cancel = useCallback(async (id: string) => {
    await withLoading(async () => {
      await api.transitionOrderStatus(id, 'CANCELLED');
      setStatus(`Cancelled ${short(id)}`);
      await loadAll();
    });
  }, [api, loadAll, withLoading]);

  const advanceToDelivered = useCallback(async (id: string) => {
    await withLoading(async () => {
      let order = await api.getOrder(id);
      let guard = 0;
      while (String(order.status) !== 'DELIVERED' && guard++ < 12) {
        const next = NEXT[String(order.status)];
        if (!next) throw new Error(`Cannot advance from ${String(order.status)}`);
        order = await api.transitionOrderStatus(id, next);
      }
      setStatus(`Advanced ${short(id)} → ${String(order.status)}`);
      await loadAll();
    });
  }, [api, loadAll, withLoading]);

  const showEvents = useCallback(async (id: string) => {
    await withLoading(async () => {
      const ev = await api.getOrderEvents(id);
      setStatus(ev.map((e) => `${e.fromStatus}→${e.toStatus}`).join(' · ') || '(no events)');
    });
  }, [api, withLoading]);

  const dispatchOnly = useCallback(async (id: string) => {
    await withLoading(async () => {
      const a = await api.assignDispatch(id);
      setStatus(`Dispatched ${short(id)} · rider ${String(a.riderId ?? '—').slice(0, 8)}`);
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

  const refund = useCallback(async (id: string) => {
    await withLoading(async () => {
      await api.refundPayment(id);
      setStatus(`Refunded ${short(id)}`);
      await loadAll();
    });
  }, [api, loadAll, withLoading]);

  const loadStores = useCallback(async () => {
    await withLoading(async () => {
      const st = await api.listStores(storeQuery.trim() ? { q: storeQuery.trim() } : undefined);
      setStores(st);
      setStatus(`Stores: ${st.length}`);
    });
  }, [api, storeQuery, withLoading]);

  const loadInventory = useCallback(async () => {
    if (!invStoreId.trim()) { setStatus('Enter store ID'); return; }
    await withLoading(async () => {
      const inv = await api.listStoreInventory(invStoreId.trim());
      setInventory(inv);
      setStatus(`Inventory: ${inv.length} rows`);
    });
  }, [api, invStoreId, withLoading]);

  const restock = useCallback(async (productId: string, qty: number) => {
    if (!invStoreId.trim()) return;
    await withLoading(async () => {
      await api.restockInventory(invStoreId.trim(), productId, qty);
      setInventory(await api.listStoreInventory(invStoreId.trim()));
      setStatus(`Restocked +${qty}`);
    });
  }, [api, invStoreId, withLoading]);

  const loadFlags = useCallback(async () => {
    await withLoading(async () => {
      const f = await api.listFlags();
      setFlags(f);
      setStatus(`Flags: ${f.length}`);
    });
  }, [api, withLoading]);

  const toggleFlag = useCallback(async (key: string, current: boolean) => {
    await withLoading(async () => {
      await api.updateFlag(key, { enabled: !current });
      setStatus(`Flag ${key} → ${!current}`);
      await loadFlags();
    });
  }, [api, loadFlags, withLoading]);

  const loadReturns = useCallback(async () => {
    await withLoading(async () => {
      const r = await api.listReturnRequests();
      setReturns(r);
      setStatus(`Returns: ${r.length}`);
    });
  }, [api, withLoading]);

  const resolveReturn = useCallback(async (id: string, type: 'REFUND' | 'REPLACEMENT' | 'COUPON' | 'REJECTED') => {
    await withLoading(async () => {
      await api.resolveReturnRequest(id, { type });
      setStatus(`Return ${short(id)} → ${type}`);
      await loadReturns();
    });
  }, [api, loadReturns, withLoading]);

  const loadCities = useCallback(async () => {
    await withLoading(async () => {
      const c = await api.listCities();
      setCities(c);
      setStatus(`Cities: ${c.length}`);
    });
  }, [api, withLoading]);

  const loadPromos = useCallback(async () => {
    await withLoading(async () => {
      const p = await api.listPromos();
      setPromos(p);
      setStatus(`Promos: ${p.length}`);
    });
  }, [api, withLoading]);

  const togglePromo = useCallback(async (code: string, current: boolean) => {
    await withLoading(async () => {
      await api.updatePromo(code, { enabled: !current });
      setStatus(`Promo ${code} → ${!current}`);
      await loadPromos();
    });
  }, [api, loadPromos, withLoading]);

  const renderEmpty = (iconName: React.ComponentProps<typeof Feather>['name'], title: string, sub: string) => (
    <View style={s.emptyState}>
      <Feather name={iconName} size={48} color={colors.textMuted} />
      <Text style={s.emptyStateText}>{title}</Text>
      <Text style={s.emptyStateSubtext}>{sub}</Text>
    </View>
  );

  const renderDashboard = () => {
    const totalRevenue = payments.reduce((sum, p) => sum + (String(p.status) === 'CONFIRMED' ? (p.amountPaisa ?? 0) : 0), 0);
    const activeDeliveries = orders.filter((o) => ['ASSIGNED', 'PICKED_UP', 'IN_TRANSIT'].includes(String(o.status))).length;
    return (
      <ScrollView
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
        contentContainerStyle={{ paddingBottom: 16 }}
      >
        <Text style={s.section}>System overview</Text>
        <View style={s.bentoRow}>
          <View style={s.bentoCard}>
            <Text style={s.bentoLabel}>Orders</Text>
            <Text style={s.bentoValue}>{orders.length}</Text>
          </View>
          <View style={s.bentoCard}>
            <Text style={s.bentoLabel}>Revenue</Text>
            <Text style={s.bentoValue}>{paisa(totalRevenue)}</Text>
          </View>
        </View>
        <View style={[s.bentoRow, { marginTop: 8 }]}>
          <View style={s.bentoCard}>
            <Text style={s.bentoLabel}>Active deliveries</Text>
            <Text style={s.bentoValue}>{activeDeliveries}</Text>
          </View>
          <View style={s.bentoCard}>
            <Text style={s.bentoLabel}>Dispatch queue</Text>
            <Text style={s.bentoValue}>{dispatchQueue.length}</Text>
          </View>
        </View>
        <View style={[s.bentoRow, { marginTop: 8 }]}>
          <View style={s.bentoCard}>
            <Text style={s.bentoLabel}>Pending returns</Text>
            <Text style={[s.bentoValue, { color: pendingReturns > 0 ? colors.statusWarning : colors.text }]}>{pendingReturns}</Text>
          </View>
          <View style={s.bentoCard}>
            <Text style={s.bentoLabel}>Payments</Text>
            <Text style={s.bentoValue}>{payments.length}</Text>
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
        : orders.map((o) => (
          <View key={String(o.id)} style={s.card}>
            <View style={{ flex: 1 }}>
              <Text style={s.mono}>{short(String(o.id))}…</Text>
              <Text style={s.muted}>{String(o.status)} · {typeof o.totalPaisa === 'number' ? paisa(o.totalPaisa) : '—'}</Text>
            </View>
            <View style={s.actions}>
              <Button title="Events" color={colors.textMuted} onPress={() => void showEvents(String(o.id))} />
              {['CREATED','PENDING_PAYMENT','PAYMENT_CONFIRMED','STORE_ACCEPTED','PICKING','PACKED'].includes(String(o.status)) ? (
                <TouchableOpacity style={s.dangerBtn} onPress={() => void cancel(String(o.id))}>
                  <Text style={s.dangerBtnText}>Cancel</Text>
                </TouchableOpacity>
              ) : null}
              <Button title="→ Delivered" onPress={() => void advanceToDelivered(String(o.id))} />
            </View>
          </View>
        ))
      }
    </ScrollView>
  );

  const renderDispatch = () => (
    <ScrollView
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
      contentContainerStyle={{ paddingBottom: 16 }}
    >
      <View style={[s.row, { justifyContent: 'space-between', alignItems: 'center' }]}>
        <Text style={s.section}>Dispatch ({dispatchQueue.length})</Text>
        <TouchableOpacity style={s.fillBtn} activeOpacity={0.7} onPress={() => void autoAssign()}>
          <Text style={s.fillBtnText}>Auto-assign</Text>
        </TouchableOpacity>
      </View>
      {dispatchQueue.length === 0
        ? renderEmpty('truck', 'Empty queue', 'Pack orders first, then dispatch')
        : dispatchQueue.map((q) => {
          const st = String(q.status);
          const rider = q.assignment?.riderId ? String(q.assignment.riderId).slice(0, 8) : '—';
          return (
            <View key={String(q.id)} style={s.card}>
              <View style={{ flex: 1 }}>
                <Text style={s.mono}>{short(String(q.id))}…</Text>
                <Text style={s.muted}>{st} · rider {rider}…</Text>
              </View>
              {st === 'PACKED' ? (
                <Button title="Dispatch" onPress={() => void dispatchOnly(String(q.id))} />
              ) : null}
            </View>
          );
        })
      }
      <Text style={s.section}>Rider loads ({riderLoads.length})</Text>
      {riderLoads.length === 0
        ? renderEmpty('truck', 'No riders active', 'Riders appear when online')
        : riderLoads.map((r) => (
          <View key={r.riderId} style={s.card}>
            <View style={{ flex: 1 }}>
              <Text style={s.mono}>{short(r.riderId)}…</Text>
              <Text style={s.muted}>active {r.active}{r.distanceKm != null ? ` · ${r.distanceKm}km` : ''}</Text>
            </View>
          </View>
        ))
      }
    </ScrollView>
  );

  const renderStores = () => (
    <ScrollView
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
      contentContainerStyle={{ paddingBottom: 16 }}
    >
      <Text style={s.label}>Search stores</Text>
      <TextInput
        style={[s.input, { minHeight: 36 }]}
        value={storeQuery} onChangeText={setStoreQuery}
        placeholder="store name…" autoCapitalize="none"
        placeholderTextColor={colors.textMuted}
      />
      <View style={s.row}>
        <TouchableOpacity style={s.fillBtn} activeOpacity={0.7} onPress={() => void loadStores()}>
          <Text style={s.fillBtnText}>Search</Text>
        </TouchableOpacity>
      </View>
      {stores.length === 0
        ? renderEmpty('shopping-bag', 'No stores', 'Search to find stores')
        : stores.map((st) => (
          <View key={String(st.id)} style={s.card}>
            <View style={{ flex: 1 }}>
              <Text style={s.mono}>{st.name ?? short(String(st.id))}</Text>
              <Text style={s.muted}>rating {st.rating ?? '—'} · {short(String(st.id))}…</Text>
            </View>
          </View>
        ))
      }
    </ScrollView>
  );

  const renderInventory = () => (
    <ScrollView
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
      contentContainerStyle={{ paddingBottom: 16 }}
    >
      <Text style={s.label}>Store ID</Text>
      <TextInput
        style={[s.input, { minHeight: 36 }]}
        value={invStoreId} onChangeText={setInvStoreId}
        placeholder="22222222-…" autoCapitalize="none"
        placeholderTextColor={colors.textMuted}
      />
      <View style={s.row}>
        <TouchableOpacity style={s.fillBtn} activeOpacity={0.7} onPress={() => void loadInventory()}>
          <Text style={s.fillBtnText}>Load inventory</Text>
        </TouchableOpacity>
      </View>
      {inventory.length === 0
        ? renderEmpty('list', 'No inventory', 'Enter store ID and load')
        : inventory.map((inv) => (
          <View key={String(inv.productId)} style={s.card}>
            <View style={{ flex: 1 }}>
              <Text style={s.mono}>{short(String(inv.productId))}…</Text>
              <Text style={s.muted}>avail {inv.available} · rsvd {inv.reserved} · consumed {inv.consumed ?? 0}</Text>
            </View>
            <View style={s.actions}>
              <TouchableOpacity style={s.fillBtn} activeOpacity={0.7} onPress={() => void restock(String(inv.productId), 10)}>
                <Text style={s.fillBtnText}>+10</Text>
              </TouchableOpacity>
              <TouchableOpacity style={s.fillBtn} activeOpacity={0.7} onPress={() => void restock(String(inv.productId), 50)}>
                <Text style={s.fillBtnText}>+50</Text>
              </TouchableOpacity>
            </View>
          </View>
        ))
      }
    </ScrollView>
  );

  const renderConfig = () => (
    <ScrollView
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
      contentContainerStyle={{ paddingBottom: 16 }}
    >
      <Text style={s.section}>Feature flags ({flags.length})</Text>
      <View style={s.row}>
        <TouchableOpacity style={s.fillBtn} activeOpacity={0.7} onPress={() => void loadFlags()}>
          <Text style={s.fillBtnText}>Load flags</Text>
        </TouchableOpacity>
      </View>
      {flags.length === 0
        ? renderEmpty('toggle-right', 'No flags loaded', 'Tap Load flags to fetch')
        : flags.map((f) => (
          <View key={f.key} style={s.card}>
            <View style={{ flex: 1 }}>
              <Text style={s.mono}>{f.key}</Text>
              <Text style={s.muted}>{f.description ?? '—'} · {f.enabled ? 'ON' : 'OFF'}</Text>
            </View>
            <TouchableOpacity
              style={f.enabled ? s.dangerBtn : s.accentBtn}
              onPress={() => void toggleFlag(f.key, f.enabled)}
            >
              <Text style={f.enabled ? s.dangerBtnText : s.accentBtnText}>
                {f.enabled ? 'Disable' : 'Enable'}
              </Text>
            </TouchableOpacity>
          </View>
        ))
      }
      <Text style={s.section}>Cities ({cities.length})</Text>
      <View style={s.row}>
        <TouchableOpacity style={s.fillBtn} activeOpacity={0.7} onPress={() => void loadCities()}>
          <Text style={s.fillBtnText}>Load cities</Text>
        </TouchableOpacity>
      </View>
      {cities.length === 0
        ? renderEmpty('map', 'No cities loaded', 'Tap Load cities to fetch')
        : cities.map((c) => (
          <View key={c.slug} style={s.card}>
            <View style={{ flex: 1 }}>
              <Text style={s.mono}>{c.slug}</Text>
              <Text style={s.muted}>fee {paisa(c.deliveryFeePaisa)} · sla {c.slaMinutes}min · r {c.radiusKm}km</Text>
            </View>
          </View>
        ))
      }
      <Text style={s.section}>Promos ({promos.length})</Text>
      <View style={s.row}>
        <TouchableOpacity style={s.fillBtn} activeOpacity={0.7} onPress={() => void loadPromos()}>
          <Text style={s.fillBtnText}>Load promos</Text>
        </TouchableOpacity>
      </View>
      {promos.length === 0
        ? renderEmpty('tag', 'No promos loaded', 'Tap Load promos to fetch')
        : promos.map((p) => (
          <View key={p.code} style={s.card}>
            <View style={{ flex: 1 }}>
              <Text style={s.mono}>{p.code}</Text>
              <Text style={s.muted}>{p.kind} · {p.discountPaisa ?? p.discountPercent ?? '—'} · {p.enabled ? 'ON' : 'OFF'}</Text>
            </View>
            <TouchableOpacity
              style={p.enabled ? s.dangerBtn : s.accentBtn}
              onPress={() => void togglePromo(p.code, p.enabled)}
            >
              <Text style={p.enabled ? s.dangerBtnText : s.accentBtnText}>
                {p.enabled ? 'Disable' : 'Enable'}
              </Text>
            </TouchableOpacity>
          </View>
        ))
      }
    </ScrollView>
  );

  const renderOps = () => (
    <ScrollView
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
      contentContainerStyle={{ paddingBottom: 16 }}
    >
      <Text style={s.section}>Returns ({returns.length})</Text>
      <View style={s.row}>
        <TouchableOpacity style={s.fillBtn} activeOpacity={0.7} onPress={() => void loadReturns()}>
          <Text style={s.fillBtnText}>Load returns</Text>
        </TouchableOpacity>
      </View>
      {returns.length === 0
        ? renderEmpty('rotate-ccw', 'No returns loaded', 'Tap Load returns to fetch')
        : returns.map((r) => (
          <View key={r.id} style={s.card}>
            <View style={{ flex: 1 }}>
              <Text style={s.mono}>{short(r.id)}… · {r.status}</Text>
              <Text style={s.muted}>order {short(String(r.orderId))}… · {r.reasonCode}</Text>
            </View>
            <View style={s.actions}>
              {r.status === 'PENDING' ? (
                <>
                  <TouchableOpacity style={s.accentBtn} onPress={() => void resolveReturn(r.id, 'REFUND')}>
                    <Text style={s.accentBtnText}>Refund</Text>
                  </TouchableOpacity>
                  <TouchableOpacity style={s.dangerBtn} onPress={() => void resolveReturn(r.id, 'REJECTED')}>
                    <Text style={s.dangerBtnText}>Reject</Text>
                  </TouchableOpacity>
                </>
              ) : null}
            </View>
          </View>
        ))
      }
      <Text style={s.section}>Payments ({payments.length})</Text>
      {payments.length === 0
        ? renderEmpty('credit-card', 'No payments', 'Load to see payments')
        : payments.map((p) => (
          <View key={String(p.id)} style={s.card}>
            <View style={{ flex: 1 }}>
              <Text style={s.mono}>{short(String(p.id))}…</Text>
              <Text style={s.muted}>{String(p.status)} · {paisa(p.amountPaisa ?? 0)} · ord {short(String(p.orderId))}…</Text>
            </View>
            {String(p.status) === 'CONFIRMED' ? (
              <TouchableOpacity style={s.dangerBtn} onPress={() => void refund(String(p.id))}>
                <Text style={s.dangerBtnText}>Refund</Text>
              </TouchableOpacity>
            ) : null}
          </View>
        ))
      }
      <Text style={s.section}>Notifications ({notifications.length})</Text>
      {notifications.length === 0
        ? renderEmpty('bell', 'No notifications', 'System notifications appear here')
        : notifications.map((n) => (
          <View key={n.id} style={s.card}>
            <View style={{ flex: 1 }}>
              <Text style={s.mono}>{n.title}{n.read ? '' : ' · new'}</Text>
              <Text style={s.muted}>{short(String(n.userId))}… · {n.body}</Text>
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
    stores: renderStores,
    inventory: renderInventory,
    config: renderConfig,
    ops: renderOps,
  };

  return (
    <SafeAreaView>
      <View style={s.root}>
        <StatusBar style={isDark ? 'light' : 'dark'} />
        <View style={{ padding: space.md, paddingBottom: 0 }}>
          <Text style={s.title}>Faltu Admin</Text>
          <Text style={s.muted}>{API_BASE}</Text>
          <Text style={s.label}>JWT (pnpm mint-token admin)</Text>
          <TextInput
            style={s.input}
            multiline
            value={token}
            onChangeText={setToken}
            placeholder="pnpm mint-token admin"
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
              tab.key === 'ops' && pendingReturns > 0 ? pendingReturns :
              tab.key === 'dashboard' && unreadCount > 0 ? unreadCount :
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
