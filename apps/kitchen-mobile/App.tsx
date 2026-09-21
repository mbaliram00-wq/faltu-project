/**
 * Kitchen prep shell — rebuild with 3 tabs.
 * Tabs: Board · Inventory · Notifications
 * Run: pnpm --filter @faltu/kitchen-mobile start
 * Token: paste JWT from `pnpm mint-token kitchen` (dev only).
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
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
  type StoreProduct,
  type InventoryLevel,
  type Notification,
} from '@faltu/api-client';

const API_BASE =
  (typeof process !== 'undefined' && process.env?.EXPO_PUBLIC_API_URL) ||
  'http://localhost:3000';

const OPEN_STATUSES = ['PAYMENT_CONFIRMED', 'STORE_ACCEPTED', 'PICKING', 'PACKED'];

function nextAction(status: string): { label: string; to: string } | null {
  if (status === 'PAYMENT_CONFIRMED') return { label: 'Accept', to: 'STORE_ACCEPTED' };
  if (status === 'STORE_ACCEPTED') return { label: 'Start prep', to: 'PICKING' };
  if (status === 'PICKING') return { label: 'Ready / packed', to: 'PACKED' };
  return null;
}

function paisa(n: number): string { return `₹${(n / 100).toFixed(0)}`; }
function short(id: string): string { return id.slice(0, 8); }

/**
 * Customer food modifiers for a line. Kitchen must never silently drop them.
 * Canonical formatter (normalizeCustomizations/formatCustomization) lives in
 * apps/kitchen-web/src/lib/customizations.ts; kept inline here to avoid a
 * cross-app dependency — consolidate into a shared package if a third consumer appears.
 */
function modifierText(customizations: unknown): string {
  if (!Array.isArray(customizations)) return '';
  return customizations
    .filter(
      (c): c is { name: string; value: string } =>
        !!c &&
        typeof c === 'object' &&
        typeof (c as { name?: unknown }).name === 'string' &&
        typeof (c as { value?: unknown }).value === 'string',
    )
    .map((c) => (c.name.toLowerCase() === c.value.toLowerCase() ? c.value : `${c.name}: ${c.value}`))
    .join(' · ');
}

type Tab = 'board' | 'inventory' | 'notifications';

const TABS: { key: Tab; label: string; icon: React.ComponentProps<typeof Feather>['name'] }[] = [
  { key: 'board', label: 'Board', icon: 'clipboard' },
  { key: 'inventory', label: 'Inventory', icon: 'package' },
  { key: 'notifications', label: 'Alerts', icon: 'bell' },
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
    fillBtn: {
      borderRadius: radius.md, paddingVertical: 10, paddingHorizontal: 14,
      alignItems: 'center',
    },
    fillBtnText: { color: isDark ? '#0f172a' : '#ffffff', fontWeight: '600', textAlign: 'center', fontSize: 12 },
    accentBtn: { backgroundColor: colors.accent, borderRadius: radius.md, paddingVertical: 8, paddingHorizontal: 12 },
    accentBtnText: { color: '#0f172a', textAlign: 'center', fontWeight: '600', fontSize: 11 },
    readyBadge: { color: colors.statusSuccess, fontWeight: '600', fontSize: 12 },
    lowStock: { backgroundColor: colors.statusWarning, borderRadius: radius.sm, paddingHorizontal: 6, paddingVertical: 2 },
    lowStockText: { color: '#0f172a', fontSize: 9, fontWeight: '700' },
    emptyState: { alignItems: 'center', justifyContent: 'center', paddingVertical: 32, gap: 8 },
    emptyStateText: { color: colors.textMuted, fontSize: 14, textAlign: 'center' },
    emptyStateSubtext: { color: colors.textMuted, fontSize: 12, textAlign: 'center' },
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
    notifCard: {
      paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.border, gap: 2,
    },
    notifTitle: { fontWeight: '600', color: colors.text, fontSize: 13 },
    notifBody: { color: colors.textMuted, fontSize: 12 },
    notifMeta: { color: colors.textSecondary, fontSize: 11, marginTop: 2 },
  }), [colors, space, radius, isDark]);

  const [token, setToken] = useState('');
  const [status, setStatus] = useState('');
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [activeTab, setActiveTab] = useState<Tab>('board');
  const [storeId, setStoreId] = useState<string | null>(null);
  const [me, setMe] = useState<{ sub: string; role: string; storeId?: string } | null>(null);

  const [orders, setOrders] = useState<Order[]>([]);
  const [focusOpen, setFocusOpen] = useState(true);
  const [products, setProducts] = useState<StoreProduct[]>([]);
  const [inventory, setInventory] = useState<InventoryLevel[]>([]);
  const [notifs, setNotifs] = useState<Notification[]>([]);

  const api = useMemo(
    () => createApiClient({ baseUrl: API_BASE, getToken: () => token || null }),
    [token],
  );

  const unreadCount = useMemo(
    () => notifs.filter((n) => !n.read).length,
    [notifs],
  );

  const lowStockCount = useMemo(() => {
    const invMap = new Map(inventory.map((i) => [i.productId, i]));
    return products.filter((p) => (invMap.get(p.id)?.available ?? 0) <= 5).length;
  }, [products, inventory]);

  const invMap = useMemo(() => {
    const m = new Map<string, InventoryLevel>();
    for (const i of inventory) m.set(i.productId, i);
    return m;
  }, [inventory]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const u = await api.me();
      setMe(u);
      setStoreId(u.storeId ?? null);
      setStatus(`role=${u.role} store=${String(u.storeId ?? '—').slice(0, 8)}…`);
    } catch (e) {
      setStatus(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, [api]);

  const loadOrders = useCallback(async () => {
    setLoading(true);
    try {
      let list = await api.listOrders();
      if (focusOpen) {
        list = list.filter((o) => OPEN_STATUSES.includes(String(o.status)));
      }
      setOrders(list);
    } catch (e) {
      setStatus(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, [api, focusOpen]);

  const loadInventory = useCallback(async () => {
    if (!storeId) return;
    setLoading(true);
    try {
      const [prods, inv] = await Promise.all([
        api.listStoreProducts(storeId),
        api.listStoreInventory(storeId),
      ]);
      setProducts(prods);
      setInventory(inv);
    } catch (e) {
      setStatus(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, [api, storeId]);

  const loadNotifs = useCallback(async () => {
    setLoading(true);
    try {
      const list = await api.listNotifications();
      setNotifs(list);
    } catch (e) {
      setStatus(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, [api]);

  useEffect(() => {
    if (token) void load();
  }, [token, load]);

  useEffect(() => {
    if (activeTab === 'board' && storeId) void loadOrders();
  }, [activeTab, storeId, loadOrders]);

  useEffect(() => {
    if (activeTab === 'inventory' && storeId) void loadInventory();
  }, [activeTab, storeId, loadInventory]);

  useEffect(() => {
    if (activeTab === 'notifications') void loadNotifs();
  }, [activeTab, loadNotifs]);

  const onRefresh = useCallback(() => {
    setRefreshing(true);
    const p = activeTab === 'board' ? loadOrders() : activeTab === 'inventory' ? loadInventory() : loadNotifs();
    void p.finally(() => setRefreshing(false));
  }, [activeTab, loadOrders, loadInventory, loadNotifs]);

  const advance = useCallback(async (orderId: string, to: string) => {
    setLoading(true);
    try {
      await api.transitionOrderStatus(orderId, to);
      setStatus(`${to} · ${short(orderId)}`);
      await loadOrders();
    } catch (e) {
      setStatus(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, [api, loadOrders]);

  const restock = useCallback(async (productId: string) => {
    if (!storeId) return;
    setLoading(true);
    try {
      await api.restockInventory(storeId, productId, 10);
      setInventory(await api.listStoreInventory(storeId));
      setStatus(`Restocked +10 · ${short(productId)}`);
    } catch (e) {
      setStatus(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, [api, storeId]);

  const markRead = useCallback(async (id: string) => {
    try {
      await api.markNotificationRead(id);
      setNotifs((prev) => prev.map((n) => (n.id === id ? { ...n, read: true } : n)));
    } catch (e) {
      setStatus(e instanceof Error ? e.message : String(e));
    }
  }, [api]);

  const renderEmpty = (iconName: React.ComponentProps<typeof Feather>['name'], title: string, sub: string) => (
    <View style={s.emptyState}>
      <Feather name={iconName} size={48} color={colors.textMuted} />
      <Text style={s.emptyStateText}>{title}</Text>
      <Text style={s.emptyStateSubtext}>{sub}</Text>
    </View>
  );

  const renderBoard = () => (
    <ScrollView
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
      contentContainerStyle={{ paddingBottom: 16 }}
    >
      <View style={[s.row, { justifyContent: 'space-between', alignItems: 'center' }]}>
        <Text style={s.section}>Board ({orders.length}){focusOpen ? ' · open' : ''}</Text>
        <TouchableOpacity style={s.fillBtn} activeOpacity={0.7} onPress={() => setFocusOpen((v) => !v)}>
          <Text style={s.fillBtnText}>{focusOpen ? 'Show all' : 'Focus open'}</Text>
        </TouchableOpacity>
      </View>
      {orders.length === 0
        ? renderEmpty('clipboard', 'No orders', 'Load token to see prep board')
        : orders.map((o) => {
          const st = String(o.status);
          const action = nextAction(st);
          return (
            <View key={String(o.id)} style={s.card}>
              <View style={{ flex: 1 }}>
                <Text style={s.mono}>{short(String(o.id))}…</Text>
                <Text style={s.muted}>{st} · {typeof o.totalPaisa === 'number' ? paisa(o.totalPaisa) : '—'}</Text>
                {o.items?.length
                  ? o.items.map((it, idx) => {
                      const mods = modifierText(it.customizations);
                      return (
                        <View key={idx} style={{ marginTop: 2 }}>
                          <Text style={[s.muted, { fontSize: 11 }]}>
                            {it.quantity}× {short(it.productId)}
                          </Text>
                          {mods ? (
                            <Text style={{ fontSize: 11, fontWeight: '600', color: colors.statusWarning }}>
                              {mods}
                            </Text>
                          ) : null}
                        </View>
                      );
                    })
                  : null}
              </View>
              <View style={s.actions}>
                {action ? (
                  <TouchableOpacity style={s.accentBtn} onPress={() => void advance(String(o.id), action.to)}>
                    <Text style={s.accentBtnText}>{action.label}</Text>
                  </TouchableOpacity>
                ) : st === 'PACKED' ? (
                  <Text style={s.readyBadge}>ready</Text>
                ) : null}
              </View>
            </View>
          );
        })
      }
    </ScrollView>
  );

  const renderInventory = () => (
    <ScrollView
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
      contentContainerStyle={{ paddingBottom: 16 }}
    >
      <Text style={s.section}>Inventory ({products.length})</Text>
      {products.length === 0
        ? renderEmpty('package', 'No products', 'Load token to see inventory')
        : products.map((p) => {
          const inv = invMap.get(p.id);
          const avail = inv?.available ?? 0;
          const isLow = avail <= 5;
          return (
            <View key={p.id} style={s.card}>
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
              <TouchableOpacity style={s.accentBtn} activeOpacity={0.7} onPress={() => void restock(p.id)}>
                <Text style={s.accentBtnText}>+10</Text>
              </TouchableOpacity>
            </View>
          );
        })
      }
    </ScrollView>
  );

  const renderNotifications = () => (
    <ScrollView
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
      contentContainerStyle={{ paddingBottom: 16 }}
    >
      <Text style={s.section}>Notifications ({notifs.length})</Text>
      {notifs.length === 0
        ? renderEmpty('bell', 'No notifications', 'System alerts appear here')
        : notifs.map((n) => (
          <TouchableOpacity
            key={n.id}
            style={s.notifCard}
            activeOpacity={0.7}
            onPress={() => { if (!n.read) void markRead(n.id); }}
          >
            <Text style={s.notifTitle}>{n.read ? '' : '● '}{n.title}</Text>
            <Text style={s.notifBody}>{n.body}</Text>
            <Text style={s.notifMeta}>{n.type} · {new Date(n.createdAt).toLocaleString()}</Text>
          </TouchableOpacity>
        ))
      }
    </ScrollView>
  );

  const tabContent: Record<Tab, () => React.ReactNode> = {
    board: renderBoard,
    inventory: renderInventory,
    notifications: renderNotifications,
  };

  return (
    <SafeAreaView>
      <View style={s.root}>
        <StatusBar style={isDark ? 'light' : 'dark'} />
        <View style={{ padding: space.md, paddingBottom: 0 }}>
          <Text style={s.title}>Faltu Kitchen</Text>
          <Text style={s.muted}>{API_BASE}</Text>
          <Text style={s.label}>JWT (pnpm mint-token kitchen)</Text>
          <TextInput
            style={s.input}
            multiline
            value={token}
            onChangeText={setToken}
            placeholder="pnpm mint-token kitchen"
            autoCapitalize="none"
            placeholderTextColor={colors.textMuted}
            accessibilityLabel="JWT authentication token"
          />
          <View style={s.row}>
            <Button title="Load" onPress={() => void load()} />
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
              tab.key === 'notifications' && unreadCount > 0 ? unreadCount :
              tab.key === 'inventory' && lowStockCount > 0 ? lowStockCount :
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
