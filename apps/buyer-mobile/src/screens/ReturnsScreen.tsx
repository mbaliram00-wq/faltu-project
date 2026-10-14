import React, { useCallback, useEffect, useMemo, useState } from 'react';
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
import { statusLabel } from '../utils/statusLabel';
import { RETURN_REASON_CODES } from '@faltu/api-client';

const REASONS = RETURN_REASON_CODES;
const REASON_LABEL: Record<(typeof REASONS)[number], string> = {
  DAMAGED: 'Damaged',
  WRONG_ITEM: 'Wrong item',
  EXPIRED: 'Expired',
  UNDERWEIGHT: 'Underweight',
  MISSING: 'Missing item',
  QUALITY: 'Quality',
  OTHER: 'Other',
};

export function ReturnsScreen() {
  const { colors, radius } = useTheme();
  const navigation = useNavigation();
  const route = useRoute<any>();
  const api = useBuyerApi();
  const [orderId, setOrderId] = useState(String(route.params?.orderId ?? ''));
  const [reason, setReason] = useState<(typeof REASONS)[number]>('DAMAGED');
  const [note, setNote] = useState('');
  const [items, setItems] = useState<any[]>([]);
  const [lines, setLines] = useState<{ id: string; name: string; quantity: number }[]>([]);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    try {
      const r = await api.raw.listReturnRequests({ limit: 50 });
      setItems(Array.isArray(r) ? r : []);
      setError('');
    } catch (e) {
      setError(errorMessage(e));
      setItems([]);
    }
  }, [api]);

  useEffect(() => {
    if (!orderId) { setLines([]); setPicked(new Set()); return; }
    let cancelled = false;
    api.getOrderById(orderId)
      .then((o) => {
        if (cancelled) return;
        const next = (o.items ?? []).map((it: any) => ({
          id: String(it.id),
          name: String(it.name ?? it.productId),
          quantity: it.quantity ?? 1,
        })).filter((it: { id: string }) => it.id && it.id !== 'undefined');
        setLines(next);
        setPicked(new Set(next.map((it: { id: string }) => it.id)));
      })
      .catch(() => { if (!cancelled) setLines([]); });
    return () => { cancelled = true; };
  }, [api, orderId]);

  useEffect(() => { void load(); }, [load]);
  const styles = useMemo(() => makeStyles(colors), [colors]);

  // One open return per order (backend enforces with a unique conflict).
  const existingPending = items.find(
    (r: any) => String(r.orderId) === orderId && r.status === 'PENDING',
  );

  const submit = async () => {
    if (submitting) return;
    if (!orderId.trim()) { toast('info', 'Need an order id'); return; }
    if (lines.length > 0 && picked.size === 0) { toast('info', 'Pick at least one item'); return; }
    setSubmitting(true);
    try {
      const ids = [...picked];
      await api.requestReturn(orderId.trim(), reason, {
        ...(note.trim() ? { description: note.trim() } : {}),
        ...(ids.length && ids.length < lines.length ? { orderItemIds: ids } : {}),
      });
      toast('success', ids.length && ids.length < lines.length ? 'Partial return requested' : 'Return requested');
      setNote('');
      await load();
    } catch (e) {
      if (String((e as { code?: string })?.code ?? '') === 'CONFLICT'
        || errorMessage(e).toLowerCase().includes('already requested')) {
        toast('info', 'Return already requested for this order');
        await load();
      } else {
        toast('error', errorMessage(e));
      }
    } finally {
      setSubmitting(false);
    }
  };

  const cancel = async (id: string) => {
    try {
      await api.raw.cancelReturnRequest(id);
      toast('success', 'Cancelled');
      await load();
    } catch (e) {
      toast('error', errorMessage(e));
    }
  };

  return (
    <View style={styles.root}>
      <ScreenHeader title="Returns" onBack={() => navigation.goBack()} />

      {orderId ? (
        existingPending ? (
          <View
            style={[styles.banner, { borderColor: colors.border, backgroundColor: colors.surface, borderRadius: radius.md }]}
            accessibilityRole="alert"
          >
            <Text style={[type.bodyStrong, { color: colors.text }]}>Return already requested</Text>
            <Text style={[type.caption, { color: colors.textMuted, marginTop: 4 }]}>
              {statusLabel(String(existingPending.status))} · {REASON_LABEL[existingPending.reasonCode as keyof typeof REASON_LABEL] ?? existingPending.reasonCode} · see status below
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
            accessibilityLabel={REASON_LABEL[r]}
            accessibilityState={{ selected: reason === r }}
          >
            <Text style={[type.label, { color: reason === r ? colors.accentDeep : colors.text }]}>{REASON_LABEL[r]}</Text>
          </TouchableOpacity>
        ))}
      </View>
      {lines.length > 0 ? (
        <View style={{ marginTop: 12, gap: 4 }} accessibilityRole="list" accessibilityLabel="Items to return">
          <Text style={[type.caption, { color: colors.textMuted }]}>Items to return</Text>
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
                accessibilityLabel={`${line.name}, quantity ${line.quantity}`}
                style={[styles.line, { borderColor: on ? colors.accent : colors.border, backgroundColor: on ? colors.accentPale : colors.surface }]}
              >
                <Text style={[type.body, { color: colors.text, flex: 1 }]} numberOfLines={1}>
                  {line.name} × {line.quantity}
                </Text>
                <Text style={[type.label, { color: on ? colors.accent : colors.textMuted }]}>{on ? 'Return' : 'Keep'}</Text>
              </TouchableOpacity>
            );
          })}
        </View>
      ) : null}
      <TextInput
        style={styles.input}
        value={note}
        onChangeText={setNote}
        placeholder="What happened? (optional)"
        placeholderTextColor={colors.textMuted}
        accessibilityLabel="Return description"
      />
      <View style={{ marginTop: 8 }}>
        <AppButton title="Submit return" onPress={() => void submit()} disabled={submitting} />
      </View>
        </>
        )
      ) : (
        <EmptyStateView kind="returns" onCTA={() => (navigation as any).navigate('orders')} />
      )}

      {error ? <EmptyStateView kind="offline" onCTA={() => void load()} /> : (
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
                  {statusLabel(String(item.status ?? ''))} · {REASON_LABEL[item.reasonCode as (typeof REASONS)[number]] ?? item.reasonCode}
                </Text>
                <Text style={[type.caption, { color: colors.textMuted }]}>
                  {String(item.orderId).slice(0, 8)} · {item.resolutionType ?? '—'}
                  {item.resolutionAmountPaisa ? ` · ${formatPaisa(item.resolutionAmountPaisa)}` : ''}
                </Text>
              </View>
              {item.status === 'PENDING' ? <AppButton title="Cancel" variant="danger" onPress={() => void cancel(String(item.id))} /> : null}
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
    chip: { minHeight: 40, paddingHorizontal: 12, justifyContent: 'center', borderWidth: 1 },
    banner: { padding: 12, borderWidth: 1, marginTop: 8 },
    line: { minHeight: MIN_TAP_TARGET, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, borderWidth: 1, borderRadius: 8 },
    card: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  });
}
