/**
 * Picker Expo app — 6 tabs: Dashboard / Queue / Catalog / Low Stock / Notifications / Profile.
 * Stage 1 API via @faltu/api-client. Run: pnpm --filter @faltu/picker-mobile start
 * Token: paste JWT from `pnpm mint-token picker` (dev only).
 */

import { useCallback, useMemo, useState } from 'react';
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
  type Order,
  type StoreProduct,
} from '@faltu/api-client';
import { useFaltuTheme } from '@faltu/web-tokens/rn';

const API_BASE =
  (typeof process !== 'undefined' && process.env?.EXPO_PUBLIC_API_URL) ||
  'http://localhost:3000';
const LOW_STOCK_QTY = 5;

type Tab = 'dashboard' | 'queue' | 'catalog' | 'lowstock' | 'notifications' | 'profile';

const TABS: { key: Tab; label: string; icon: string }[] = [
  { key: 'dashboard', label: 'Home', icon: 'home' },
  { key: 'queue', label: 'Queue', icon: 'layers' },
  { key: 'catalog', label: 'Catalog', icon: 'list' },
  { key: 'lowstock', label: 'Low Stock', icon: 'alert-triangle' },
  { key: 'notifications', label: 'Alerts', icon: 'bell' },
  { key: 'profile', label: 'Profile', icon: 'user' },
];

const paisa = (p: number) => `₹${(p / 100).toFixed(2)}`;
const short = (id: string) => id.slice(0, 8);

function nextAction(status: string): { label: string; to: string } | null {
  if (status === 'STORE_ACCEPTED') return { label: 'Start picking', to: 'PICKING' };
  if (status === 'PICKING') return { label: 'Mark packed', to: 'PACKED' };
  return null;
}

function useApi(getToken: () => string | null) {
  return useMemo(
    () => createApiClient({ baseUrl: API_BASE, getToken }),
    [getToken],
  );
}

function useUserScope(api: ReturnType<typeof createApiClient>, token: string) {
  const [me, setMe] = useState<AuthUser | null>(null);
  useMemo(() => {
    if (!token) return;
    void (async () => {
      try { setMe(await api.me()); } catch { /* ok */ }
    })();
  }, [api, token]);
  return me;
}

/* ── Dashboard ─────────────────────────────────────────────── */

function DashboardTab({
  api, orders, products, inventory, me, styles, colors,
}: {
  api: ReturnType<typeof createApiClient>;
  orders: Order[];
  products: StoreProduct[];
  inventory: InventoryLevel[];
  me: AuthUser | null;
  styles: ReturnType<typeof makeStyles>;
  colors: ReturnType<typeof useFaltuTheme>['colors'];
}) {
  const [loading, setLoading] = useState(false);
  const [notifications, setNotifications] = useState<Notification[]>([]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setNotifications(await api.listNotifications({ limit: 50 }).catch(() => [] as Notification[]));
    } catch { /* ok */ } finally { setLoading(false); }
  }, [api]);

  useMemo(() => { void load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const actionable = orders.filter((o) =>
    ['STORE_ACCEPTED', 'PICKING', 'PACKED', 'PAYMENT_CONFIRMED'].includes(String(o.status)),
  );
  const packed = orders.filter((o) => o.status === 'PACKED').length;
  const picking = orders.filter((o) => o.status === 'PICKING').length;
  const lowStock = products.filter((p) => (inventory.find((i) => String(i.productId) === String(p.id))?.available ?? 0) <= LOW_STOCK_QTY).length;
  const unread = notifications.filter((n) => !n.read).length;

  const stats = [
    { label: 'Total Orders', value: String(orders.length), icon: 'layers' },
    { label: 'Actionable', value: String(actionable.length), icon: 'play-circle', warn: actionable.length > 0 },
    { label: 'Packing', value: String(picking), icon: 'package' },
    { label: 'Packed', value: String(packed), icon: 'check-circle' },
    { label: 'Low Stock', value: String(lowStock), icon: 'alert-triangle', warn: lowStock > 0 },
    { label: 'Unread', value: String(unread), icon: 'bell', warn: unread > 0 },
  ];

  return (
    <ScrollView
      contentContainerStyle={styles.scrollContent}
      refreshControl={<RefreshControl refreshing={loading} onRefresh={load} tintColor={colors.accent} />}
    >
      <View style={styles.dashHeader}>
        <Feather name="home" size={28} color={colors.accent} />
        <View style={{ marginLeft: 12, flex: 1 }}>
          <Text style={styles.dashTitle}>Picker Dashboard</Text>
          <Text style={styles.muted}>{me?.name || 'Picker'} · {me?.role || ''}</Text>
          <Text style={styles.muted}>{me?.email || ''}</Text>
        </View>
      </View>

      <View style={styles.statGrid}>
        {stats.map((s) => (
          <View key={s.label} style={[styles.statCard, s.warn && { borderColor: colors.statusWarning }]}>
            <Feather name={s.icon as any} size={20} color={s.warn ? colors.statusWarning : colors.accent} />
            <Text style={styles.statValue}>{s.value}</Text>
            <Text style={styles.statLabel}>{s.label}</Text>
          </View>
        ))}
      </View>

      {actionable.length > 0 ? (
        <View style={[styles.infoCard, { borderLeftColor: colors.statusWarning }]}>
          <Feather name="play-circle" size={18} color={colors.statusWarning} />
          <Text style={[styles.muted, { marginLeft: 8, flex: 1 }]}>{actionable.length} order(s) need attention</Text>
        </View>
      ) : null}

      {lowStock > 0 ? (
        <View style={[styles.infoCard, { borderLeftColor: colors.statusError }]}>
          <Feather name="alert-triangle" size={18} color={colors.statusError} />
          <Text style={[styles.muted, { marginLeft: 8, flex: 1 }]}>{lowStock} product(s) low on stock</Text>
        </View>
      ) : null}
    </ScrollView>
  );
}

/* ── Queue ─────────────────────────────────────────────────── */

function QueueTab({
  api, orders, products, inventory, expandedOrder, setExpandedOrder, onAdvance, styles, colors,
}: {
  api: ReturnType<typeof createApiClient>;
  orders: Order[];
  products: StoreProduct[];
  inventory: InventoryLevel[];
  expandedOrder: string | null;
  setExpandedOrder: (id: string | null) => void;
  onAdvance: (orderId: string, to: string) => void;
  styles: ReturnType<typeof makeStyles>;
  colors: ReturnType<typeof useFaltuTheme>['colors'];
}) {
  const [refreshing, setRefreshing] = useState(false);
  const [localOrders, setLocalOrders] = useState(orders);

  useMemo(() => { setLocalOrders(orders); }, [orders]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      const o = await api.listOrders();
      setLocalOrders(o);
    } catch { /* ok */ } finally { setRefreshing(false); }
  }, [api]);

  const invFor = (pid: string) => inventory.find((i) => String(i.productId) === String(pid));

  const actionable = localOrders.filter((o) =>
    ['STORE_ACCEPTED', 'PICKING', 'PACKED', 'PAYMENT_CONFIRMED'].includes(String(o.status)),
  );

  const statusColor = (s: string) => {
    if (s === 'STORE_ACCEPTED') return colors.statusWarning;
    if (s === 'PICKING') return colors.accent;
    if (s === 'PACKED') return colors.statusSuccess;
    return colors.textMuted;
  };

  return (
    <>
      <View style={styles.topBar}>
        <Text style={styles.muted}>{actionable.length} actionable / {localOrders.length} total</Text>
      </View>
      <FlatList
        data={localOrders}
        keyExtractor={(o: Order) => String(o.id)}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.accent} />}
        contentContainerStyle={localOrders.length === 0 ? styles.emptyList : undefined}
        ListEmptyComponent={
          <View style={styles.emptyWrap}>
            <Feather name="layers" size={48} color={colors.borderStrong} />
            <Text style={styles.emptyTitle}>No orders in queue</Text>
            <Text style={styles.muted}>Orders from stores will appear here</Text>
          </View>
        }
        renderItem={({ item }: { item: Order }) => {
          const st = String(item.status);
          const action = nextAction(st);
          const isExpanded = expandedOrder === item.id;
          return (
            <View>
              <TouchableOpacity
                style={[styles.card, isExpanded && styles.cardExpanded]}
                onPress={() => setExpandedOrder(isExpanded ? null : String(item.id))}
              >
                <View style={styles.cardIcon}>
                  <Feather name="layers" size={20} color={statusColor(st)} />
                </View>
                <View style={{ flex: 1 }}>
                  <View style={styles.row}>
                    <Text style={styles.cardTitle}>{short(String(item.id))}…</Text>
                    <View style={[styles.badge, { backgroundColor: statusColor(st) + '20' }]}>
                      <Text style={[styles.badgeText, { color: statusColor(st) }]}>{st}</Text>
                    </View>
                  </View>
                  <Text style={styles.muted}>{(item.items ?? []).length} item(s) · {item.totalPaisa ? paisa(item.totalPaisa) : '—'}</Text>
                </View>
                <View style={styles.actions}>
                  {action ? (
                    <TouchableOpacity onPress={() => onAdvance(String(item.id), action.to)} style={[styles.smBtn, styles.smBtnFill]}>
                      <Text style={[styles.smBtnText, { color: '#fff' }]}>{action.label}</Text>
                    </TouchableOpacity>
                  ) : st === 'PACKED' ? (
                    <View style={[styles.badge, { backgroundColor: colors.statusSuccess + '20' }]}>
                      <Text style={[styles.badgeText, { color: colors.statusSuccess }]}>ready</Text>
                    </View>
                  ) : null}
                </View>
              </TouchableOpacity>
              {isExpanded && Array.isArray(item.items) ? item.items.map((it, idx) => {
                const p = products.find((x) => x.id === it.productId);
                const inv = invFor(String(it.productId));
                return (
                  <View key={idx} style={[styles.itemRow, { paddingLeft: 16 }]}>
                    <Feather name="shopping-bag" size={14} color={colors.textMuted} />
                    <Text style={{ flex: 1, color: colors.text, fontSize: 13 }}>
                      {p?.name ?? short(String(it.productId))} ×{it.quantity}
                    </Text>
                    <Text style={[styles.muted, { fontSize: 12 }]}>stock: {inv?.available ?? 0}</Text>
                    {it.substituteOfProductId ? (
                      <View style={[styles.badge, { backgroundColor: colors.statusWarning + '20' }]}>
                        <Text style={[styles.badgeText, { color: colors.statusWarning }]}>sub</Text>
                      </View>
                    ) : null}
                  </View>
                );
              }) : null}
            </View>
          );
        }}
      />
    </>
  );
}

/* ── Catalog ─────────────────────────────────────────────────── */

function CatalogTab({
  products, inventory, styles, colors,
}: {
  products: StoreProduct[];
  inventory: InventoryLevel[];
  styles: ReturnType<typeof makeStyles>;
  colors: ReturnType<typeof useFaltuTheme>['colors'];
}) {
  const [refreshing, setRefreshing] = useState(false);

  const invFor = (pid: string) => inventory.find((i) => String(i.productId) === String(pid));

  const onRefresh = useCallback(() => { setRefreshing(true); setTimeout(() => setRefreshing(false), 500); }, []);

  return (
    <FlatList
      data={products}
      keyExtractor={(p: StoreProduct) => String(p.id)}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.accent} />}
      contentContainerStyle={products.length === 0 ? styles.emptyList : undefined}
      ListEmptyComponent={
        <View style={styles.emptyWrap}>
          <Feather name="list" size={48} color={colors.borderStrong} />
          <Text style={styles.emptyTitle}>No products</Text>
          <Text style={styles.muted}>Catalog will appear here</Text>
        </View>
      }
      renderItem={({ item }: { item: StoreProduct }) => {
        const inv = invFor(String(item.id));
        const avail = inv?.available ?? 0;
        const reserved = inv?.reserved ?? 0;
        const low = avail <= LOW_STOCK_QTY;
        return (
          <View style={styles.card}>
            <View style={styles.cardIcon}>
              <Feather name="shopping-bag" size={20} color={avail === 0 ? colors.statusError : low ? colors.statusWarning : colors.accent} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.cardTitle}>{item.name}</Text>
              <Text style={styles.muted}>{item.category ?? '—'} · {item.pricePaisa ? paisa(item.pricePaisa) : '—'}</Text>
              <View style={styles.stockRow}>
                <Text style={styles.badge}>{avail} avail</Text>
                <Text style={styles.badge}>{reserved} reserved</Text>
              </View>
            </View>
            {avail === 0 ? (
              <View style={[styles.badge, { backgroundColor: colors.statusError + '20' }]}>
                <Text style={[styles.badgeText, { color: colors.statusError }]}>out</Text>
              </View>
            ) : low ? (
              <View style={[styles.badge, { backgroundColor: colors.statusWarning + '20' }]}>
                <Text style={[styles.badgeText, { color: colors.statusWarning }]}>low</Text>
              </View>
            ) : (
              <View style={[styles.badge, { backgroundColor: colors.statusSuccess + '20' }]}>
                <Text style={[styles.badgeText, { color: colors.statusSuccess }]}>ok</Text>
              </View>
            )}
          </View>
        );
      }}
    />
  );
}

/* ── Low Stock ─────────────────────────────────────────────────── */

function LowStockTab({
  products, inventory, api, storeId, styles, colors,
}: {
  products: StoreProduct[];
  inventory: InventoryLevel[];
  api: ReturnType<typeof createApiClient>;
  storeId: string;
  styles: ReturnType<typeof makeStyles>;
  colors: ReturnType<typeof useFaltuTheme>['colors'];
}) {
  const [refreshing, setRefreshing] = useState(false);
  const [localInv, setLocalInv] = useState(inventory);

  useMemo(() => { setLocalInv(inventory); }, [inventory]);

  const invFor = (pid: string) => localInv.find((i) => String(i.productId) === String(pid));

  const lowStock = products.filter((p) => (invFor(String(p.id))?.available ?? 0) <= LOW_STOCK_QTY);

  const onRefresh = useCallback(() => { setRefreshing(true); setTimeout(() => setRefreshing(false), 500); }, []);

  const restock = useCallback(
    async (productId: string) => {
      try {
        await api.restockInventory(storeId, productId, 10);
        setLocalInv(await api.listStoreInventory(storeId));
      } catch (e) {
        Alert.alert('Error', e instanceof Error ? e.message : String(e));
      }
    },
    [api, storeId],
  );

  return (
    <>
      <View style={styles.topBar}>
        <Feather name="alert-triangle" size={16} color={colors.statusWarning} />
        <Text style={[styles.muted, { marginLeft: 6 }]}>{lowStock.length} items ≤ {LOW_STOCK_QTY}</Text>
      </View>
      <FlatList
        data={lowStock}
        keyExtractor={(p: StoreProduct) => String(p.id)}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.accent} />}
        contentContainerStyle={lowStock.length === 0 ? styles.emptyList : undefined}
        ListEmptyComponent={
          <View style={styles.emptyWrap}>
            <Feather name="check-circle" size={48} color={colors.statusSuccess} />
            <Text style={styles.emptyTitle}>All items well stocked</Text>
            <Text style={styles.muted}>No products below {LOW_STOCK_QTY} units</Text>
          </View>
        }
        renderItem={({ item }: { item: StoreProduct }) => {
          const inv = invFor(String(item.id));
          const avail = inv?.available ?? 0;
          return (
            <View style={styles.card}>
              <View style={styles.cardIcon}>
                <Feather name="alert-triangle" size={20} color={avail === 0 ? colors.statusError : colors.statusWarning} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.cardTitle}>{item.name}</Text>
                <Text style={styles.muted}>{item.category ?? '—'} · {avail} available</Text>
              </View>
              <TouchableOpacity onPress={() => void restock(String(item.id))} style={[styles.smBtn, styles.smBtnFill]}>
                <Text style={[styles.smBtnText, { color: '#fff' }]}>+10</Text>
              </TouchableOpacity>
            </View>
          );
        }}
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
    try { setItems(await api.listNotifications({ limit: 50 })); } catch { /* ok */ } finally { setLoading(false); setRefreshing(false); }
  }, [api]);

  useMemo(() => { void load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const onRefresh = useCallback(() => { setRefreshing(true); void load(); }, [load]);

  const markAllRead = useCallback(async () => {
    try { await api.markAllNotificationsRead(); setItems((prev) => prev.map((n) => ({ ...n, read: true }))); } catch (e) { Alert.alert('Error', e instanceof Error ? e.message : String(e)); }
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
  me, api, storeId, styles, colors,
}: {
  me: AuthUser | null;
  api: ReturnType<typeof createApiClient>;
  storeId: string;
  styles: ReturnType<typeof makeStyles>;
  colors: ReturnType<typeof useFaltuTheme>['colors'];
}) {
  const [loading, setLoading] = useState(false);
  const [storeName, setStoreName] = useState('');
  const [inventory, setInventory] = useState<InventoryLevel[]>([]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [s, inv] = await Promise.all([
        api.getStore(storeId).catch(() => null),
        api.listStoreInventory(storeId).catch(() => [] as InventoryLevel[]),
      ]);
      if (s) setStoreName(s.name || '');
      setInventory(inv);
    } catch { /* ok */ } finally { setLoading(false); }
  }, [api, storeId]);

  useMemo(() => { void load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const totalStock = inventory.reduce((a, i) => a + (i.available ?? 0), 0);

  const fields = [
    { label: 'Name', value: me?.name || '—', icon: 'user' },
    { label: 'Email', value: me?.email || '—', icon: 'mail' },
    { label: 'Role', value: me?.role || '—', icon: 'shield' },
    { label: 'Store', value: storeName || '—', icon: 'home' },
    { label: 'Total Stock', value: String(totalStock) + ' units', icon: 'package' },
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
        <Text style={styles.profileName}>{me?.name || 'Picker'}</Text>
        <Text style={styles.muted}>{me?.email || ''}</Text>
      </View>

      {fields.map((f) => (
        <View key={f.label} style={styles.profileRow}>
          <Feather name={f.icon as any} size={18} color={colors.textMuted} />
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
  const [loading, setLoading] = useState(false);
  const [me, setMe] = useState<AuthUser | null>(null);
  const [orders, setOrders] = useState<Order[]>([]);
  const [products, setProducts] = useState<StoreProduct[]>([]);
  const [inventory, setInventory] = useState<InventoryLevel[]>([]);
  const [expandedOrder, setExpandedOrder] = useState<string | null>(null);

  const api = useApi(useCallback(() => token || null, [token]));

  const storeId = useMemo(() => (me?.storeId as string | undefined) ?? '', [me]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const m = await api.me();
      setMe(m);
      const sid = (m.storeId as string | undefined) ?? '';
      setStatus(`role=${m.role} store=${short(sid)}…`);
      const [o, p, inv] = await Promise.all([
        api.listOrders(),
        sid ? api.listStoreProducts(sid).catch(() => [] as StoreProduct[]) : Promise.resolve([] as StoreProduct[]),
        sid ? api.listStoreInventory(sid).catch(() => [] as InventoryLevel[]) : Promise.resolve([] as InventoryLevel[]),
      ]);
      setOrders(o);
      setProducts(p);
      setInventory(inv);
    } catch (e) {
      setStatus(e instanceof Error ? e.message : String(e));
    } finally { setLoading(false); }
  }, [api]);

  useMemo(() => { void load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const advance = useCallback(
    async (orderId: string, to: string) => {
      setLoading(true);
      try {
        await api.transitionOrderStatus(orderId, to);
        setOrders(await api.listOrders());
        setStatus(`${to} · ${short(orderId)}…`);
      } catch (e) {
        Alert.alert('Error', e instanceof Error ? e.message : String(e));
      } finally { setLoading(false); }
    },
    [api],
  );

  const renderTab = () => {
    switch (tab) {
      case 'dashboard':
        return <DashboardTab api={api} orders={orders} products={products} inventory={inventory} me={me} styles={styles} colors={colors} />;
      case 'queue':
        return <QueueTab api={api} orders={orders} products={products} inventory={inventory} expandedOrder={expandedOrder} setExpandedOrder={setExpandedOrder} onAdvance={advance} styles={styles} colors={colors} />;
      case 'catalog':
        return <CatalogTab products={products} inventory={inventory} styles={styles} colors={colors} />;
      case 'lowstock':
        return <LowStockTab products={products} inventory={inventory} api={api} storeId={storeId} styles={styles} colors={colors} />;
      case 'notifications':
        return <NotificationsTab api={api} styles={styles} colors={colors} />;
      case 'profile':
        return <ProfileTab me={me} api={api} storeId={storeId} styles={styles} colors={colors} />;
      default:
        return null;
    }
  };

  const actionableCount = orders.filter((o) =>
    ['STORE_ACCEPTED', 'PICKING', 'PACKED', 'PAYMENT_CONFIRMED'].includes(String(o.status)),
  ).length;
  const lowStockCount = products.filter((p) =>
    (inventory.find((i) => String(i.productId) === String(p.id))?.available ?? 0) <= LOW_STOCK_QTY,
  ).length;

  return (
    <SafeAreaView style={{ flex: 1 }}>
      <StatusBar style={isDark ? 'light' : 'dark'} />
      <View style={styles.root}>
        <View style={styles.header}>
          <Feather name="box" size={22} color={colors.accent} />
          <Text style={styles.title}>Faltu Picker</Text>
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
          {TABS.map((t) => {
            const badge = t.key === 'queue' ? actionableCount : t.key === 'lowstock' ? lowStockCount : 0;
            return (
              <TouchableOpacity
                key={t.key}
                style={[styles.tabBtn, tab === t.key && styles.tabBtnActive]}
                onPress={() => setTab(t.key)}
                accessibilityRole="tab"
                accessibilityLabel={t.label}
                accessibilityState={{ selected: tab === t.key }}
              >
                <View>
                  <Feather name={t.icon as any} size={16} color={tab === t.key ? colors.accent : colors.textMuted} />
                  {badge > 0 ? (
                    <View style={styles.tabBadge}>
                      <Text style={styles.tabBadgeText}>{badge > 99 ? '99+' : badge}</Text>
                    </View>
                  ) : null}
                </View>
                <Text style={[styles.tabLabel, tab === t.key && styles.tabLabelActive]}>{t.label}</Text>
              </TouchableOpacity>
            );
          })}
        </View>

        {status ? (
          <View style={styles.statusRow}>
            <Feather name="info" size={14} color={colors.accent} />
            <Text style={styles.status}>{status}</Text>
          </View>
        ) : null}

        {loading ? <ActivityIndicator style={{ marginTop: 4 }} /> : null}

        <View style={styles.content}>{renderTab()}</View>
      </View>
    </SafeAreaView>
  );
}

/* ── Styles ─────────────────────────────────────────────── */

const makeStyles = (colors: ReturnType<typeof useFaltuTheme>['colors']) =>
  StyleSheet.create({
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
    tabBadge: {
      position: 'absolute',
      top: -4,
      right: -8,
      backgroundColor: colors.statusError,
      borderRadius: 8,
      minWidth: 16,
      height: 16,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: 4,
    },
    tabBadgeText: { color: '#fff', fontSize: 9, fontWeight: '700' },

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

    /* Top bar */
    topBar: {
      flexDirection: 'row',
      justifyContent: 'flex-end',
      alignItems: 'center',
      paddingHorizontal: 16,
      paddingVertical: 8,
    },
    iconBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      padding: 8,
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
      width: '31%',
      backgroundColor: colors.surface,
      borderRadius: 12,
      padding: 12,
      borderWidth: 1,
      borderColor: colors.border,
      gap: 4,
    },
    statValue: { fontSize: 20, fontWeight: '700', color: colors.text },
    statLabel: { fontSize: 10, color: colors.textMuted, fontWeight: '500' },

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
    cardExpanded: {
      backgroundColor: colors.accent + '05',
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
    smBtnText: { fontSize: 12, fontWeight: '600', color: colors.text },
    row: { flexDirection: 'row', alignItems: 'center', gap: 6 },

    /* Item rows */
    itemRow: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingVertical: 4,
      gap: 8,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.border,
    },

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
