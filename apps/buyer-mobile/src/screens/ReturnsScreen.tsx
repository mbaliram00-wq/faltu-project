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

const REASONS = ['DAMAGED', 'WRONG_ITEM', 'EXPIRED', 'QUALITY', 'OTHER'] as const;
const REASON_LABEL: Record<(typeof REASONS)[number], string> = {
  DAMAGED: 'Damaged',
  WRONG_ITEM: 'Wrong item',
  EXPIRED: 'Expired',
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
  const [error, setError] = useState('');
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

  useEffect(() => { void load(); }, [load]);
  const styles = useMemo(() => makeStyles(colors), [colors]);

  const submit = async () => {
    if (!orderId.trim()) { toast('info', 'Need an order id'); return; }
    try {
      await api.requestReturn(orderId.trim(), reason);
      toast('success', 'Return requested');
      setNote('');
      await load();
    } catch (e) {
      toast('error', errorMessage(e));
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
      <TextInput
        style={styles.input}
        value={note}
        onChangeText={setNote}
        placeholder="What happened? (optional)"
        placeholderTextColor={colors.textMuted}
        accessibilityLabel="Return description"
      />
      <View style={{ marginTop: 8 }}><AppButton title="Submit return" onPress={() => void submit()} /></View>
        </>
      ) : (
        <Text style={[type.caption, { color: colors.textMuted, marginTop: 8 }]}>
          Request a return from an order in Orders.
        </Text>
      )}

      {error ? <EmptyStateView kind="offline" onCTA={() => void load()} /> : (
        <FlatList
          style={{ marginTop: 16 }}
          data={items}
          keyExtractor={(x: any) => String(x.id)}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); void load().finally(() => setRefreshing(false)); }} />}
          ListEmptyComponent={<Text style={[type.caption, { color: colors.textMuted }]}>No return requests yet.</Text>}
          renderItem={({ item }: { item: any }) => (
            <View style={styles.card}>
              <View style={{ flex: 1 }}>
                <Text style={[type.bodyStrong, { color: colors.text }]}>
                  {String(item.status ?? '').replace(/_/g, ' ')} · {REASON_LABEL[item.reasonCode as (typeof REASONS)[number]] ?? item.reasonCode}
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
    card: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  });
}
