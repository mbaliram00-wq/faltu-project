/**
 * Support CS shell — full rebuild with 6 tabs.
 * Tabs: Dashboard · Orders · Dispatch · Returns · Welfare · Notifications
 * Run: pnpm --filter @faltu/support-mobile start
 * Token: paste JWT from `pnpm mint-token support` (dev only).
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
  type OrderEvent,
  type Payment,
  type Notification,
  type DispatchQueueItem,
  type RiderLoad,
  type ReturnRequest,
  type WelfareAccrual,
} from '@faltu/api-client';
import { fmtWindow } from '@faltu/utils/ui';

const API_BASE =
  (typeof process !== 'undefined' && process.env?.EXPO_PUBLIC_API_URL) ||
  'http://localhost:3000';
const DEMO_RIDER = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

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
type Tab = 'dashboard' | 'orders' | 'dispatch' | 'returns' | 'welfare' | 'notifications';
type RefundAdvice = { score: number; verdict: string; triggeredRules: string[] };

const TABS: { key: Tab; label: string; icon: React.ComponentProps<typeof Feather>['name'] }[] = [
  { key: 'dashboard', label: 'Dashboard', icon: 'layout' },
  { key: 'orders', label: 'Orders', icon: 'package' },
  { key: 'dispatch', label: 'Dispatch', icon: 'truck' },
  { key: 'returns', label: 'Returns', icon: 'rotate-ccw' },
  { key: 'welfare', label: 'Welfare', icon: 'heart' },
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
    dangerBtn: { backgroundColor: colors.danger, borderRadius: radius.md, paddingVertical: 8, paddingHorizontal: 12 },
    dangerBtnText: { color: '#0f172a', textAlign: 'center', fontWeight: '600', fontSize: 11 },
    fillBtn: {
      borderRadius: radius.md, paddingVertical: 10, paddingHorizontal: 14,
      alignItems: 'center',
    },
    fillBtnText: { color: isDark ? '#0f172a' : '#ffffff', fontWeight: '600', textAlign: 'center', fontSize: 12 },
    accentBtn: { backgroundColor: colors.accent, borderRadius: radius.md, paddingVertical: 8, paddingHorizontal: 12 },
    accentBtnText: { color: '#0f172a', textAlign: 'center', fontWeight: '600', fontSize: 11 },
    panel: {
      marginTop: 8, padding: space.md, backgroundColor: colors.surface,
      borderRadius: radius.md, borderWidth: 1, borderColor: colors.borderStrong,
    },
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
  }), [colors, space, radius, isDark]);

  const [token, setToken] = useState('');
  const [status, setStatus] = useState('');
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [activeTab, setActiveTab] = useState<Tab>('dashboard');
  const [me, setMe] = useState<{ sub: string; role: string } | null>(null);

  const [orders, setOrders] = useState<Order[]>([]);
  const [order, setOrder] = useState<Order | null>(null);
  const [events, setEvents] = useState<OrderEvent[]>([]);
  const [payment, setPayment] = useState<Payment | null>(null);
  const [advice, setAdvice] = useState<RefundAdvice | null>(null);
  const [buyerFilter, setBuyerFilter] = useState('');

  const [dispatchQueue, setDispatchQueue] = useState<DispatchQueueItem[]>([]);
  const [riderLoads, setRiderLoads] = useState<RiderLoad[]>([]);
  const [riderIdInput, setRiderIdInput] = useState(DEMO_RIDER);
  const [riderJobs, setRiderJobs] = useState<DispatchQueueItem[]>([]);

  const [returns, setReturns] = useState<ReturnRequest[]>([]);
  const [welfareRiderId, setWelfareRiderId] = useState('');
  const [welfare, setWelfare] = useState<{
    riderId: string; totalRides: number; totalPaisa: number;
    quarters: { quarter: string; rides: number; feePaisa: number }[];
    rows: WelfareAccrual[];
  } | null>(null);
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
      setStatus(`role=${u.role}`);
      const filter = buyerFilter.trim() ? { buyerId: buyerFilter.trim() } : undefined;
      const [o, n, loads, ret] = await Promise.all([
        api.listOrders(filter),
        api.listNotifications({ limit: 30 }).catch(() => [] as Notification[]),
        api.listDispatchLoads().catch(() => [] as RiderLoad[]),
        api.listReturnRequests({ limit: 50 }).catch(() => [] as ReturnRequest[]),
      ]);
      setOrders(o);
      setNotifications(n);
      setRiderLoads(loads);
      setReturns(ret);
    } catch (e) {
      setStatus(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, [api, buyerFilter]);

  const onRefresh = useCallback(() => {
    setRefreshing(true);
    void loadAll().finally(() => setRefreshing(false));
  }, [loadAll]);

  const lookup = useCallback(async (id: string) => {
    const oid = id.trim();
    if (!oid) return;
    setLoading(true);
    try {
      const o = await api.getOrder(oid);
      setOrder(o);
      setEvents(await api.getOrderEvents(oid));
      try {
        const pay = await api.getPaymentByOrder(oid);
        setPayment(pay);
        if (pay.status === 'CONFIRMED') {
          setAdvice((await api.getRefundAdvice(String(pay.id), 'Customer support case')) as RefundAdvice);
        } else {
          setAdvice(null);
        }
      } catch {
        setPayment(null);
        setAdvice(null);
      }
      setStatus(`Loaded ${short(oid)}… · ${String(o.status)}`);
    } catch (e) {
      setStatus(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, [api]);

  const cancel = useCallback(async () => {
    if (!order) return;
    await withLoading(async () => {
      const o = await api.cancelOrder(String(order.id));
      await lookup(String(o.id));
      setStatus(o.refund?.paymentStatus === 'REFUNDED'
        ? `Cancelled · refunded ${o.refund.amountPaisa}p`
        : `Cancelled · ${String(o.status)}`);
    });
  }, [api, order, lookup, withLoading]);

  const advanceToDelivered = useCallback(async () => {
    if (!order) return;
    await withLoading(async () => {
      let o = await api.getOrder(String(order.id));
      let guard = 0;
      while (String(o.status) !== 'DELIVERED' && guard++ < 12) {
        const next = NEXT[String(o.status)];
        if (!next) throw new Error(`Cannot advance from ${String(o.status)}`);
        o = await api.transitionOrderStatus(String(order.id), next);
      }
      await lookup(String(o.id));
      setStatus(`Advanced → ${String(o.status)}`);
    });
  }, [api, order, lookup, withLoading]);

  const refund = useCallback(async () => {
    if (!payment || !order) return;
    await withLoading(async () => {
      await api.refundPayment(String(payment.id));
      await lookup(String(order.id));
      setStatus('Refunded');
    });
  }, [api, payment, order, lookup, withLoading]);

  const cancelAndRefund = useCallback(async () => {
    if (!order) return;
    const id = String(order.id);
    await withLoading(async () => {
      try { await api.transitionOrderStatus(id, 'CANCELLED'); } catch { /* already cancelled */ }
      const pay = await api.getPaymentByOrder(id);
      if (pay.status === 'CONFIRMED') await api.refundPayment(String(pay.id));
      await lookup(id);
      setStatus('Cancel + refund attempted');
    });
  }, [api, order, lookup, withLoading]);

  const completeReturn = useCallback(async () => {
    if (!order) return;
    await withLoading(async () => {
      const o = await api.completeOrderReturn(String(order.id));
      await lookup(String(o.id));
      setStatus(o.refund?.paymentStatus === 'REFUNDED'
        ? `Return complete · refunded ${o.refund.amountPaisa}p`
        : `Return complete · ${String(o.status)}`);
    });
  }, [api, order, lookup, withLoading]);

  const settle = useCallback(async () => {
    if (!order) return;
    await withLoading(async () => {
      const o = await api.settleOrder(String(order.id));
      await lookup(String(o.id));
      setStatus(`Settled · ${String(o.status)}`);
    });
  }, [api, order, lookup, withLoading]);

  const lookupRider = useCallback(async (id: string) => {
    const rid = id.trim();
    if (!rid) return;
    await withLoading(async () => {
      const jobs = await api.listMyDispatchAssignments(rid);
      setRiderJobs(jobs);
      setStatus(`Rider ${short(rid)}… · ${jobs.length} job(s)`);
    });
  }, [api, withLoading]);

  const lookupWelfare = useCallback(async () => {
    const rid = welfareRiderId.trim();
    if (!rid) return;
    await withLoading(async () => {
      const rows = await api.listWelfareAccruals({ riderId: rid, limit: 200 });
      const totalPaisa = rows.reduce((sum, r) => sum + r.feePaisa, 0);
      const byQuarter = new Map<string, { rides: number; feePaisa: number }>();
      for (const r of rows) {
        const q = byQuarter.get(r.quarter) ?? { rides: 0, feePaisa: 0 };
        q.rides += 1;
        q.feePaisa += r.feePaisa;
        byQuarter.set(r.quarter, q);
      }
      setWelfare({
        riderId: rid, totalRides: rows.length, totalPaisa,
        quarters: [...byQuarter.entries()].map(([quarter, v]) => ({ quarter, ...v })),
        rows,
      });
      setStatus(`Welfare: ${rows.length} rows`);
    });
  }, [api, welfareRiderId, withLoading]);

  const approveReturn = useCallback(async (id: string) => {
    await withLoading(async () => {
      await api.inspectReturnRequest(id, { verified: true });
      setStatus('Return approved');
      await loadAll();
    });
  }, [api, loadAll, withLoading]);

  const rejectReturn = useCallback(async (id: string) => {
    await withLoading(async () => {
      await api.inspectReturnRequest(id, { verified: false });
      setStatus('Return rejected');
      await loadAll();
    });
  }, [api, loadAll, withLoading]);

  const renderEmpty = (iconName: React.ComponentProps<typeof Feather>['name'], title: string, sub: string) => (
    <View style={s.emptyState}>
      <Feather name={iconName} size={48} color={colors.textMuted} />
      <Text style={s.emptyStateText}>{title}</Text>
      <Text style={s.emptyStateSubtext}>{sub}</Text>
    </View>
  );

  const renderDashboard = () => {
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
            <Text style={s.bentoLabel}>Active</Text>
            <Text style={s.bentoValue}>{activeDeliveries}</Text>
          </View>
        </View>
        <View style={[s.bentoRow, { marginTop: 8 }]}>
          <View style={s.bentoCard}>
            <Text style={s.bentoLabel}>Returns</Text>
            <Text style={[s.bentoValue, { color: pendingReturns > 0 ? colors.statusWarning : colors.text }]}>{pendingReturns}</Text>
          </View>
          <View style={s.bentoCard}>
            <Text style={s.bentoLabel}>Riders</Text>
            <Text style={s.bentoValue}>{riderLoads.length}</Text>
          </View>
        </View>
      </ScrollView>
    );
  };

  const renderOrders = () => (
    <ScrollView
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
      contentContainerStyle={{ paddingBottom: 16 }}
    >
      <Text style={s.label}>Order UUID</Text>
      <TextInput
        style={s.input}
        value={order ? String(order.id) : ''}
        onChangeText={(t: string) => { if (!t) { setOrder(null); setEvents([]); setPayment(null); setAdvice(null); } }}
        placeholder="order uuid"
        autoCapitalize="none"
        placeholderTextColor={colors.textMuted}
      />
      <View style={s.row}>
        <TouchableOpacity style={s.fillBtn} activeOpacity={0.7} onPress={() => void lookup(order ? String(order.id) : '')}>
          <Text style={s.fillBtnText}>Lookup</Text>
        </TouchableOpacity>
      </View>
      {order ? (
        <View style={s.panel}>
          <Text style={s.section}>
            Order {short(String(order.id))}… · {String(order.status)} · {typeof order.totalPaisa === 'number' ? paisa(order.totalPaisa) : '—'}
            {typeof order.returnWindowMsRemaining === 'number' && order.returnWindowMsRemaining > 0
              ? ` · window ${fmtWindow(order.returnWindowMsRemaining)}`
              : ''}
          </Text>
          <View style={s.row}>
            <TouchableOpacity style={s.fillBtn} activeOpacity={0.7} onPress={() => void advanceToDelivered()}>
              <Text style={s.fillBtnText}>→ Delivered</Text>
            </TouchableOpacity>
            <TouchableOpacity style={s.dangerBtn} onPress={() => void cancel()}>
              <Text style={s.dangerBtnText}>Cancel</Text>
            </TouchableOpacity>
            {String(order.status) === 'RETURN_REQUESTED' ? (
              <TouchableOpacity style={s.accentBtn} onPress={() => void completeReturn()}>
                <Text style={s.accentBtnText}>Complete return</Text>
              </TouchableOpacity>
            ) : null}
            {['RETURNED', 'REFUNDED', 'SETTLEMENT_PENDING'].includes(String(order.status)) ? (
              <TouchableOpacity style={s.accentBtn} onPress={() => void settle()}>
                <Text style={s.accentBtnText}>Settle</Text>
              </TouchableOpacity>
            ) : null}
          </View>
          {payment ? (
            <>
              <Text style={s.muted}>Payment {short(String(payment.id))}… · {String(payment.status)} · {paisa(payment.amountPaisa)}</Text>
              <View style={[s.row, { marginTop: 4 }]}>
                <TouchableOpacity style={s.dangerBtn} onPress={() => void refund()}>
                  <Text style={s.dangerBtnText}>Refund</Text>
                </TouchableOpacity>
                <TouchableOpacity style={s.fillBtn} activeOpacity={0.7} onPress={() => void cancelAndRefund()}>
                  <Text style={s.fillBtnText}>Cancel+refund</Text>
                </TouchableOpacity>
              </View>
            </>
          ) : (
            <Text style={s.muted}>No payment row</Text>
          )}
          {advice ? (
            <Text style={s.muted}>Advice: {advice.verdict} (score {advice.score}) {advice.triggeredRules.join(', ') || 'no rules'}</Text>
          ) : null}
          {order.items?.length ? (
            <>
              <Text style={[s.section, { marginTop: 12 }]}>Items</Text>
              {order.items.map((it, i) => (
                <Text key={i} style={s.muted}>
                  {it.quantity}× {short(String(it.productId))} @ {paisa(it.unitPricePaisa ?? 0)}
                  {it.substituteOfProductId ? ' · substituted' : ''}
                </Text>
              ))}
            </>
          ) : null}
          <Text style={[s.section, { marginTop: 12 }]}>Events</Text>
          {events.length ? events.map((e, i) => (
            <Text key={i} style={s.muted}>{e.fromStatus} → {e.toStatus} {e.note ? `· ${e.note}` : ''} by {short(e.actorId)}</Text>
          )) : (
            <Text style={s.muted}>none</Text>
          )}
        </View>
      ) : null}
      <Text style={s.section}>Filter by buyer</Text>
      <TextInput
        style={[s.input, { minHeight: 36 }]}
        value={buyerFilter}
        onChangeText={setBuyerFilter}
        placeholder="buyer id (empty = all)"
        autoCapitalize="none"
        placeholderTextColor={colors.textMuted}
      />
      <View style={s.row}>
        <TouchableOpacity style={s.fillBtn} activeOpacity={0.7} onPress={() => void loadAll()}>
          <Text style={s.fillBtnText}>Filter</Text>
        </TouchableOpacity>
      </View>
      <Text style={s.section}>Recent ({orders.length})</Text>
      {orders.length === 0
        ? renderEmpty('package', 'No orders', 'Load token to list')
        : orders.slice(0, 30).map((o) => (
          <View key={String(o.id)} style={s.card}>
            <View style={{ flex: 1 }}>
              <Text style={s.mono}>{short(String(o.id))}…</Text>
              <Text style={s.muted}>{String(o.status)} · {typeof o.totalPaisa === 'number' ? paisa(o.totalPaisa) : '—'}</Text>
            </View>
            <TouchableOpacity style={s.fillBtn} activeOpacity={0.7} onPress={() => void lookup(String(o.id))}>
              <Text style={s.fillBtnText}>Open</Text>
            </TouchableOpacity>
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
      <Text style={s.section}>Rider loads ({riderLoads.length})</Text>
      {riderLoads.length === 0
        ? renderEmpty('truck', 'No riders active', 'Riders appear when online')
        : riderLoads.map((r) => (
          <View key={r.riderId} style={s.card}>
            <View style={{ flex: 1 }}>
              <Text style={s.mono}>{short(r.riderId)}…</Text>
              <Text style={s.muted}>active {r.active}{r.distanceKm != null ? ` · ${r.distanceKm}km` : ''}{r.vehicleType ? ` · ${r.vehicleType}` : ''}</Text>
            </View>
            <TouchableOpacity
              style={s.fillBtn}
              activeOpacity={0.7}
              onPress={() => { setRiderIdInput(r.riderId); void lookupRider(r.riderId); }}
            >
              <Text style={s.fillBtnText}>Jobs</Text>
            </TouchableOpacity>
          </View>
        ))
      }
      <Text style={s.section}>Rider UUID</Text>
      <TextInput
        style={[s.input, { minHeight: 36 }]}
        value={riderIdInput}
        onChangeText={setRiderIdInput}
        placeholder="rider uuid"
        autoCapitalize="none"
        placeholderTextColor={colors.textMuted}
      />
      <View style={s.row}>
        <TouchableOpacity style={s.fillBtn} activeOpacity={0.7} onPress={() => void lookupRider(riderIdInput)}>
          <Text style={s.fillBtnText}>Lookup jobs</Text>
        </TouchableOpacity>
      </View>
      {riderJobs.length === 0 && riderIdInput.trim() ? (
        <Text style={s.muted}>No active jobs for that rider</Text>
      ) : null}
      {riderJobs.map((j) => (
        <View key={String(j.id)} style={s.card}>
          <View style={{ flex: 1 }}>
            <Text style={s.mono}>{short(String(j.id))}…</Text>
            <Text style={s.muted}>{String(j.status)} · {typeof j.totalPaisa === 'number' ? paisa(j.totalPaisa) : '—'}</Text>
          </View>
        </View>
      ))}
    </ScrollView>
  );

  const renderReturns = () => (
    <ScrollView
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
      contentContainerStyle={{ paddingBottom: 16 }}
    >
      <Text style={s.section}>Return requests ({returns.length})</Text>
      {returns.length === 0
        ? renderEmpty('rotate-ccw', 'No returns', 'Load token to see returns')
        : returns.map((r) => (
          <View key={r.id} style={s.card}>
            <View style={{ flex: 1 }}>
              <Text style={s.mono}>{short(r.id)}… · {r.status}</Text>
              <Text style={s.muted}>
                order {short(r.orderId)}… · {r.reasonCode}
                {r.resolutionType ? ` · ${r.resolutionType}` : ''}
                {r.resolutionAmountPaisa != null ? ` · ${paisa(r.resolutionAmountPaisa)}` : ''}
              </Text>
            </View>
            <View style={s.actions}>
              {r.status === 'PENDING' ? (
                <>
                  <TouchableOpacity style={s.accentBtn} onPress={() => void approveReturn(r.id)}>
                    <Text style={s.accentBtnText}>Approve</Text>
                  </TouchableOpacity>
                  <TouchableOpacity style={s.dangerBtn} onPress={() => void rejectReturn(r.id)}>
                    <Text style={s.dangerBtnText}>Reject</Text>
                  </TouchableOpacity>
                </>
              ) : null}
              <TouchableOpacity style={s.fillBtn} activeOpacity={0.7} onPress={() => void lookup(r.orderId)}>
                <Text style={s.fillBtnText}>Order</Text>
              </TouchableOpacity>
            </View>
          </View>
        ))
      }
    </ScrollView>
  );

  const renderWelfare = () => (
    <ScrollView
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
      contentContainerStyle={{ paddingBottom: 16 }}
    >
      <Text style={s.section}>Rider welfare lookup</Text>
      <TextInput
        style={[s.input, { minHeight: 36 }]}
        value={welfareRiderId}
        onChangeText={setWelfareRiderId}
        placeholder="rider id"
        autoCapitalize="none"
        placeholderTextColor={colors.textMuted}
      />
      <View style={s.row}>
        <TouchableOpacity style={s.fillBtn} activeOpacity={0.7} onPress={() => void lookupWelfare()}>
          <Text style={s.fillBtnText}>Lookup welfare</Text>
        </TouchableOpacity>
      </View>
      {welfare ? (
        <View style={s.panel}>
          <Text style={s.section}>{short(welfare.riderId)}… · {welfare.totalRides} rides · {paisa(welfare.totalPaisa)}</Text>
          {welfare.quarters.map((q) => (
            <Text key={q.quarter} style={s.muted}>{q.quarter} · {q.rides} rides · {paisa(q.feePaisa)}</Text>
          ))}
          <Text style={[s.section, { marginTop: 12 }]}>Latest rows ({welfare.rows.length})</Text>
          {welfare.rows.slice(0, 12).map((r) => (
            <Text key={r.id} style={s.muted}>{r.quarter} · {short(r.orderId)}… · {paisa(r.feePaisa)} · {r.state}</Text>
          ))}
        </View>
      ) : (
        renderEmpty('heart', 'No welfare data', 'Enter rider ID to lookup')
      )}
    </ScrollView>
  );

  const renderNotifications = () => (
    <ScrollView
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
      contentContainerStyle={{ paddingBottom: 16 }}
    >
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
    returns: renderReturns,
    welfare: renderWelfare,
    notifications: renderNotifications,
  };

  return (
    <SafeAreaView>
      <View style={s.root}>
        <StatusBar style={isDark ? 'light' : 'dark'} />
        <View style={{ padding: space.md, paddingBottom: 0 }}>
          <Text style={s.title}>Faltu Support</Text>
          <Text style={s.muted}>{API_BASE}</Text>
          <Text style={s.label}>JWT (pnpm mint-token support)</Text>
          <TextInput
            style={s.input}
            multiline
            value={token}
            onChangeText={setToken}
            placeholder="pnpm mint-token support"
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
              tab.key === 'notifications' && unreadCount > 0 ? unreadCount :
              tab.key === 'returns' && pendingReturns > 0 ? pendingReturns :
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
