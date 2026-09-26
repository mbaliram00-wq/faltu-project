/**
 * AddressPicker — list, add, remove delivery addresses.
 * Used in ProfileScreen and checkout flow.
 */
import React, { useState, useCallback, useEffect, useMemo } from 'react';
import {
  Alert,
  KeyboardAvoidingView,
  Platform,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
  ActivityIndicator,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { DISABLED_OPACITY } from '@faltu/web-tokens/rn';
import { useTheme } from '../theme/ThemeProvider';
import { type, MIN_TAP_TARGET } from '../theme/type';
import { useNavigation } from '@react-navigation/native';
import { useBuyerApi, errorMessage } from '../hooks/useBuyerApi';
import { EmptyStateView } from '../components/EmptyStateView';
import { SkeletonView } from '../components/SkeletonView';
import type { SkeletonBlock } from '../components/SkeletonView';
import { toast } from '../components/ToastContainer';
import { maxContentWidth } from '../theme/adaptive';

const ADDR_SKELETON: SkeletonBlock[] = [
  { kind: 'text', widthRatio: 0.7, heightPx: 16 },
  { kind: 'text', widthRatio: 0.5, heightPx: 14 },
  { kind: 'divider', widthRatio: 1, heightPx: 1 },
  { kind: 'text', widthRatio: 0.7, heightPx: 16 },
  { kind: 'text', widthRatio: 0.5, heightPx: 14 },
];

export function AddressPickerScreen() {
  const { colors } = useTheme();
  const navigation = useNavigation();
  const api = useBuyerApi();

  const [addresses, setAddresses] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [label, setLabel] = useState('');
  const [line1, setLine1] = useState('');
  const [adding, setAdding] = useState(false);
  const line1Ref = React.useRef<any>(null);

  const load = useCallback(async () => {
    try {
      const r = await api.listDeliveryPins();
      setAddresses(r.items ?? []);
      setError('');
    } catch (e) {
      setError(errorMessage(e));
    }
  }, [api]);

  useEffect(() => {
    void load().finally(() => setLoading(false));
  }, [load]);

  const onRefresh = useCallback(() => {
    setRefreshing(true);
    void load().finally(() => setRefreshing(false));
  }, [load]);

  const addAddress = useCallback(async () => {
    if (!line1.trim()) { toast('info', 'Enter an address'); return; }
    setAdding(true);
    try {
      await api.addDeliveryPin(0, 0, label.trim() || line1.trim());
      setLine1('');
      setLabel('');
      await load();
      toast('success', 'Address added');
    } catch (e) {
      toast('error', errorMessage(e));
    } finally {
      setAdding(false);
    }
  }, [api, line1, label, load]);

  const removeAddress = useCallback(async (id: string) => {
    try {
      await api.removeDeliveryPin(id);
      await load();
      toast('info', 'Address removed');
    } catch (e) {
      toast('error', errorMessage(e));
    }
  }, [api, load]);

  const confirmRemove = useCallback((id: string) => {
    Alert.alert('Remove address?', 'This address will no longer be available at checkout.', [
      { text: 'Remove', style: 'destructive', onPress: () => void removeAddress(id) },
      { text: 'Cancel', style: 'cancel' },
    ]);
  }, [removeAddress]);

  const styles = useMemo(() => makeStyles(colors), [colors]);

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
    <ScrollView
      style={styles.root}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
      contentContainerStyle={styles.scrollContent}
      keyboardShouldPersistTaps="handled"
    >
      <View style={styles.header}>
        <TouchableOpacity
          onPress={() => navigation.goBack()}
          style={styles.backBtn}
          accessibilityRole="button"
          accessibilityLabel="Go back"
        >
          <Feather name="arrow-left" size={20} color={colors.text} />
        </TouchableOpacity>
        <Text style={styles.title}>Addresses</Text>
      </View>

      {/* Add form */}
      <View style={styles.form}>
        <TextInput
          ref={line1Ref}
          style={styles.input}
          placeholder="Address line 1"
          value={line1}
          onChangeText={setLine1}
          placeholderTextColor={colors.textMuted}
          accessibilityLabel="Address line 1"
        />
        <TextInput
          style={styles.input}
          placeholder="Label (home, work…)"
          value={label}
          onChangeText={setLabel}
          placeholderTextColor={colors.textMuted}
          accessibilityLabel="Label (home, work)"
        />
        <TouchableOpacity
          style={[styles.addBtn, { backgroundColor: colors.accent }, adding && { opacity: DISABLED_OPACITY }]}
          onPress={() => void addAddress()}
          disabled={adding}
          accessibilityRole="button"
          accessibilityLabel="Add address"
          accessibilityState={{ disabled: adding, busy: adding }}
        >
          {adding ? (
            <ActivityIndicator size="small" color={colors.textOnAccent} />
          ) : (
            <Text style={styles.addBtnText}>Add Address</Text>
          )}
        </TouchableOpacity>
      </View>

      {/* List */}
      {loading ? (
        <SkeletonView blocks={ADDR_SKELETON} />
      ) : error ? (
        <EmptyStateView kind="offline" onCTA={() => void load()} />
      ) : addresses.length === 0 ? (
        <EmptyStateView kind="address" onCTA={() => line1Ref.current?.focus?.()} />
      ) : (
        addresses.map((a) => (
          <View key={a.id} style={[styles.card, styles.cardBg]}>
            <View style={styles.cardBody}>
              <Text style={[styles.addrLabel, styles.addrLabelText]}>{a.label ?? '—'}</Text>
              <Text style={[styles.addrDetail, styles.addrDetailText]}>
                {a.citySlug ?? '—'} · {a.lat || a.lng ? `${Number(a.lat ?? 0).toFixed(3)}, ${Number(a.lng ?? 0).toFixed(3)}` : 'No GPS pin'}
              </Text>
            </View>
            <TouchableOpacity
              onPress={() => confirmRemove(a.id)}
              style={styles.iconBtn}
              accessibilityRole="button"
              accessibilityLabel={`Remove ${a.label ?? 'address'}`}
            >
              <Feather name="trash-2" size={16} color={colors.danger} />
            </TouchableOpacity>
          </View>
        ))
      )}
    </ScrollView>
    </KeyboardAvoidingView>
  );
}

function makeStyles(colors: ReturnType<typeof useTheme>['colors']) {
  return StyleSheet.create({
    root: { flex: 1, backgroundColor: colors.bgRaised, padding: 16, maxWidth: maxContentWidth(), alignSelf: 'center', width: '100%' },
    header: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 16 },
    backBtn: { width: MIN_TAP_TARGET, height: MIN_TAP_TARGET, alignItems: 'center', justifyContent: 'center', marginLeft: -12 },
    title: { ...type.title, color: colors.text },
    form: { gap: 8, marginBottom: 16 },
    input: {
      borderWidth: 1, borderColor: colors.borderStrong, borderRadius: 10, padding: 10,
      minHeight: MIN_TAP_TARGET, backgroundColor: colors.surface, color: colors.text, fontSize: 14,
    },
    addBtn: { paddingVertical: 12, minHeight: MIN_TAP_TARGET, justifyContent: 'center', borderRadius: 10, alignItems: 'center' },
    addBtnText: { color: colors.textOnAccent, fontWeight: '600', fontSize: 14 },
    card: {
      flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12,
      borderRadius: 10, borderWidth: StyleSheet.hairlineWidth, marginBottom: 8,
    },
    addrLabel: { fontWeight: '600', fontSize: 14 },
    addrDetail: { fontSize: 12, marginTop: 2 },
    scrollContent: { paddingBottom: 40 },
    cardBg: { backgroundColor: colors.surface, borderColor: colors.border },
    cardBody: { flex: 1 },
    addrLabelText: { color: colors.text },
    addrDetailText: { color: colors.textMuted },
    iconBtn: { width: MIN_TAP_TARGET, height: MIN_TAP_TARGET, alignItems: 'center', justifyContent: 'center' },
  });
}
