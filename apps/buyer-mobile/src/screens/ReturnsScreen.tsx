import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, RefreshControl, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useNavigation, useRoute } from '@react-navigation/native';
import { useTheme } from '../theme/ThemeProvider';
import { type, MIN_TAP_TARGET } from '../theme/type';
import { useBuyerApi, errorMessage } from '../hooks/useBuyerApi';
import { AppButton } from '../components/AppButton';
import { ScreenHeader } from '../components/ScreenHeader';
import { EmptyStateView } from '../components/EmptyStateView';
import { formatPaisa } from '../components/PriceText';
import { toast } from '../components/ToastContainer';
import { maxContentWidth } from '../theme/adaptive';
import { localizedStatusLabel } from '../utils/statusLabel';
import { RETURN_REASON_CODES } from '@faltu/api-client';
import { useLocale } from '../i18n/LocaleProvider';

const REASONS = RETURN_REASON_CODES;
const REASON_KEYS: Record<(typeof REASONS)[number], string> = {
  DAMAGED: 'returns.reasons.damaged',
  WRONG_ITEM: 'returns.reasons.wrong',
  EXPIRED: 'returns.reasons.expired',
  UNDERWEIGHT: 'returns.reasons.underweight',
  MISSING: 'returns.reasons.missing',
  QUALITY: 'returns.reasons.quality',
  OTHER: 'returns.reasons.other',
};
const RESOLUTION_KEYS: Record<string, string> = {
  REFUND: 'returns.resolution.refund',
  REPLACEMENT: 'returns.resolution.replacement',
  COUPON: 'returns.resolution.coupon',
  REJECTED: 'returns.resolution.rejected',
};
const resolutionLabel = (value: unknown, t: (key: string) => string): string => {
  if (!value) return '—';
  const key = RESOLUTION_KEYS[String(value)];
  return key ? t(key) : localizedStatusLabel(String(value), t);
};

export function ReturnsScreen() {
  const route = useRoute<any>();
  const orderId = String(route.params?.orderId ?? '');
  return <ReturnsContent key={orderId} orderId={orderId} />;
}

function ReturnsContent({ orderId }: { orderId: string }) {
  const { colors, radius } = useTheme();
  const { t } = useLocale();
  const navigation = useNavigation();
  const api = useBuyerApi();
  const [reason, setReason] = useState<(typeof REASONS)[number]>('DAMAGED');
  const [note, setNote] = useState('');
  const [items, setItems] = useState<any[]>([]);
  const [lines, setLines] = useState<{ id: string; name: string; quantity: number }[]>([]);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [loadedOrderId, setLoadedOrderId] = useState<string | null>(null);
  const [linesError, setLinesError] = useState(false);
  const [linesRetry, setLinesRetry] = useState(0);
  const linesReady = loadedOrderId === orderId && lines.length > 0;
  const listRequestId = useRef(0);
  const submittingRef = useRef(false);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [cancelBusyId, setCancelBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    const requestId = ++listRequestId.current;
    try {
      const r = await api.raw.listReturnRequests({ limit: 50 });
      if (requestId !== listRequestId.current) return;
      setItems(Array.isArray(r) ? r : []);
      setError('');
    } catch (e) {
      if (requestId !== listRequestId.current) return;
      setError(errorMessage(e));
      setItems([]);
    }
  }, [api]);

  useEffect(() => {
    setLoadedOrderId(null);
    setLines([]);
    setPicked(new Set());
    setLinesError(false);
    if (!orderId) return;
    let cancelled = false;
    api.getOrderById(orderId)
      .then((o) => {
        if (cancelled) return;
        if (String(o.id) !== orderId) { setLinesError(true); return; }
        const next = (o.items ?? []).map((it: any) => ({
          id: String(it.id),
          name: String(it.name ?? it.productId),
          quantity: it.quantity ?? 1,
        })).filter((it: { id: string }) => it.id && it.id !== 'undefined' && it.id !== 'null');
        if (!next.length || next.length !== (o.items ?? []).length || new Set(next.map((it: { id: string }) => it.id)).size !== next.length) { setLinesError(true); return; }
        setLines(next);
        setPicked(new Set(next.map((it: { id: string }) => it.id)));
        setLoadedOrderId(orderId);
      })
      .catch(() => { if (!cancelled) setLinesError(true); });
    return () => { cancelled = true; };
  }, [api, orderId, linesRetry]);

  useEffect(() => { void load(); return () => { listRequestId.current += 1; }; }, [load]);
  const styles = useMemo(() => makeStyles(colors), [colors]);

  // One open return per order (backend enforces with a unique conflict).
  const existingPending = items.find(
    (r: any) => String(r.orderId) === orderId && r.status === 'PENDING',
  );

  const submit = async () => {
    if (submittingRef.current) return;
    if (!orderId.trim()) { toast('info', t('returns.needOrderId')); return; }
    if (!linesReady || picked.size === 0) { toast('info', t('returns.selectItem')); return; }
    const ids = lines.filter((line) => picked.has(line.id)).map((line) => line.id);
    if (ids.length !== picked.size || ids.length === 0) return;
    submittingRef.current = true;
    setSubmitting(true);
    try {
      await api.requestReturn(orderId.trim(), reason, {
        ...(note.trim() ? { description: note.trim() } : {}),
        ...(ids.length && ids.length < lines.length ? { orderItemIds: ids } : {}),
      });
      toast('success', ids.length && ids.length < lines.length ? t('returns.partialRequested') : t('returns.requested'));
      setNote('');
      await load();
    } catch (e) {
      if (String((e as { code?: string })?.code ?? '') === 'CONFLICT'
        || errorMessage(e).toLowerCase().includes('already requested')) {
        toast('info', t('returns.alreadyRequestedToast'));
        await load();
      } else {
        toast('error', errorMessage(e));
      }
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  const cancel = async (id: string) => {
    if (cancelBusyId) return;
    setCancelBusyId(id);
    try {
      await api.raw.cancelReturnRequest(id);
      toast('success', t('returns.cancelled'));
      await load();
    } catch (e) {
      toast('error', errorMessage(e));
    } finally {
      setCancelBusyId(null);
    }
  };

  return (
    <View style={styles.root}>
      <ScreenHeader title={t('returns.title')} onBack={() => navigation.goBack()} />

      {orderId ? (
        existingPending ? (
          <View
            style={[styles.banner, { borderColor: colors.border, backgroundColor: colors.surface, borderRadius: radius.md }]}
            accessibilityRole="alert"
          >
            <Text style={[type.bodyStrong, { color: colors.text }]}>{t('returns.alreadyRequested')}</Text>
            <Text style={[type.caption, { color: colors.textMuted, marginTop: 4 }]}>
              {localizedStatusLabel(String(existingPending.status), t)} · {t(REASON_KEYS[existingPending.reasonCode as keyof typeof REASON_KEYS] ?? 'returns.reasons.other')} · {t('returns.seeStatusBelow')}
            </Text>
          </View>
        ) : (
        <>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 8 }}>
        {REASONS.map((r) => (
          <TouchableOpacity
            key={r}
            onPress={() => setReason(r)}
            style={[styles.chip, { borderColor: reason === r ? colors.accent : colors.border, backgroundColor: reason === r ? colors.accentPale : colors.surface, borderRadius: radius.full }]}
            accessibilityRole="button"
            accessibilityLabel={t(REASON_KEYS[r])}
            accessibilityState={{ selected: reason === r }}
          >
            <Text style={[type.label, { color: reason === r ? colors.accentDeep : colors.text }]}>{t(REASON_KEYS[r])}</Text>
          </TouchableOpacity>
        ))}
      </View>
      {linesError ? <EmptyStateView kind="error" onCTA={() => setLinesRetry((n) => n + 1)} /> : !linesReady ? <Text accessibilityLiveRegion="polite" style={[type.caption, { color: colors.textMuted }]}>{t('profile.loading')}</Text> : null}
      {linesReady ? (
        <View style={{ marginTop: 12, gap: 4 }} accessibilityRole="list" accessibilityLabel={t('returns.itemsLabel')}>
          <Text style={[type.caption, { color: colors.textMuted }]}>{t('returns.items')}</Text>
          {lines.map((line) => {
            const on = picked.has(line.id);
            return (
              <TouchableOpacity
                key={line.id}
                onPress={() => setPicked((prev) => {
                  const next = new Set(prev);
                  if (next.has(line.id)) next.delete(line.id); else next.add(line.id);
                  return next;
                })}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: on }}
                accessibilityLabel={`${line.name}, ${t('cart.quantity').replace('{count}', String(line.quantity))}`}
                style={[styles.line, { borderColor: on ? colors.accent : colors.border, backgroundColor: on ? colors.accentPale : colors.surface }]}
              >
                <Text style={[type.body, { color: colors.text, flex: 1 }]}>
                  {line.name} × {line.quantity}
                </Text>
                <Text style={[type.label, { color: on ? colors.accent : colors.textMuted }]}>{on ? t('returns.return') : t('returns.keep')}</Text>
              </TouchableOpacity>
            );
          })}
        </View>
      ) : null}
      <TextInput
        style={styles.input}
        value={note}
        onChangeText={setNote}
        placeholder={t('returns.descriptionPlaceholder')}
        placeholderTextColor={colors.textMuted}
        accessibilityLabel={t('returns.description')}
      />
      <View style={{ marginTop: 8 }}>
         <AppButton title={t('returns.submit')} onPress={() => void submit()} disabled={submitting || !linesReady || picked.size === 0} />
      </View>
        </>
        )
      ) : (
        <EmptyStateView kind="returns" onCTA={() => (navigation as any).navigate('orders')} />
      )}

      {error ? <EmptyStateView kind="error" onCTA={() => void load()} /> : (
        <FlatList
          style={{ marginTop: 16 }}
          data={items}
          keyExtractor={(x: any) => String(x.id)}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); void load().finally(() => setRefreshing(false)); }} />}
          ListEmptyComponent={null}
          renderItem={({ item }: { item: any }) => (
            <View style={styles.card}>
              <View style={{ flex: 1 }}>
                <Text style={[type.bodyStrong, { color: colors.text }]}>
                  {localizedStatusLabel(String(item.status ?? ''), t)} · {t(REASON_KEYS[item.reasonCode as (typeof REASONS)[number]] ?? 'returns.reasons.other')}
                </Text>
                <Text style={[type.caption, { color: colors.textMuted }]}>
                  {String(item.orderId).slice(0, 8)} · {resolutionLabel(item.resolutionType, t)}
                  {item.resolutionAmountPaisa ? ` · ${formatPaisa(item.resolutionAmountPaisa)}` : ''}
                </Text>
              </View>
              {item.status === 'PENDING' ? <AppButton title={t('returns.cancel')} variant="danger" disabled={cancelBusyId === String(item.id)} onPress={() => void cancel(String(item.id))} /> : null}
            </View>
          )}
        />
      )}
    </View>
  );
}

function makeStyles(colors: ReturnType<typeof useTheme>['colors']) {
  return StyleSheet.create({
    root: { flex: 1, padding: 16, backgroundColor: colors.bgRaised, maxWidth: maxContentWidth(), alignSelf: 'center', width: '100%' },
    header: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 16 },
    back: { width: MIN_TAP_TARGET, height: MIN_TAP_TARGET, alignItems: 'center', justifyContent: 'center', marginLeft: -12 },
    input: { borderWidth: 1, borderColor: colors.borderStrong, borderRadius: 8, padding: 8, minHeight: 44, marginTop: 8, backgroundColor: colors.surface, color: colors.text },
    chip: { minHeight: MIN_TAP_TARGET, paddingHorizontal: 12, justifyContent: 'center', borderWidth: 1 },
    banner: { padding: 12, borderWidth: 1, marginTop: 8 },
    line: { minHeight: MIN_TAP_TARGET, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, borderWidth: 1, borderRadius: 8 },
    card: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  });
}
