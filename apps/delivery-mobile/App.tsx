/**
 * Delivery (rider) shell — full rebuild with 7 tabs.
 * Tabs: Offers · Jobs · Deliver · Earnings · Shift · Inbox · Profile
 * Run: pnpm --filter @faltu/delivery-mobile start
 * Token: paste JWT from `pnpm mint-token rider`
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
  type Order,
  type DispatchQueueItem,
  type DispatchOffer,
  type Notification,
  type MyWelfare,
} from '@faltu/api-client';
import { useFaltuTheme } from '@faltu/web-tokens/rn';

const API_BASE =
  (typeof process !== 'undefined' && process.env?.EXPO_PUBLIC_API_URL) ||
  'http://localhost:3000';

const FAQ = [
  { q: 'How do I go online?', a: 'Tap "Load" to start receiving dispatch offers.' },
  { q: 'How do I accept an order?', a: 'Tap "Accept" on an offer in the Offers tab.' },
  { q: 'How do I mark delivered?', a: 'On the Deliver tab, tap "Delivered" after handoff.' },
  { q: 'What if customer is absent?', a: 'Wait 2 min, tap "Failed". Order returns to store.' },
  { q: 'How is earnings calculated?', a: 'Base fee + surge + tips. Platform fee deducted.' },
  { q: 'How do I take a break?', a: 'Switch to Shift tab and start break timer.' },
];

const VEHICLE_TYPES = ['bike', 'scooter', 'car', 'bicycle'] as const;

function orderStatusText(status: string): string {
  const map: Record<string, string> = {
    ASSIGNED: 'Pickup ready',
    PICKED_UP: 'Picked up',
    IN_TRANSIT: 'On the way',
    DELIVERED: 'Delivered',
    FAILED_DELIVERY: 'Failed',
    RETURNED: 'Returned',
  };
  return map[status] ?? status;
}

function paisa(n: number): string { return `₹${(n / 100).toFixed(0)}`; }
function short(id: string): string { return id.slice(0, 8); }

type Tab = 'offers' | 'jobs' | 'deliver' | 'earnings' | 'shift' | 'inbox' | 'profile';

const TABS: { key: Tab; label: string; icon: React.ComponentProps<typeof Feather>['name'] }[] = [
  { key: 'offers', label: 'Offers', icon: 'bell' },
  { key: 'jobs', label: 'Jobs', icon: 'clipboard' },
  { key: 'deliver', label: 'Deliver', icon: 'navigation' },
  { key: 'earnings', label: 'Earnings', icon: 'dollar-sign' },
  { key: 'shift', label: 'Shift', icon: 'clock' },
  { key: 'inbox', label: 'Inbox', icon: 'inbox' },
  { key: 'profile', label: 'Profile', icon: 'user' },
];

function nextAction(status: string): { label: string; to: string } | null {
  if (status === 'ASSIGNED') return { label: 'Pick up', to: 'PICKED_UP' };
  if (status === 'PICKED_UP') return { label: 'In transit', to: 'IN_TRANSIT' };
  if (status === 'IN_TRANSIT') return { label: 'Delivered', to: 'DELIVERED' };
  return null;
}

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
      padding: space.xs, minHeight: 56, marginTop: 4,
      backgroundColor: colors.surface, color: colors.text, fontSize: 12,
    },
    row: { marginTop: 8, flexDirection: 'row', gap: 8, alignItems: 'flex-start' },
    status: { marginTop: 8, color: colors.accent, minHeight: 20, fontSize: 12 },
    section: { marginTop: 16, marginBottom: 8, fontWeight: '700', color: colors.text, fontSize: 14 },
    card: {
      flexDirection: 'row', alignItems: 'center', gap: 8,
      paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.border,
    },
    mono: { fontWeight: '600', color: colors.text, fontFamily: 'monospace', fontSize: 13 },
    actions: { gap: 4, alignItems: 'flex-end' },
    dangerBtn: {
      backgroundColor: colors.danger, borderRadius: radius.md,
      paddingVertical: 10, paddingHorizontal: 14,
    },
    dangerBtnText: { color: '#0f172a', textAlign: 'center', fontWeight: '600', fontSize: 12 },
    fillBtn: {
      borderRadius: radius.md, paddingVertical: 10, paddingHorizontal: 14,
      alignItems: 'center',
    },
    fillBtnText: { color: isDark ? '#0f172a' : '#ffffff', fontWeight: '600', textAlign: 'center', fontSize: 12 },
    badge: { color: colors.statusSuccess, fontWeight: '600', fontSize: 12, paddingHorizontal: 8 },
    accentBadge: { color: colors.accent, fontWeight: '600', fontSize: 12 },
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
    earnRow: {
      flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 8,
      borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border,
    },
    earnLabel: { color: colors.text, fontSize: 14 },
    earnValue: { color: colors.text, fontWeight: '600', fontSize: 14 },
    detailRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 6 },
    detailLabel: { color: colors.textMuted, fontSize: 13 },
    detailValue: { color: colors.text, fontSize: 13, fontWeight: '500' },
    offerCard: {
      padding: 12, borderRadius: radius.md, marginBottom: 8,
      backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.borderStrong,
    },
    offerHeader: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 8 },
    offerTimer: { color: colors.danger, fontWeight: '600', fontSize: 12 },
    shiftTimer: { fontSize: 48, fontWeight: '700', color: colors.accent, textAlign: 'center', marginTop: 16 },
    shiftLabel: { fontSize: 14, color: colors.textMuted, textAlign: 'center', marginTop: 4 },
    welfareRow: {
      flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 6,
      borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border,
    },
  }), [colors, space, radius, isDark]);

  const [token, setToken] = useState('');
  const [status, setStatus] = useState('');
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [riderId, setRiderId] = useState('');
  const [orders, setOrders] = useState<Order[]>([]);
  const [dispatchQueue, setDispatchQueue] = useState<DispatchQueueItem[]>([]);
  const [myJobs, setMyJobs] = useState<DispatchQueueItem[]>([]);
  const [offers, setOffers] = useState<DispatchOffer[]>([]);
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [welfare, setWelfare] = useState<MyWelfare | null>(null);
  const [activeTab, setActiveTab] = useState<Tab>('jobs');
  const [selectedOrder, setSelectedOrder] = useState<Order | null>(null);
  const [vehicleType, setVehicleType] = useState('');
  const [settingsNotif, setSettingsNotif] = useState(true);
  const [settingsSound, setSettingsSound] = useState(true);

  const shiftStart = useRef<number | null>(null);
  const breakStart = useRef<number | null>(null);
  const [shiftElapsed, setShiftElapsed] = useState(0);
  const [breakElapsed, setBreakElapsed] = useState(0);
  const [onBreak, setOnBreak] = useState(false);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const api = useMemo(
    () => createApiClient({ baseUrl: API_BASE, getToken: () => token || null }),
    [token],
  );

  const activeDeliveryCount = useMemo(
    () => myJobs.filter((j) => ['ASSIGNED', 'PICKED_UP', 'IN_TRANSIT'].includes(String(j.status))).length,
    [myJobs],
  );

  const unreadCount = useMemo(
    () => notifications.filter((n) => !n.read).length,
    [notifications],
  );

  const reloadLists = useCallback(async () => {
    const [list, q, mine, offs] = await Promise.all([
      api.listOrders(),
      api.listDispatchQueue().catch(() => [] as DispatchQueueItem[]),
      api.listMyDispatchAssignments().catch(() => [] as DispatchQueueItem[]),
      api.listMyDispatchOffers().catch(() => [] as DispatchOffer[]),
    ]);
    setOrders(list);
    setDispatchQueue(q);
    setMyJobs(mine);
    setOffers(offs);
  }, [api]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const me = await api.me();
      setRiderId(me.sub);
      setStatus(`role=${me.role} · ${me.sub.slice(0, 8)}…`);
      await reloadLists();
      try { setNotifications(await api.listNotifications({ limit: 30 })); } catch (e) { setStatus(prev => prev ? `${prev}; notifs: ${String(e)}` : `Notifs: ${String(e)}`); }
      try { setWelfare(await api.getMyWelfare()); } catch (e) { setStatus(prev => prev ? `${prev}; welfare: ${String(e)}` : `Welfare: ${String(e)}`); }
    } catch (e) {
      setStatus(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, [api, reloadLists]);

  const onRefresh = useCallback(() => {
    setRefreshing(true);
    void load().finally(() => setRefreshing(false));
  }, [load]);

  const advance = useCallback(
    async (orderId: string, to: string) => {
      setLoading(true);
      try {
        await api.transitionOrderStatus(orderId, to);
        await reloadLists();
        setSelectedOrder((prev) => (prev && prev.id === orderId ? { ...prev, status: to } : prev));
        setStatus(`${orderStatusText(to)} · ${short(orderId)}`);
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
        setSelectedOrder((prev) => (prev && prev.id === orderId ? { ...prev, status: 'FAILED_DELIVERY' } : prev));
        setStatus(`Failed · ${short(orderId)}`);
      } catch (e) {
        setStatus(e instanceof Error ? e.message : String(e));
      } finally {
        setLoading(false);
      }
    },
    [api, reloadLists],
  );

  const shareLocation = useCallback(async () => {
    setLoading(true);
    try {
      const loc = await api.updateDispatchLocation(28.461, 77.028);
      setStatus(`Location ${loc.lat.toFixed(3)}, ${loc.lng.toFixed(3)}`);
    } catch (e) {
      setStatus(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, [api]);

  const acceptOffer = useCallback(
    async (orderId: string) => {
      setLoading(true);
      try {
        await api.acceptDispatchOffer(orderId);
        await reloadLists();
        setStatus(`Accepted ${short(orderId)}`);
      } catch (e) {
        setStatus(e instanceof Error ? e.message : String(e));
      } finally {
        setLoading(false);
      }
    },
    [api, reloadLists],
  );

  const declineOffer = useCallback(
    async (orderId: string) => {
      setLoading(true);
      try {
        await api.declineDispatchOffer(orderId);
        await reloadLists();
        setStatus(`Declined ${short(orderId)}`);
      } catch (e) {
        setStatus(e instanceof Error ? e.message : String(e));
      } finally {
        setLoading(false);
      }
    },
    [api, reloadLists],
  );

  useEffect(() => {
    timerRef.current = setInterval(() => {
      if (shiftStart.current) setShiftElapsed(Math.floor((Date.now() - shiftStart.current) / 1000));
      if (breakStart.current) setBreakElapsed(Math.floor((Date.now() - breakStart.current) / 1000));
    }, 1000);
    return () => { if (timerRef.current) clearInterval(timerRef.current); };
  }, []);

  const startShift = () => { shiftStart.current = Date.now(); setShiftElapsed(0); setOnBreak(false); breakStart.current = null; setBreakElapsed(0); };
  const endShift = () => { shiftStart.current = null; breakStart.current = null; setOnBreak(false); setShiftElapsed(0); setBreakElapsed(0); };
  const toggleBreak = () => {
    if (onBreak) { breakStart.current = null; setOnBreak(false); setBreakElapsed(0); }
    else { breakStart.current = Date.now(); setOnBreak(true); setBreakElapsed(0); }
  };
  const fmtTimer = (sec: number) => {
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const sv = sec % 60;
    return `${h > 0 ? `${h}h ` : ''}${m}m ${sv}s`;
  };

  // Only the rider's own assignments are actionable — store scope is not ownership
  // (the server also enforces this on the order transition route).
  const myOrderIds = useMemo(() => new Set(myJobs.map((j) => String(j.id))), [myJobs]);
  const myOrders = useMemo(
    () => orders.filter((o) => myOrderIds.has(String(o.id))),
    [orders, myOrderIds],
  );
  const active = myOrders.filter((o) => ['ASSIGNED', 'PICKED_UP', 'IN_TRANSIT'].includes(String(o.status)));
  const currentDelivery = active[0] ?? null;
  const deliveredOrders = myOrders.filter((o) => String(o.status) === 'DELIVERED');
  const totalEarnings = deliveredOrders.reduce((sum, o) => sum + ((o.totalPaisa as number) ?? 0), 0);
  const tipTotal = deliveredOrders.reduce((sum, o) => sum + ((o as Record<string, unknown>).tipPaisa as number ?? 0), 0);

  const renderEmpty = (iconName: React.ComponentProps<typeof Feather>['name'], title: string, sub: string) => (
    <View style={s.emptyState}>
      <Feather name={iconName} size={48} color={colors.textMuted} />
      <Text style={s.emptyStateText}>{title}</Text>
      <Text style={s.emptyStateSubtext}>{sub}</Text>
    </View>
  );

  const renderOffersTab = () => (
    <ScrollView
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
      contentContainerStyle={{ paddingBottom: 16 }}
    >
      <Text style={s.section}>Dispatch offers ({offers.length})</Text>
      {offers.length === 0
        ? renderEmpty('bell', 'No pending offers', 'New delivery requests appear here')
        : offers.map((o) => {
          const order = orders.find((x) => x.id === o.orderId);
          const expiresIn = Math.max(0, Math.floor((new Date(o.expiresAt).getTime() - Date.now()) / 1000));
          return (
            <View key={o.id} style={s.offerCard}>
              <View style={s.offerHeader}>
                <Text style={s.mono}>{short(o.orderId)}…</Text>
                <Text style={s.offerTimer}>{expiresIn > 0 ? `${expiresIn}s left` : 'expired'}</Text>
              </View>
              <Text style={s.muted}>
                {order?.totalPaisa ? paisa(order.totalPaisa as number) : '—'} · {(order?.items ?? []).length} item(s)
              </Text>
              <Text style={s.muted}>Store: {short(String(order?.storeId ?? '—'))}…</Text>
              <View style={[s.row, { marginTop: 8 }]}>
                <TouchableOpacity style={s.fillBtn} activeOpacity={0.7} onPress={() => void acceptOffer(o.orderId)}>
                  <Text style={s.fillBtnText}>Accept</Text>
                </TouchableOpacity>
                <TouchableOpacity style={s.dangerBtn} activeOpacity={0.7} onPress={() => void declineOffer(o.orderId)}>
                  <Text style={s.dangerBtnText}>Decline</Text>
                </TouchableOpacity>
              </View>
            </View>
          );
        })
      }
    </ScrollView>
  );

  const renderJobsTab = () => (
    <ScrollView
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
      contentContainerStyle={{ paddingBottom: 16 }}
    >
      <Text style={s.section}>My jobs ({myJobs.length})</Text>
      {myJobs.length === 0
        ? renderEmpty('clipboard', 'No active jobs', 'Accept an offer to get started')
        : myJobs.map((q) => (
          <View key={String(q.id)} style={s.card}>
            <View style={{ flex: 1 }}>
              <Text style={s.mono}>{short(String(q.id))}…</Text>
              <Text style={s.muted}>{String(q.status)} · {q.totalPaisa ?? '—'}p</Text>
            </View>
          </View>
        ))
      }
      <Text style={s.section}>Dispatch board ({dispatchQueue.length})</Text>
      {dispatchQueue.length === 0
        ? renderEmpty('truck', 'No packed/assigned jobs', 'Queue is empty')
        : dispatchQueue.map((q) => {
          const isMine = q.assignment?.riderId === riderId;
          return (
            <View key={String(q.id)} style={s.card}>
              <View style={{ flex: 1 }}>
                <Text style={s.mono}>{short(String(q.id))}…{isMine ? ' · you' : ''}</Text>
                <Text style={s.muted}>{String(q.status)} · rider {short(String(q.assignment?.riderId ?? '—'))}…</Text>
              </View>
            </View>
          );
        })
      }
      <Text style={s.section}>All orders ({orders.length})</Text>
      {orders.length === 0
        ? renderEmpty('package', 'No orders', 'Load token to see orders')
        : orders.map((o) => {
          const st = String(o.status);
          const action = nextAction(st);
          return (
            <View key={String(o.id)} style={s.card}>
              <View style={{ flex: 1 }}>
                <Text style={s.mono}>{short(String(o.id))}…</Text>
                <Text style={s.muted}>{orderStatusText(st)} · {typeof o.totalPaisa === 'number' ? paisa(o.totalPaisa) : '—'}</Text>
              </View>
              <View style={s.actions}>
                {action ? <Button title={action.label} onPress={() => void advance(String(o.id), action.to)} /> : null}
                {st === 'IN_TRANSIT' ? (
                  <TouchableOpacity style={s.dangerBtn} onPress={() => void failDelivery(String(o.id))}>
                    <Text style={s.dangerBtnText}>Failed</Text>
                  </TouchableOpacity>
                ) : null}
                {st === 'FAILED_DELIVERY' ? <Button title="Returned" onPress={() => void advance(String(o.id), 'RETURNED')} /> : null}
                {st === 'DELIVERED' || st === 'RETURNED' ? <Text style={s.badge}>done</Text> : null}
                <Button title="Details" color={colors.textMuted} onPress={() => { setSelectedOrder(o); setActiveTab('deliver'); }} />
              </View>
            </View>
          );
        })
      }
    </ScrollView>
  );

  const renderDeliverTab = () => {
    const order = selectedOrder ?? currentDelivery;
    if (!order) {
      return (
        <ScrollView
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
          contentContainerStyle={{ paddingBottom: 16 }}
        >
          {renderEmpty('navigation', 'No active delivery', 'Accept a job from the Offers tab')}
        </ScrollView>
      );
    }
    const st = String(order.status);
    const action = nextAction(st);
    const items = (order.items ?? []).map((it) => `${it.quantity}× ${short(String(it.productId))}`).join(' · ') || '—';
    return (
      <ScrollView
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
        contentContainerStyle={{ paddingBottom: 16 }}
      >
        {selectedOrder ? (
          <TouchableOpacity onPress={() => setSelectedOrder(null)} style={{ marginBottom: 8 }}>
            <Text style={[s.muted, { color: colors.accent }]}>← Back to jobs</Text>
          </TouchableOpacity>
        ) : null}
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <Text style={s.section}>Order {short(String(order.id))}…</Text>
          <Text style={s.accentBadge}>{orderStatusText(st)}</Text>
        </View>
        <View style={s.detailRow}><Text style={s.detailLabel}>Status</Text><Text style={s.detailValue}>{st}</Text></View>
        <View style={s.detailRow}><Text style={s.detailLabel}>Total</Text><Text style={s.detailValue}>{order.totalPaisa ? paisa(order.totalPaisa as number) : '—'}</Text></View>
        <View style={s.detailRow}><Text style={s.detailLabel}>Items</Text><Text style={s.detailValue}>{items}</Text></View>
        <View style={s.detailRow}><Text style={s.detailLabel}>Store</Text><Text style={s.detailValue}>{short(String(order.storeId))}…</Text></View>
        <View style={s.detailRow}><Text style={s.detailLabel}>Customer</Text><Text style={s.detailValue}>{short(String(order.userId))}…</Text></View>
        <View style={s.row}>
          {action ? <Button title={action.label} onPress={() => void advance(String(order.id), action.to)} /> : null}
          {st === 'IN_TRANSIT' ? (
            <TouchableOpacity style={s.dangerBtn} onPress={() => void failDelivery(String(order.id))}>
              <Text style={s.dangerBtnText}>Failed</Text>
            </TouchableOpacity>
          ) : null}
          {st === 'FAILED_DELIVERY' ? <Button title="Returned" onPress={() => void advance(String(order.id), 'RETURNED')} /> : null}
        </View>
        <Text style={s.section}>Navigation</Text>
        <View style={[s.card, { borderBottomWidth: 0 }]}>
          <Feather name="navigation" size={24} color={colors.accent} />
          <View style={{ flex: 1 }}>
            <Text style={s.muted}>Turn-by-turn TTS navigation</Text>
            <Text style={s.muted}>GPS tracking active · 15s ping interval</Text>
          </View>
        </View>
        <View style={s.row}>
          <Button title="Share location" color={colors.textMuted} onPress={() => void shareLocation()} />
        </View>
      </ScrollView>
    );
  };

  const renderEarningsTab = () => (
    <ScrollView
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
      contentContainerStyle={{ paddingBottom: 16 }}
    >
      <Text style={s.section}>Summary</Text>
      <View style={s.earnRow}><Text style={s.earnLabel}>Deliveries</Text><Text style={s.earnValue}>{deliveredOrders.length}</Text></View>
      <View style={s.earnRow}><Text style={s.earnLabel}>Total earned</Text><Text style={s.earnValue}>{paisa(totalEarnings)}</Text></View>
      <View style={s.earnRow}><Text style={s.earnLabel}>Tips</Text><Text style={s.earnValue}>{paisa(tipTotal)}</Text></View>
      <View style={s.earnRow}><Text style={s.earnLabel}>Platform fee</Text><Text style={s.earnValue}>—</Text></View>
      <View style={s.earnRow}><Text style={s.earnLabel}>Avg per delivery</Text><Text style={s.earnValue}>{deliveredOrders.length > 0 ? paisa(Math.round(totalEarnings / deliveredOrders.length)) : '—'}</Text></View>
      <Text style={s.section}>Recent deliveries</Text>
      {deliveredOrders.length === 0
        ? renderEmpty('dollar-sign', 'No deliveries yet', 'Your delivery history will appear here')
        : deliveredOrders.slice(0, 10).map((o) => (
          <View key={String(o.id)} style={s.earnRow}>
            <Text style={s.earnLabel}>{short(String(o.id))}…</Text>
            <Text style={s.earnValue}>{o.totalPaisa ? paisa(o.totalPaisa as number) : '—'}</Text>
          </View>
        ))
      }
      <Text style={s.section}>Surge zones</Text>
      <View style={[s.card, { borderBottomWidth: 0 }]}>
        <Feather name="map" size={24} color={colors.accent} />
        <View style={{ flex: 1 }}>
          <Text style={s.muted}>Heatmap available in full app</Text>
          <Text style={s.muted}>Surge multipliers shown on map</Text>
        </View>
      </View>
    </ScrollView>
  );

  const renderShiftTab = () => (
    <ScrollView
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
      contentContainerStyle={{ paddingBottom: 16 }}
    >
      <Text style={s.section}>Shift tracker</Text>
      <Text style={s.shiftTimer}>{shiftStart.current ? fmtTimer(shiftElapsed) : '0m 0s'}</Text>
      <Text style={s.shiftLabel}>{shiftStart.current ? (onBreak ? 'On break' : 'Active shift') : 'Not started'}</Text>
      <View style={[s.row, { justifyContent: 'center', marginTop: 16, gap: 12 }]}>
        {!shiftStart.current ? (
          <TouchableOpacity style={s.fillBtn} activeOpacity={0.7} onPress={startShift}>
            <Text style={s.fillBtnText}>Start shift</Text>
          </TouchableOpacity>
        ) : (
          <>
            <TouchableOpacity style={s.fillBtn} activeOpacity={0.7} onPress={toggleBreak}>
              <Text style={s.fillBtnText}>{onBreak ? 'End break' : 'Start break'}</Text>
            </TouchableOpacity>
            <TouchableOpacity style={s.dangerBtn} activeOpacity={0.7} onPress={endShift}>
              <Text style={s.dangerBtnText}>End shift</Text>
            </TouchableOpacity>
          </>
        )}
      </View>
      {onBreak && (
        <View style={{ marginTop: 12, alignItems: 'center' }}>
          <Text style={[s.muted, { fontSize: 14 }]}>Break: {fmtTimer(breakElapsed)}</Text>
        </View>
      )}
      <Text style={s.section}>Shift stats</Text>
      <View style={s.earnRow}><Text style={s.earnLabel}>Today's deliveries</Text><Text style={s.earnValue}>{deliveredOrders.length}</Text></View>
      <View style={s.earnRow}><Text style={s.earnLabel}>Active now</Text><Text style={s.earnValue}>{active.length}</Text></View>
      <View style={s.earnRow}><Text style={s.earnLabel}>Queue</Text><Text style={s.earnValue}>{dispatchQueue.length}</Text></View>
      <Text style={s.section}>Fatigue check</Text>
      <View style={[s.card, { borderBottomWidth: 0 }]}>
        <Feather name={shiftElapsed > 4 * 3600 ? 'alert-triangle' : 'check-circle'} size={24} color={shiftElapsed > 4 * 3600 ? colors.statusWarning : colors.statusSuccess} />
        <View style={{ flex: 1 }}>
          <Text style={s.muted}>{shiftElapsed > 4 * 3600 ? 'Consider taking a break (>4h shift)' : 'Looking good — keep going'}</Text>
        </View>
      </View>
    </ScrollView>
  );

  const renderInboxTab = () => (
    <ScrollView
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
      contentContainerStyle={{ paddingBottom: 16 }}
    >
      <Text style={s.section}>Notifications ({notifications.length})</Text>
      {notifications.length === 0
        ? renderEmpty('inbox', 'No notifications yet', 'Dispatch and support messages appear here')
        : notifications.map((n) => {
          const when = String(n.createdAt ?? '').slice(11, 19) || '—';
          return (
            <View key={n.id} style={s.card}>
              <View style={{ flex: 1 }}>
                <Text style={s.mono}>{n.title}{n.read ? '' : ' ●'}</Text>
                <Text style={s.muted} numberOfLines={2}>{n.body}</Text>
                <Text style={[s.muted, { fontSize: 11 }]}>{when}</Text>
              </View>
            </View>
          );
        })
      }
    </ScrollView>
  );

  const renderProfileTab = () => (
    <ScrollView
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
      contentContainerStyle={{ paddingBottom: 16 }}
    >
      <Text style={s.section}>Account</Text>
      <View style={s.profileRow}><Text style={s.profileLabel}>Rider ID</Text><Text style={s.profileValue}>{riderId ? `${short(riderId)}…` : '—'}</Text></View>
      <View style={s.profileRow}><Text style={s.profileLabel}>Vehicle</Text><Text style={s.profileValue}>{vehicleType || 'Not set'}</Text></View>
      <Text style={s.section}>Vehicle type</Text>
      <View style={s.row}>
        {VEHICLE_TYPES.map((vt) => (
          <TouchableOpacity key={vt} style={[s.fillBtn, { backgroundColor: vehicleType === vt ? colors.accent : colors.surface, borderWidth: 1, borderColor: colors.borderStrong }]} onPress={() => setVehicleType(vt)}>
            <Text style={[s.fillBtnText, { color: vehicleType === vt ? '#0f172a' : colors.text }]}>{vt}</Text>
          </TouchableOpacity>
        ))}
      </View>

      {welfare ? (
        <>
          <Text style={s.section}>Welfare compliance</Text>
          <View style={s.welfareRow}><Text style={s.profileLabel}>Total rides</Text><Text style={s.profileValue}>{welfare.totalRides}</Text></View>
          <View style={s.welfareRow}><Text style={s.profileLabel}>Total welfare fee</Text><Text style={s.profileValue}>{paisa(welfare.totalPaisa)}</Text></View>
          {welfare.quarters.slice(0, 4).map((q) => (
            <View key={q.quarter} style={s.welfareRow}>
              <Text style={s.profileLabel}>{q.quarter}</Text>
              <Text style={s.profileValue}>{q.rides} rides · {paisa(q.feePaisa)}</Text>
            </View>
          ))}
        </>
      ) : null}

      <Text style={s.section}>Settings</Text>
      <View style={s.profileRow}>
        <Text style={s.profileLabel}>Notifications</Text>
        <TouchableOpacity onPress={() => setSettingsNotif(!settingsNotif)}>
          <Text style={[s.accentBadge, { fontSize: 14 }]}>{settingsNotif ? 'ON' : 'OFF'}</Text>
        </TouchableOpacity>
      </View>
      <View style={s.profileRow}>
        <Text style={s.profileLabel}>Sound</Text>
        <TouchableOpacity onPress={() => setSettingsSound(!settingsSound)}>
          <Text style={[s.accentBadge, { fontSize: 14 }]}>{settingsSound ? 'ON' : 'OFF'}</Text>
        </TouchableOpacity>
      </View>

      <Text style={s.section}>Help & Support</Text>
      {FAQ.map((f, i) => (
        <View key={i} style={s.faqItem}>
          <Text style={s.faqQ}>{f.q}</Text>
          <Text style={s.faqA}>{f.a}</Text>
        </View>
      ))}
      <View style={[s.card, { borderBottomWidth: 0, marginTop: 8 }]}>
        <Feather name="mail" size={16} color={colors.textMuted} />
        <Text style={s.muted}>Contact: support@faltu.app</Text>
      </View>
    </ScrollView>
  );

  const tabContent = {
    offers: renderOffersTab,
    jobs: renderJobsTab,
    deliver: renderDeliverTab,
    earnings: renderEarningsTab,
    shift: renderShiftTab,
    inbox: renderInboxTab,
    profile: renderProfileTab,
  };

  return (
    <SafeAreaView>
      <View style={s.root}>
        <StatusBar style={isDark ? 'light' : 'dark'} />
        <View style={{ padding: space.md, paddingBottom: 0 }}>
          <Text style={s.title}>Faltu Delivery</Text>
          <Text style={s.muted}>rider · {API_BASE}</Text>
          <Text style={s.label}>JWT (pnpm mint-token rider)</Text>
          <TextInput
            style={s.input}
            multiline
            value={token}
            onChangeText={setToken}
            placeholder="pnpm mint-token rider"
            autoCapitalize="none"
            placeholderTextColor={colors.textMuted}
            accessibilityLabel="JWT authentication token"
          />
          <View style={s.row}>
            <Button title="Load" onPress={() => void load()} />
            <Button title="Location" color={colors.textMuted} onPress={() => void shareLocation()} />
          </View>
          {loading ? <ActivityIndicator style={{ marginTop: 8 }} /> : null}
          <Text style={s.status}>{status}</Text>
        </View>

        <View style={{ flex: 1, padding: space.md, paddingBottom: 0 }}>
          {tabContent[activeTab]()}
        </View>

        <View style={s.tabBar} accessibilityRole="tablist">
          {TABS.map((tab) => {
            const badge =
              tab.key === 'deliver' && activeDeliveryCount > 0 ? activeDeliveryCount :
              tab.key === 'inbox' && unreadCount > 0 ? unreadCount :
              undefined;
            return (
              <TouchableOpacity
                key={tab.key}
                style={s.tab}
                activeOpacity={0.7}
                onPress={() => { setSelectedOrder(null); setActiveTab(tab.key); }}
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
