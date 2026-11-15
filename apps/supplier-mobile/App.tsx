/**
 * Supplier Expo app — 7 tabs: Dashboard / Stock / Orders / Pricing / Settlements / Notifications / Profile.
 * Stage 1 API via @faltu/api-client. Run: pnpm --filter @faltu/supplier-mobile start
 * Token: paste JWT from `pnpm mint-token supplier` (dev only).
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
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
  type Notification,
  type Store,
  type StoreProduct,
} from '@faltu/api-client';
import { useFaltuTheme } from '@faltu/web-tokens/rn';

interface SupplyOrder {
  id: string;
  supplierId: string;
  storeId: string;
  status: 'CREATED' | 'ACCEPTED' | 'REJECTED' | 'FULFILLED' | string;
  grossPaisa: number;
  commissionPaisa: number;
  netPaisa: number;
  createdAt: string;
}

interface SettlementStatement {
  id: string;
  cycleStart: string;
  cycleEnd: string;
  grossPaisa: number;
  commissionPaisa: number;
  deductionsPaisa: number;
  netPaisa: number;
  status: string;
}

const API_BASE =
  (typeof process !== 'undefined' && process.env.EXPO_PUBLIC_API_URL) ||
  'http://localhost:3000';
const DEMO_STORE = '22222222-2222-4222-8222-222222222222';

type Tab = 'dashboard' | 'stock' | 'orders' | 'pricing' | 'settlements' | 'notifications' | 'profile';

const TABS: { key: Tab; label: string; icon: string }[] = [
  { key: 'dashboard', label: 'Home', icon: 'home' },
  { key: 'stock', label: 'Stock', icon: 'package' },
  { key: 'orders', label: 'Orders', icon: 'truck' },
  { key: 'pricing', label: 'Pricing', icon: 'tag' },
  { key: 'settlements', label: 'Settle', icon: 'credit-card' },
  { key: 'notifications', label: 'Alerts', icon: 'bell' },
  { key: 'profile', label: 'Profile', icon: 'user' },
];

const paisa = (p: number) => `₹${(p / 100).toFixed(2)}`;
const fmt = (n: number) => n.toLocaleString('en-IN');
const short = (id: string) => id.slice(0, 8);

function useApi(getToken: () => string | null) {
  return useMemo(
    () => createApiClient({ baseUrl: API_BASE, getToken }),
    [getToken],
  );
}

function useStoreScope(api: ReturnType<typeof createApiClient>, token: string) {
  const [storeId, setStoreId] = useState(DEMO_STORE);
  const [me, setMe] = useState<AuthUser | null>(null);
  const [store, setStore] = useState<Store | null>(null);
  useEffect(() => {
    let cancelled = false;
    if (!token) {
      setMe(null);
      setStore(null);
      setStoreId(DEMO_STORE);
      return;
    }

    void (async () => {
      try {
        const u = await api.me();
        if (cancelled) return;
        setMe(u);
        const sid = (u.storeId as string | undefined) || DEMO_STORE;
        setStoreId(sid);
        try {
          const resolvedStore = await api.getStore(sid);
          if (!cancelled) setStore(resolvedStore);
        } catch {
          if (!cancelled) setStore(null);
        }
      } catch {
        if (!cancelled) {
          setMe(null);
          setStore(null);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [api, token]);
  return { storeId, me, store };
}

/* ── Dashboard ─────────────────────────────────────────────── */

function DashboardTab({
  api, storeId, store, me, styles, colors,
}: {
  api: ReturnType<typeof createApiClient>;
  storeId: string;
  store: Store | null;
  me: AuthUser | null;
  styles: ReturnType<typeof makeStyles>;
  colors: ReturnType<typeof useFaltuTheme>['colors'];
}) {
  const [loading, setLoading] = useState(false);
  const [products, setProducts] = useState<StoreProduct[]>([]);
  const [inventory, setInventory] = useState<InventoryLevel[]>([]);
  const [orders, setOrders] = useState<SupplyOrder[]>([]);
  const [notifications, setNotifications] = useState<Notification[]>([]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [p, inv, o, n] = await Promise.all([
        api.listStoreProducts(storeId),
        api.listStoreInventory(storeId),
        api.listSupplyOrders().catch(() => [] as SupplyOrder[]),
        api.listNotifications({ limit: 50 }).catch(() => [] as Notification[]),
      ]);
      setProducts(p);
      setInventory(inv);
      setOrders(o);
      setNotifications(n);
    } catch { /* ok */ } finally { setLoading(false); }
  }, [api, storeId]);

  useEffect(() => {
    void load();
  }, [load]);

  const lowStock = inventory.filter((i) => i.available <= 5).length;
  const pendingOrders = orders.filter((o) => o.status === 'CREATED').length;
  const unread = notifications.filter((n) => !n.read).length;

  const stats = [
    { label: 'Products', value: fmt(products.length), icon: 'package' },
    { label: 'Low Stock', value: fmt(lowStock), icon: 'alert-triangle', warn: lowStock > 0 },
    { label: 'Pending Orders', value: fmt(pendingOrders), icon: 'truck', warn: pendingOrders > 0 },
    { label: 'Unread Alerts', value: fmt(unread), icon: 'bell', warn: unread > 0 },
  ];

  return (
    <ScrollView
      contentContainerStyle={styles.scrollContent}
      refreshControl={<RefreshControl refreshing={loading} onRefresh={load} tintColor={colors.accent} />}
    >
      <View style={styles.dashHeader}>
        <Feather name="home" size={28} color={colors.accent} />
        <View style={{ marginLeft: 12, flex: 1 }}>
          <Text style={styles.dashTitle}>Supplier Dashboard</Text>
          <Text style={styles.muted}>{store?.name || 'Loading store…'}</Text>
          <Text style={styles.muted}>{me?.email || ''}</Text>
        </View>
      </View>

      <View style={styles.statGrid}>
        {stats.map((s) => (
          <View key={s.label} style={[styles.statCard, s.warn && { borderColor: colors.statusWarning }]}>
            <Feather name={s.icon} size={20} color={s.warn ? colors.statusWarning : colors.accent} />
            <Text style={styles.statValue}>{s.value}</Text>
            <Text style={styles.statLabel}>{s.label}</Text>
          </View>
        ))}
      </View>

      {lowStock > 0 ? (
        <View style={[styles.infoCard, { borderLeftColor: colors.statusWarning }]}>
          <Feather name="alert-triangle" size={18} color={colors.statusWarning} />
          <Text style={[styles.muted, { marginLeft: 8, flex: 1 }]}>{lowStock} product(s) low on stock</Text>
        </View>
      ) : null}

      {pendingOrders > 0 ? (
        <View style={[styles.infoCard, { borderLeftColor: colors.accent }]}>
          <Feather name="truck" size={18} color={colors.accent} />
          <Text style={[styles.muted, { marginLeft: 8, flex: 1 }]}>{pendingOrders} order(s) awaiting action</Text>
        </View>
      ) : null}
    </ScrollView>
  );
}

/* ── Stock ─────────────────────────────────────────────────── */

function StockTab({
  api, storeId, styles, colors,
}: {
  api: ReturnType<typeof createApiClient>;
  storeId: string;
  styles: ReturnType<typeof makeStyles>;
  colors: ReturnType<typeof useFaltuTheme>['colors'];
}) {
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [query, setQuery] = useState('');
  const [products, setProducts] = useState<StoreProduct[]>([]);
  const [inventory, setInventory] = useState<InventoryLevel[]>([]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const q = query.trim();
      const [p, inv] = await Promise.all([
        api.listStoreProducts(storeId, q ? { q } : undefined),
        api.listStoreInventory(storeId),
      ]);
      setProducts(p);
      setInventory(inv);
    } catch { /* ok */ } finally { setLoading(false); setRefreshing(false); }
  }, [api, storeId, query]);

  useEffect(() => {
    void load();
  }, [load]);

  const onRefresh = useCallback(() => { setRefreshing(true); void load(); }, [load]);

  const restock = useCallback(
    async (productId: string, qty: number) => {
      try {
        await api.restockInventory(storeId, productId, qty);
        setInventory(await api.listStoreInventory(storeId));
      } catch (e) {
        Alert.alert('Error', e instanceof Error ? e.message : String(e));
      }
    },
    [api, storeId],
  );

  const invFor = (pid: string) => inventory.find((i) => String(i.productId) === String(pid));

  return (
    <>
      <View style={styles.searchRow}>
        <Feather name="search" size={16} color={colors.textMuted} />
        <TextInput
          style={styles.searchInput}
          value={query}
          onChangeText={setQuery}
          placeholder="Search products…"
          autoCapitalize="none"
          placeholderTextColor={colors.textMuted}
          onSubmitEditing={() => void load()}
        />
        <TouchableOpacity onPress={() => void load()} style={styles.iconBtn}>
          <Feather name="refresh-cw" size={18} color={colors.accent} />
        </TouchableOpacity>
      </View>
      {loading && !refreshing ? <ActivityIndicator style={{ marginTop: 12 }} /> : null}
      <FlatList
        data={products}
        keyExtractor={(p: StoreProduct) => String(p.id)}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.accent} />}
        contentContainerStyle={products.length === 0 ? styles.emptyList : undefined}
        ListEmptyComponent={
          <View style={styles.emptyWrap}>
            <Feather name="package" size={48} color={colors.borderStrong} />
            <Text style={styles.emptyTitle}>No products</Text>
            <Text style={styles.muted}>Search or check your store setup</Text>
          </View>
        }
        renderItem={({ item }: { item: StoreProduct }) => {
          const inv = invFor(String(item.id));
          const stock = inv?.available ?? 0;
          const isLow = stock <= 5;
          return (
            <View style={styles.card}>
              <View style={styles.cardIcon}>
                <Feather name="package" size={20} color={isLow ? colors.statusWarning : colors.accent} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.cardTitle}>{item.name}</Text>
                <Text style={styles.muted}>{paisa(item.pricePaisa)}</Text>
                <View style={styles.stockRow}>
                  <Text style={[styles.badge, isLow ? styles.badgeWarn : styles.badgeOk]}>
                    {stock} avail
                  </Text>
                  <Text style={styles.badge}>{inv?.reserved ?? 0} reserved</Text>
                </View>
              </View>
              <View style={styles.actions}>
                <TouchableOpacity onPress={() => void restock(String(item.id), 10)} style={styles.smBtn}>
                  <Text style={styles.smBtnText}>+10</Text>
                </TouchableOpacity>
                <TouchableOpacity onPress={() => void restock(String(item.id), 50)} style={[styles.smBtn, styles.smBtnFill]}>
                  <Text style={[styles.smBtnText, { color: '#fff' }]}>+50</Text>
                </TouchableOpacity>
              </View>
            </View>
          );
        }}
      />
    </>
  );
}

/* ── Orders ─────────────────────────────────────────────────── */

function OrdersTab({
  api, styles, colors,
}: {
  api: ReturnType<typeof createApiClient>;
  styles: ReturnType<typeof makeStyles>;
  colors: ReturnType<typeof useFaltuTheme>['colors'];
}) {
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [orders, setOrders] = useState<SupplyOrder[]>([]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setOrders(await api.listSupplyOrders());
    } catch { /* ok */ } finally { setLoading(false); setRefreshing(false); }
  }, [api]);

  useEffect(() => {
    void load();
  }, [load]);

  const onRefresh = useCallback(() => { setRefreshing(true); void load(); }, [load]);

  const transition = useCallback(
    async (id: string, to: 'ACCEPTED' | 'REJECTED' | 'FULFILLED') => {
      try {
        await api.transitionSupplyOrder(id, to);
        setOrders(await api.listSupplyOrders());
      } catch (e) {
        Alert.alert('Error', e instanceof Error ? e.message : String(e));
      }
    },
    [api],
  );

  const statusColor = (s: string) => {
    if (s === 'CREATED') return colors.statusWarning;
    if (s === 'ACCEPTED') return colors.accent;
    if (s === 'FULFILLED') return colors.statusSuccess;
    return colors.textMuted;
  };

  return (
    <>
      {loading && !refreshing ? <ActivityIndicator style={{ marginTop: 12 }} /> : null}
      <FlatList
        data={orders}
        keyExtractor={(o: SupplyOrder) => String(o.id)}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.accent} />}
        contentContainerStyle={orders.length === 0 ? styles.emptyList : undefined}
        ListEmptyComponent={
          <View style={styles.emptyWrap}>
            <Feather name="truck" size={48} color={colors.borderStrong} />
            <Text style={styles.emptyTitle}>No supply orders</Text>
            <Text style={styles.muted}>Orders from stores will appear here</Text>
          </View>
        }
        renderItem={({ item }: { item: SupplyOrder }) => (
          <View style={styles.card}>
            <View style={styles.cardIcon}>
              <Feather name="truck" size={20} color={statusColor(item.status)} />
            </View>
            <View style={{ flex: 1 }}>
              <View style={styles.row}>
                <Text style={styles.cardTitle}>{short(item.id)}…</Text>
                <View style={[styles.badge, { backgroundColor: statusColor(item.status) + '20' }]}>
                  <Text style={[styles.badgeText, { color: statusColor(item.status) }]}>{item.status}</Text>
                </View>
              </View>
              <Text style={styles.muted}>gross {paisa(item.grossPaisa)} · net {paisa(item.netPaisa)}</Text>
              <Text style={styles.muted}>{new Date(item.createdAt).toLocaleDateString('en-IN')}</Text>
            </View>
            <View style={styles.actions}>
              {item.status === 'CREATED' ? (
                <>
                  <TouchableOpacity onPress={() => void transition(item.id, 'ACCEPTED')} style={styles.smBtn}>
                    <Text style={styles.smBtnText}>Accept</Text>
                  </TouchableOpacity>
                  <TouchableOpacity onPress={() => void transition(item.id, 'REJECTED')} style={[styles.smBtn, styles.smBtnDanger]}>
                    <Text style={[styles.smBtnText, { color: '#fff' }]}>Reject</Text>
                  </TouchableOpacity>
                </>
              ) : null}
              {item.status === 'ACCEPTED' ? (
                <TouchableOpacity onPress={() => void transition(item.id, 'FULFILLED')} style={[styles.smBtn, styles.smBtnFill]}>
                  <Text style={[styles.smBtnText, { color: '#fff' }]}>Fulfill</Text>
                </TouchableOpacity>
              ) : null}
            </View>
          </View>
        )}
      />
    </>
  );
}

/* ── Pricing ─────────────────────────────────────────────────── */

function PricingTab({
  api, storeId, styles, colors,
}: {
  api: ReturnType<typeof createApiClient>;
  storeId: string;
  styles: ReturnType<typeof makeStyles>;
  colors: ReturnType<typeof useFaltuTheme>['colors'];
}) {
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [products, setProducts] = useState<StoreProduct[]>([]);
  const [inventory, setInventory] = useState<InventoryLevel[]>([]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [p, inv] = await Promise.all([
        api.listStoreProducts(storeId),
        api.listStoreInventory(storeId),
      ]);
      setProducts(p);
      setInventory(inv);
    } catch { /* ok */ } finally { setLoading(false); setRefreshing(false); }
  }, [api, storeId]);

  useEffect(() => {
    if (storeId) void load();
  }, [load, storeId]);

  const onRefresh = useCallback(() => { setRefreshing(true); void load(); }, [load]);

  const invFor = (pid: string) => inventory.find((i) => String(i.productId) === String(pid));

  return (
    <>
      {loading && !refreshing ? <ActivityIndicator style={{ marginTop: 12 }} /> : null}
      <FlatList
        data={products}
        keyExtractor={(p: StoreProduct) => String(p.id)}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.accent} />}
        contentContainerStyle={products.length === 0 ? styles.emptyList : undefined}
        ListEmptyComponent={
          <View style={styles.emptyWrap}>
            <Feather name="tag" size={48} color={colors.borderStrong} />
            <Text style={styles.emptyTitle}>No products</Text>
            <Text style={styles.muted}>Product pricing will appear here</Text>
          </View>
        }
        renderItem={({ item }: { item: StoreProduct }) => {
          const inv = invFor(String(item.id));
          return (
            <View style={styles.card}>
              <View style={styles.cardIcon}>
                <Feather name="tag" size={20} color={colors.accent} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.cardTitle}>{item.name}</Text>
                <Text style={styles.muted}>unit {paisa(item.pricePaisa)}</Text>
                <View style={styles.stockRow}>
                  <Text style={styles.badge}>{inv?.available ?? 0} avail</Text>
                  <Text style={styles.badge}>{inv?.reserved ?? 0} reserved</Text>
                </View>
                {item.category ? <Text style={styles.muted}>cat · {item.category}</Text> : null}
              </View>
            </View>
          );
        }}
      />
    </>
  );
}

/* ── Settlements ─────────────────────────────────────────────── */

function SettlementsTab({
  api, styles, colors,
}: {
  api: ReturnType<typeof createApiClient>;
  styles: ReturnType<typeof makeStyles>;
  colors: ReturnType<typeof useFaltuTheme>['colors'];
}) {
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [statements, setStatements] = useState<SettlementStatement[]>([]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setStatements(await api.listSupplierStatements());
    } catch { /* ok */ } finally { setLoading(false); setRefreshing(false); }
  }, [api]);

  useEffect(() => {
    void load();
  }, [load]);

  const onRefresh = useCallback(() => { setRefreshing(true); void load(); }, [load]);

  const statusColor = (s: string) => {
    if (s === 'SETTLED' || s === 'PAID') return colors.statusSuccess;
    if (s === 'PENDING') return colors.statusWarning;
    return colors.textMuted;
  };

  return (
    <>
      {loading && !refreshing ? <ActivityIndicator style={{ marginTop: 12 }} /> : null}
      <FlatList
        data={statements}
        keyExtractor={(s: SettlementStatement) => String(s.id)}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.accent} />}
        contentContainerStyle={statements.length === 0 ? styles.emptyList : undefined}
        ListEmptyComponent={
          <View style={styles.emptyWrap}>
            <Feather name="credit-card" size={48} color={colors.borderStrong} />
            <Text style={styles.emptyTitle}>No settlements</Text>
            <Text style={styles.muted}>Settlement statements will appear here</Text>
          </View>
        }
        renderItem={({ item }: { item: SettlementStatement }) => (
          <View style={styles.card}>
            <View style={styles.cardIcon}>
              <Feather name="credit-card" size={20} color={statusColor(item.status)} />
            </View>
            <View style={{ flex: 1 }}>
              <View style={styles.row}>
                <Text style={styles.cardTitle}>{item.cycleStart.slice(0, 10)} → {item.cycleEnd.slice(0, 10)}</Text>
                <View style={[styles.badge, { backgroundColor: statusColor(item.status) + '20' }]}>
                  <Text style={[styles.badgeText, { color: statusColor(item.status) }]}>{item.status}</Text>
                </View>
              </View>
              <Text style={styles.muted}>gross {paisa(item.grossPaisa)} · comm {paisa(item.commissionPaisa)}</Text>
              <Text style={styles.muted}>ded {paisa(item.deductionsPaisa)} · net {paisa(item.netPaisa)}</Text>
            </View>
          </View>
        )}
      />
    </>
  );
}

/* ── Notifications ─────────────────────────────────────────────── */

function NotificationsTab({
  api, styles, colors,
}: {
  api: ReturnType<typeof createApiClient>;
  styles: ReturnType<typeof makeStyles>;
  colors: ReturnType<typeof useFaltuTheme>['colors'];
}) {
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [items, setItems] = useState<Notification[]>([]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setItems(await api.listNotifications({ limit: 50 }));
    } catch { /* ok */ } finally { setLoading(false); setRefreshing(false); }
  }, [api]);

  useEffect(() => {
    void load();
  }, [load]);

  const onRefresh = useCallback(() => { setRefreshing(true); void load(); }, [load]);

  const markAllRead = useCallback(async () => {
    try {
      await api.markAllNotificationsRead();
      setItems((prev) => prev.map((n) => ({ ...n, read: true })));
    } catch (e) {
      Alert.alert('Error', e instanceof Error ? e.message : String(e));
    }
  }, [api]);

  return (
    <>
      <View style={styles.topBar}>
        <TouchableOpacity onPress={() => void markAllRead()} style={styles.iconBtn}>
          <Feather name="check-circle" size={18} color={colors.accent} />
          <Text style={[styles.muted, { marginLeft: 4 }]}>Mark all read</Text>
        </TouchableOpacity>
      </View>
      {loading && !refreshing ? <ActivityIndicator style={{ marginTop: 12 }} /> : null}
      <FlatList
        data={items}
        keyExtractor={(n: Notification) => String(n.id)}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.accent} />}
        contentContainerStyle={items.length === 0 ? styles.emptyList : undefined}
        ListEmptyComponent={
          <View style={styles.emptyWrap}>
            <Feather name="bell" size={48} color={colors.borderStrong} />
            <Text style={styles.emptyTitle}>No notifications</Text>
            <Text style={styles.muted}>Stock alerts and order updates</Text>
          </View>
        }
        renderItem={({ item }: { item: Notification }) => (
          <View style={[styles.card, !item.read && styles.cardUnread]}>
            <View style={styles.cardIcon}>
              <Feather name="bell" size={20} color={item.read ? colors.textMuted : colors.accent} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[styles.cardTitle, !item.read && { color: colors.accent }]}>
                {!item.read && '● '}{item.title}
              </Text>
              <Text style={styles.muted}>{item.body}</Text>
            </View>
          </View>
        )}
      />
    </>
  );
}

/* ── Profile ─────────────────────────────────────────────────── */

function ProfileTab({
  me, store, api, storeId, styles, colors,
}: {
  me: AuthUser | null;
  store: Store | null;
  api: ReturnType<typeof createApiClient>;
  storeId: string;
  styles: ReturnType<typeof makeStyles>;
  colors: ReturnType<typeof useFaltuTheme>['colors'];
}) {
  const [loading, setLoading] = useState(false);
  const [localStore, setLocalStore] = useState<Store | null>(store);
  const [inventory, setInventory] = useState<InventoryLevel[]>([]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [s, inv] = await Promise.all([
        api.getStore(storeId).catch(() => null),
        api.listStoreInventory(storeId).catch(() => [] as InventoryLevel[]),
      ]);
      if (s) setLocalStore(s);
      setInventory(inv);
    } catch { /* ok */ } finally { setLoading(false); }
  }, [api, storeId]);

  useEffect(() => {
    void load();
  }, [load]);

  const totalStock = inventory.reduce((a, i) => a + (i.available ?? 0), 0);

  const fields = [
    { label: 'Name', value: me?.name || '—', icon: 'user' },
    { label: 'Email', value: me?.email || '—', icon: 'mail' },
    { label: 'Role', value: me?.role || '—', icon: 'shield' },
    { label: 'Store', value: localStore?.name || '—', icon: 'home' },
    { label: 'Total Stock', value: fmt(totalStock) + ' units', icon: 'package' },
  ];

  return (
    <ScrollView
      contentContainerStyle={styles.scrollContent}
      refreshControl={<RefreshControl refreshing={loading} onRefresh={load} tintColor={colors.accent} />}
    >
      <View style={styles.profileHeader}>
        <View style={[styles.avatar, { backgroundColor: colors.accent }]}>
          <Feather name="user" size={32} color="#fff" />
        </View>
        <Text style={styles.profileName}>{me?.name || 'Supplier'}</Text>
        <Text style={styles.muted}>{me?.email || ''}</Text>
      </View>

      {fields.map((f) => (
        <View key={f.label} style={styles.profileRow}>
          <Feather name={f.icon} size={18} color={colors.textMuted} />
          <View style={{ marginLeft: 12, flex: 1 }}>
            <Text style={styles.muted}>{f.label}</Text>
            <Text style={styles.cardTitle}>{f.value}</Text>
          </View>
        </View>
      ))}

      <View style={[styles.infoCard, { borderLeftColor: colors.textMuted }]}>
        <Feather name="info" size={18} color={colors.textMuted} />
        <Text style={[styles.muted, { marginLeft: 8, flex: 1 }]}>Store ID: {short(storeId)}…</Text>
      </View>
    </ScrollView>
  );
}

/* ── App ─────────────────────────────────────────────────── */

export default function App() {
  const { colors, isDark } = useFaltuTheme({ dark: true });
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const [token, setToken] = useState('');
  const [tab, setTab] = useState<Tab>('dashboard');
  const [status, setStatus] = useState('');

  const api = useApi(useCallback(() => token || null, [token]));
  const { storeId, me, store } = useStoreScope(api, token);

  const renderTab = () => {
    switch (tab) {
      case 'dashboard':
        return <DashboardTab api={api} storeId={storeId} store={store} me={me} styles={styles} colors={colors} />;
      case 'stock':
        return <StockTab api={api} storeId={storeId} styles={styles} colors={colors} />;
      case 'orders':
        return <OrdersTab api={api} styles={styles} colors={colors} />;
      case 'pricing':
        return <PricingTab api={api} storeId={storeId} styles={styles} colors={colors} />;
      case 'settlements':
        return <SettlementsTab api={api} styles={styles} colors={colors} />;
      case 'notifications':
        return <NotificationsTab api={api} styles={styles} colors={colors} />;
      case 'profile':
        return <ProfileTab me={me} store={store} api={api} storeId={storeId} styles={styles} colors={colors} />;
      default:
        return null;
    }
  };

  return (
    <SafeAreaView style={{ flex: 1 }}>
      <StatusBar style={isDark ? 'light' : 'dark'} />
      <View style={styles.root}>
        <View style={styles.header}>
          <Feather name="box" size={22} color={colors.accent} />
          <Text style={styles.title}>Faltu Supplier</Text>
          {store ? <Text style={styles.muted}>{store.name}</Text> : null}
        </View>

        <View style={styles.tokenRow}>
          <TextInput
            style={styles.tokenInput}
            value={token}
            onChangeText={setToken}
            placeholder="JWT token…"
            autoCapitalize="none"
            placeholderTextColor={colors.textMuted}
            secureTextEntry
          />
        </View>

        <View style={styles.tabs} accessibilityRole="tablist">
          {TABS.map((t) => (
            <TouchableOpacity
              key={t.key}
              style={[styles.tabBtn, tab === t.key && styles.tabBtnActive]}
              onPress={() => setTab(t.key)}
              accessibilityRole="tab"
              accessibilityLabel={t.label}
              accessibilityState={{ selected: tab === t.key }}
            >
              <Feather name={t.icon} size={16} color={tab === t.key ? colors.accent : colors.textMuted} />
              <Text style={[styles.tabLabel, tab === t.key && styles.tabLabelActive]}>{t.label}</Text>
            </TouchableOpacity>
          ))}
        </View>

        {status ? (
          <View style={styles.statusRow}>
            <Feather name="info" size={14} color={colors.accent} />
            <Text style={styles.status}>{status}</Text>
          </View>
        ) : null}

        <View style={styles.content}>{renderTab()}</View>
      </View>
    </SafeAreaView>
  );
}

/* ── Styles ─────────────────────────────────────────────── */

const makeStyles = (colors: ReturnType<typeof useFaltuTheme>['colors']) =>
  StyleSheet.create({
    safe: { flex: 1 },
    root: { flex: 1, backgroundColor: colors.bg },
    scrollContent: { padding: 16 },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      paddingHorizontal: 16,
      paddingTop: 12,
      paddingBottom: 8,
    },
    title: { fontSize: 18, fontWeight: '700', color: colors.text },
    muted: { color: colors.textMuted, fontSize: 12, marginTop: 2 },

    /* Token */
    tokenRow: { paddingHorizontal: 16, marginBottom: 8 },
    tokenInput: {
      borderWidth: 1,
      borderColor: colors.borderStrong,
      borderRadius: 8,
      padding: 8,
      minHeight: 36,
      backgroundColor: colors.surface,
      color: colors.text,
      fontSize: 12,
    },

    /* Tabs */
    tabs: {
      flexDirection: 'row',
      paddingHorizontal: 8,
      paddingBottom: 6,
      gap: 2,
    },
    tabBtn: {
      flex: 1,
      alignItems: 'center',
      paddingVertical: 8,
      borderRadius: 8,
      gap: 2,
    },
    tabBtnActive: {
      backgroundColor: colors.accent + '15',
    },
    tabLabel: {
      fontSize: 10,
      color: colors.textMuted,
      fontWeight: '500',
    },
    tabLabelActive: {
      color: colors.accent,
      fontWeight: '700',
    },

    /* Status */
    statusRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingHorizontal: 16,
      marginBottom: 4,
    },
    status: { color: colors.accent, fontSize: 11 },

    /* Content */
    content: { flex: 1 },

    /* Search */
    searchRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      paddingHorizontal: 16,
      paddingVertical: 8,
    },
    searchInput: {
      flex: 1,
      borderWidth: 1,
      borderColor: colors.borderStrong,
      borderRadius: 8,
      padding: 8,
      minHeight: 36,
      backgroundColor: colors.surface,
      color: colors.text,
      fontSize: 13,
    },
    iconBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      padding: 8,
    },
    topBar: {
      flexDirection: 'row',
      justifyContent: 'flex-end',
      paddingHorizontal: 16,
      paddingVertical: 8,
    },

    /* Dashboard */
    dashHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      marginBottom: 16,
    },
    dashTitle: { fontSize: 18, fontWeight: '700', color: colors.text },
    statGrid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 8,
      marginBottom: 12,
    },
    statCard: {
      width: '48%',
      backgroundColor: colors.surface,
      borderRadius: 12,
      padding: 14,
      borderWidth: 1,
      borderColor: colors.border,
      gap: 6,
    },
    statValue: { fontSize: 22, fontWeight: '700', color: colors.text },
    statLabel: { fontSize: 11, color: colors.textMuted, fontWeight: '500' },

    /* Cards */
    card: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      paddingVertical: 12,
      paddingHorizontal: 16,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.border,
    },
    cardUnread: {
      backgroundColor: colors.accent + '08',
    },
    cardIcon: {
      width: 36,
      height: 36,
      borderRadius: 10,
      backgroundColor: colors.surface,
      alignItems: 'center',
      justifyContent: 'center',
    },
    cardTitle: { fontWeight: '600', color: colors.text, fontSize: 14 },

    /* Badges */
    badge: {
      fontSize: 11,
      color: colors.textMuted,
      backgroundColor: colors.surface,
      paddingHorizontal: 6,
      paddingVertical: 2,
      borderRadius: 6,
      overflow: 'hidden',
      fontWeight: '500',
    },
    badgeText: { fontSize: 11, fontWeight: '600' },
    badgeWarn: {
      backgroundColor: colors.statusWarning + '20',
      color: colors.statusWarning,
    },
    badgeOk: {
      backgroundColor: colors.statusSuccess + '20',
      color: colors.statusSuccess,
    },
    stockRow: { flexDirection: 'row', gap: 6, marginTop: 4 },

    /* Buttons */
    actions: { gap: 4, alignItems: 'flex-end' },
    smBtn: {
      borderWidth: 1,
      borderColor: colors.borderStrong,
      borderRadius: 6,
      paddingHorizontal: 10,
      paddingVertical: 5,
    },
    smBtnFill: { backgroundColor: colors.accent, borderColor: colors.accent },
    smBtnDanger: { backgroundColor: colors.statusError, borderColor: colors.statusError },
    smBtnText: { fontSize: 12, fontWeight: '600', color: colors.text },
    row: { flexDirection: 'row', alignItems: 'center', gap: 6 },

    /* Info cards */
    infoCard: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      backgroundColor: colors.surface,
      borderLeftWidth: 3,
      borderRadius: 8,
      padding: 12,
      marginBottom: 8,
    },

    /* Empty */
    emptyList: { flex: 1 },
    emptyWrap: {
      alignItems: 'center',
      justifyContent: 'center',
      paddingVertical: 48,
      gap: 8,
    },
    emptyTitle: { fontSize: 16, fontWeight: '600', color: colors.text },

    /* Profile */
    profileHeader: { alignItems: 'center', marginBottom: 20, gap: 6 },
    avatar: {
      width: 64,
      height: 64,
      borderRadius: 32,
      alignItems: 'center',
      justifyContent: 'center',
    },
    profileName: { fontSize: 18, fontWeight: '700', color: colors.text },
    profileRow: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingVertical: 12,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.border,
    },
  });
