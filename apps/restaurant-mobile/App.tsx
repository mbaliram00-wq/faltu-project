/**
 * Faltu Restaurant — partner/manager surface (not kitchen staff).
 *
 * Home (attention + priority CTA) · Orders (search/filter + detail) ·
 * Menu (price / add / 86) · More. Live via ws-gateway + 60s poll.
 *
 * Run: pnpm --filter @faltu/restaurant-mobile start
 * Token: JWT from `pnpm mint-token partner` scoped to a cuisine storeId.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  ActivityIndicator,
  AppState,
  FlatList,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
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
  type Order,
  type Store,
  type StoreProduct,
} from '@faltu/api-client';
import { connectOpsSocket } from '@faltu/utils/ws';
import { relativeTime } from '@faltu/utils/time';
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
import {
  bucketOf,
  canCancel,
  delayTag,
  intakeAction,
  parsePaisaInput,
  pickPriority,
  primaryCta,
  stockLabel,
  stockLevel,
  storeStatusLabel,
  type OrderBucket,
} from './src/labels';

const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env;
const API_BASE = env?.EXPO_PUBLIC_API_URL || 'http://localhost:3000';
const WS_URL = env?.EXPO_PUBLIC_WS_URL || 'ws://localhost:3001';

const TOKEN_KEY = 'faltu_restaurant_token';
const THEME_KEY = 'faltu_restaurant_theme';

type Tab = 'home' | 'orders' | 'menu' | 'more';

const TABS: { key: Tab; label: string; icon: React.ComponentProps<typeof Feather>['name'] }[] = [
  { key: 'home', label: 'Home', icon: 'home' },
  { key: 'orders', label: 'Orders', icon: 'clipboard' },
  { key: 'menu', label: 'Menu', icon: 'book' },
  { key: 'more', label: 'More', icon: 'more-horizontal' },
];

const LIVE_BUCKETS: OrderBucket[] = ['NEW', 'ACCEPTED', 'PREPARING', 'READY'];
const NEEDS_ACTION: OrderBucket[] = ['NEW', 'ACCEPTED', 'PREPARING'];

function short(id: string): string {
  return id.slice(0, 8);
}

function isStale(e: unknown): boolean {
  const err = e as { code?: string; details?: { code?: string } } | null;
  if (err?.code === 'STALE_ORDER_VERSION' || err?.details?.code === 'STALE_ORDER_VERSION') return true;
  return e instanceof Error && /stale order version/i.test(e.message);
}

function friendlyError(e: unknown): string {
  const msg = e instanceof Error ? e.message : String(e);
  if (isStale(e)) return 'Order was updated elsewhere — refreshing';
  if (/403|forbidden/i.test(msg)) return 'Not allowed for this action — check your store token';
  if (/401|unauthor/i.test(msg)) return 'Session expired — sign in again';
  if (/404/.test(msg)) return 'Not available on this backend version';
  return msg;
}

function bucketTone(b: OrderBucket): Tone {
  switch (b) {
    case 'NEW':
      return 'warning';
    case 'ACCEPTED':
    case 'PREPARING':
      return 'info';
    case 'READY':
      return 'success';
    case 'CANCELLED':
      return 'error';
    default:
      return 'neutral';
  }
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
        <RestaurantShell dark={dark} onToggleTheme={toggleTheme} />
      </ThemeProvider>
    </SafeAreaProvider>
  );
}

function RestaurantShell({ dark, onToggleTheme }: { dark: boolean; onToggleTheme: (d: boolean) => void }) {
  const theme = useOpsTheme();
  const { colors, space, radius, isDark } = theme;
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
  const [store, setStore] = useState<Store | null>(null);
  const [orders, setOrders] = useState<Order[]>([]);
  const [products, setProducts] = useState<StoreProduct[]>([]);
  const [inventory, setInventory] = useState<InventoryLevel[]>([]);
  const [timeline, setTimeline] = useState<{ id: string; toStatus: string; createdAt: string }[]>([]);
  const [timelineFor, setTimelineFor] = useState('');
  const [tab, setTab] = useState<Tab>('home');
  const [busy, setBusy] = useState('');
  const [expanded, setExpanded] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [orderFilter, setOrderFilter] = useState<'all' | 'action' | 'preparing' | 'ready' | 'done' | 'delayed'>('all');
  const [catFilter, setCatFilter] = useState('');
  const [showAddDish, setShowAddDish] = useState(false);
  const [newDishName, setNewDishName] = useState('');
  const [newDishPrice, setNewDishPrice] = useState('');
  const [editPriceFor, setEditPriceFor] = useState('');
  const [editPriceValue, setEditPriceValue] = useState('');
  const [devBusy, setDevBusy] = useState(false);
  const firstLoad = useRef(true);

  const now = useNow(30_000);

  const say = useCallback((msg: string, tone: Tone = 'neutral') => {
    setToast({ msg, tone });
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast({ msg: '', tone: 'neutral' }), 4200);
    AccessibilityInfo.announceForAccessibility(msg);
  }, []);

  const api = useMemo(
    () =>
      createApiClient({
        baseUrl: API_BASE,
        getToken: () => token || null,
        onUnauthorized: () => {
          void AsyncStorage.removeItem(TOKEN_KEY);
          setToken('');
          setTokenDraft('');
          setMe(null);
          setOrders([]);
          setProducts([]);
          setInventory([]);
          setStore(null);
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
      setBooting(false);
    });
  }, []);

  const signIn = useCallback(
    async (raw: string) => {
      const t = raw.trim();
      if (!t) {
        say('Paste a partner JWT first', 'warning');
        return;
      }
      setToken(t);
      setTokenDraft(t);
      await AsyncStorage.setItem(TOKEN_KEY, t);
    },
    [say],
  );

  const devLogin = useCallback(async () => {
    setDevBusy(true);
    try {
      const r = await fetch(`${API_BASE}/auth/dev-login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId: '88888888-8888-4888-8888-888888888888',
          role: 'partner',
          storeId: '22222222-2222-4222-8222-222222222222',
        }),
      });
      const j = (await r.json()) as { token?: string; message?: string };
      if (!r.ok || !j.token) throw new Error(j.message ?? `HTTP ${r.status}`);
      await signIn(j.token);
    } catch (e) {
      say(friendlyError(e), 'error');
    } finally {
      setDevBusy(false);
    }
  }, [signIn, say]);

  const signOut = useCallback(async () => {
    await AsyncStorage.removeItem(TOKEN_KEY);
    setToken('');
    setTokenDraft('');
    setMe(null);
    setOrders([]);
    setProducts([]);
    setInventory([]);
    setStore(null);
    setTimeline([]);
    setTimelineFor('');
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
        if (sid) {
          try {
            const s = await api.getStore(sid);
            setStore(s);
          } catch {
            setStore(null);
          }
        }
        const all = await api.listOrders();
        setOrders(all);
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
      } catch (e) {
        say(friendlyError(e), 'error');
      } finally {
        setLoading(false);
      }
    },
    [api, say],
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
      await api.cancelOrder(String(o.id), { reason: 'Declined by restaurant' });
      await load({ quiet: true });
      return `Declined · ${short(String(o.id))}`;
    });

  const toggleIntake = () =>
    run('intake', async () => {
      const action = intakeAction(store?.intakeMode);
      if (!action || !storeId) return 'No store';
      const next = await api.setStoreIntake(storeId, action.to);
      setStore(next);
      return `${action.label} · ${storeStatusLabel(next.intakeMode, next.isOpen)}`;
    });

  const eightySix = (p: StoreProduct) =>
    run(`86:${String(p.id)}`, async () => {
      if (!storeId) return 'No store';
      await api.postInventoryCount(storeId, [{ productId: String(p.id), countedQty: 0 }]);
      setInventory(await api.listStoreInventory(storeId));
      return `86 · ${p.name}`;
    });

  const restock = (p: StoreProduct, qty: number) =>
    run(`restock:${String(p.id)}:${qty}`, async () => {
      if (!storeId) return 'No store';
      await api.restockInventory(storeId, String(p.id), qty);
      setInventory(await api.listStoreInventory(storeId));
      return `Restocked +${qty} · ${p.name}`;
    });

  const updatePrice = (p: StoreProduct) =>
    run(`price:${String(p.id)}`, async () => {
      const paisaVal = parsePaisaInput(editPriceValue);
      if (paisaVal == null) return 'Enter whole rupees (≥ ₹1)';
      await api.patchProduct(String(p.id), { pricePaisa: paisaVal });
      setProducts(await api.listStoreProducts(storeId));
      setEditPriceFor('');
      setEditPriceValue('');
      return `Price updated · ${p.name}`;
    });

  const addDish = () =>
    run('add-dish', async () => {
      if (!storeId) return 'No store';
      const name = newDishName.trim();
      if (!name) return 'Name required';
      const paisaVal = parsePaisaInput(newDishPrice);
      if (paisaVal == null) return 'Enter whole rupees (≥ ₹1)';
      await api.createStoreProduct(storeId, { name, pricePaisa: paisaVal, category: catFilter || undefined });
      setProducts(await api.listStoreProducts(storeId));
      setNewDishName('');
      setNewDishPrice('');
      setShowAddDish(false);
      return `Added · ${name}`;
    });

  const loadTimeline = useCallback(
    async (orderId: string) => {
      if (timelineFor === orderId) {
        setTimelineFor('');
        setTimeline([]);
        return;
      }
      setTimelineFor(orderId);
      try {
        const tl = await api.getOrderTimeline(orderId, { eventsLimit: 20 });
        setTimeline(tl.events ?? []);
      } catch {
        setTimeline([]);
      }
    },
    [api, timelineFor],
  );

  const invFor = useCallback(
    (productId: string) => inventory.find((i) => String(i.productId) === String(productId)),
    [inventory],
  );

  const liveOrders = useMemo(() => orders.filter((o) => LIVE_BUCKETS.includes(bucketOf(o.status))), [orders]);

  const buckets = useMemo(() => {
    const c: Record<OrderBucket, number> = {
      NEW: 0, ACCEPTED: 0, PREPARING: 0, READY: 0, HANDED_OFF: 0, COMPLETED: 0, CANCELLED: 0,
    };
    for (const o of orders) c[bucketOf(o.status)]++;
    return c;
  }, [orders]);

  const todayStats = useMemo(() => {
    const start = new Date(now);
    start.setHours(0, 0, 0, 0);
    const startMs = start.getTime();
    let count = 0;
    let sales = 0;
    for (const o of orders) {
      const ts = o.createdAt ? Date.parse(o.createdAt) : NaN;
      if (!Number.isFinite(ts) || ts < startMs) continue;
      const b = bucketOf(o.status);
      if (b === 'COMPLETED' || b === 'READY' || b === 'HANDED_OFF' || b === 'ACCEPTED' || b === 'PREPARING') {
        count++;
        if (b === 'COMPLETED') sales += o.totalPaisa ?? 0;
      }
    }
    return { count, sales };
  }, [orders, now]);

  const outOfStock = useMemo(
    () =>
      products.filter((p) => {
        const inv = invFor(String(p.id));
        return stockLevel(inv?.available ?? 0) === 'OUT';
      }).length,
    [products, invFor],
  );

  const delayedCount = useMemo(() => {
    const sla = store?.slaMinutes ?? store?.etaMinutes ?? 0;
    return orders.filter((o) => {
      if (bucketOf(o.status) !== 'NEW') return false;
      return delayTag(o.createdAt, sla, now).kind === 'over';
    }).length;
  }, [orders, store, now]);

  const priority = useMemo(() => pickPriority(liveOrders), [liveOrders]);

  const filteredOrders = useMemo(() => {
    let list = orders;
    const q = search.trim().toLowerCase();
    if (q) {
      list = list.filter(
        (o) =>
          String(o.id).toLowerCase().includes(q) ||
          (o.items ?? []).some((it) => (it.name ?? '').toLowerCase().includes(q)),
      );
    }
    const nowMs = now;
    const sla = store?.slaMinutes ?? store?.etaMinutes ?? 0;
    switch (orderFilter) {
      case 'action':
        return list.filter((o) => NEEDS_ACTION.includes(bucketOf(o.status)));
      case 'preparing':
        return list.filter((o) => bucketOf(o.status) === 'PREPARING');
      case 'ready':
        return list.filter((o) => bucketOf(o.status) === 'READY');
      case 'done':
        return list.filter((o) => {
          const b = bucketOf(o.status);
          return b === 'HANDED_OFF' || b === 'COMPLETED' || b === 'CANCELLED';
        });
      case 'delayed':
        return list.filter((o) => bucketOf(o.status) === 'NEW' && delayTag(o.createdAt, sla, nowMs).kind === 'over');
      default:
        return list;
    }
  }, [orders, search, orderFilter, store, now]);

  const categories = useMemo(() => {
    const set = new Set<string>();
    for (const p of products) if (p.category) set.add(String(p.category));
    return [...set].sort();
  }, [products]);

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (q && !p.name.toLowerCase().includes(q)) return false;
      if (catFilter && String(p.category ?? '') !== catFilter) return false;
      return true;
    });
  }, [products, search, catFilter]);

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
            <Feather name="home" size={40} color={colors.accent} />
            <Text style={{ color: colors.text, fontSize: 24, fontWeight: '700' }}>Faltu Restaurant</Text>
            <Text style={{ color: colors.textMuted, fontSize: 13, textAlign: 'center' }}>
              Partner console · {API_BASE}
            </Text>
          </View>
          <Card>
            <Text style={{ color: colors.textSecondary, fontWeight: '600' }}>Partner JWT</Text>
            <Text style={{ color: colors.textMuted, fontSize: 12, marginTop: 4 }}>
              Mint with <Text style={{ fontFamily: 'monospace' }}>pnpm mint-token partner</Text> scoped to your cuisine
              store. Stored on device only.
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
              accessibilityLabel="Partner JWT token"
            />
            <View style={{ marginTop: space.sm, gap: space.xs }}>
              <Btn title="Sign in" onPress={() => void signIn(tokenDraft)} accessibilityHint="Validates the token and loads the console" />
              {__DEV__ ? (
                <Btn
                  title="Dev login"
                  variant="soft"
                  loading={devBusy}
                  onPress={() => void devLogin()}
                  accessibilityLabel="Dev login"
                  accessibilityHint="Mints a seed partner JWT on the dev backend"
                />
              ) : null}
            </View>
          </Card>
          <Toast message={toast.msg} tone={toast.tone} />
        </ScrollView>
      </View>
    );
  }

  const refreshControl = <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.accent} />;

  const renderOrderCard = (o: Order) => {
    const st = String(o.status);
    const id = String(o.id);
    const b = bucketOf(st);
    const cta = primaryCta(st);
    const sla = store?.slaMinutes ?? store?.etaMinutes ?? 0;
    const delay = b === 'NEW' ? delayTag(o.createdAt, sla, now) : { kind: 'none' as const, label: '' };
    const isExpanded = expanded === id;
    const modCount = (o.items ?? []).reduce((n, it) => n + (it.customizations?.length ?? 0), 0);
    return (
      <Card key={id} style={{ marginTop: space.xs }}>
        <View style={styles.rowBetween}>
          <View style={{ flex: 1 }}>
            <Press
              onPress={() => {
                setExpanded(isExpanded ? null : id);
                if (!isExpanded) void loadTimeline(id);
              }}
              accessibilityLabel={`Order ${short(id)}, status ${statusLabel(st)}`}
              accessibilityHint={isExpanded ? 'Collapses details' : 'Expands details and timeline'}
              accessibilityState={{ expanded: isExpanded } as never}
            >
              <View style={{ gap: 4 }}>
                <Text style={{ color: colors.text, fontFamily: 'monospace', fontWeight: '600' }}>
                  {short(id)} {isExpanded ? '▾' : '▸'}
                </Text>
                <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                  <Pill label={statusLabel(st)} tone={bucketTone(b)} />
                  {delay.kind !== 'none' ? (
                    <Pill label={delay.label} tone={delay.kind === 'over' ? 'error' : 'warning'} />
                  ) : null}
                  {modCount > 0 ? <Pill label={`${modCount} mod`} tone="warning" /> : null}
                  <Text style={{ color: colors.text, fontWeight: '700', fontSize: 13 }}>{paisa(o.totalPaisa ?? 0)}</Text>
                </View>
              </View>
            </Press>
          </View>
          <View style={{ alignItems: 'flex-end', gap: 6 }}>
            {cta ? (
              <Btn
                title={cta.label}
                compact
                loading={busy === `${id}:${cta.to}`}
                onPress={() => advance(o, cta.to)}
                accessibilityLabel={`${cta.label} order ${short(id)}`}
              />
            ) : null}
            {canCancel(st) ? (
              <Btn
                title="Decline"
                compact
                variant="danger"
                loading={busy === `decline:${id}`}
                onPress={() => decline(o)}
                accessibilityLabel={`Decline order ${short(id)}`}
              />
            ) : null}
            {b === 'READY' ? <Pill label="Ready for pickup" tone="success" /> : null}
          </View>
        </View>
        {isExpanded ? (
          <View style={{ marginTop: space.sm, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border, paddingTop: space.xs }}>
            {(o.items ?? []).map((it, i) => {
              const mods = it.customizations ?? [];
              return (
                <View key={i} style={styles.detailRow}>
                  <Text style={{ color: colors.text, flex: 1 }}>
                    {it.quantity}× {it.name ?? short(it.productId)}
                  </Text>
                  <Text style={{ color: colors.textSecondary }}>{paisa((it.unitPricePaisa ?? 0) * it.quantity)}</Text>
                </View>
              );
            })}
            {modCount > 0 ? (
              <Text style={{ color: colors.textMuted, fontSize: 11, marginTop: 4 }}>
                Modifiers: {(o.items ?? [])
                  .flatMap((it) => (it.customizations ?? []).map((c) => c.name && c.value ? `${c.name}: ${c.value}` : c.name || c.value))
                  .filter(Boolean)
                  .join(' · ')}
              </Text>
            ) : null}
            <SectionTitle>Timeline</SectionTitle>
            {timelineFor === id ? (
              timeline.length === 0 ? (
                <Text style={{ color: colors.textMuted, fontSize: 12 }}>No events</Text>
              ) : (
                timeline.map((ev) => (
                  <Text key={String(ev.id)} style={{ color: colors.textMuted, fontSize: 11, marginTop: 2 }}>
                    {statusLabel(String(ev.toStatus))} · {relativeTime(ev.createdAt)}
                  </Text>
                ))
              )
            ) : (
              <Text style={{ color: colors.textMuted, fontSize: 12 }}>Tap to load</Text>
            )}
            <Text style={{ color: colors.textMuted, fontSize: 11, marginTop: 4 }}>
              Created {relativeTime(o.createdAt)}
            </Text>
          </View>
        ) : null}
      </Card>
    );
  };

  const renderHome = () => (
    <ScrollView style={{ flex: 1 }} refreshControl={refreshControl} contentContainerStyle={{ paddingBottom: space.xl }}>
      <View style={[styles.rowBetween, { paddingHorizontal: space.md, paddingTop: space.sm }]}>
        <View style={{ flex: 1 }}>
          <Text style={{ color: colors.text, fontSize: 20, fontWeight: '700' }} numberOfLines={1}>
            {store?.name || 'Restaurant'}
          </Text>
          <View style={{ flexDirection: 'row', gap: 6, marginTop: 4, alignItems: 'center' }}>
            <Pill
              label={storeStatusLabel(store?.intakeMode, store?.isOpen)}
              tone={storeStatusLabel(store?.intakeMode, store?.isOpen) === 'Open' ? 'success' : 'warning'}
            />
            {store?.cuisine ? <Text style={{ color: colors.textMuted, fontSize: 12 }}>{store.cuisine}</Text> : null}
          </View>
        </View>
        {intakeAction(store?.intakeMode) ? (
          <Btn
            title={intakeAction(store?.intakeMode)?.label ?? ''}
            compact
            variant="soft"
            loading={busy === 'intake'}
            onPress={toggleIntake}
            accessibilityHint="Pauses or resumes new orders. Live orders are not cancelled."
          />
        ) : null}
      </View>
      <View style={{ paddingHorizontal: space.md, marginTop: space.xs }}>
        <View style={styles.kpiGrid}>
          <Kpi value={String(buckets.NEW)} label="New" tone={buckets.NEW ? 'warning' : 'neutral'} />
          <Kpi value={String(buckets.PREPARING)} label="Preparing" tone="info" />
          <Kpi value={String(buckets.READY)} label="Ready" tone="success" />
        </View>
        <View style={[styles.kpiGrid, { marginTop: 8 }]}>
          <Kpi value={String(delayedCount)} label="Delayed" tone={delayedCount ? 'error' : 'neutral'} />
          <Kpi value={String(outOfStock)} label="Out of stock" tone={outOfStock ? 'error' : 'neutral'} />
          <Kpi value={String(todayStats.count)} label="Today orders" tone="neutral" />
        </View>
        <Text style={{ color: colors.textMuted, fontSize: 12, marginTop: 8 }}>
          Today sales (completed): {paisa(todayStats.sales)}
        </Text>
      </View>
      <View style={{ paddingHorizontal: space.md }}>
        <SectionTitle>Priority</SectionTitle>
        {priority ? (
          (() => {
            const cta = primaryCta(String(priority.status));
            const b = bucketOf(String(priority.status));
            return (
              <Card style={{ borderColor: colors.statusWarning }}>
                <View style={styles.rowBetween}>
                  <View style={{ flex: 1 }}>
                    <Text style={{ color: colors.text, fontFamily: 'monospace', fontWeight: '600' }}>{short(String(priority.id))}</Text>
                    <View style={{ flexDirection: 'row', gap: 6, marginTop: 4, flexWrap: 'wrap' }}>
                      <Pill label={statusLabel(String(priority.status))} tone={bucketTone(b)} />
                      <Text style={{ color: colors.text, fontWeight: '700' }}>{paisa(priority.totalPaisa ?? 0)}</Text>
                    </View>
                    <Text style={{ color: colors.textMuted, fontSize: 11, marginTop: 4 }}>{relativeTime(priority.createdAt)}</Text>
                  </View>
                  {cta ? (
                    <Btn
                      title={cta.label}
                      compact
                      loading={busy === `${String(priority.id)}:${cta.to}`}
                      onPress={() => advance(priority, cta.to)}
                      accessibilityLabel={`${cta.label} priority order ${short(String(priority.id))}`}
                    />
                  ) : null}
                </View>
              </Card>
            );
          })()
        ) : (
          <Empty icon="check-circle" title="No live orders" sub="New paid orders land here" />
        )}
        <SectionTitle>Live</SectionTitle>
        <View style={styles.kpiGrid}>
          <Kpi value={String(buckets.NEW)} label="New" tone={buckets.NEW ? 'warning' : 'neutral'} />
          <Kpi value={String(buckets.ACCEPTED)} label="Accepted" tone="info" />
          <Kpi value={String(buckets.PREPARING)} label="Preparing" tone="info" />
          <Kpi value={String(buckets.READY)} label="Ready" tone="success" />
        </View>
      </View>
    </ScrollView>
  );

  const renderOrders = () => {
    const FILTERS: { key: typeof orderFilter; label: string }[] = [
      { key: 'all', label: 'All' },
      { key: 'action', label: 'Needs action' },
      { key: 'preparing', label: 'Preparing' },
      { key: 'ready', label: 'Ready' },
      { key: 'done', label: 'Done' },
      { key: 'delayed', label: 'Delayed' },
    ];
    return (
      <View style={styles.flex}>
        <View style={{ paddingHorizontal: space.md, paddingTop: space.sm }}>
          <TextInput
            style={[styles.input, { color: colors.text, borderColor: colors.borderStrong, backgroundColor: colors.surfaceLow, borderRadius: radius.md }]}
            value={search}
            onChangeText={setSearch}
            placeholder="Search id or item…"
            placeholderTextColor={colors.textMuted}
            autoCapitalize="none"
            accessibilityLabel="Search orders"
          />
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: space.xs }}>
            {FILTERS.map((f) => (
              <Press
                key={f.key}
                onPress={() => setOrderFilter(f.key)}
                accessibilityRole="button"
                accessibilityState={{ selected: orderFilter === f.key }}
                style={{
                  paddingHorizontal: 10,
                  paddingVertical: 6,
                  borderRadius: radius.full,
                  backgroundColor: orderFilter === f.key ? colors.accent : colors.surfaceHigh,
                  borderWidth: 1,
                  borderColor: orderFilter === f.key ? colors.accent : colors.border,
                }}
              >
                <Text style={{ color: orderFilter === f.key ? (theme.isDark ? colors.accentDeep : colors.textOnAccent) : colors.textSecondary, fontSize: 12, fontWeight: '600' }}>
                  {f.label}
                </Text>
              </Press>
            ))}
          </View>
        </View>
        <FlatList
          style={{ flex: 1 }}
          data={filteredOrders}
          keyExtractor={(o) => String(o.id)}
          refreshControl={refreshControl}
          contentContainerStyle={{ paddingHorizontal: space.md, paddingBottom: space.xl }}
          renderItem={({ item }) => renderOrderCard(item)}
          ListEmptyComponent={
            loading && orders.length === 0 ? (
              <SkeletonList rows={4} />
            ) : (
              <Empty icon="clipboard" title="No orders match" sub="Try another filter" />
            )
          }
        />
      </View>
    );
  };

  const renderMenu = () => (
    <View style={styles.flex}>
      <View style={{ paddingHorizontal: space.md, paddingTop: space.sm, gap: space.xs }}>
        <View style={{ flexDirection: 'row', gap: space.xs }}>
          <TextInput
            style={[styles.input, { flex: 1, color: colors.text, borderColor: colors.borderStrong, backgroundColor: colors.surfaceLow, borderRadius: radius.md }]}
            value={search}
            onChangeText={setSearch}
            placeholder="Search dishes…"
            placeholderTextColor={colors.textMuted}
            accessibilityLabel="Search menu"
          />
          <Btn title={showAddDish ? 'Cancel' : 'Add'} compact variant={showAddDish ? 'ghost' : 'primary'} onPress={() => setShowAddDish((v) => !v)} />
        </View>
        {showAddDish ? (
          <Card style={{ marginTop: space.xs }}>
            <Text style={{ color: colors.text, fontWeight: '600', marginBottom: space.xs }}>New dish</Text>
            <TextInput
              style={[styles.input, { color: colors.text, borderColor: colors.borderStrong, backgroundColor: colors.surfaceLow, borderRadius: radius.md }]}
              value={newDishName}
              onChangeText={setNewDishName}
              placeholder="Dish name"
              placeholderTextColor={colors.textMuted}
              accessibilityLabel="Dish name"
            />
            <TextInput
              style={[styles.input, { color: colors.text, borderColor: colors.borderStrong, backgroundColor: colors.surfaceLow, borderRadius: radius.md, marginTop: space.xs }]}
              value={newDishPrice}
              onChangeText={setNewDishPrice}
              placeholder="Price in ₹ (whole rupees)"
              keyboardType="number-pad"
              placeholderTextColor={colors.textMuted}
              accessibilityLabel="Price in rupees"
            />
            <View style={{ marginTop: space.sm }}>
              <Btn title="Save dish" compact loading={busy === 'add-dish'} onPress={() => void addDish()} />
            </View>
          </Card>
        ) : null}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
          {['', ...categories].map((c) => (
            <Press
              key={c || 'all'}
              onPress={() => setCatFilter(c)}
              accessibilityRole="button"
              accessibilityState={{ selected: catFilter === c }}
              style={{
                paddingHorizontal: 10,
                paddingVertical: 6,
                borderRadius: radius.full,
                backgroundColor: catFilter === c ? colors.accent : colors.surfaceHigh,
                borderWidth: 1,
                borderColor: catFilter === c ? colors.accent : colors.border,
              }}
            >
              <Text style={{ color: catFilter === c ? (theme.isDark ? colors.accentDeep : colors.textOnAccent) : colors.textSecondary, fontSize: 12, fontWeight: '600' }}>
                {c || 'All'}
              </Text>
            </Press>
          ))}
        </View>
      </View>
      <FlatList
        style={{ flex: 1 }}
        data={filteredProducts}
        keyExtractor={(p) => String(p.id)}
        refreshControl={refreshControl}
        contentContainerStyle={{ paddingHorizontal: space.md, paddingBottom: space.xl }}
        renderItem={({ item: p }) => {
          const inv = invFor(String(p.id));
          const lvl = stockLevel(inv?.available ?? 0);
          const isEditing = editPriceFor === String(p.id);
          return (
            <Card style={{ marginTop: space.xs }}>
              <View style={styles.rowBetween}>
                <View style={{ flex: 1, gap: 4 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                    {p.veg === true || p.veg === 'true' ? (
                      <View style={{ width: 14, height: 14, borderRadius: 3, borderWidth: 1.5, borderColor: colors.statusSuccess, alignItems: 'center', justifyContent: 'center' }}>
                        <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: colors.statusSuccess }} />
                      </View>
                    ) : (
                      <View style={{ width: 14, height: 14, borderRadius: 3, borderWidth: 1.5, borderColor: colors.statusError, alignItems: 'center', justifyContent: 'center' }}>
                        <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: colors.statusError }} />
                      </View>
                    )}
                    <Text style={{ color: colors.text, fontWeight: '600', flex: 1 }} numberOfLines={1}>
                      {p.name}
                    </Text>
                  </View>
                  <View style={{ flexDirection: 'row', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                    <Pill label={stockLabel(lvl)} tone={lvl === 'OUT' ? 'error' : lvl === 'LOW' ? 'warning' : 'success'} />
                    {p.category ? <Text style={{ color: colors.textMuted, fontSize: 11 }}>{p.category}</Text> : null}
                    <Text style={{ color: colors.text, fontWeight: '700' }}>{paisa(p.pricePaisa ?? 0)}</Text>
                  </View>
                </View>
                <View style={{ alignItems: 'flex-end', gap: 6 }}>
                  {lvl === 'OUT' ? (
                    <Btn title="+10" compact variant="soft" loading={busy.startsWith(`restock:${String(p.id)}`)} onPress={() => restock(p, 10)} accessibilityLabel={`Restock ${p.name} by 10`} />
                  ) : (
                    <Btn title="86" compact variant="danger" loading={busy === `86:${String(p.id)}`} onPress={() => eightySix(p)} accessibilityLabel={`86 ${p.name}`} />
                  )}
                  <Btn
                    title="Price"
                    compact
                    variant="ghost"
                    onPress={() => {
                      setEditPriceFor(isEditing ? '' : String(p.id));
                      setEditPriceValue(String(Math.round((p.pricePaisa ?? 0) / 100)));
                    }}
                    accessibilityLabel={`Edit price of ${p.name}`}
                  />
                </View>
              </View>
              {isEditing ? (
                <View style={{ flexDirection: 'row', gap: space.xs, marginTop: space.sm }}>
                  <TextInput
                    style={[styles.input, { flex: 1, color: colors.text, borderColor: colors.borderStrong, backgroundColor: colors.surfaceLow, borderRadius: radius.md }]}
                    value={editPriceValue}
                    onChangeText={setEditPriceValue}
                    placeholder="₹ whole rupees"
                    keyboardType="number-pad"
                    placeholderTextColor={colors.textMuted}
                    accessibilityLabel="New price in rupees"
                  />
                  <Btn title="Save" compact loading={busy === `price:${String(p.id)}`} onPress={() => void updatePrice(p)} />
                </View>
              ) : null}
            </Card>
          );
        }}
        ListEmptyComponent={
          loading && products.length === 0 ? (
            <SkeletonList rows={4} />
          ) : (
            <Empty icon="book" title="No dishes" sub="Tap Add to create one" />
          )
        }
      />
    </View>
  );

  const renderMore = () => (
    <ScrollView style={{ flex: 1 }} refreshControl={refreshControl} contentContainerStyle={{ padding: space.md, gap: space.md }}>
      <SectionTitle>Account</SectionTitle>
      <Card>
        <Text style={{ color: colors.text, fontWeight: '600' }}>{me?.name || me?.sub || 'Partner'}</Text>
        <Text style={{ color: colors.textMuted, fontSize: 12, marginTop: 2 }}>
          Role: {me?.role || 'unknown'} · Store {storeId ? short(storeId) : '—'}
        </Text>
        {store ? (
          <Text style={{ color: colors.textMuted, fontSize: 12, marginTop: 2 }}>
            {store.name} · {storeStatusLabel(store.intakeMode, store.isOpen)}
          </Text>
        ) : null}
      </Card>
      <SectionTitle>Connection</SectionTitle>
      <Card>
        <View style={styles.rowBetween}>
          <Text style={{ color: colors.textSecondary }}>Live updates</Text>
          <LiveDot live={live} />
        </View>
        <Text style={{ color: colors.textMuted, fontSize: 12, marginTop: 4 }}>{API_BASE}</Text>
        <View style={{ marginTop: space.sm, flexDirection: 'row', gap: space.xs }}>
          <Btn title="Refresh" compact variant="soft" onPress={onRefresh} style={{ flex: 1 }} />
          <Btn title={dark ? 'Light' : 'Dark'} compact variant="ghost" onPress={() => onToggleTheme(!dark)} style={{ flex: 1 }} />
        </View>
      </Card>
      <SectionTitle>Session</SectionTitle>
      <Card>
        <Text style={{ color: colors.textSecondary, fontWeight: '600' }}>Token</Text>
        <Text style={{ color: colors.textMuted, fontSize: 12, marginTop: 4 }}>
          Stored on device only. Never shown after sign-in.
        </Text>
        <View style={{ marginTop: space.sm }}>
          <Btn title="Sign out" variant="danger" onPress={() => void signOut()} accessibilityHint="Clears the local token and returns to sign-in" />
        </View>
      </Card>
      <SectionTitle>Help</SectionTitle>
      <Card>
        <Text style={{ color: colors.text, fontWeight: '600' }}>Order flow</Text>
        <Text style={{ color: colors.textMuted, fontSize: 12, marginTop: 2 }}>
          Accept → Start preparing → Mark ready. Rider handles delivery. Decline cancels the order.
        </Text>
        <Text style={{ color: colors.text, fontWeight: '600', marginTop: space.sm }}>Pause</Text>
        <Text style={{ color: colors.textMuted, fontSize: 12, marginTop: 2 }}>
          Pausing stops new orders. Live orders stay on the board.
        </Text>
      </Card>
    </ScrollView>
  );

  const content = () => {
    switch (tab) {
      case 'home':
        return renderHome();
      case 'orders':
        return renderOrders();
      case 'menu':
        return renderMenu();
      case 'more':
        return renderMore();
    }
  };

  const badges: Partial<Record<Tab, number>> = {
    home: buckets.NEW || 0,
    orders: buckets.NEW || 0,
  };

  return (
    <View style={[styles.flex, { backgroundColor: colors.bg }, safePad]}>
      <StatusBar style={isDark ? 'light' : 'dark'} />
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: space.md, paddingTop: space.sm }}>
        <Text style={{ color: colors.text, fontSize: 18, fontWeight: '700' }}>Faltu Restaurant</Text>
        <View style={{ alignItems: 'flex-end', gap: 6 }}>
          <LiveDot live={live} />
          <Btn title="Refresh" variant="ghost" compact loading={loading && !refreshing} onPress={onRefresh} accessibilityHint="Reloads the console" />
        </View>
      </View>

      <View style={styles.flex}>{content()}</View>

      <View style={[styles.tabBar, { backgroundColor: colors.surface, borderTopColor: colors.border }]} accessibilityRole="tablist">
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
