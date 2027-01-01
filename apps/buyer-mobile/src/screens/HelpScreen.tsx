import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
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
import { useSecureAuth } from '../state/SecureAuthProvider';
import { useLocale } from '../i18n/LocaleProvider';
import { useBuyerApi, errorMessage } from '../hooks/useBuyerApi';
import { toast } from '../components/ToastContainer';
import { formatPaisa } from '../components/PriceText';
import { localizedStatusLabel } from '../utils/statusLabel';
import { formatOrderTimestamp } from '../utils/orderDate';
import { helpActions, type HelpActionId } from '../utils/orderHelp';
import type { Order, Payment, SupportCase, SupportTimelineEntry } from '@faltu/api-client';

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

function timelineActor(entry: SupportTimelineEntry, t: (key: string) => string): string {
  if (entry.kind === 'order') return t('help.caseActorOrder');
  if (entry.label === 'buyer') return t('help.caseActorBuyer');
  if (entry.label === 'support' || entry.label === 'admin') return t('help.caseActorSupport');
  if (entry.label === 'rider') return t('help.caseActorRider');
  return t('help.caseActorUpdate');
}

export function HelpScreen() {
  const { token, loading: authLoading } = useSecureAuth();
  const [session, setSession] = useState({ token, revision: 0 });
  if (session.token !== token) {
    setSession({ token, revision: session.revision + 1 });
    return null;
  }
  if (authLoading) return null;
  return <HelpContent key={session.revision} signedIn={Boolean(token)} />;
}

function HelpContent({ signedIn }: { signedIn: boolean }) {
  const { colors, radius } = useTheme();
  const { t, locale } = useLocale();
  const navigation = useNavigation();
  const api = useBuyerApi();
  const { orders, refresh } = useOrders();
  const [open, setOpen] = useState<number | null>(0);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelBusy, setCancelBusy] = useState(false);
  const [paymentResult, setPaymentResult] = useState<{ orderId: string; value: Payment } | null>(null);
  const [paymentPendingId, setPaymentPendingId] = useState<string | null>(null);
  const paymentRequestId = useRef(0);
  const supportRequestId = useRef(0);
  const activeSession = useRef(false);
  useLayoutEffect(() => {
    activeSession.current = true;
    return () => {
      activeSession.current = false;
      supportRequestId.current += 1;
      paymentRequestId.current += 1;
    };
  }, []);

  // Support cases are buyer-owned by the API; the mobile client never supplies
  // a buyer ID or accepts a case ID from an untrusted deep link.
  const [supportCases, setSupportCases] = useState<SupportCase[]>([]);
  const [supportLoading, setSupportLoading] = useState(false);
  const [supportError, setSupportError] = useState('');
  const [activeCaseId, setActiveCaseId] = useState<string | null>(null);
  const [caseResult, setCaseResult] = useState<{ caseId: string; value: SupportCase; timeline: SupportTimelineEntry[] } | null>(null);
  const activeCase = caseResult?.caseId === activeCaseId ? caseResult.value : null;
  const caseTimeline = caseResult?.caseId === activeCaseId ? caseResult.timeline : [];
  const [caseLoading, setCaseLoading] = useState(false);
  const [caseError, setCaseError] = useState('');
  const [caseRefreshKey, setCaseRefreshKey] = useState(0);
  const [composerOpen, setComposerOpen] = useState(false);
  const [caseDraft, setCaseDraft] = useState('');
  const [creatingCase, setCreatingCase] = useState(false);
  const [replyDraft, setReplyDraft] = useState('');
  const [sendingReply, setSendingReply] = useState(false);

  const styles = useMemo(() => makeStyles(colors), [colors]);

  const active = orders.find(
    (o) => !['DELIVERED', 'CANCELLED', 'REFUNDED', 'RETURNED', 'SETTLED', 'REJECTED'].includes(String(o.status)),
  );
  const selected: Order | null =
    orders.find((o) => String(o.id) === selectedId) ?? active ?? orders[0] ?? null;
  const selectedOrderId = selected ? String(selected.id) : null;
  const payment = paymentResult?.orderId === selectedOrderId ? paymentResult.value : undefined;
  const paymentLoading = paymentPendingId !== null && paymentPendingId === selectedOrderId;
  const actions = selected
    ? helpActions(String(selected.status), selected.returnWindowMsRemaining)
    : [];

  const selectOrder = useCallback((id: string) => {
    paymentRequestId.current += 1;
    setSelectedId(id);
    setPaymentResult(null);
    setPaymentPendingId(null);
    setComposerOpen(false);
    setCaseDraft('');
    setCancelOpen(false);
  }, []);

  const loadSupportCases = useCallback(async () => {
    if (!activeSession.current || !signedIn) return;
    const requestId = ++supportRequestId.current;
    setSupportLoading(true);
    setSupportError('');
    try {
      const rows = await api.raw.listSupportCases({ limit: 50 });
      if (requestId === supportRequestId.current) setSupportCases(Array.isArray(rows) ? rows : []);
    } catch (e) {
      if (requestId === supportRequestId.current) setSupportError(errorMessage(e));
    } finally {
      if (requestId === supportRequestId.current) setSupportLoading(false);
    }
  }, [api, signedIn]);

  const refreshSupport = useCallback(async () => {
    setCaseRefreshKey((value) => value + 1);
    await loadSupportCases();
  }, [loadSupportCases]);

  useFocusEffect(
    useCallback(() => {
      void loadSupportCases();
      return () => { supportRequestId.current += 1; };
    }, [loadSupportCases]),
  );

  useEffect(() => {
    if (!signedIn || !activeCaseId) {
      setCaseResult(null);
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
        if (cancelled || !activeSession.current) return;
        if (String(caseRow.id) !== activeCaseId) { setCaseResult(null); setCaseError(t('aux.loadFailed')); return; }
        setCaseResult({ caseId: activeCaseId, value: caseRow, timeline: Array.isArray(timeline.entries) ? timeline.entries : [] });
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
  }, [api, activeCaseId, caseRefreshKey, t, signedIn]);

  useEffect(() => () => { paymentRequestId.current += 1; }, [api]);

  const openRefundStatus = useCallback(async () => {
    if (!activeSession.current || !signedIn || !selectedOrderId || paymentLoading) return;
    const requestedOrderId = selectedOrderId;
    const requestId = ++paymentRequestId.current;
    setPaymentResult(null);
    setPaymentPendingId(requestedOrderId);
    try {
      const p = await api.getPaymentByOrder(requestedOrderId);
      if (requestId !== paymentRequestId.current) return;
      if (String(p.orderId) === requestedOrderId) setPaymentResult({ orderId: requestedOrderId, value: p });
      else toast('error', t('aux.loadFailed'));
    } catch (e) {
      if (requestId === paymentRequestId.current) toast('error', errorMessage(e));
    } finally {
      if (requestId === paymentRequestId.current) setPaymentPendingId(null);
    }
  }, [api, paymentLoading, selectedOrderId, t, signedIn]);

  const confirmCancel = useCallback(async () => {
    if (!activeSession.current || !signedIn || !selected || cancelBusy) return;
    setCancelBusy(true);
    try {
      const o = await api.raw.cancelOrder(String(selected.id), { code: 'CHANGED_MIND' });
      if (!activeSession.current) return;
      toast('success', o.refund?.paymentStatus === 'REFUNDED' ? t('help.cancelledWithRefund') : t('help.cancelled'));
      paymentRequestId.current += 1;
      setPaymentResult(null);
      setPaymentPendingId(null);
      refresh();
    } catch (e) {
      if (activeSession.current) toast('error', errorMessage(e));
    } finally {
      if (activeSession.current) {
        setCancelBusy(false);
        setCancelOpen(false);
      }
    }
  }, [api, cancelBusy, refresh, selected, signedIn, t]);

  const openCaseComposer = useCallback(() => {
    if (!selected) return;
    setCaseDraft('');
    setComposerOpen(true);
  }, [selected]);

  const createSupportCase = useCallback(async () => {
    const message = caseDraft.trim();
    if (!activeSession.current || !signedIn || !selected || creatingCase) return;
    if (message.length < 3) {
      toast('info', t('help.caseMinDescription'));
      return;
    }
    setCreatingCase(true);
    try {
      const created = await api.raw.createSupportCase({
        subject: t('help.caseSubject').replace('{id}', String(selected.id).slice(0, 8)),
        message,
        orderId: String(selected.id),
      });
      if (!activeSession.current) return;
      setComposerOpen(false);
      setCaseDraft('');
      setActiveCaseId(created.id);
      setCaseRefreshKey((value) => value + 1);
      await loadSupportCases();
      if (!activeSession.current) return;
      toast('success', t('help.caseCreated') + ' · #' + created.id.slice(0, 8));
    } catch (e) {
      if (activeSession.current) toast('error', errorMessage(e));
    } finally {
      if (activeSession.current) setCreatingCase(false);
    }
  }, [api, caseDraft, creatingCase, loadSupportCases, selected, signedIn, t]);

  const sendReply = useCallback(async () => {
    const body = replyDraft.trim();
    if (!activeSession.current || !signedIn || !activeCaseId || !activeCase || String(activeCase.id) !== activeCaseId || activeCase.status !== 'OPEN' || sendingReply) return;
    if (body.length < 3) {
      toast('info', t('help.caseMinReply'));
      return;
    }
    setSendingReply(true);
    try {
      await api.raw.replySupportCase(activeCaseId, { body });
      if (!activeSession.current) return;
      setReplyDraft('');
      setCaseRefreshKey((value) => value + 1);
      await loadSupportCases();
      if (!activeSession.current) return;
      toast('success', t('help.caseReplySent'));
    } catch (e) {
      if (activeSession.current) toast('error', errorMessage(e));
    } finally {
      if (activeSession.current) setSendingReply(false);
    }
  }, [activeCase, activeCaseId, api, loadSupportCases, replyDraft, sendingReply, signedIn, t]);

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
              {localizedStatusLabel(String(selected.status), t)}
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
                accessibilityLabel={t('help.orderChipA11y').replace('{status}', localizedStatusLabel(String(o.status), t)).replace('{id}', String(o.id).slice(0, 8))}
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
            <Feather name={ACTION_ICON[id]} size={16} color={colors.textMuted}  importantForAccessibility="no" />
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
            <Feather name={ACTION_ICON[id]} size={16} color={colors.accent}  importantForAccessibility="no" />
            <Text style={[type.bodyStrong, { color: colors.text, flex: 1 }]}>{t(ACTION_KEY[id])}</Text>
            {id === 'refundStatus' && paymentLoading ? (
              <ActivityIndicator size="small" color={colors.textMuted} />
            ) : (
              <Feather name="chevron-right" size={16} color={colors.textMuted}  importantForAccessibility="no" />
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
                {localizedStatusLabel(String(payment.status), t)} · {formatPaisa(payment.amountPaisa ?? 0)}
              </Text>
              <Text style={[type.caption, { color: colors.textMuted, marginTop: 4 }]}>{t('help.paymentNote')}</Text>
            </>
          ) : (
            <Text style={[type.body, { color: colors.textSecondary, marginTop: 4 }]}>{t('help.paymentNone')}</Text>
          )}
        </View>
      ) : null}

      {composerOpen && selected ? (
        <View style={[styles.card, { borderColor: colors.border, backgroundColor: colors.surface, borderRadius: radius.md }]}>
          <Text style={[type.bodyStrong, { color: colors.text }]}>{t('help.caseComposerTitle')}</Text>
          <Text style={[type.caption, { color: colors.textMuted, marginTop: 4 }]}>
            {t('help.caseOrder')}: #{String(selected.id).slice(0, 8)}
          </Text>
          <TextInput
            value={caseDraft}
            onChangeText={setCaseDraft}
            placeholder={t('help.caseDescribe')}
            placeholderTextColor={colors.textMuted}
            multiline
            maxLength={1000}
            textAlignVertical="top"
            accessibilityLabel={t('help.caseDescribe')}
            style={[styles.messageInput, { color: colors.text, borderColor: colors.borderStrong }]}
          />
          <View style={styles.buttonRow}>
            <TouchableOpacity
              onPress={() => setComposerOpen(false)}
              disabled={creatingCase}
              style={[styles.secondaryButton, { borderColor: colors.border }]}
              accessibilityRole="button"
            >
              <Text style={[type.label, { color: colors.text }]}>{t('help.caseDismiss')}</Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => void createSupportCase()}
              disabled={creatingCase || caseDraft.trim().length < 3}
              style={[styles.primaryButton, { backgroundColor: colors.accent, opacity: creatingCase || caseDraft.trim().length < 3 ? 0.55 : 1 }]}
              accessibilityRole="button"
              accessibilityState={{ disabled: creatingCase || caseDraft.trim().length < 3, busy: creatingCase }}
            >
              {creatingCase ? <ActivityIndicator color={colors.textOnAccentPrimary} /> : <Text style={[type.label, { color: colors.textOnAccentPrimary }]}>{t('help.caseSubmit')}</Text>}
            </TouchableOpacity>
          </View>
        </View>
      ) : null}

      <View style={{ marginTop: 18 }}>
        <View style={styles.sectionHeading}>
          <Text style={[type.section, { color: colors.text, flex: 1 }]}>{t('help.caseHistory')}</Text>
          <TouchableOpacity
            onPress={() => void refreshSupport()}
            disabled={supportLoading}
            accessibilityRole="button"
            accessibilityState={{ disabled: supportLoading, busy: supportLoading }}
            accessibilityLabel={t('help.caseRefresh')}
            style={styles.refreshButton}
          >
            {supportLoading ? <ActivityIndicator size="small" color={colors.accent} /> : <Feather name="refresh-cw" size={16} color={colors.accent}  importantForAccessibility="no" />}
          </TouchableOpacity>
        </View>
        {supportError ? (
          <View style={[styles.card, { borderColor: colors.border, backgroundColor: colors.surface, borderRadius: radius.md }]}>
            <Text style={[type.body, { color: colors.textSecondary }]} accessibilityRole="alert" accessibilityLiveRegion="polite">{supportError}</Text>
            <TouchableOpacity onPress={() => void loadSupportCases()} accessibilityRole="button" style={[styles.link, { marginTop: 8 }]}>
              <Text style={[type.label, { color: colors.accent }]}>{t('settings.retry')}</Text>
            </TouchableOpacity>
          </View>
        ) : null}
        {!supportLoading && supportCases.length === 0 && !supportError ? (
          <View style={[styles.card, { borderColor: colors.border, backgroundColor: colors.surface, borderRadius: radius.md }]}>
            <Text style={[type.body, { color: colors.textSecondary }]}>{t('help.caseEmpty')}</Text>
          </View>
        ) : null}
        {supportCases.map((item) => {
          const isActive = activeCaseId === item.id;
          return (
            <TouchableOpacity
              key={item.id}
              onPress={() => { setReplyDraft(''); setActiveCaseId(item.id); }}
              style={[styles.caseRow, { borderColor: isActive ? colors.accent : colors.border, backgroundColor: isActive ? colors.accentPale : colors.surface, borderRadius: radius.md }]}
              accessibilityRole="button"
              accessibilityState={{ selected: isActive }}
              accessibilityLabel={item.subject + ', ' + t(caseStatusKey(item.status))}
            >
              <View style={{ flex: 1, gap: 3 }}>
                <Text style={[type.bodyStrong, { color: colors.text }]}>{item.subject}</Text>
                <Text style={[type.caption, { color: colors.textMuted }]}>
                  {item.orderId ? t('help.caseOrder') + ' #' + item.orderId.slice(0, 8) : t('help.caseNoOrder')}
                  {' · '}{formatOrderTimestamp(item.updatedAt, locale)}
                </Text>
              </View>
              <Text style={[type.label, { color: isActive ? colors.accentDeep : colors.textSecondary }]}>{t(caseStatusKey(item.status))}</Text>
            </TouchableOpacity>
          );
        })}
      </View>

      {activeCaseId ? (
        <View style={[styles.card, { borderColor: colors.border, backgroundColor: colors.surface, borderRadius: radius.md, marginTop: 12 }]}>
          {caseLoading ? (
            <View style={styles.loadingRow}>
              <ActivityIndicator color={colors.accent} />
              <Text style={[type.caption, { color: colors.textMuted }]}>{t('help.caseLoading')}</Text>
            </View>
          ) : caseError ? (
            <>
              <Text style={[type.body, { color: colors.textSecondary }]} accessibilityRole="alert" accessibilityLiveRegion="polite">{caseError}</Text>
              <TouchableOpacity onPress={() => setCaseRefreshKey((value) => value + 1)} accessibilityRole="button" style={[styles.link, { marginTop: 8 }]}>
                <Text style={[type.label, { color: colors.accent }]}>{t('settings.retry')}</Text>
              </TouchableOpacity>
            </>
          ) : activeCase ? (
            <>
              <View style={styles.sectionHeading}>
                <Text style={[type.bodyStrong, { color: colors.text, flex: 1 }]}>{activeCase.subject}</Text>
                <Text style={[type.label, { color: colors.accent }]}>{t(caseStatusKey(activeCase.status))}</Text>
              </View>
              <Text style={[type.caption, { color: colors.textMuted, marginTop: 3 }]}>
                {t('help.caseID')}: {activeCase.id}
              </Text>
              <Text style={[type.label, { color: colors.text, marginTop: 14, marginBottom: 6 }]}>{t('help.caseTimeline')}</Text>
              {caseTimeline.length === 0 ? (
                <Text style={[type.caption, { color: colors.textMuted }]}>{t('help.caseTimelineEmpty')}</Text>
              ) : (
                caseTimeline.map((entry, index) => (
                  <View key={entry.at + '-' + entry.kind + '-' + index} style={[styles.timelineEntry, { borderLeftColor: entry.kind === 'case' ? colors.accent : colors.borderStrong }]}>
                    <Text style={[type.label, { color: colors.text }]}>{timelineActor(entry, t)}</Text>
                    {entry.note ? <Text style={[type.body, { color: colors.textSecondary, marginTop: 3 }]}>{entry.note}</Text> : null}
                    {entry.kind === 'order' ? <Text style={[type.caption, { color: colors.textMuted, marginTop: 3 }]}>{localizedStatusLabel(entry.label, t)}</Text> : null}
                    <Text style={[type.caption, { color: colors.textMuted, marginTop: 3 }]}>{formatOrderTimestamp(entry.at, locale)}</Text>
                  </View>
                ))
              )}
              {activeCase.status === 'OPEN' ? (
                <>
                  <TextInput
                    value={replyDraft}
                    onChangeText={setReplyDraft}
                    placeholder={t('help.caseReplyPlaceholder')}
                    placeholderTextColor={colors.textMuted}
                    multiline
                    maxLength={1000}
                    textAlignVertical="top"
                    accessibilityLabel={t('help.caseReplyPlaceholder')}
                    style={[styles.messageInput, { color: colors.text, borderColor: colors.borderStrong }]}
                  />
                  <TouchableOpacity
                    onPress={() => void sendReply()}
                    disabled={sendingReply || replyDraft.trim().length < 3}
                    style={[styles.primaryButton, { backgroundColor: colors.accent, alignSelf: 'flex-end', opacity: sendingReply || replyDraft.trim().length < 3 ? 0.55 : 1 }]}
                    accessibilityRole="button"
                    accessibilityState={{ disabled: sendingReply || replyDraft.trim().length < 3, busy: sendingReply }}
                  >
                    {sendingReply ? <ActivityIndicator color={colors.textOnAccentPrimary} /> : <Text style={[type.label, { color: colors.textOnAccentPrimary }]}>{t('help.caseReplySend')}</Text>}
                  </TouchableOpacity>
                </>
              ) : (
                <Text style={[type.caption, { color: colors.textMuted, marginTop: 12 }]}>{t('help.caseReadOnly')}</Text>
              )}
            </>
          ) : null}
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
            <Feather name={open === i ? 'chevron-up' : 'chevron-down'} size={16} color={colors.textMuted}  importantForAccessibility="no" />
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
        loading={cancelBusy}
        actions={[
          { label: t('help.cancelConfirm'), kind: 'destructive', onPress: confirmCancel },
          { label: t('help.keep'), kind: 'secondary', onPress: () => setCancelOpen(false) },
        ]}
        onClose={() => { if (!cancelBusy) setCancelOpen(false); }}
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
    chip: { minHeight: MIN_TAP_TARGET, minWidth: MIN_TAP_TARGET, paddingHorizontal: 12, justifyContent: 'center', borderWidth: 1 },
    row: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderWidth: 1, marginTop: 8, minHeight: MIN_TAP_TARGET },
    sectionHeading: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    refreshButton: { width: MIN_TAP_TARGET, height: MIN_TAP_TARGET, alignItems: 'center', justifyContent: 'center' },
    caseRow: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 12, borderWidth: 1, marginTop: 8, minHeight: MIN_TAP_TARGET },
    loadingRow: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 8 },
    timelineEntry: { borderLeftWidth: 2, paddingLeft: 10, paddingVertical: 8, marginLeft: 2 },
    messageInput: { minHeight: 88, maxHeight: 160, borderWidth: 1, borderRadius: 8, padding: 10, marginTop: 10, backgroundColor: colors.bgRaised },
    buttonRow: { flexDirection: 'row', justifyContent: 'flex-end', alignItems: 'center', gap: 8, marginTop: 10 },
    primaryButton: { minHeight: MIN_TAP_TARGET, minWidth: 104, paddingHorizontal: 14, borderRadius: 10, alignItems: 'center', justifyContent: 'center', marginTop: 8 },
    secondaryButton: { minHeight: MIN_TAP_TARGET, minWidth: 84, paddingHorizontal: 14, borderWidth: 1, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  });
}
