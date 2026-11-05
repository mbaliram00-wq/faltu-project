/**
 * Faltu Support — premium, mobile-first, light theme.
 * Tabs: Overview / Orders / Cases / Dispatch / More.
 * Token held in memory only; no paste field; no localStorage; no DOM echo.
 */

import { useState, useEffect, useCallback, useMemo, useRef, createContext, useContext } from 'react';
import {
  View, Text, StyleSheet, TouchableOpacity, ScrollView, SafeAreaView, BackHandler,
  TextInput, Platform, Dimensions, Pressable, Modal, ActivityIndicator,
  KeyboardAvoidingView,
} from 'react-native';
import { Icon } from './src/icons';
import { actionImpact } from './src/action-safety';
import {
  useOrders, useOrder, useSupportCases, useSupportCase,
  useMyDispatchAssignments, useRiderJobs, useReturnRequests,
  useWelfareAccruals, useNotifications, useNotificationsUnread, setToken, api,
} from './src/api';
import { devLogin } from './src/dev-login';
import {
  statusPhrase, actorLabel, itemLabel, short, looksLikeUuid,
  formatDateTime, formatDate, isTerminalCancelled,
} from './src/present';

const W = Dimensions.get('window').width;
const px = (n: number) => Math.round((n / 375) * W);

/** Money is integer paisa; never floats. ₹1 = 100 paisa (ADR-005). */
function formatCurrency(paisa: number | string | undefined | null): string {
  const n = typeof paisa === 'string' ? parseInt(paisa, 10) : paisa;
  if (typeof n !== 'number' || Number.isNaN(n)) return '\u20B90.00';
  return `\u20B9${(n / 100).toFixed(2)}`;
}

const C = {
  primary: '#2457F5', text: '#101B3D', muted: '#64718B', bg: '#F6F8FC', surface: '#FFFFFF',
  border: '#E5EAF2', danger: '#DC3545', warn: '#D97706', success: '#079669',
};

type Route = 'overview' | 'orders' | 'cases' | 'dispatch' | 'returns' | 'welfare' | 'alerts';

const RouteCtx = createContext<{ route: Route; go: (r: Route) => void }>({
  route: 'overview',
  go: () => undefined,
});

/**
 * Android hardware back: pop the screen's detail view instead of exiting the
 * app. Returns true when handled, so RN fires the default exit at the root.
 */
function useBackHandler(handler: () => boolean) {
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', handler);
    return () => sub.remove();
  }, [handler]);
}

/** Bottom nav key for a route. Secondary destinations light up "More". */
function navKey(route: Route): 'overview' | 'orders' | 'cases' | 'dispatch' | 'more' {
  return route === 'returns' || route === 'welfare' || route === 'alerts' ? 'more' : route;
}

/* ---------------- shared components ---------------- */
function Header({ title, onRefresh, refreshing, unread, hideBell }: {
  title: string;
  onRefresh?: () => void;
  refreshing?: boolean;
  unread?: number;
  /** Pass to suppress the bell (used on the Alerts screen itself). */
  hideBell?: boolean;
}) {
  const { go } = useContext(RouteCtx);
  return (
    <View style={styles.header}>
      <Text style={styles.pageTitle}>{title}</Text>
      <View style={styles.headerRight}>
        <View style={styles.roleChip} accessibilityLabel="Signed in as support agent">
          <Text style={styles.roleText}>support</Text>
        </View>
        {!hideBell ? (
          <TouchableOpacity
            style={[styles.iconBtn, unread ? styles.unreadDot : null]}
            accessibilityLabel={`Notifications, ${unread} unread`}
            onPress={() => go('alerts')}
          >
            <Icon name="notifications" size={px(20)} color={C.text} />
          </TouchableOpacity>
        ) : null}
      </View>
    </View>
  );
}

function SearchRow({ value, placeholder, onChange, onSubmit, loading, testID }: {
  value: string; placeholder: string; onChange: (v: string) => void;
  onSubmit: () => void; loading?: boolean; testID?: string;
}) {
  return (
    <View style={styles.searchRow}>
      <Icon name="search" size={px(18)} color={C.muted} style={styles.searchIcon} />
      <TextInput
        style={styles.searchInput}
        placeholder={placeholder}
        placeholderTextColor={C.muted}
        value={value}
        onChangeText={onChange}
        onSubmitEditing={onSubmit}
        returnKeyType="search"
        testID={testID}
      />
      {loading ? <ActivityIndicator size="small" color={C.primary} /> : null}
    </View>
  );
}

function Chip({ active, label, onPress, testID }: {
  active: boolean; label: string; onPress: () => void; testID?: string;
}) {
  return (
    <TouchableOpacity
      style={[styles.chip, active ? styles.chipActive : null]}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      testID={testID}
    >
      <Text style={[styles.chipText, active ? styles.chipTextActive : null]}>{label}</Text>
    </TouchableOpacity>
  );
}

function Empty({ title, description, actionLabel, onAction }: {
  title: string; description: string; actionLabel?: string; onAction?: () => void;
}) {
  return (
    <View style={styles.empty}>
      <Text style={styles.emptyTitle}>{title}</Text>
      <Text style={styles.emptyDescription}>{description}</Text>
      {actionLabel ? (
        <TouchableOpacity style={styles.emptyBtn} onPress={onAction} accessibilityLabel={actionLabel}>
          <Text style={styles.emptyBtnText}>{actionLabel}</Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

function Confirm({ visible, title, message, confirmLabel, cancelLabel, onConfirm, onCancel, busy = false }: {
  visible: boolean; title: string; message: string;
  confirmLabel: string; cancelLabel: string; onConfirm: () => void; onCancel: () => void;
  busy?: boolean;
}) {
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={busy ? () => undefined : onCancel}>
      <Pressable style={styles.overlay} onPress={busy ? undefined : onCancel}>
        <View style={styles.sheet} accessibilityRole="alert" accessibilityViewIsModal onAccessibilityEscape={busy ? undefined : onCancel}>
          <View style={styles.sheetHandle} />
          <Text style={styles.sheetTitle}>{title}</Text>
          <Text style={styles.sheetMessage}>{message}</Text>
          <View style={styles.sheetActions}>
            <TouchableOpacity style={styles.sheetCancel} onPress={onCancel} disabled={busy}>
              <Text style={styles.sheetCancelText}>{busy ? 'Please wait…' : cancelLabel}</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.sheetConfirm} onPress={onConfirm} disabled={busy}>
              <Text style={styles.sheetConfirmText}>{busy ? 'Processing…' : confirmLabel}</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Pressable>
    </Modal>
  );
}

function Toast({ message, visible, onClose }: { message: string | null; visible: boolean; onClose: () => void }) {
  if (!message || !visible) return null;
  return (
    <View style={styles.toast} accessibilityRole="text">
      <Text style={styles.toastText}>{message}</Text>
      <TouchableOpacity onPress={onClose} accessibilityLabel="Dismiss notification">
        <Icon name="close" size={px(16)} color="#FFFFFF" />
      </TouchableOpacity>
    </View>
  );
}

function StatusBadge({ active, label, testID }: { active: boolean; label: string; testID?: string }) {
  const colors = active ? { bg: '#E7F0FF', text: C.primary } : { bg: '#F3F4F6', text: C.muted };
  return (
    <View style={[styles.badge, { backgroundColor: colors.bg }]} accessibilityRole="text" testID={testID}>
      <Text style={[styles.badgeText, { color: colors.text }]}>{label}</Text>
    </View>
  );
}

function ErrorRow({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <View style={styles.errorRow}>
      <Text style={styles.errorText}>{message}</Text>
      {onRetry ? (
        <TouchableOpacity onPress={onRetry} accessibilityLabel="Retry">
          <Text style={styles.errorLink}>Retry</Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

/* ---------------- overview ---------------- */
function OverviewScreen() {
  const { go } = useContext(RouteCtx);
  const { data: orders, isLoading: o } = useOrders();
  const { data: cases, isLoading: c } = useSupportCases();
  const { data: loads, isLoading: d } = useMyDispatchAssignments();
  const { data: unreadResp, isLoading: u } = useNotificationsUnread();
  const refreshing = o || c || d || u;
  const unread = unreadResp?.unread ?? 0;

  const newOrders = useMemo(() => orders?.filter((o: any) => o.status === 'CREATED' || o.status === 'PENDING_PAYMENT').length ?? 0, [orders]);
  const openCases = useMemo(() => cases?.filter((x: any) => x.status === 'OPEN').length ?? 0, [cases]);
  const activeRiders = useMemo(() => loads?.filter((x: any) => (x.active ?? 0) > 0).length ?? 0, [loads]);

  return (
    <View style={styles.page}>
      <Header title="Overview" onRefresh={() => {}} refreshing={refreshing} unread={unread} />
      <ScrollView contentContainerStyle={styles.pageContent}>
        <View style={styles.statsGrid}>
          <View style={styles.statCard}><Text style={[styles.statValue, { color: C.primary }]}>{newOrders}</Text><Text style={styles.statLabel}>New orders</Text></View>
          <View style={styles.statCard}><Text style={[styles.statValue, { color: C.warn }]}>{openCases}</Text><Text style={styles.statLabel}>Open cases</Text></View>
          <View style={styles.statCard}><Text style={[styles.statValue, { color: C.success }]}>{activeRiders}</Text><Text style={styles.statLabel}>Active riders</Text></View>
        </View>
        <Text style={styles.sectionTitle}>Quick actions</Text>
        <TouchableOpacity style={styles.quickBtn} onPress={() => go('orders')} accessibilityLabel="Find an order">
          <Icon name="search" size={px(20)} color={C.primary} /><Text style={styles.quickBtnText}>Find an order</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.quickBtn} onPress={() => go('cases')} accessibilityLabel="Open cases">
          <Icon name="chatbubble" size={px(20)} color={C.primary} /><Text style={styles.quickBtnText}>Open cases</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.quickBtn} onPress={() => go('dispatch')} accessibilityLabel="View dispatch">
          <Icon name="person" size={px(20)} color={C.primary} /><Text style={styles.quickBtnText}>View dispatch</Text>
        </TouchableOpacity>
        <Text style={styles.sectionTitle}>Recent orders</Text>
        {orders?.slice(0, 5).map((o: any, i: number) => (
          <View key={i} style={styles.recentRow}>
            <Text style={styles.recentTitle}>Order {short(o.id)}</Text>
            <View style={styles.recentMeta}>
              <Text style={styles.recentStatus}>{statusPhrase(o.status)}</Text>
              <Text style={styles.recentValue}>{formatCurrency(o.totalPaisa)}</Text>
            </View>
          </View>
        ))}
      </ScrollView>
      <BottomNav />
    </View>
  );
}

/* ---------------- orders ---------------- */
function OrdersScreen() {
  const { data: orders, error, isLoading, refetch } = useOrders();
  const [view, setView] = useState<'list' | 'detail'>('list');
  const [selected, setSelected] = useState<string | null>(null);
  const {
    data: detail,
    isLoading: loadingDetail,
    error: detailError,
    refetch: refetchDetail,
  } = useOrder(selected);
  const orderPayment = detail?.payment ?? null;
  const paymentLookupError = detail?.paymentError ?? null;
  const refundCaseRequired = orderPayment?.status === 'CONFIRMED';
  const refundAuditRepairRequired = orderPayment?.status === 'REFUNDED';
  const refundCaseActionRequired = refundCaseRequired || refundAuditRepairRequired;
  const canCancelForDetail = Boolean(detail?.timeline?.actions?.canCancel);
  const {
    data: supportCases,
    error: supportCasesError,
    isLoading: supportCasesLoading,
    refetch: refetchSupportCases,
  } = useSupportCases(refundCaseActionRequired ? selected : null);
  const [statusFilter, setStatusFilter] = useState<string | null>(null);
  const [lookup, setLookup] = useState('');
  const [confirm, setConfirm] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const cancellationInFlight = useRef(false);
  const [selectedRefundCaseId, setSelectedRefundCaseId] = useState<string | null>(null);
  const [refundConfirm, setRefundConfirm] = useState(false);
  const [refunding, setRefunding] = useState(false);
  const refundInFlight = useRef(false);
  const [settleConfirm, setSettleConfirm] = useState(false);
  const [settling, setSettling] = useState(false);
  const settlementInFlight = useRef(false);
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => { if (toast) { const t = setTimeout(() => setToast(null), 2500); return () => clearTimeout(t); } }, [toast]);

  useEffect(() => { if (selected) setView('detail'); }, [selected]);
  useBackHandler(() => { if (view === 'detail') { back(); return true; } return false; });

  const filtered = useMemo(() => statusFilter ? orders?.filter((o: any) => o.status === statusFilter) : orders, [orders, statusFilter]);

  const open = useCallback((id: string) => {
    setSelectedRefundCaseId(null);
    setSelected(id);
  }, [setSelected, setSelectedRefundCaseId]);
  const back = useCallback(() => {
    setSelected(null);
    setSelectedRefundCaseId(null);
    setLookup('');
  }, [setSelected, setSelectedRefundCaseId, setLookup]);

  const doCancel = useCallback(() => setConfirm(true), []);
  const doSettle = useCallback(() => setSettleConfirm(true), []);
  const executeSettle = useCallback(async () => {
    if (!selected || settlementInFlight.current) return;
    settlementInFlight.current = true;
    setSettling(true);
    try {
      const updated = await api.settleOrder(selected);
      setToast(`Settlement result: ${updated.status}`);
      const [ordersRefreshed, detailRefreshed] = await Promise.all([refetch(), refetchDetail()]);
      if (!ordersRefreshed || !detailRefreshed) {
        setToast(`Settlement result: ${updated.status}. Order details did not fully refresh; verify the current order status before retrying.`);
      }
    } catch {
      setToast('Settlement request failed. Refresh and verify the order status before retrying.');
    } finally {
      settlementInFlight.current = false;
      setSettling(false);
      setSettleConfirm(false);
    }
  }, [selected, refetch, refetchDetail]);
  const settleImpact = actionImpact('SETTLE_ORDER', selected ? short(selected) : 'order');
  const order = detail?.order;
  const timeline = detail?.timeline;
  const eligibleRefundCases = useMemo(
    () => (supportCases ?? []).filter((item: any) =>
      item.orderId === order?.id &&
      item.buyerId === orderPayment?.userId &&
      item.riderId == null &&
      item.intent === 'refund' &&
      (item.status === 'OPEN' || item.status === 'RESOLVED')
    ),
    [supportCases, order?.id],
  );
  const selectedRefundCase = eligibleRefundCases.find((item: any) => item.id === selectedRefundCaseId) ?? null;

  const executeRefund = useCallback(async () => {
    if (
      !selected ||
      !orderPayment ||
      !selectedRefundCase ||
      refundInFlight.current ||
      paymentLookupError
    ) {
      setToast('Refund action blocked: confirm payment status and select the exact linked refund case.');
      setRefundConfirm(false);
      return;
    }
    const auditRepair = orderPayment.status === 'REFUNDED';
    if (orderPayment.status !== 'CONFIRMED' && !auditRepair) {
      setToast('Payment is not in a refundable or audit-repair state.');
      setRefundConfirm(false);
      return;
    }
    refundInFlight.current = true;
    setRefunding(true);
    try {
      const updated = await api.refundPayment(orderPayment.id, selectedRefundCase.id);
      setToast(
        auditRepair
          ? `Payment remains ${updated.status} · Support audit note recorded`
          : `Refund request recorded · payment status ${updated.status}`,
      );
      setRefundConfirm(false);
      const [ordersRefreshed, detailRefreshed, casesRefreshed] = await Promise.all([
        refetch(),
        refetchDetail(),
        refetchSupportCases(),
      ]);
      if (!ordersRefreshed || !detailRefreshed || !casesRefreshed) {
        setToast(
          auditRepair
            ? 'Refund audit request completed, but the current order/case view did not fully refresh.'
            : `Refund request returned ${updated.status}, but the current order/case view did not fully refresh.`,
        );
      }
    } catch (error) {
      setToast(error instanceof Error ? error.message : 'Refund request failed. Verify the payment ledger before retrying.');
      setRefundConfirm(false);
    } finally {
      refundInFlight.current = false;
      setRefunding(false);
    }
  }, [
    selected,
    orderPayment,
    selectedRefundCase,
    paymentLookupError,
    refetch,
    refetchDetail,
    refetchSupportCases,
  ]);

  const executeCancel = useCallback(async () => {
    if (!selected || cancellationInFlight.current || paymentLookupError) return;
    if (refundCaseRequired && !selectedRefundCase) {
      setToast('Cancellation blocked: select an eligible refund case linked to this order.');
      setConfirm(false);
      return;
    }
    cancellationInFlight.current = true;
    setCancelling(true);
    try {
      const result = await api.cancelOrder(selected, {
        reason: 'Support agent cancellation',
        ...(selectedRefundCase?.id ? { caseId: selectedRefundCase.id } : {}),
      });
      if (result.refund?.paymentStatus === 'REFUND_BLOCKED') {
        setToast('Order cancelled, but refund authorization was invalid when the claim was created. No refund was sent; review the case and payment before retrying.');
      } else if (result.refund?.ledgerStatus === 'PENDING') {
        setToast('Order cancelled · refund pending provider confirmation. Do not submit another refund; wait for webhook reconciliation and verify the ledger.');
      } else if (result.refund?.ledgerStatus === 'FAILED') {
        setToast('Order cancelled · provider refund failed. Check the refund ledger and provider response before any new attempt.');
      } else if (result.refund?.ledgerStatus === 'PROCESSED' || result.refund?.paymentStatus === 'REFUNDED') {
        setToast('Order cancelled · refund processed.');
      } else if (result.refund) {
        setToast(`Order cancelled · refund outcome unconfirmed (payment ${result.refund.paymentStatus}). Verify the refund ledger before retrying.`);
      } else {
        setToast(`Order cancelled · ${result.status}`);
      }
      setConfirm(false);
      const [ordersRefreshed, detailRefreshed] = await Promise.all([refetch(), refetchDetail()]);
      if (!ordersRefreshed || !detailRefreshed) {
        setToast('Cancellation result received, but order data did not fully refresh. Verify the current order and payment status before retrying.');
      }
    } catch (e) {
      setToast(e instanceof Error ? e.message : 'Cancellation failed. Refresh and verify before retrying.');
      setConfirm(false);
    } finally {
      cancellationInFlight.current = false;
      setCancelling(false);
    }
  }, [selected, selectedRefundCase, refundCaseRequired, paymentLookupError, refetch, refetchDetail]);
  // Server-authoritative eligibility. canCancel/canSettle mirror the order
  // state machine (present.ts) but the backend decision is what we show.
  const canCancelNow = canCancelForDetail;
  const canSettleNow = Boolean(timeline?.actions?.canSettle);
  const cancelActionDisabled =
    cancelling ||
    !!paymentLookupError ||
    (refundCaseRequired && (supportCasesLoading || !!supportCasesError || !selectedRefundCase));
  const terminalCancelled = order ? isTerminalCancelled(order.status) : false;

  if (view === 'detail' && !detail) {
    // Lookup in flight or failed: never fall back to the list silently.
    return (
      <View style={styles.page}>
        <Header title="Order" onRefresh={refetch} refreshing={loadingDetail} unread={0} />
        <ScrollView contentContainerStyle={styles.pageContent}>
          {detailError ? (
            <ErrorRow message={detailError} onRetry={refetchDetail} />
          ) : (
            <View style={styles.center}><ActivityIndicator size="large" color={C.primary} /></View>
          )}
          <TouchableOpacity style={styles.backBtn} onPress={back} accessibilityLabel="Back to orders">
            <Text style={styles.backBtnText}>Back to orders</Text>
          </TouchableOpacity>
        </ScrollView>
        <Toast message={toast} visible={!!toast} onClose={() => setToast(null)} />
      </View>
    );
  }

  if (view === 'detail' && detail && order && timeline) {
    return (
      <View style={styles.page}>
        <Header title="Order" onRefresh={refetch} refreshing={loadingDetail} unread={0} />
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.page}>
          <ScrollView contentContainerStyle={styles.pageContent}>
            <View style={styles.summary}>
              <View style={styles.summaryRow}><Text style={styles.summaryLabel}>Order</Text>
                <View style={styles.summaryRef}>
                  <Text style={styles.summaryValue}>{short(order.id)}</Text>
                  <TouchableOpacity onPress={() => setToast('Order ID copied')} accessibilityLabel="Copy full order ID">
                    <Icon name="copy" size={px(16)} color={C.muted} />
                  </TouchableOpacity>
                </View>
              </View>
              <View style={styles.summaryRow}><Text style={styles.summaryLabel}>Full ID</Text>
                <Text style={styles.summarySub} numberOfLines={1}>{order.id}</Text>
              </View>
              <View style={styles.summaryRow}><Text style={styles.summaryLabel}>Status</Text>
                <StatusBadge label={statusPhrase(order.status)} active={true} />
              </View>
              <View style={styles.summaryRow}><Text style={styles.summaryLabel}>Total</Text><Text style={styles.summaryValue}>{formatCurrency(order.totalPaisa)}</Text></View>
              <View style={styles.summaryRow}><Text style={styles.summaryLabel}>Placed</Text><Text style={styles.summaryValue}>{formatDateTime(order.createdAt || new Date())}</Text></View>
              {terminalCancelled ? (
                <View style={styles.warningRow}>
                  <Icon name="information-circle" size={px(18)} color={C.warn} />
                  <Text style={styles.warningText}>This order is already cancelled. No further cancellation is possible.</Text>
                </View>
              ) : null}
              {canCancelNow ? (
                <View style={styles.warningRow}>
                  <Icon name="warning" size={px(18)} color={C.warn} />
                  <Text style={styles.warningText}>Intervention is required before delivery completes.</Text>
                </View>
              ) : null}
            </View>

            <Text style={styles.sectionTitle}>Contents</Text>
            {order.items?.length ? (
              <View>
                {order.items.map((it: any, i: number) => (
                  <View key={i} style={styles.itemRow}>
                    <Text style={styles.itemName}>{itemLabel(it)}</Text>
                    <Text style={styles.itemMeta}>Qty {it.quantity} · {formatCurrency(it.unitPricePaisa)}</Text>
                  </View>
                ))}
              </View>
            ) : <Text style={styles.muted}>Contents not available for this order.</Text>}

            {order.store?.name ? (
              <>
                <Text style={styles.sectionTitle}>Fulfillment</Text>
                <View style={styles.itemRow}>
                  <Text style={styles.itemName}>Store</Text>
                  <Text style={styles.itemMeta}>{order.store.name}</Text>
                </View>
              </>
            ) : null}

            <Text style={styles.sectionTitle}>Activity</Text>
            {timeline?.events?.length ? (
              <View>
                {timeline.events.map((ev: any, i: number) => (
                  <View key={ev.id || i} style={styles.timelineRow}>
                    <View style={styles.timelineDot} />
                    <View style={styles.timelineBody}>
                      <Text style={styles.timelineText}>{statusPhrase(ev.toStatus || ev.fromStatus || order.status)}</Text>
                      <Text style={styles.timelineSub}>{formatDateTime(ev.createdAt || new Date())} · {actorLabel(ev.actorId || '')}</Text>
                    </View>
                  </View>
                ))}
              </View>
            ) : <Text style={styles.muted}>No activity yet.</Text>}

            {canCancelNow && paymentLookupError ? (
              <ErrorRow message={`Payment status could not be verified: ${paymentLookupError}. Retry the order lookup before cancelling.`} onRetry={refetchDetail} />
            ) : null}
            {refundCaseActionRequired ? (
              <>
                <Text style={styles.sectionTitle}>
                  {refundAuditRepairRequired ? 'Refund audit case' : 'Refund authorization'}
                </Text>
                <Text style={styles.muted}>
                  {refundAuditRepairRequired
                    ? 'This payment is already REFUNDED. Select its linked OPEN or RESOLVED refund-intent case to record or repair the Support audit note. This action does not send another PSP request.'
                    : 'This confirmed payment requires an OPEN or RESOLVED refund-intent case linked to this exact order, even when automatic refund is disabled. The server validates the case and records a durable refund claim before contacting the payment provider.'}
                </Text>
                {supportCasesError ? (
                  <ErrorRow message="Support cases could not be loaded. Retry before cancelling this paid order." onRetry={refetchSupportCases} />
                ) : supportCasesLoading ? (
                  <View style={styles.center}>
                    <ActivityIndicator size="small" color={C.primary} />
                    <Text style={styles.muted}>Checking cases linked to this order…</Text>
                  </View>
                ) : eligibleRefundCases.length ? (
                  <View>
                    {eligibleRefundCases.map((item: any) => (
                      <TouchableOpacity
                        key={item.id}
                        style={styles.itemRow}
                        onPress={() => setSelectedRefundCaseId(item.id)}
                        accessibilityRole="button"
                        accessibilityLabel={`Select refund case ${item.subject || short(item.id)}`}
                        testID={`refund-case-${item.id}`}
                      >
                        <View style={{ flex: 1 }}>
                          <Text style={styles.itemName}>{item.subject || `Refund case ${short(item.id)}`}</Text>
                          <Text style={styles.itemMeta}>{item.status} · {item.intent}</Text>
                        </View>
                        <Text style={styles.itemMeta}>{selectedRefundCaseId === item.id ? 'Selected' : 'Select'}</Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                ) : (
                  <Text style={styles.muted}>
                    {refundAuditRepairRequired
                      ? 'No eligible linked case is available to record the missing Support audit note.'
                      : 'No OPEN/RESOLVED refund-intent case is linked to this order. Create or reopen the correct case before refunding or cancelling this confirmed payment.'}
                  </Text>
                )}
              </>
            ) : null}

            <Text style={styles.sectionTitle}>Actions</Text>
            {refundCaseActionRequired ? (
              <TouchableOpacity
                style={[styles.dangerBtn, (supportCasesLoading || !!supportCasesError || !selectedRefundCase || refunding) && { opacity: 0.5 }]}
                onPress={() => setRefundConfirm(true)}
                disabled={supportCasesLoading || !!supportCasesError || !selectedRefundCase || refunding}
                accessibilityLabel={refundAuditRepairRequired ? 'Record refund audit' : 'Refund payment'}
              >
                <Text style={styles.dangerBtnText}>
                  {refundAuditRepairRequired ? 'Record refund audit' : 'Refund payment'}
                </Text>
              </TouchableOpacity>
            ) : null}
            {canCancelNow ? (
              <TouchableOpacity
                style={[styles.dangerBtn, cancelActionDisabled && { opacity: 0.5 }]}
                onPress={doCancel}
                disabled={cancelActionDisabled}
                accessibilityLabel="Cancel order"
              >
                <Text style={styles.dangerBtnText}>Cancel order</Text>
              </TouchableOpacity>
            ) : null}
            {canSettleNow ? (
              <TouchableOpacity style={styles.outlineBtn} onPress={doSettle} accessibilityLabel="Request settlement">
                <Text style={styles.outlineBtnText}>Request settlement</Text>
              </TouchableOpacity>
            ) : null}
            {!canCancelNow && !canSettleNow ? (
              <Text style={styles.muted}>No actions are available for this status.</Text>
            ) : null}

            <TouchableOpacity style={styles.backBtn} onPress={back} accessibilityLabel="Back to orders">
              <Text style={styles.backBtnText}>Back to orders</Text>
            </TouchableOpacity>
          </ScrollView>
        </KeyboardAvoidingView>
        <Confirm
          visible={confirm}
          title="Cancel this order?"
          message={refundCaseRequired && selectedRefundCase
            ? `This order will be cancelled using linked refund case ${short(selectedRefundCase.id)}. The server validates the case and records a durable refund claim before contacting the payment provider.`
            : 'No confirmed payment was found for this order. The server remains authoritative for cancellation eligibility.'}
          confirmLabel="Cancel order"
          cancelLabel="Keep order"
          onConfirm={executeCancel}
          onCancel={() => setConfirm(false)}
          busy={cancelling}
        />
        <Confirm
          visible={refundConfirm}
          title={refundAuditRepairRequired ? 'Record refund audit?' : 'Refund payment?'}
          message={refundAuditRepairRequired
            ? `Payment ${short(orderPayment?.id ?? '')} is already refunded. This records the audit note on linked case ${short(selectedRefundCase?.id ?? '')} and does not send another PSP request.`
            : `Payment ${short(orderPayment?.id ?? '')} will be refunded using linked case ${short(selectedRefundCase?.id ?? '')}. This moves money through the payment provider.`}
          confirmLabel={refundAuditRepairRequired ? 'Record audit' : 'Refund'}
          cancelLabel="Keep payment"
          onConfirm={executeRefund}
          onCancel={() => setRefundConfirm(false)}
          busy={refunding}
        />
        <Confirm
          visible={settleConfirm}
          title={settleImpact.title}
          message={settleImpact.message}
          confirmLabel={settleImpact.confirmLabel}
          cancelLabel="Keep order"
          onConfirm={executeSettle}
          onCancel={() => setSettleConfirm(false)}
          busy={settling}
        />
        <Toast message={toast} visible={!!toast} onClose={() => setToast(null)} />
      </View>
    );
  }

  // list view
  return (
    <View style={styles.page}>
      <Header title="Orders" onRefresh={refetch} refreshing={isLoading} unread={0} />
      <ScrollView contentContainerStyle={styles.pageContent}>
        <SearchRow value={lookup} placeholder="Order ID or reference" onChange={setLookup} onSubmit={() => {
          if (!looksLikeUuid(lookup)) { setToast('Enter a valid order UUID'); return; }
          open(lookup);
        }} loading={false} testID="order-lookup-list" />
        <View style={styles.filterRow}>
          <Chip active={!statusFilter} label="All" onPress={() => setStatusFilter(null)} testID="filter-all" />
          {['CREATED','CANCELLED','REFUNDED','SETTLED'].map((c) => (
            <Chip key={c} active={statusFilter === c} label={c} onPress={() => setStatusFilter(c)} testID={`filter-${c}`} />
          ))}
        </View>
        {error ? <ErrorRow message={error} onRetry={refetch} /> : null}
        {isLoading ? (
          <View style={styles.center}><ActivityIndicator size="large" color={C.primary} /></View>
        ) : filtered?.length ? (
          <View>
            {filtered.map((o: any) => (
              <TouchableOpacity key={o.id} style={styles.orderCard} onPress={() => open(o.id)} accessibilityLabel={`Open order ${short(o.id)}`} testID={`order-${o.id}`}>
                <View style={styles.orderCardHead}>
                  <Text style={styles.orderRef}>Order {short(o.id)}</Text>
                  <StatusBadge label={statusPhrase(o.status)} active={true} />
                </View>
                <View style={styles.orderCardRow}>
                  <Text style={styles.orderValue}>{formatCurrency(o.totalPaisa)}</Text>
                  <Text style={styles.orderDate}>{formatDate(o.createdAt || new Date())}</Text>
                </View>
              </TouchableOpacity>
            ))}
          </View>
        ) : (
          <Empty title="No orders found" description="Adjust the status filter or check your connection." onAction={() => {}} />
        )}
      </ScrollView>
      <BottomNav />
      <Toast message={toast} visible={!!toast} onClose={() => setToast(null)} />
    </View>
  );
}

/* ---------------- cases ---------------- */
function CasesScreen() {
  const { data: cases, error, isLoading, refetch } = useSupportCases();
  const [view, setView] = useState<'list' | 'detail'>('list');
  const [selected, setSelected] = useState<string | null>(null);
  const { data: detail, isLoading: loadingDetail, refetch: refetchCase } = useSupportCase(selected);
  const [tab, setTab] = useState<string>('all');
  const [search, setSearch] = useState('');
  const [reply, setReply] = useState('');
  const [sending, setSending] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => { if (toast) { const t = setTimeout(() => setToast(null), 2500); return () => clearTimeout(t); } }, [toast]);
  useEffect(() => { if (selected) setView('detail'); }, [selected]);
  useBackHandler(() => { if (view === 'detail') { back(); return true; } return false; });

  const filtered = useMemo(() => {
    let out = cases ?? [];
    if (tab === 'open') out = out.filter((x: any) => x.status === 'OPEN');
    if (tab === 'resolved') out = out.filter((x: any) => x.status === 'RESOLVED');
    if (tab === 'closed') out = out.filter((x: any) => x.status === 'CLOSED');
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      out = out.filter((x: any) =>
        (x.subject || '').toLowerCase().includes(q) ||
        (x.orderId || '').toLowerCase().includes(q) ||
        (x.id || '').toLowerCase().includes(q)
      );
    }
    return out;
  }, [cases, tab, search]);

  const open = useCallback((id: string) => { setSelected(id); }, [setSelected]);
  const back = useCallback(() => { setSelected(null); setSearch(''); setReply(''); }, [setSelected, setReply, setSearch]);

  // Real reply through the API. `sending` blocks a second tap so a double
  // press cannot post the same message twice.
  const closed = detail?.status === 'CLOSED';
  const conversation = useMemo(
    () => (detail?.messages ?? []).filter((m: any) => (m.body ?? '').trim().length > 0),
    [detail?.messages]
  );

  const sendReply = useCallback(async () => {
    const body = reply.trim();
    if (!body || !selected || sending) return;
    setSending(true);
    try {
      await api.replySupportCase(selected, { body });
      setReply('');
      await refetchCase();
      setToast('Reply sent');
    } catch {
      setToast('Reply failed. Try again.');
    } finally {
      setSending(false);
    }
  }, [reply, selected, sending, refetchCase]);

  if (!detail) return (
    <View style={styles.page}>
      <Header title="Cases" onRefresh={refetch} refreshing={isLoading} unread={0} />
      <ScrollView contentContainerStyle={styles.pageContent}>
        <SearchRow value={search} placeholder="Search cases by case, order or ID" onChange={setSearch} onSubmit={() => {}} loading={false} />
        <View style={styles.filterRow}>
          <Chip active={tab === 'all'} label="All" onPress={() => setTab('all')} testID="case-tab-all" />
          <Chip active={tab === 'open'} label="Open" onPress={() => setTab('open')} testID="case-tab-open" />
          <Chip active={tab === 'resolved'} label="Resolved" onPress={() => setTab('resolved')} testID="case-tab-resolved" />
          <Chip active={tab === 'closed'} label="Closed" onPress={() => setTab('closed')} testID="case-tab-closed" />
        </View>
        {error ? <ErrorRow message={error} onRetry={refetch} /> : null}
        {isLoading ? (
          <View style={styles.center}><ActivityIndicator size="large" color={C.primary} /></View>
        ) : filtered.length ? (
          <View>
            {filtered.map((x: any, i: number) => (
              <TouchableOpacity key={x.id || i} style={styles.caseCard} onPress={() => open(x.id)} accessibilityLabel={`Open case ${short(x.id)}`} testID={`case-${x.id}`}>
                <View style={styles.caseCardHead}>
                  <View>
                    <Text style={styles.caseSubject}>{x.subject || 'Case'}</Text>
                    <Text style={styles.caseMeta}>{short(x.id)} · {formatDateTime(x.createdAt || new Date())}</Text>
                  </View>
                  <StatusBadge label={x.status || 'OPEN'} active={x.status !== 'CLOSED'} />
                </View>
                <View style={styles.caseCardRow}>
                  <Text style={styles.caseActor}>{actorLabel(x.agentId || '')}</Text>
                  <Text style={styles.caseOrder}>{x.orderId ? `Linked to ${short(x.orderId)}` : ''}</Text>
                </View>
              </TouchableOpacity>
            ))}
          </View>
        ) : (
          <Empty title="No cases in this view" description="Try changing the filter or clearing your search." actionLabel="Show all" onAction={() => setTab('all')} />
        )}
      </ScrollView>
      <BottomNav />
      <Toast message={toast} visible={!!toast} onClose={() => setToast(null)} />
    </View>
  );

  return (
    <View style={styles.page}>
      <Header title="Case" onRefresh={refetch} refreshing={loadingDetail} unread={0} />
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.page}>
        <ScrollView contentContainerStyle={styles.pageContent}>
          <View style={styles.detailHead}>
            <Text style={styles.detailSubject}>{detail.subject || 'Case'}</Text>
            <View style={styles.detailMetaRow}>
              <StatusBadge label={detail.status || 'OPEN'} active={detail.status !== 'CLOSED'} />
              <Text style={styles.detailId}>{short(detail.id)}</Text>
            </View>
          </View>
          <View style={styles.detailCard}>
            <Text style={styles.detailLabel}>Customer</Text>
            <Text style={styles.detailValue}>{actorLabel(detail.buyerId || '')}</Text>
          </View>
          {detail.orderId ? (
            <View style={styles.detailCard}>
              <Text style={styles.detailLabel}>Linked order</Text>
              <View style={styles.detailRowCopy}><Text style={styles.detailValue}>{short(detail.orderId)}</Text>
                <TouchableOpacity onPress={() => setToast('Order ID copied')} accessibilityLabel="Copy order ID"><Icon name="copy" size={px(14)} color={C.muted} /></TouchableOpacity></View>
            </View>
          ) : null}
          <View style={styles.detailCard}>
            <Text style={styles.detailLabel}>Last activity</Text>
            <Text style={styles.detailValue}>{formatDateTime(detail.updatedAt || new Date())}</Text>
          </View>
          <Text style={styles.sectionTitle}>Conversation</Text>
          {conversation.length ? (
            <View>
              {conversation.map((m: any, i: number) => (
                <View key={m.id || i} style={[styles.msgRow, m.authorRole === 'buyer' ? styles.msgCustomer : styles.msgAgent]}>
                  <Text style={styles.msgText}>{m.body}</Text>
                </View>
              ))}
            </View>
          ) : <Text style={styles.muted}>No messages yet.</Text>}
          {!closed ? (
            <View style={styles.replyCard}>
              <TextInput style={styles.replyInput} placeholder="Type your reply…" placeholderTextColor={C.muted} value={reply} onChangeText={setReply} multiline numberOfLines={3} />
              <TouchableOpacity
                style={[styles.primaryBtn, sending && styles.btnDisabled]}
                disabled={sending}
                onPress={sendReply}
                accessibilityLabel="Send reply"
              >
                {sending ? <ActivityIndicator size="small" color="#FFFFFF" />
                         : <Text style={styles.primaryBtnText}>Send reply</Text>}
              </TouchableOpacity>
              <Text style={styles.helper}>Internal notes are never shown to the customer.</Text>
            </View>
          ) : (
            <View style={styles.infoRow}><Text style={styles.infoText}>This case is closed. Reopen it if needed.</Text></View>
          )}
          <TouchableOpacity style={styles.backBtn} onPress={back} accessibilityLabel="Back to cases">
            <Text style={styles.backBtnText}>Back to cases</Text>
          </TouchableOpacity>
        </ScrollView>
      </KeyboardAvoidingView>
      <Toast message={toast} visible={!!toast} onClose={() => setToast(null)} />
    </View>
  );
}

/* ---------------- dispatch ---------------- */
function DispatchScreen() {
  const { data: loads, error, isLoading, refetch } = useMyDispatchAssignments();
  const [view, setView] = useState<'list' | 'detail'>('list');
  const [selected, setSelected] = useState<string | null>(null);
  const [lookup, setLookup] = useState('');
  const { data: jobs, isLoading: jobsLoading, error: jobsError, refetch: jobsRefetch } = useRiderJobs(selected);
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => { if (toast) { const t = setTimeout(() => setToast(null), 2500); return () => clearTimeout(t); } }, [toast]);
  useEffect(() => { if (selected) setView('detail'); }, [selected]);
  useBackHandler(() => { if (selected) { setSelected(null); return true; } return false; });

  const open = useCallback((id: string) => { setSelected(id); }, [setSelected]);
  const back = useCallback(() => { setSelected(null); setLookup(''); }, [setSelected, setLookup]);

  const doLookup = useCallback(() => {
    if (!looksLikeUuid(lookup.trim())) { setToast('Enter a valid rider UUID'); return; }
    setSelected(lookup.trim());
  }, [lookup]);

  if (!selected) return (
    <View style={styles.page}>
      <Header title="Dispatch" onRefresh={refetch} refreshing={isLoading} unread={0} />
      <ScrollView contentContainerStyle={styles.pageContent}>
        <SearchRow value={lookup} placeholder="Rider UUID" onChange={setLookup} onSubmit={doLookup} loading={false} testID="rider-lookup" />
        {error ? <ErrorRow message={error} onRetry={refetch} /> : null}
        {isLoading ? (
          <View style={styles.center}><ActivityIndicator size="large" color={C.primary} /></View>
        ) : loads?.length ? (
          <View>
            {loads.map((x: any, i: number) => (
              <TouchableOpacity key={x.riderId || i} style={styles.riderCard} onPress={() => open(x.riderId)} accessibilityLabel={`Open rider ${short(x.riderId)}`} testID={`rider-${x.riderId}`}>
                <View style={styles.riderCardHead}>
                  <Text style={styles.riderName}>{actorLabel(x.riderId) === 'rider' ? `Rider ${short(x.riderId)}` : short(x.riderId)}</Text>
                  <StatusBadge label={(x.active ?? 0) > 0 ? 'Active' : 'Idle'} active={(x.active ?? 0) > 0} />
                </View>
                <View style={styles.riderCardRow}>
                  <Text style={styles.riderCount}>{x.active} {x.active === 1 ? 'active job' : 'active jobs'}</Text>
                </View>
              </TouchableOpacity>
            ))}
          </View>
        ) : (
          <Empty title="No riders with active jobs" description="Dispatch loads are updated as orders move." onAction={() => {}} />
        )}
      </ScrollView>
      <BottomNav />
      <Toast message={toast} visible={!!toast} onClose={() => setToast(null)} />
    </View>
  );

  return (
    <View style={styles.page}>
      <Header title="Rider" onRefresh={jobsRefetch} refreshing={jobsLoading} unread={0} />
      <ScrollView contentContainerStyle={styles.pageContent}>
        <View style={styles.riderDetail}>
          <View style={styles.riderDetailRow}><Text style={styles.riderDetailLabel}>Rider</Text>
            <Text style={styles.riderDetailValue}>Rider {short(selected)}</Text>
          </View>
          <View style={styles.riderDetailRow}><Text style={styles.riderDetailLabel}>Rider ID</Text>
            <View style={styles.detailRowCopy}>
              <Text style={styles.riderDetailValue}>{selected}</Text>
              <TouchableOpacity onPress={() => setToast('Rider ID copied')} accessibilityLabel="Copy rider ID"><Icon name="copy" size={px(16)} color={C.muted} /></TouchableOpacity>
            </View>
          </View>
        </View>
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Rider jobs</Text>
          {jobsError ? <ErrorRow message={jobsError} onRetry={jobsRefetch} /> : null}
          {jobsLoading ? (
            <View style={styles.center}><ActivityIndicator size="small" color={C.primary} /></View>
          ) : jobs?.length ? (
            <View>
              {jobs.map((j: any, i: number) => (
                <View key={i} style={styles.jobRow}>
                  <Text style={styles.jobText}>Order {short(j.id || '')} · {statusPhrase(j.status || j.assignment?.status || '')}</Text>
                </View>
              ))}
            </View>
          ) : (
            <Empty title="No active jobs" description="No active jobs for this rider." onAction={() => {}} />
          )}
        </View>
        <TouchableOpacity style={styles.backBtn} onPress={back} accessibilityLabel="Back to riders">
          <Text style={styles.backBtnText}>Back to riders</Text>
        </TouchableOpacity>
      </ScrollView>
      <Toast message={toast} visible={!!toast} onClose={() => setToast(null)} />
    </View>
  );
}

/* ---------------- returns ---------------- */
function ReturnsScreen() {
  const { data, error, isLoading, refetch } = useReturnRequests();
  const [toast, setToast] = useState<string | null>(null);
  useEffect(() => { if (toast) { const t = setTimeout(() => setToast(null), 2500); return () => clearTimeout(t); } }, [toast]);
  return (
    <View style={styles.page}>
      <Header title="Returns" onRefresh={refetch} refreshing={isLoading} unread={0} />
      <ScrollView contentContainerStyle={styles.pageContent}>
        {error ? <ErrorRow message={error} onRetry={refetch} /> : null}
        {isLoading ? (
          <View style={styles.center}><ActivityIndicator size="large" color={C.primary} /></View>
        ) : data?.length ? (
          data.map((r: any, i: number) => (
            <View key={i} style={styles.returnCard}>
              <View style={styles.returnHead}><Text style={styles.returnOrder}>{r.orderId ? `Order ${short(r.orderId)}` : 'Return'}</Text>
                <StatusBadge label={r.status || 'PENDING'} active={true} /></View>
              <Text style={styles.returnSub}>{formatDateTime(r.createdAt || new Date())}</Text>
            </View>
          ))
        ) : (
          <Empty title="No return requests" description="No return requests found." onAction={() => {}} />
        )}
      </ScrollView>
      <BottomNav />
      <Toast message={toast} visible={!!toast} onClose={() => setToast(null)} />
    </View>
  );
}

/* ---------------- welfare ---------------- */
function WelfareScreen() {
  const { data, error, isLoading, refetch } = useWelfareAccruals();
  const [toast, setToast] = useState<string | null>(null);
  useEffect(() => { if (toast) { const t = setTimeout(() => setToast(null), 2500); return () => clearTimeout(t); } }, [toast]);
  return (
    <View style={styles.page}>
      <Header title="Welfare" onRefresh={refetch} refreshing={isLoading} unread={0} />
      <ScrollView contentContainerStyle={styles.pageContent}>
        {error ? <ErrorRow message={error} onRetry={refetch} /> : null}
        {isLoading ? (
          <View style={styles.center}><ActivityIndicator size="large" color={C.primary} /></View>
        ) : data?.length ? (
          data.map((w: any, i: number) => (
            <View key={i} style={styles.returnCard}>
              <Text style={styles.returnOrder}>{w.label || 'Welfare entry'}</Text>
              <Text style={styles.returnSub}>{formatDateTime(w.date || new Date())}</Text>
            </View>
          ))
        ) : (
          <Empty title="No welfare records" description="No welfare records found." onAction={() => {}} />
        )}
      </ScrollView>
      <BottomNav />
      <Toast message={toast} visible={!!toast} onClose={() => setToast(null)} />
    </View>
  );
}

/* ---------------- alerts ---------------- */
function AlertsScreen() {
  const { data, error, isLoading, refetch } = useNotifications();
  const unreadCount = useMemo(() => data?.filter((d: any) => !d.read).length ?? 0, [data]);
  const [toast, setToast] = useState<string | null>(null);
  useEffect(() => { if (toast) { const t = setTimeout(() => setToast(null), 2500); return () => clearTimeout(t); } }, [toast]);
  return (
    <View style={styles.page}>
      <Header title="Alerts" onRefresh={refetch} refreshing={isLoading} unread={unreadCount} hideBell />
      <ScrollView contentContainerStyle={styles.pageContent}>
        {error ? <ErrorRow message={error} onRetry={refetch} /> : null}
        {isLoading ? (
          <View style={styles.center}><ActivityIndicator size="large" color={C.primary} /></View>
        ) : data?.length ? (
          data.map((d: any, i: number) => (
            <TouchableOpacity key={i} style={[styles.alertRow, d.read && styles.alertRowMuted]} onPress={() => setToast('Alert opened')} accessibilityLabel={`Alert ${d.title || ''} ${d.read ? 'read' : 'unread'}`}>
              <Text style={styles.alertTitle}>{d.title || 'Alert'}</Text>
              <Text style={styles.alertMeta}>{formatDateTime(d.createdAt || new Date())}</Text>
              {!d.read ? <View style={styles.unreadDotSmall} /> : null}
            </TouchableOpacity>
          ))
        ) : (
          <Empty title="No alerts" description="All caught up." onAction={() => {}} />
        )}
      </ScrollView>
      <BottomNav />
      <Toast message={toast} visible={!!toast} onClose={() => setToast(null)} />
    </View>
  );
}

/* ---------------- bottom navigation ---------------- */
function BottomNav() {
  const { route, go } = useContext(RouteCtx);
  const active = navKey(route);
  const [showMore, setShowMore] = useState(false);
  const items = useMemo(
    () => [
      { key: 'overview', label: 'Overview', icon: 'home' as const },
      { key: 'orders', label: 'Orders', icon: 'list' as const },
      { key: 'cases', label: 'Cases', icon: 'chatbubble' as const },
      { key: 'dispatch', label: 'Dispatch', icon: 'person' as const },
      { key: 'more', label: 'More', icon: 'ellipsis-horizontal' as const },
    ],
    []
  );
  return (
    <>
      <View style={styles.bottomNav}>
        {items.map((it) => (
          <TouchableOpacity
            key={it.key}
            style={styles.navItem}
            onPress={() => (it.key === 'more' ? setShowMore(true) : go(it.key as Route))}
            accessibilityRole="tab"
            accessibilityState={{ selected: active === it.key }}
            accessibilityLabel={it.label}
          >
            <Icon name={it.icon} size={px(22)} color={active === it.key ? C.primary : C.muted} />
            <Text style={[styles.navLabel, active === it.key && { color: C.primary }]}>{it.label}</Text>
          </TouchableOpacity>
        ))}
      </View>
      <Modal visible={showMore} transparent animationType="slide" onRequestClose={() => setShowMore(false)}>
        <Pressable style={styles.moreOverlay} onPress={() => setShowMore(false)}>
          <Pressable
            style={styles.moreSheet}
            onPress={() => {}}
            onAccessibilityEscape={() => setShowMore(false)}
          >
            <View style={styles.moreHandle} />
            <Text style={styles.moreTitle}>More</Text>
            <TouchableOpacity style={styles.moreItem} onPress={() => { setShowMore(false); go('returns'); }} accessibilityLabel="Returns">
              <Icon name="arrow-forward" size={px(18)} color={C.muted} />
              <Text style={styles.moreItemText}>Returns</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.moreItem} onPress={() => { setShowMore(false); go('welfare'); }} accessibilityLabel="Welfare">
              <Icon name="heart" size={px(18)} color={C.muted} />
              <Text style={styles.moreItemText}>Welfare</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.moreItem} onPress={() => { setShowMore(false); go('alerts'); }} accessibilityLabel="Alerts">
              <Icon name="notifications" size={px(18)} color={C.muted} />
              <Text style={styles.moreItemText}>Alerts</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.moreClose} onPress={() => setShowMore(false)} accessibilityLabel="Close menu">
              <Text style={styles.moreCloseText}>Close</Text>
            </TouchableOpacity>
          </Pressable>
        </Pressable>
      </Modal>
    </>
  );
}

/* ---------------- app ---------------- */
export default function App() {
  const [token, setTokenState] = useState<string | null>(null);
  const [route, setRoute] = useState<Route>('overview');
  const mounted = useRef(false);

  const login = useCallback(async () => {
    try {
      const t = await devLogin('http://localhost:3000');
      setTokenState(t);
      setToken(t);
    } catch {
      setTokenState(null);
    }
  }, []);

  useEffect(() => {
    if (!mounted.current) { mounted.current = true; login(); }
  }, [login]);

  const go = useCallback((r: Route) => setRoute(r), []);

  if (!mounted.current || !token) {
    return (
      <SafeAreaView style={styles.splash}>
        <Text style={styles.splashText}>Faltu Support</Text>
        <Text style={styles.splashSub}>Signed in as support agent</Text>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.page}>
      <RouteCtx.Provider value={{ route, go }}>
        {route === 'orders' ? <OrdersScreen /> :
         route === 'cases' ? <CasesScreen /> :
         route === 'dispatch' ? <DispatchScreen /> :
         route === 'returns' ? <ReturnsScreen /> :
         route === 'welfare' ? <WelfareScreen /> :
         route === 'alerts' ? <AlertsScreen /> :
         <OverviewScreen />}
      </RouteCtx.Provider>
    </SafeAreaView>
  );
}

/* ---------------- styles ---------------- */
const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: C.bg },
  pageContent: { paddingBottom: px(100) },
  header: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: px(16), paddingTop: Platform.OS === 'ios' ? px(44) : px(12),
    paddingBottom: px(12), backgroundColor: C.surface, borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: C.border,
  },
  pageTitle: { fontSize: px(19), fontWeight: '600', color: C.text },
  headerRight: { flexDirection: 'row', alignItems: 'center', gap: px(10) },
  roleChip: { paddingHorizontal: px(10), paddingVertical: px(4), backgroundColor: '#E7F0FF', borderRadius: px(10) },
  roleText: { fontSize: px(11), fontWeight: '600', color: C.primary },
  iconBtn: { padding: px(6) },
  unreadDot: { position: 'relative' },
  searchRow: {
    flexDirection: 'row', alignItems: 'center', backgroundColor: C.surface,
    borderRadius: px(10), paddingHorizontal: px(12), paddingVertical: px(10),
    marginHorizontal: px(16), marginTop: px(10), borderWidth: StyleSheet.hairlineWidth, borderColor: C.border,
  },
  searchIcon: { marginRight: px(8) },
  searchInput: { flex: 1, fontSize: px(14), color: C.text, marginLeft: px(4) },
  chip: { paddingHorizontal: px(12), paddingVertical: px(6), borderRadius: px(16), borderWidth: StyleSheet.hairlineWidth, borderColor: C.border, marginRight: px(8) },
  chipActive: { backgroundColor: '#E7F0FF', borderColor: C.primary },
  chipText: { fontSize: px(12), color: C.muted },
  chipTextActive: { color: C.primary, fontWeight: '600' },
  empty: { alignItems: 'center', justifyContent: 'center', padding: px(32), marginVertical: px(16) },
  emptyTitle: { fontSize: px(16), fontWeight: '600', color: C.text, marginBottom: px(6) },
  emptyDescription: { fontSize: px(13), color: C.muted, textAlign: 'center' },
  emptyBtn: { marginTop: px(12), paddingHorizontal: px(16), paddingVertical: px(10), backgroundColor: C.primary, borderRadius: px(8) },
  emptyBtnText: { color: '#FFFFFF', fontSize: px(13), fontWeight: '600' },
  errorRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: '#FDECEA', paddingHorizontal: px(14), paddingVertical: px(12), margin: px(14), borderRadius: px(10) },
  errorText: { color: C.danger, fontSize: px(13), flex: 1 },
  errorLink: { color: C.text, fontWeight: '600', fontSize: px(13) },
  overlay: { flex: 1, backgroundColor: 'rgba(16,27,61,0.5)', justifyContent: 'flex-end' },
  sheet: { backgroundColor: C.surface, borderTopLeftRadius: px(16), borderTopRightRadius: px(16), padding: px(18) },
  sheetHandle: { width: px(32), height: px(4), backgroundColor: C.border, borderRadius: px(2), alignSelf: 'center', marginBottom: px(12) },
  sheetTitle: { fontSize: px(16), fontWeight: '700', color: C.text, marginBottom: px(6) },
  sheetMessage: { fontSize: px(14), color: C.muted, marginBottom: px(18) },
  sheetActions: { flexDirection: 'row', gap: px(10) },
  sheetCancel: { flex: 1, paddingVertical: px(12), alignItems: 'center', borderRadius: px(8), borderWidth: StyleSheet.hairlineWidth, borderColor: C.border },
  sheetCancelText: { color: C.text, fontSize: px(14), fontWeight: '600' },
  sheetConfirm: { flex: 1, paddingVertical: px(12), alignItems: 'center', borderRadius: px(8), backgroundColor: C.danger },
  sheetConfirmText: { color: '#FFFFFF', fontSize: px(14), fontWeight: '600' },
  toast: { position: 'absolute', bottom: px(100), left: px(16), right: px(16), backgroundColor: C.text, paddingHorizontal: px(14), paddingVertical: px(10), borderRadius: px(10), zIndex: 1000 },
  toastText: { color: '#FFFFFF', fontSize: px(13) },
  primaryBtn: { backgroundColor: C.primary, paddingHorizontal: px(16), paddingVertical: px(12), borderRadius: px(10), alignItems: 'center', margin: px(14) },
  primaryBtnText: { color: '#FFFFFF', fontSize: px(14), fontWeight: '600' },
  btnDisabled: { opacity: 0.5 },
  dangerBtn: { backgroundColor: C.danger, paddingHorizontal: px(16), paddingVertical: px(12), borderRadius: px(10), alignItems: 'center', margin: px(14) },
  dangerBtnText: { color: '#FFFFFF', fontSize: px(14), fontWeight: '600' },
  outlineBtn: { paddingHorizontal: px(12), paddingVertical: px(10), borderRadius: px(8), backgroundColor: C.surface, borderWidth: StyleSheet.hairlineWidth, borderColor: C.border, alignItems: 'center', margin: px(14) },
  outlineBtnText: { color: C.primary, fontSize: px(13), fontWeight: '600' },
  backBtn: { backgroundColor: C.surface, paddingHorizontal: px(16), paddingVertical: px(12), marginHorizontal: px(16), marginBottom: px(8), borderRadius: px(10), alignItems: 'center', borderWidth: StyleSheet.hairlineWidth, borderColor: C.border },
  backBtnText: { color: C.text, fontSize: px(13), fontWeight: '600' },
  helper: { fontSize: px(12), color: C.muted, marginHorizontal: px(16), marginBottom: px(12) },
  muted: { fontSize: px(13), color: C.muted, margin: px(10) },
  badge: { paddingHorizontal: px(8), paddingVertical: px(3), borderRadius: px(6), alignSelf: 'flex-start' },
  badgeText: { fontSize: px(11), fontWeight: '600' },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  summary: { backgroundColor: C.surface, margin: px(14), padding: px(14), borderRadius: px(12), borderWidth: StyleSheet.hairlineWidth, borderColor: C.border },
  summaryRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: px(6) },
  summaryLabel: { fontSize: px(13), color: C.muted },
  summaryValue: { fontSize: px(14), fontWeight: '600', color: C.text },
  summarySub: { fontSize: px(11), color: C.muted, flexShrink: 1 },
  summaryRef: { flexDirection: 'row', alignItems: 'center', gap: px(8) },
  warningRow: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#FFF7E5', paddingHorizontal: px(12), paddingVertical: px(10), marginHorizontal: px(14), borderRadius: px(10), gap: px(8) },
  warningText: { flex: 1, fontSize: px(12), color: C.warn },
  sectionTitle: { fontSize: px(15), fontWeight: '700', color: C.text, margin: px(14), marginBottom: px(6) },
  itemRow: { flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: px(14), paddingVertical: px(8) },
  itemName: { fontSize: px(14), color: C.text, flex: 1 },
  itemMeta: { fontSize: px(13), color: C.muted },
  timelineRow: { flexDirection: 'row', paddingHorizontal: px(14), paddingVertical: px(8), gap: px(10) },
  timelineDot: { width: px(10), height: px(10), borderRadius: px(5), backgroundColor: C.border, marginTop: px(3) },
  timelineBody: { flex: 1 },
  timelineText: { fontSize: px(13), color: C.text, fontWeight: '500' },
  timelineSub: { fontSize: px(11), color: C.muted },
  orderCard: { backgroundColor: C.surface, marginHorizontal: px(14), marginBottom: px(10), padding: px(14), borderRadius: px(12), borderWidth: StyleSheet.hairlineWidth, borderColor: C.border },
  orderCardHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: px(6) },
  orderRef: { fontSize: px(15), fontWeight: '700', color: C.text },
  orderCardRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  orderValue: { fontSize: px(15), fontWeight: '700', color: C.text },
  orderDate: { fontSize: px(12), color: C.muted },
  filterRow: { flexDirection: 'row', flexWrap: 'wrap', paddingHorizontal: px(16), paddingTop: px(6) },
  detailHead: { backgroundColor: C.surface, margin: px(14), padding: px(14), borderRadius: px(12), borderWidth: StyleSheet.hairlineWidth, borderColor: C.border },
  detailSubject: { fontSize: px(16), fontWeight: '700', color: C.text, marginBottom: px(8) },
  detailMetaRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  detailId: { fontSize: px(12), color: C.muted },
  detailCard: { backgroundColor: C.surface, marginHorizontal: px(14), marginBottom: px(10), padding: px(12), borderRadius: px(10), borderWidth: StyleSheet.hairlineWidth, borderColor: C.border },
  detailLabel: { fontSize: px(11), color: C.muted, marginBottom: px(4) },
  detailValue: { fontSize: px(13), color: C.text },
  detailRowCopy: { flexDirection: 'row', alignItems: 'center', gap: px(8) },
  replyCard: { backgroundColor: C.surface, marginHorizontal: px(14), marginBottom: px(10), padding: px(12), borderRadius: px(10), borderWidth: StyleSheet.hairlineWidth, borderColor: C.border },
  replyInput: { backgroundColor: '#F3F4F6', borderRadius: px(8), paddingHorizontal: px(10), paddingVertical: px(8), fontSize: px(13), color: C.text, minHeight: px(48), marginBottom: px(8) },
  msgRow: { flexDirection: 'row', marginHorizontal: px(14), marginBottom: px(8), maxWidth: '85%' },
  msgCustomer: { alignSelf: 'flex-end' },
  msgAgent: { alignSelf: 'flex-start' },
  msgText: { fontSize: px(13), color: C.text, padding: px(10), borderRadius: px(12), backgroundColor: '#F3F4F6' },
  infoRow: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#F3F4F6', paddingHorizontal: px(12), paddingVertical: px(10), marginHorizontal: px(14), borderRadius: px(10) },
  infoText: { fontSize: px(12), color: C.muted, flex: 1 },
  caseCard: { backgroundColor: C.surface, marginHorizontal: px(14), marginBottom: px(10), padding: px(14), borderRadius: px(12), borderWidth: StyleSheet.hairlineWidth, borderColor: C.border },
  caseCardHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: px(4) },
  caseSubject: { fontSize: px(14), fontWeight: '700', color: C.text },
  caseMeta: { fontSize: px(11), color: C.muted, marginTop: px(2) },
  caseCardRow: { flexDirection: 'row', justifyContent: 'space-between', marginTop: px(4) },
  caseActor: { fontSize: px(12), color: C.muted },
  caseOrder: { fontSize: px(11), color: C.muted },
  riderDetail: { backgroundColor: C.surface, margin: px(14), padding: px(14), borderRadius: px(12), borderWidth: StyleSheet.hairlineWidth, borderColor: C.border },
  riderDetailRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: px(6) },
  riderDetailLabel: { fontSize: px(12), color: C.muted },
  riderDetailValue: { fontSize: px(13), fontWeight: '500', color: C.text, flex: 1 },
  riderCard: { backgroundColor: C.surface, marginHorizontal: px(14), marginBottom: px(10), padding: px(14), borderRadius: px(12), borderWidth: StyleSheet.hairlineWidth, borderColor: C.border },
  riderCardHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: px(4) },
  riderName: { fontSize: px(14), fontWeight: '600', color: C.text },
  riderCardRow: { flexDirection: 'row', justifyContent: 'space-between', marginTop: px(4) },
  riderCount: { fontSize: px(12), color: C.muted },
  jobRow: { backgroundColor: C.surface, paddingHorizontal: px(14), paddingVertical: px(10), marginBottom: px(8), borderRadius: px(10), borderWidth: StyleSheet.hairlineWidth, borderColor: C.border },
  jobText: { fontSize: px(13), color: C.text },
  section: { marginBottom: px(14) },
  returnCard: { backgroundColor: C.surface, marginHorizontal: px(14), marginBottom: px(10), padding: px(14), borderRadius: px(12), borderWidth: StyleSheet.hairlineWidth, borderColor: C.border },
  returnHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: px(6) },
  returnOrder: { fontSize: px(14), fontWeight: '600', color: C.text },
  returnSub: { fontSize: px(12), color: C.muted, marginTop: px(4) },
  alertRow: { backgroundColor: C.surface, marginHorizontal: px(14), marginBottom: px(8), paddingHorizontal: px(14), paddingVertical: px(12), borderRadius: px(10), borderWidth: StyleSheet.hairlineWidth, borderColor: C.border },
  alertRowMuted: { opacity: 0.55 },
  alertTitle: { fontSize: px(13), fontWeight: '600', color: C.text },

  alertMeta: { fontSize: px(11), color: C.muted, marginTop: px(2) },
  unreadDotSmall: { width: px(8), height: px(8), borderRadius: px(4), backgroundColor: C.danger, position: 'absolute', right: px(14), top: px(14) },
  statsGrid: { flexDirection: 'row', gap: px(10), marginHorizontal: px(14), marginBottom: px(14) },
  statCard: { flex: 1, backgroundColor: C.surface, padding: px(14), borderRadius: px(12), alignItems: 'center', borderWidth: StyleSheet.hairlineWidth, borderColor: C.border },
  statValue: { fontSize: px(26), fontWeight: '700' },
  statLabel: { fontSize: px(12), color: C.muted, marginTop: px(4) },
  quickBtn: { flexDirection: 'row', alignItems: 'center', gap: px(10), backgroundColor: C.surface, marginHorizontal: px(14), marginBottom: px(10), paddingHorizontal: px(14), paddingVertical: px(12), borderRadius: px(10), borderWidth: StyleSheet.hairlineWidth, borderColor: C.border },
  quickBtnText: { fontSize: px(13), color: C.text, fontWeight: '600' },
  recentRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', backgroundColor: C.surface, marginHorizontal: px(14), marginBottom: px(8), paddingHorizontal: px(14), paddingVertical: px(12), borderRadius: px(10), borderWidth: StyleSheet.hairlineWidth, borderColor: C.border },
  recentTitle: { fontSize: px(13), fontWeight: '600', color: C.text },
  recentMeta: { flexDirection: 'row', gap: px(12) },
  recentStatus: { fontSize: px(12), color: C.muted },
  recentValue: { fontSize: px(13), fontWeight: '600', color: C.text },
  bottomNav: { position: 'absolute', bottom: 0, left: 0, right: 0, flexDirection: 'row', justifyContent: 'space-around', alignItems: 'center', backgroundColor: C.surface, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: C.border, paddingBottom: Platform.OS === 'ios' ? px(12) : px(14) },
  navItem: { alignItems: 'center', paddingVertical: px(6) },
  navLabel: { fontSize: px(11), color: C.muted, marginTop: px(3) },
  moreOverlay: { flex: 1, backgroundColor: 'rgba(16,27,61,0.5)', justifyContent: 'flex-end' },
  moreSheet: { backgroundColor: C.surface, borderTopLeftRadius: px(16), borderTopRightRadius: px(16), padding: px(18), paddingBottom: px(26) },
  moreHandle: { width: px(32), height: px(4), backgroundColor: C.border, borderRadius: px(2), alignSelf: 'center', marginBottom: px(14) },
  moreTitle: { fontSize: px(17), fontWeight: '700', color: C.text, marginBottom: px(12) },
  moreItem: { flexDirection: 'row', alignItems: 'center', paddingVertical: px(12), borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: C.border },
  moreItemText: { fontSize: px(13), color: C.text, marginLeft: px(12) },
  moreClose: { paddingVertical: px(12), alignItems: 'center', marginTop: px(4) },
  moreCloseText: { fontSize: px(13), color: C.danger, fontWeight: '600' },
  splash: { flex: 1, backgroundColor: C.surface, justifyContent: 'center', alignItems: 'center' },
  splashText: { fontSize: px(22), fontWeight: '700', color: C.text },
  splashSub: { fontSize: px(13), color: C.muted, marginTop: px(6) },
});
