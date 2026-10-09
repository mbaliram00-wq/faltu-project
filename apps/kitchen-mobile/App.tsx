/**
 * Faltu Kitchen mobile — prep board (KDS).
 *
 * Board (accept → prep → ready, live timers, modifier-safe line detail) ·
 * Stock · Notifications · Profile. Live via ws-gateway + reconciliation poll;
 * warning vibration on new paid orders.
 *
 * Run: pnpm --filter @faltu/kitchen-mobile start
 * Token: JWT from `pnpm mint-token kitchen` (paste once — persisted).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  ActivityIndicator,
  Alert,
  AppState,
  FlatList,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  Vibration,
  View,
} from 'react-native';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { Feather } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  createApiClient,
  type AuthUser,
  type InventoryLevel,
  type Notification,
  type Order,
  type StoreProduct,
} from '@faltu/api-client';
import { connectOpsSocket } from '@faltu/utils/ws';
import { relativeTime } from '@faltu/utils/time';
import {
  bucketOf,
  classifyDelay,
  customizationCount,
  delayLabel,
  elapsedSeconds,
  formatCustomization,
  formatElapsed,
  normalizeCustomizations,
  sortForKitchen,
  prepStartFor,
} from '@faltu/utils/kds';
import { statusLabel } from '@faltu/utils/ops';
import { paisa } from '@faltu/utils/ui';
import {
  Btn,
  Card,
  Empty,
  Kpi,
  LiveDot,
  Pill,
  Press,
  SectionTitle,
  SkeletonList,
  ThemeProvider,
  Toast,
  useOpsTheme,
  type Tone,
} from './src/ui';

const API_BASE =
  (typeof process !== 'undefined' && process.env?.EXPO_PUBLIC_API_URL) || 'http://localhost:3000';
const WS_URL =
  (typeof process !== 'undefined' && process.env?.EXPO_PUBLIC_WS_URL) || 'ws://localhost:3001';

const TOKEN_KEY = 'faltu_kitchen_token';
const THEME_KEY = 'faltu_kitchen_theme';
const HAPTIC_KEY = 'faltu_kitchen_haptics';
const LOW_STOCK_QTY = 5;
const OPEN_STATUSES = ['PAYMENT_CONFIRMED', 'STORE_ACCEPTED', 'PICKING', 'PACKED'];

type Tab = 'board' | 'inventory' | 'alerts' | 'profile';

const TABS: { key: Tab; label: string; icon: React.ComponentProps<typeof Feather>['name'] }[] = [
  { key: 'board', label: 'Board', icon: 'clipboard' },
  { key: 'inventory', label: 'Stock', icon: 'package' },
  { key: 'alerts', label: 'Notifications', icon: 'bell' },
  { key: 'profile', label: 'Profile', icon: 'user' },
];

function short(id: string): string {
  return id.slice(0, 8);
}
const CANCELLABLE = [
  'CREATED',
  'PENDING_PAYMENT',
  'PAYMENT_CONFIRMED',
  'STORE_ACCEPTED',
  'PICKING',
  'PACKED',
];
function isStale(e: unknown): boolean {
  const err = e as { code?: string; details?: { code?: string } } | null;
  if (err?.code === 'STALE_ORDER_VERSION' || err?.details?.code === 'STALE_ORDER_VERSION') return true;
  return e instanceof Error && /stale order version/i.test(e.message);
}
function toneOfStatus(status: string): Tone {
  switch (String(status)) {
    case 'PAYMENT_CONFIRMED':
      return 'warning';
    case 'STORE_ACCEPTED':
      return 'info';
    case 'PICKING':
      return 'info';
    case 'PACKED':
      return 'success';
    default:
      return 'neutral';
  }
}
function bandTone(band: ReturnType<typeof classifyDelay>): Tone {
  switch (band) {
    case 'CRITICAL':
    case 'DELAYED':
      return 'error';
    case 'AT_RISK':
      return 'warning';
    default:
      return 'neutral';
  }
}
function friendlyError(e: unknown): string {
  const msg = e instanceof Error ? e.message : String(e);
  if (isStale(e)) return 'Order was updated elsewhere — refreshing';
  if (/403|forbidden/i.test(msg)) return 'Kitchen role is read-only for this action — use a manager token';
  if (/401|unauthor/i.test(msg)) return 'Session expired — sign in again';
  if (/404/.test(msg)) return 'Not available on this backend version';
  return msg;
}

function useNow(intervalMs: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}

export default function App() {
  const [dark, setDark] = useState(true);
  useEffect(() => {
    void AsyncStorage.getItem(THEME_KEY).then((v) => {
      if (v === 'light') setDark(false);
    });
  }, []);
  const toggleTheme = useCallback((toDark: boolean) => {
    setDark(toDark);
    void AsyncStorage.setItem(THEME_KEY, toDark ? 'dark' : 'light');
  }, []);
  return (
    <SafeAreaProvider>
      <ThemeProvider dark={dark}>
        <KitchenShell dark={dark} onToggleTheme={toggleTheme} />
      </ThemeProvider>
    </SafeAreaProvider>
  );
}

function KitchenShell({ dark, onToggleTheme }: { dark: boolean; onToggleTheme: (d: boolean) => void }) {
  const theme = useOpsTheme();
  const { colors, space, radius, isDark } = theme;
  // ponytail: native RNCSafeAreaView doesn't pad on this build — JS insets do.
  const insets = useSafeAreaInsets();
  const safePad = { paddingTop: insets.top, paddingBottom: insets.bottom, paddingLeft: insets.left, paddingRight: insets.right };

  const [token, setToken] = useState('');
  const [tokenDraft, setTokenDraft] = useState('');
  const [booting, setBooting] = useState(true);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [live, setLive] = useState(false);
  const [toast, setToast] = useState<{ msg: string; tone: Tone }>({ msg: '', tone: 'neutral' });
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [me, setMe] = useState<AuthUser | null>(null);
  const [storeId, setStoreId] = useState('');
  const [orders, setOrders] = useState<Order[]>([]);
  const [products, setProducts] = useState<StoreProduct[]>([]);
  const [inventory, setInventory] = useState<InventoryLevel[]>([]);
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [focusOpen, setFocusOpen] = useState(true);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [hapticsOn, setHapticsOn] = useState(true);
  const [tab, setTab] = useState<Tab>('board');
  const [busy, setBusy] = useState('');
  const knownPaidIds = useRef<Set<string>>(new Set());
  const firstLoad = useRef(true);

  const prepActive = useMemo(() => orders.some((o) => String(o.status) === 'PICKING'), [orders]);
  const now = useNow(prepActive ? 1_000 : 30_000);

  const say = useCallback((msg: string, tone: Tone = 'neutral') => {
    setToast({ msg, tone });
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast({ msg: '', tone: 'neutral' }), 4200);
    // Custom Toast is a plain View — VoiceOver/TalkBack never announces it.
    AccessibilityInfo.announceForAccessibility(msg);
  }, []);

  const api = useMemo(
    () =>
      createApiClient({
        baseUrl: API_BASE,
        getToken: () => token || null,
        onUnauthorized: () => {
          // 401 with a sent bearer → session dead: clear it and land on sign-in.
          void AsyncStorage.removeItem(TOKEN_KEY);
          setToken('');
          setTokenDraft('');
          setMe(null);
          setOrders([]);
          setProducts([]);
          setInventory([]);
          setNotifications([]);
          say('Session expired — sign in again', 'warning');
        },
      }),
    [token, say],
  );

  useEffect(() => {
    void AsyncStorage.getItem(TOKEN_KEY).then((v) => {
      if (v) {
        setToken(v);
        setTokenDraft(v);
      }
      void AsyncStorage.getItem(HAPTIC_KEY).then((h) => {
        if (h === 'off') setHapticsOn(false);
      });
      setBooting(false);
    });
  }, []);

  const signIn = useCallback(
    async (raw: string) => {
      const t = raw.trim();
      if (!t) {
        say('Paste a kitchen JWT first', 'warning');
        return;
      }
      setToken(t);
      setTokenDraft(t);
      await AsyncStorage.setItem(TOKEN_KEY, t);
    },
    [say],
  );

  const signOut = useCallback(async () => {
    await AsyncStorage.removeItem(TOKEN_KEY);
    setToken('');
    setTokenDraft('');
    setMe(null);
    setOrders([]);
    setProducts([]);
    setInventory([]);
    setNotifications([]);
    say('Signed out');
  }, [say]);

  const load = useCallback(
    async (opts: { quiet?: boolean } = {}) => {
      if (!opts.quiet) setLoading(true);
      try {
        const u = await api.me();
        setMe(u);
        const sid = (u.storeId as string | undefined) || '';
        setStoreId(sid);
        const all = await api.listOrders();
        const next = focusOpen ? all.filter((o) => OPEN_STATUSES.includes(String(o.status))) : all;
        // New paid orders → warning vibration (first paint never buzzes).
        const paid = new Set(all.filter((o) => String(o.status) === 'PAYMENT_CONFIRMED').map((o) => String(o.id)));
        if (!firstLoad.current) {
          const hasFresh = [...paid].some((id) => !knownPaidIds.current.has(id));
          if (hasFresh) {
            if (hapticsOn) Vibration.vibrate([0, 120, 80, 120]);
            AccessibilityInfo.announceForAccessibility('New order waiting for acceptance');
          }
        }
        firstLoad.current = false;
        knownPaidIds.current = paid;
        setOrders(next);
        if (sid) {
          try {
            setProducts(await api.listStoreProducts(sid));
          } catch {
            setProducts([]);
          }
          try {
            setInventory(await api.listStoreInventory(sid));
          } catch {
            setInventory([]);
          }
        }
        try {
          setNotifications(await api.listNotifications({ limit: 50 }));
        } catch {
          /* alerts best-effort */
        }
      } catch (e) {
        say(friendlyError(e), 'error');
      } finally {
        setLoading(false);
      }
    },
    [api, focusOpen, hapticsOn, say],
  );

  useEffect(() => {
    if (!booting && token) void load();
  }, [booting, token, load]);

  const liveRef = useRef(false);

  useEffect(() => {
    if (!token) return;
    const sock = connectOpsSocket({
      url: WS_URL,
      getToken: () => token || null,
      onEvent: () => void load({ quiet: true }),
      onStatus: (s) => {
        const open = s === 'open';
        if (open && !liveRef.current) AccessibilityInfo.announceForAccessibility('Live updates connected');
        liveRef.current = open;
        setLive(open);
      },
    });
    const poll = setInterval(() => void load({ quiet: true }), 60_000);
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') void load({ quiet: true });
    });
    return () => {
      sock.close();
      clearInterval(poll);
      sub.remove();
      liveRef.current = false;
      setLive(false);
    };
  }, [token, load]);

  const onRefresh = useCallback(() => {
    setRefreshing(true);
    void load({ quiet: true }).finally(() => setRefreshing(false));
  }, [load]);

  const run = useCallback(
    async (key: string, fn: () => Promise<string>) => {
      setBusy(key);
      try {
        say(await fn(), 'success');
      } catch (e) {
        say(friendlyError(e), 'error');
        if (isStale(e)) void load({ quiet: true });
      } finally {
        setBusy('');
      }
    },
    [say, load],
  );

  const advance = (o: Order, to: string) =>
    run(`${o.id}:${to}`, async () => {
      await api.transitionOrderStatus(String(o.id), to);
      await load({ quiet: true });
      return `${to} · ${short(String(o.id))}`;
    });

  const decline = (o: Order) =>
    run(`decline:${String(o.id)}`, async () => {
      await api.cancelOrder(String(o.id), { reason: 'Declined by kitchen' });
      await load({ quiet: true });
      return `Declined · ${short(String(o.id))}`;
    });

  const restock = (productId: string, qty: number) =>
    run(`restock:${productId}:${qty}`, async () => {
      await api.restockInventory(storeId, productId, qty);
      setInventory(await api.listStoreInventory(storeId));
      return `Restocked +${qty} · ${short(productId)}`;
    });

  const markRead = (id: string) =>
    run(`read:${id}`, async () => {
      await api.markNotificationRead(id);
      setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, read: true } : n)));
      return 'Marked read';
    });

  const markAllRead = () =>
    run('read:all', async () => {
      const r = await api.markAllNotificationsRead();
      setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
      return `Marked ${r.updated} read`;
    });

  const invFor = useCallback(
    (productId: string) => inventory.find((i) => String(i.productId) === String(productId)),
    [inventory],
  );

  const unread = useMemo(() => notifications.filter((n) => !n.read).length, [notifications]);
  const lowStock = useMemo(() => {
    const avail = new Map(inventory.map((i) => [String(i.productId), i.available ?? 0]));
    return products.filter((p) => (avail.get(String(p.id)) ?? 0) <= LOW_STOCK_QTY).length;
  }, [products, inventory]);

  const kpis = useMemo(() => {
    let neu = 0;
    let prep = 0;
    let ready = 0;
    let oldestWait = 0;
    for (const o of orders) {
      const b = bucketOf(String(o.status));
      if (b === 'NEW') {
        neu++;
        const s = elapsedSeconds(o.createdAt, now) ?? 0;
        if (s > oldestWait) oldestWait = s;
      } else if (b === 'PREPARING') prep++;
      else if (b === 'READY') ready++;
    }
    return { neu, prep, ready, oldestWait };
  }, [orders, now]);

  const sorted = useMemo(() => sortForKitchen(orders), [orders]);
  const filteredProducts = useMemo(
    () => products.filter((p) => (search ? p.name.toLowerCase().includes(search.toLowerCase()) : true)),
    [products, search],
  );
  const visibleNotifs = useMemo(
    () => (unreadOnly ? notifications.filter((n) => !n.read) : notifications),
    [notifications, unreadOnly],
  );

  if (booting) {
    return (
      <View style={[styles.flex, { backgroundColor: colors.bg }, safePad]}>
        <StatusBar style={isDark ? 'light' : 'dark'} />
        <View style={styles.center}>
          <ActivityIndicator color={colors.accent} />
        </View>
      </View>
    );
  }

  if (!token) {
    return (
      <View style={[styles.flex, { backgroundColor: colors.bg }, safePad]}>
        <StatusBar style={isDark ? 'light' : 'dark'} />
        <ScrollView contentContainerStyle={{ padding: space.lg, gap: space.md, flexGrow: 1, justifyContent: 'center' }}>
          <View style={{ alignItems: 'center', gap: 6 }}>
            <Feather name="clipboard" size={40} color={colors.accent} />
            <Text style={{ color: colors.text, fontSize: 24, fontWeight: '700' }}>Faltu Kitchen</Text>
            <Text style={{ color: colors.textMuted, fontSize: 13, textAlign: 'center' }}>
              Prep board · {API_BASE}
            </Text>
          </View>
          <Card>
            <Text style={{ color: colors.textSecondary, fontWeight: '600' }}>Kitchen JWT</Text>
            <Text style={{ color: colors.textMuted, fontSize: 12, marginTop: 4 }}>
              Mint with <Text style={{ fontFamily: 'monospace' }}>pnpm mint-token kitchen</Text> and paste below. Stored on device only.
            </Text>
            <TextInput
              style={[styles.input, { color: colors.text, borderColor: colors.borderStrong, backgroundColor: colors.surfaceLow, borderRadius: radius.md, marginTop: space.xs }]}
              multiline
              autoCapitalize="none"
              autoCorrect={false}
              value={tokenDraft}
              onChangeText={setTokenDraft}
              placeholder="eyJ…"
              placeholderTextColor={colors.textMuted}
              accessibilityLabel="Kitchen JWT token"
            />
            <View style={{ marginTop: space.sm }}>
              <Btn
                title="Sign in"
                onPress={() => void signIn(tokenDraft)}
                accessibilityHint="Validates the token and loads the prep board"
              />
            </View>
          </Card>
          <Toast message={toast.msg} tone={toast.tone} />
        </ScrollView>
      </View>
    );
  }

  const refreshControl = <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.accent} />;

  const renderBoard = () => (
    <ScrollView style={{ flex: 1 }} refreshControl={refreshControl} contentContainerStyle={{ paddingBottom: space.xl }}>
      <View style={[styles.rowBetween, { paddingHorizontal: space.md, paddingTop: space.sm }]}>
        <Text style={{ color: colors.text, fontWeight: '700' }}>
          Board{orders.length ? ` · ${orders.length}` : ''}{focusOpen ? ' · open' : ''}
        </Text>
        <Btn
          title={focusOpen ? 'Show all' : 'Focus open'}
          variant="ghost"
          compact
          onPress={() => setFocusOpen((v) => !v)}
          accessibilityHint="Toggles between open orders and the full list"
        />
      </View>
      <View style={{ paddingHorizontal: space.md, marginTop: space.xs }}>
        <View style={styles.kpiGrid}>
          <Kpi value={String(kpis.neu)} label="New" tone={kpis.neu ? 'warning' : 'neutral'} />
          <Kpi value={String(kpis.prep)} label="Preparing" tone="info" />
          <Kpi value={String(kpis.ready)} label="Ready" tone="success" />
        </View>
        {kpis.oldestWait > 0 ? (
          <Text style={{ color: colors.statusWarning, fontSize: 12, marginTop: 6 }}>
            Oldest unaccepted order waiting {formatElapsed(kpis.oldestWait)}
          </Text>
        ) : null}
      </View>
      <View style={{ paddingHorizontal: space.md }}>
        {loading && orders.length === 0 ? (
          <SkeletonList rows={4} />
        ) : sorted.length === 0 ? (
          <Empty icon="clipboard" title="No orders match" sub={focusOpen ? 'Tap Show all to clear the open filter' : 'Nothing on the board yet'} />
        ) : (
          sorted.map((o, idx) => {
            const st = String(o.status);
            const id = String(o.id);
            const isExpanded = expanded === id;
            const modCount = customizationCount(o.items);
            const bucket = bucketOf(st);
            // ponytail: amber urgency on the FIFO head only — longest-waiting actionable card.
            const urgent = idx === 0 && bucket === 'NEW';
            return (
              <Card key={id} style={{ marginTop: space.xs, borderColor: urgent ? colors.statusWarning : colors.border }}>
                <View style={styles.rowBetween}>
                  <View style={{ flex: 1 }}>
                    <Press
                      onPress={() => setExpanded(isExpanded ? null : id)}
                      accessibilityLabel={`Order ${short(id)}, status ${statusLabel(st)}`}
                      accessibilityHint={isExpanded ? 'Collapses line details' : 'Expands line details'}
                      accessibilityState={{ expanded: isExpanded } as never}
                    >
                      <View style={{ gap: 4 }}>
                        <Text style={{ color: colors.text, fontFamily: 'monospace', fontWeight: '600' }}>
                          {short(id)} {isExpanded ? '▾' : '▸'}
                        </Text>
                        <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                          <Pill label={statusLabel(st)} tone={toneOfStatus(st)} />
                          {modCount > 0 ? <Pill label={`${modCount} mod`} tone="warning" /> : null}
                          <Text style={{ color: colors.text, fontWeight: '700', fontSize: 13 }}>{paisa(o.totalPaisa ?? 0)}</Text>
                        </View>
                      </View>
                    </Press>
                  </View>
                  <View style={{ alignItems: 'flex-end', gap: 6 }}>
                    {st === 'PAYMENT_CONFIRMED' ? (
                      <Btn
                        title="Accept"
                        compact
                        loading={busy === `${id}:STORE_ACCEPTED`}
                        onPress={() => void advance(o, 'STORE_ACCEPTED')}
                        accessibilityLabel={`Accept order ${short(id)}`}
                      />
                    ) : null}
                    {st === 'STORE_ACCEPTED' ? (
                      <Btn
                        title="Start prep"
                        compact
                        loading={busy === `${id}:PICKING`}
                        onPress={() => void advance(o, 'PICKING')}
                        accessibilityLabel={`Start prep for order ${short(id)}`}
                      />
                    ) : null}
                    {st === 'PICKING' ? (
                      <Btn
                        title="Mark ready"
                        compact
                        variant="soft"
                        loading={busy === `${id}:PACKED`}
                        onPress={() => void advance(o, 'PACKED')}
                        accessibilityLabel={`Mark order ${short(id)} ready`}
                      />
                    ) : null}
                    {st === 'PACKED' ? <Pill label="ready" tone="success" /> : null}
                    {st === 'PAYMENT_CONFIRMED' ? (
                      <Text style={{ color: colors.textMuted, fontSize: 11 }}>
                        waiting {formatElapsed(elapsedSeconds(o.createdAt, now))}
                      </Text>
                    ) : null}
                    {st === 'PICKING' ? (() => {
                      const sec = elapsedSeconds(prepStartFor(o), now);
                      const band = classifyDelay(sec == null ? 0 : Math.floor(sec / 60));
                      const label = delayLabel(band);
                      return (
                        <Text style={{ color: label ? colors.statusError : colors.textMuted, fontSize: 11, fontWeight: label ? '700' : '400' }}>
                          {label ? `${label} ` : ''}
                          {formatElapsed(sec)}
                        </Text>
                      );
                    })() : null}
                  </View>
                </View>
                {isExpanded ? (
                  <View style={{ marginTop: space.sm, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border, paddingTop: space.xs }}>
                    {(o.items ?? []).map((it, idx) => {
                      const p = products.find((x) => String(x.id) === String(it.productId));
                      const inv = invFor(String(it.productId));
                      const mods = normalizeCustomizations(it.customizations);
                      return (
                        <View key={idx} style={{ paddingVertical: 4 }}>
                          <Text style={{ color: colors.text, fontSize: 13 }}>
                            {it.quantity}× {p?.name ?? short(String(it.productId))}
                            <Text style={{ color: colors.textMuted, fontSize: 12 }}> · stock {inv?.available ?? 0}</Text>
                          </Text>
                          {mods.length > 0 ? (
                            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 4, marginTop: 4 }}>
                              {mods.map((m, mi) => (
                                <View
                                  key={mi}
                                  style={{
                                    borderWidth: 1,
                                    borderColor: colors.statusWarning,
                                    borderRadius: radius.sm,
                                    paddingHorizontal: 6,
                                    paddingVertical: 2,
                                  }}
                                >
                                  <Text style={{ color: colors.statusWarning, fontSize: 11, fontWeight: '600' }}>
                                    {formatCustomization(m)}
                                  </Text>
                                </View>
                              ))}
                            </View>
                          ) : null}
                        </View>
                      );
                    })}
                    <Text style={{ color: colors.textMuted, fontSize: 11, marginTop: 4 }}>
                      placed {relativeTime(o.createdAt, now) || '—'}
                    </Text>
                    {CANCELLABLE.includes(st) ? (
                      <Btn
                        title="Decline"
                        variant="danger"
                        compact
                        loading={busy === `decline:${id}`}
                        onPress={() =>
                          Alert.alert('Decline order?', 'Paid orders trigger auto-refund.', [
                            { text: 'Keep', style: 'cancel' },
                            { text: 'Decline', style: 'destructive', onPress: () => void decline(o) },
                          ])
                        }
                        accessibilityLabel={`Decline order ${short(id)}`}
                        accessibilityHint="Cancels this order — paid orders auto-refund"
                        style={{ alignSelf: 'flex-start', marginTop: space.xs }}
                      />
                    ) : null}
                  </View>
                ) : null}
              </Card>
            );
          })
        )}
      </View>
    </ScrollView>
  );

  const renderInventory = () => (
    <View style={styles.flex}>
      <View style={{ paddingHorizontal: space.md, paddingTop: space.sm }}>
        <TextInput
          style={[styles.input, { color: colors.text, borderColor: colors.borderStrong, backgroundColor: colors.surfaceLow, borderRadius: radius.md }]}
          value={search}
          onChangeText={setSearch}
          placeholder="Search products"
          placeholderTextColor={colors.textMuted}
          accessibilityLabel="Search products"
        />
        <Text style={{ color: colors.textMuted, fontSize: 11, marginTop: 6 }}>
          Restock requires a manager/partner token — kitchen is read-only.
        </Text>
      </View>
      <FlatList
        data={filteredProducts}
        keyExtractor={(p) => String(p.id)}
        contentContainerStyle={{ padding: space.md, paddingBottom: space.xl }}
        refreshControl={refreshControl}
        ListEmptyComponent={
          loading ? <SkeletonList rows={4} /> : <Empty icon="package" title="No products" sub={search ? 'No match — clear the search' : 'Store catalog appears here'} />
        }
        renderItem={({ item }) => {
          const inv = invFor(String(item.id));
          const avail = inv?.available ?? 0;
          const tone: Tone = avail <= 0 ? 'error' : avail <= LOW_STOCK_QTY ? 'warning' : 'neutral';
          return (
            <Card style={{ marginBottom: space.xs }}>
              <View style={styles.rowBetween}>
                <View style={{ flex: 1, gap: 4 }}>
                  <Text style={{ color: colors.text, fontWeight: '600' }}>{item.name}</Text>
                  <View style={{ flexDirection: 'row', gap: 6 }}>
                    <Pill label={`${avail} avail`} tone={tone} />
                    <Text style={{ color: colors.textMuted, fontSize: 12 }}>{inv?.reserved ?? 0} reserved</Text>
                  </View>
                </View>
                <View style={{ flexDirection: 'row', gap: 6 }}>
                  <Btn
                    title="+10"
                    variant="soft"
                    compact
                    disabled={me?.role === 'kitchen'}
                    loading={busy === `restock:${item.id}:10`}
                    onPress={() => void restock(String(item.id), 10)}
                    accessibilityLabel={`Restock 10 units of ${item.name}`}
                    accessibilityHint={me?.role === 'kitchen' ? 'Requires partner role' : undefined}
                  />
                  <Btn
                    title="+50"
                    variant="ghost"
                    compact
                    disabled={me?.role === 'kitchen'}
                    loading={busy === `restock:${item.id}:50`}
                    onPress={() => void restock(String(item.id), 50)}
                    accessibilityLabel={`Restock 50 units of ${item.name}`}
                    accessibilityHint={me?.role === 'kitchen' ? 'Requires partner role' : undefined}
                  />
                </View>
              </View>
            </Card>
          );
        }}
      />
    </View>
  );

  const renderAlerts = () => (
    <View style={styles.flex}>
      <View style={[styles.rowBetween, { paddingHorizontal: space.md, paddingTop: space.sm }]}>
        <Text style={{ color: colors.text, fontWeight: '700' }}>
          Notifications{unread ? ` · ${unread} unread` : ''}
        </Text>
        <View style={{ flexDirection: 'row', gap: 6 }}>
          <Btn
            title={unreadOnly ? 'Show all' : 'Unread only'}
            variant="ghost"
            compact
            onPress={() => setUnreadOnly((v) => !v)}
          />
          {unread > 0 ? <Btn title="Mark all" variant="soft" compact loading={busy === 'read:all'} onPress={() => void markAllRead()} /> : null}
        </View>
      </View>
      <FlatList
        data={visibleNotifs}
        keyExtractor={(n) => String(n.id)}
        contentContainerStyle={{ padding: space.md, paddingBottom: space.xl }}
        refreshControl={refreshControl}
        ListEmptyComponent={<Empty icon="bell" title="No notifications" sub={unreadOnly ? 'No unread — tap Show all' : 'System alerts appear here'} />}
        renderItem={({ item }) => (
          <Card style={{ marginBottom: space.xs, borderColor: item.read ? colors.border : colors.accent }}>
            <Press
              onPress={() => {
                const orderId = item.data?.orderId;
                if (!item.read) void markRead(String(item.id));
                // Deep link: order notifications jump to the board with that order expanded.
                if (orderId) {
                  setTab('board');
                  setExpanded(String(orderId));
                }
              }}
              accessibilityLabel={`${item.read ? '' : 'Unread: '}${item.title}`}
              accessibilityHint={
                item.data?.orderId ? 'Marks read and opens the order on the Board' : item.read ? undefined : 'Marks this notification read'
              }
            >
              <Text style={{ color: colors.text, fontWeight: '600' }}>
                {item.read ? '' : '● '}
                {item.title}
              </Text>
              <Text style={{ color: colors.textMuted, fontSize: 12, marginTop: 2 }}>{item.body}</Text>
              <Text style={{ color: colors.textSecondary, fontSize: 11, marginTop: 4 }}>
                {item.type} · {relativeTime(item.createdAt, now) || '—'}
              </Text>
            </Press>
          </Card>
        )}
      />
    </View>
  );

  const renderProfile = () => (
    <ScrollView style={{ flex: 1 }} refreshControl={refreshControl} contentContainerStyle={{ paddingBottom: space.xl }}>
      <SectionTitle>Account</SectionTitle>
      <Card>
        <View style={styles.detailRow}>
          <Text style={{ color: colors.textMuted }}>User</Text>
          <Text style={{ color: colors.text, fontFamily: 'monospace' }}>{me ? short(me.sub) : '—'}…</Text>
        </View>
        <View style={styles.detailRow}>
          <Text style={{ color: colors.textMuted }}>Role</Text>
          <Text style={{ color: colors.text }}>{me?.role ?? '—'}</Text>
        </View>
        <View style={styles.detailRow}>
          <Text style={{ color: colors.textMuted }}>Store</Text>
          <Text style={{ color: colors.text, fontFamily: 'monospace' }}>{short(storeId)}…</Text>
        </View>
      </Card>

      <SectionTitle>Notifications & appearance</SectionTitle>
      <Card>
        <View style={styles.detailRow}>
          <Text style={{ color: colors.text }}>Vibrate on new order</Text>
          <Switch
            value={hapticsOn}
            onValueChange={(v) => {
              setHapticsOn(v);
              void AsyncStorage.setItem(HAPTIC_KEY, v ? 'on' : 'off');
            }}
            trackColor={{ false: colors.borderStrong, true: colors.accent }}
            thumbColor={colors.surface}
            accessibilityLabel="Vibrate on new order"
          />
        </View>
        <View style={styles.detailRow}>
          <Text style={{ color: colors.text }}>Dark theme</Text>
          <Switch
            value={dark}
            onValueChange={onToggleTheme}
            trackColor={{ false: colors.borderStrong, true: colors.accent }}
            thumbColor={colors.surface}
            accessibilityLabel="Dark theme"
          />
        </View>
      </Card>

      <SectionTitle>Session</SectionTitle>
      <Card>
        <Text style={{ color: colors.textMuted, fontSize: 12, marginBottom: space.xs }}>
          Paste a different JWT to switch account, or sign out to clear it from this device.
        </Text>
        <TextInput
          style={[styles.input, { color: colors.text, borderColor: colors.borderStrong, backgroundColor: colors.surfaceLow, borderRadius: radius.md }]}
          multiline
          autoCapitalize="none"
          autoCorrect={false}
          value={tokenDraft}
          onChangeText={setTokenDraft}
          placeholder="eyJ…"
          placeholderTextColor={colors.textMuted}
          accessibilityLabel="Kitchen JWT token"
        />
        <View style={{ flexDirection: 'row', gap: space.xs, marginTop: space.sm }}>
          <Btn title="Use token" variant="soft" onPress={() => void signIn(tokenDraft)} style={{ flex: 1 }} />
          <Btn title="Sign out" variant="danger" onPress={() => void signOut()} style={{ flex: 1 }} />
        </View>
      </Card>

      <SectionTitle>Help</SectionTitle>
      <Card>
        <Text style={{ color: colors.text, fontWeight: '600' }}>Board flow</Text>
        <Text style={{ color: colors.textMuted, fontSize: 12, marginTop: 2 }}>
          Accept → Start prep → Mark ready. Timers run off server timestamps.
        </Text>
        <Text style={{ color: colors.text, fontWeight: '600', marginTop: space.sm }}>Modifiers</Text>
        <Text style={{ color: colors.textMuted, fontSize: 12, marginTop: 2 }}>
          Tap an order to expand lines. Customer modifiers are highlighted — never drop them.
        </Text>
        <Text style={{ color: colors.text, fontWeight: '600', marginTop: space.sm }}>Restocking</Text>
        <Text style={{ color: colors.textMuted, fontSize: 12, marginTop: 2 }}>
          Ask a manager — the kitchen role cannot restock inventory.
        </Text>
      </Card>
    </ScrollView>
  );

  const content = () => {
    switch (tab) {
      case 'board':
        return renderBoard();
      case 'inventory':
        return renderInventory();
      case 'alerts':
        return renderAlerts();
      case 'profile':
        return renderProfile();
    }
  };

  const badges: Partial<Record<Tab, number>> = {
    board: kpis.neu || 0,
    inventory: lowStock || 0,
    alerts: unread || 0,
  };

  return (
    <View style={[styles.flex, { backgroundColor: colors.bg }, safePad]}>
      <StatusBar style={isDark ? 'light' : 'dark'} />
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: space.md, paddingTop: space.sm }}>
        <View>
          <Text style={{ color: colors.text, fontSize: 22, fontWeight: '700' }}>Faltu Kitchen</Text>
          <Text style={{ color: colors.textMuted, fontSize: 12, marginTop: 2 }}>
            {me ? `${me.role} · store ${short(storeId)}…` : API_BASE}
          </Text>
        </View>
        <View style={{ alignItems: 'flex-end', gap: 6 }}>
          <LiveDot live={live} />
          <Btn title="Refresh" variant="ghost" compact loading={loading && !refreshing} onPress={onRefresh} accessibilityHint="Reloads the prep board" />
        </View>
      </View>

      <View style={styles.flex}>{content()}</View>

      <View
        style={[styles.tabBar, { backgroundColor: colors.surface, borderTopColor: colors.border }]}
        accessibilityRole="tablist"
      >
        {TABS.map((t) => {
          const active = tab === t.key;
          const badge = badges[t.key];
          const showBadge = !active && badge ? badge : 0;
          return (
            <View key={t.key} style={styles.tab}>
              <Press
                onPress={() => {
                  setSearch('');
                  setTab(t.key);
                }}
                accessibilityRole="tab"
                accessibilityLabel={showBadge ? `${t.label}, ${showBadge} new` : t.label}
                accessibilityState={{ selected: active }}
                style={{ alignItems: 'center', gap: 2, alignSelf: 'stretch', flex: 1 }}
              >
              <View>
                <Feather name={t.icon} size={20} color={active ? colors.accent : colors.textMuted} />
                {showBadge ? (
                  <View style={[styles.badge, { backgroundColor: colors.danger, borderColor: colors.surface }]}>
                    <Text style={[styles.badgeText, { color: colors.textOnError }]}>{showBadge > 99 ? '99+' : showBadge}</Text>
                  </View>
                ) : null}
              </View>
              <Text style={{ fontSize: 10, fontWeight: '600', color: active ? colors.accent : colors.textMuted }}>{t.label}</Text>
              </Press>
            </View>
          );
        })}
      </View>

      <Toast message={toast.msg} tone={toast.tone} />
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  kpiGrid: { flexDirection: 'row', gap: 8 },
  detailRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 6, gap: 8 },
  input: { borderWidth: 1, paddingHorizontal: 10, paddingVertical: 8, minHeight: 44, fontSize: 12 },
  tabBar: { flexDirection: 'row', borderTopWidth: StyleSheet.hairlineWidth, height: 64, flexShrink: 0 },
  tab: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingVertical: 8, gap: 2, minHeight: 48 },
  badge: {
    position: 'absolute',
    top: -5,
    right: -10,
    minWidth: 16,
    height: 16,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 3,
  },
  badgeText: { color: '#fff', fontSize: 9, fontWeight: '700' },
});
