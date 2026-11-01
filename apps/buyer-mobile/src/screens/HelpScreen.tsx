import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { useTheme } from '../theme/ThemeProvider';
import { type, MIN_TAP_TARGET } from '../theme/type';
import { ScreenHeader } from '../components/ScreenHeader';
import { DialogModal } from '../components/DialogModal';
import { maxContentWidth } from '../theme/adaptive';
import { useOrders } from '../state/OrdersContext';
import { useLocale } from '../i18n/LocaleProvider';
import { useBuyerApi, errorMessage } from '../hooks/useBuyerApi';
import { toast } from '../components/ToastContainer';
import { formatPaisa } from '../components/PriceText';
import { statusLabel } from '../utils/statusLabel';
import { helpActions, type HelpActionId } from '../utils/orderHelp';
import type { Order, Payment } from '@faltu/api-client';

/** Single support address across mobile + web. */
const SUPPORT_EMAIL = 'help@faltu.app';

const ACTION_KEY: Record<HelpActionId, string> = {
  track: 'help.track',
  cancel: 'help.cancel',
  delay: 'help.delay',
  itemProblem: 'help.itemProblem',
  refundStatus: 'help.refund',
  openCase: 'help.openCase',
};

const ACTION_ICON: Record<HelpActionId, keyof typeof Feather.glyphMap> = {
  track: 'navigation',
  cancel: 'x-circle',
  delay: 'clock',
  itemProblem: 'package',
  refundStatus: 'credit-card',
  openCase: 'message-circle',
};

function caseStatusKey(status: SupportCase['status']): string {
  if (status === 'RESOLVED') return 'help.caseResolved';
  if (status === 'CLOSED') return 'help.caseClosed';
  return 'help.caseOpen';
}

function timelineActor(entry: SupportTimelineEntry): string {
  if (entry.kind === 'order') return 'Order update';
  if (entry.label === 'buyer') return 'You';
  if (entry.label === 'support' || entry.label === 'admin') return 'Faltu Support';
  if (entry.label === 'rider') return 'Delivery partner';
  return 'Support update';
}

function formatTimelineTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString(undefined, {
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function HelpScreen() {
  const { colors, radius } = useTheme();
  const { t } = useLocale();
  const navigation = useNavigation();
  const api = useBuyerApi();
  const { orders, refresh } = useOrders();
  const [open, setOpen] = useState<number | null>(0);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [payment, setPayment] = useState<Payment | null | undefined>(undefined);
  const [paymentLoading, setPaymentLoading] = useState(false);
  const styles = useMemo(() => makeStyles(colors), [colors]);

  const active = orders.find(
    (o) => !['DELIVERED', 'CANCELLED', 'REFUNDED', 'RETURNED', 'SETTLED', 'REJECTED'].includes(String(o.status)),
  );
  const selected: Order | null =
    orders.find((o) => String(o.id) === selectedId) ?? active ?? orders[0] ?? null;
  const actions = selected
    ? helpActions(String(selected.status), selected.returnWindowMsRemaining)
    : [];

  const selectOrder = useCallback((id: string) => {
    setSelectedId(id);
    setPayment(undefined);
  }, []);

  const loadSupportCases = useCallback(async () => {
    setSupportLoading(true);
    setSupportError('');
    try {
      const rows = await api.raw.listSupportCases({ limit: 50 });
      setSupportCases(Array.isArray(rows) ? rows : []);
    } catch (e) {
      setSupportError(errorMessage(e));
    } finally {
      setSupportLoading(false);
    }
  }, [api]);

  const refreshSupport = useCallback(async () => {
    setCaseRefreshKey((value) => value + 1);
    await loadSupportCases();
  }, [loadSupportCases]);

  useFocusEffect(
    useCallback(() => {
      void loadSupportCases();
      return undefined;
    }, [loadSupportCases]),
  );

  useEffect(() => {
    if (!activeCaseId) {
      setActiveCase(null);
      setCaseTimeline([]);
      setCaseError('');
      return undefined;
    }
    let cancelled = false;
    setCaseLoading(true);
    setCaseError('');
    Promise.all([
      api.raw.getSupportCase(activeCaseId),
      api.raw.getSupportCaseTimeline(activeCaseId),
    ])
      .then(([caseRow, timeline]) => {
        if (cancelled) return;
        setActiveCase(caseRow);
        setCaseTimeline(Array.isArray(timeline.entries) ? timeline.entries : []);
      })
      .catch((e) => {
        if (!cancelled) setCaseError(errorMessage(e));
      })
      .finally(() => {
        if (!cancelled) setCaseLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [api, activeCaseId, caseRefreshKey]);

  const openRefundStatus = useCallback(async () => {
    if (!selected || paymentLoading) return;
    setPaymentLoading(true);
    try {
      const p = await api.getPaymentByOrder(String(selected.id));
      setPayment(p);
    } catch (e) {
      setPayment(null);
      toast('error', errorMessage(e));
    } finally {
      setPaymentLoading(false);
    }
  }, [api, paymentLoading, selected]);

  const confirmCancel = useCallback(async () => {
    if (!selected) return;
    setCancelOpen(false);
    try {
      const o = await api.raw.cancelOrder(String(selected.id), { code: 'CHANGED_MIND' });
      toast('success', o.refund?.paymentStatus === 'REFUNDED' ? 'Cancelled — refund initiated' : 'Order cancelled');
      setPayment(undefined);
      refresh();
    } catch (e) {
      toast('error', errorMessage(e));
    }
  }, [api, refresh, selected]);

  const openCase = useCallback(async () => {
    if (!selected) return;
    try {
      await api.raw.createSupportCase({
        subject: `Order ${String(selected.id).slice(0, 8)} help`,
        message: `Help needed with order (status: ${statusLabel(String(selected.status))})`,
        orderId: String(selected.id),
      });
      toast('success', 'Support case opened');
    } catch (e) {
      toast('error', errorMessage(e));
    }
  }, [api, selected]);

  const onAction = useCallback(
    (id: HelpActionId) => {
      if (!selected) return;
      switch (id) {
        case 'track':
          (navigation as any).navigate('orders', {
            screen: 'orderTracking',
            params: { orderId: String(selected.id) },
          });
          break;
        case 'cancel':
          setCancelOpen(true);
          break;
        case 'itemProblem':
          (navigation as any).navigate('returns', { orderId: String(selected.id) });
          break;
        case 'refundStatus':
          void openRefundStatus();
          break;
        case 'openCase':
          openCaseComposer();
          break;
        case 'delay':
          break;
      }
    },
    [navigation, openCaseComposer, openRefundStatus, selected],
  );

  const faq = [0, 1, 2, 3, 4];

  return (
    <ScrollView
      style={styles.root}
      refreshControl={
        <RefreshControl
          refreshing={supportLoading}
          onRefresh={() => void refreshSupport()}
          tintColor={colors.accent}
        />
      }
    >
      <ScreenHeader title={t('help.title')} onBack={() => navigation.goBack()} />

      {selected ? (
        <View
          style={[styles.card, { borderColor: colors.border, backgroundColor: colors.surface, borderRadius: radius.md }]}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Text style={[type.bodyStrong, { color: colors.text, flex: 1 }]}>
              {statusLabel(String(selected.status))}
            </Text>
            <Text style={[type.caption, { color: colors.textMuted }]}>
              {formatPaisa(selected.totalPaisa ?? 0)}
            </Text>
          </View>
          <Text style={[type.caption, { color: colors.textMuted, marginTop: 2 }]}>
            {t('help.current')}
          </Text>
        </View>
      ) : null}

      {orders.length > 1 ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginTop: 8 }} contentContainerStyle={{ gap: 8 }}>
          {orders.slice(0, 8).map((o) => {
            const on = selected ? String(o.id) === String(selected.id) : false;
            return (
              <TouchableOpacity
                key={String(o.id)}
                onPress={() => selectOrder(String(o.id))}
                style={[
                  styles.chip,
                  { borderColor: on ? colors.accent : colors.border, backgroundColor: on ? colors.accentPale : colors.surface, borderRadius: radius.full },
                ]}
                accessibilityRole="button"
                accessibilityLabel={`${statusLabel(String(o.status))} order ${String(o.id).slice(0, 8)}`}
                accessibilityState={{ selected: on }}
              >
                <Text style={[type.label, { color: on ? colors.accentDeep : colors.text }]}>
                  {String(o.id).slice(0, 8)}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      ) : null}

      {actions.map((id) =>
        id === 'delay' ? (
          <View key={id} style={[styles.row, { borderColor: colors.border, backgroundColor: colors.surface, borderRadius: radius.md }]}>
            <Feather name={ACTION_ICON[id]} size={16} color={colors.textMuted} />
            <Text style={[type.body, { color: colors.textSecondary, flex: 1 }]}>{t(ACTION_KEY[id])}</Text>
          </View>
        ) : (
          <TouchableOpacity
            key={id}
            style={[styles.row, { borderColor: colors.border, backgroundColor: colors.surface, borderRadius: radius.md }]}
            onPress={() => onAction(id)}
            accessibilityRole="button"
            accessibilityLabel={t(ACTION_KEY[id])}
          >
            <Feather name={ACTION_ICON[id]} size={16} color={colors.accent} />
            <Text style={[type.bodyStrong, { color: colors.text, flex: 1 }]}>{t(ACTION_KEY[id])}</Text>
            {id === 'refundStatus' && paymentLoading ? (
              <ActivityIndicator size="small" color={colors.textMuted} />
            ) : (
              <Feather name="chevron-right" size={16} color={colors.textMuted} />
            )}
          </TouchableOpacity>
        ),
      )}

      {payment !== undefined && !paymentLoading ? (
        <View style={[styles.card, { borderColor: colors.border, backgroundColor: colors.surface, borderRadius: radius.md }]}>
          <Text style={[type.label, { color: colors.textMuted }]}>{t('help.payment')}</Text>
          {payment ? (
            <>
              <Text style={[type.bodyStrong, { color: colors.text, marginTop: 4 }]}>
                {statusLabel(String(payment.status))} · {formatPaisa(payment.amountPaisa ?? 0)}
              </Text>
              <Text style={[type.caption, { color: colors.textMuted, marginTop: 4 }]}>{t('help.paymentNote')}</Text>
            </>
          ) : (
            <Text style={[type.body, { color: colors.textSecondary, marginTop: 4 }]}>{t('help.paymentNone')}</Text>
          )}
        </View>
      ) : null}

      {selected ? null : (
        <TouchableOpacity style={styles.link} onPress={() => (navigation as any).navigate('orders')} accessibilityRole="button">
          <Text style={[type.label, { color: colors.accent }]}>{t('help.noOrders')}</Text>
        </TouchableOpacity>
      )}

      <Text style={[type.section, { color: colors.text, marginTop: 16, marginBottom: 8 }]}>
        {t('help.faqTitle')}
      </Text>
      {faq.map((i) => (
        <TouchableOpacity
          key={i}
          onPress={() => setOpen(open === i ? null : i)}
          style={[styles.item, { borderColor: colors.border, borderRadius: radius.md, backgroundColor: colors.surface }]}
          accessibilityRole="button"
          accessibilityLabel={t('help.q' + (i + 1))}
          accessibilityState={{ expanded: open === i }}
        >
          <View style={styles.qRow}>
            <Text style={[type.bodyStrong, { color: colors.text, flex: 1 }]}>{t('help.q' + (i + 1))}</Text>
            <Feather name={open === i ? 'chevron-up' : 'chevron-down'} size={16} color={colors.textMuted} />
          </View>
          {open === i ? (
            <Text style={[type.body, { color: colors.textSecondary, marginTop: 8 }]}>{t('help.a' + (i + 1))}</Text>
          ) : null}
        </TouchableOpacity>
      ))}

      <TouchableOpacity style={styles.link} onPress={() => (navigation as any).navigate('orders')} accessibilityRole="button">
        <Text style={[type.label, { color: colors.accent }]}>{t('help.orders')}</Text>
      </TouchableOpacity>
      <TouchableOpacity style={styles.link} onPress={() => (navigation as any).navigate('returns')} accessibilityRole="button">
        <Text style={[type.label, { color: colors.accent }]}>{t('help.returns')}</Text>
      </TouchableOpacity>
      <Text style={[type.caption, { color: colors.textMuted, marginTop: 8 }]}>
        {t('help.emailLabel')} · {SUPPORT_EMAIL}
      </Text>

      <DialogModal
        visible={cancelOpen}
        title={t('help.cancelTitle')}
        body={t('help.cancelBody')}
        actions={[
          { label: t('help.cancelConfirm'), kind: 'destructive', onPress: () => void confirmCancel() },
          { label: t('help.keep'), kind: 'secondary', onPress: () => setCancelOpen(false) },
        ]}
        onClose={() => setCancelOpen(false)}
      />
    </ScrollView>
  );
}

function makeStyles(colors: ReturnType<typeof useTheme>['colors']) {
  return StyleSheet.create({
    root: { flex: 1, padding: 16, backgroundColor: colors.bgRaised, maxWidth: maxContentWidth(), alignSelf: 'center', width: '100%' },
    item: { padding: 14, borderWidth: 1, marginBottom: 8 },
    qRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    link: { minHeight: MIN_TAP_TARGET, justifyContent: 'center' },
    card: { padding: 12, borderWidth: 1, marginTop: 8 },
    chip: { minHeight: 36, paddingHorizontal: 12, justifyContent: 'center', borderWidth: 1 },
    row: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderWidth: 1, marginTop: 8, minHeight: MIN_TAP_TARGET },
  });
}
