/**
 * AddressPicker — list, add, remove delivery addresses.
 * Used in ProfileScreen and checkout flow.
 */
import React, { useState, useCallback, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import {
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
import { useLocation } from '../state/LocationContext';
import { EmptyStateView } from '../components/EmptyStateView';
import { ScreenHeader } from '../components/ScreenHeader';
import { DialogModal } from '../components/DialogModal';
import { SkeletonView } from '../components/SkeletonView';
import type { SkeletonBlock } from '../components/SkeletonView';
import { toast } from '../components/ToastContainer';
import { maxContentWidth } from '../theme/adaptive';
import { composePinLabel, pinLines } from '../utils/addressDisplay';
import { useLocale } from '../i18n/LocaleProvider';
import { useSecureAuth } from '../state/SecureAuthProvider';
import AddressPinMap from '../components/AddressPinMap';

const ADDR_SKELETON: SkeletonBlock[] = [
  { kind: 'text', widthRatio: 0.7, heightPx: 16 },
  { kind: 'text', widthRatio: 0.5, heightPx: 14 },
  { kind: 'divider', widthRatio: 1, heightPx: 1 },
  { kind: 'text', widthRatio: 0.7, heightPx: 16 },
  { kind: 'text', widthRatio: 0.5, heightPx: 14 },
];

export function AddressPickerScreen() {
  const { token, loading: authLoading } = useSecureAuth();
  const [session, setSession] = useState({ token, revision: 0 });
  if (session.token !== token) {
    setSession({ token, revision: session.revision + 1 });
    return null;
  }
  if (authLoading) return null;
  return <AddressPickerContent key={session.revision} signedIn={Boolean(token)} />;
}

function AddressPickerContent({ signedIn }: { signedIn: boolean }) {
  const { colors } = useTheme();
  const { t } = useLocale();
  const navigation = useNavigation();
  const api = useBuyerApi();
  const { lat, lng, requestLocation, setLocation } = useLocation();

  const [addresses, setAddresses] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [label, setLabel] = useState('');
  const [line1, setLine1] = useState('');
  const [locality, setLocality] = useState('');
  const [landmark, setLandmark] = useState('');
  const [blockName, setBlockName] = useState('');
  const [district, setDistrict] = useState('');
  const [pincode, setPincode] = useState('');
  const [draftPin, setDraftPin] = useState<{ lat: number; lng: number } | null>(null);
  const [pinningDraft, setPinningDraft] = useState(false);
  const [editingDraftPin, setEditingDraftPin] = useState(false);
  const [adding, setAdding] = useState(false);
  const [selectingAddressId, setSelectingAddressId] = useState<string | null>(null);
  const [locating, setLocating] = useState(false);
  const [removeTarget, setRemoveTarget] = useState<{ id: string; name: string } | null>(null);
  const [removing, setRemoving] = useState(false);
  const line1Ref = React.useRef<any>(null);

  const active = useRef(false);
  const requestId = useRef(0);
  const actionLock = useRef(false);
  useLayoutEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
      requestId.current += 1;
    };
  }, []);

  const load = useCallback(async (refresh = false) => {
    if (!active.current) return;
    const id = ++requestId.current;
    if (!signedIn) {
      setAddresses([]);
      setLoading(false);
      setRefreshing(false);
      return;
    }
    setRefreshing(refresh);
    setLoading(!refresh);
    try {
      const r = await api.listDeliveryPins();
      if (!active.current || id !== requestId.current) return;
      setAddresses(r.items ?? []);
      setError('');
    } catch (e) {
      if (!active.current || id !== requestId.current) return;
      setError(errorMessage(e));
    } finally {
      if (active.current && id === requestId.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, [api, signedIn]);

  useEffect(() => { void load(); }, [load]);
  const onRefresh = useCallback(() => { void load(true); }, [load]);

  const captureAddressPin = useCallback(async () => {
    if (!active.current || !signedIn || actionLock.current) return;
    actionLock.current = true;
    setPinningDraft(true);
    setEditingDraftPin(false);
    try {
      // Always acquire a fresh fix for a new address. Reusing the last cached
      // buyer location silently attached typed address text to stale coords.
      const fix = await requestLocation({ apply: false, allowLastKnown: false });
      if (!active.current) return;
      if (!fix) {
        toast('error', t('addr.locationUnavailable'));
        return;
      }
      setDraftPin({ lat: fix.lat, lng: fix.lng });
      toast('success', t('addr.pinCaptured'));
    } catch (e) {
      if (active.current) toast('error', errorMessage(e));
    } finally {
      actionLock.current = false;
      if (active.current) setPinningDraft(false);
    }
  }, [requestLocation, t, signedIn]);

  const addAddress = useCallback(async () => {
    if (!active.current || !signedIn || actionLock.current) return;
    if (!line1.trim()) { toast('info', t('addr.enterAddress')); return; }
    if (!draftPin) { toast('info', t('addr.pinRequired')); return; }
    if (pincode.trim() && !/^\d{6}$/.test(pincode.trim())) {
      toast('info', t('addr.invalidPincode'));
      return;
    }
    actionLock.current = true;
    setAdding(true);
    try {
      const book = await api.addDeliveryPin(
        draftPin.lat,
        draftPin.lng,
        composePinLabel(label, line1, { locality, landmark, block: blockName, district, pincode }),
      );
      if (!active.current) return;
      const saved = book.items?.[0];
      if (!saved?.id) throw new Error(t('addr.saveUnconfirmed'));
      // Clear the draft as soon as the address book write succeeds, so a later
      // activation failure cannot cause a duplicate address on the next tap.
      setLine1('');
      setLabel('');
      setLocality('');
      setLandmark('');
      setBlockName('');
      setDistrict('');
      setPincode('');
      setDraftPin(null);
      setEditingDraftPin(false);
      await load();
      if (!active.current) return;
      // Keep the primary server-side /cart/pin in sync with the new saved address.
      // Checkout already uses the explicitly selected coordinates; this keeps
      // other server-default consumers and future sessions consistent too.
      try {
        const activated = await api.useDeliveryPin(saved.id);
        if (!active.current) return;
        await setLocation(activated.pin.lat, activated.pin.lng, activated.pin.label ?? undefined);
        if (active.current) toast('success', t('addr.addedSelected'));
      } catch (e) {
        if (active.current) toast('error', t('addr.selectionFailed').replace('{error}', errorMessage(e)));
      }
    } catch (e) {
      if (active.current) toast('error', errorMessage(e));
    } finally {
      actionLock.current = false;
      if (active.current) setAdding(false);
    }
  }, [api, line1, label, locality, landmark, blockName, district, pincode, draftPin, load, setLocation, t, signedIn]);

  const removeAddress = useCallback(async () => {
    const target = removeTarget;
    if (!active.current || !signedIn || actionLock.current || !target) return;
    actionLock.current = true;
    setRemoving(true);
    try {
      await api.removeDeliveryPin(target.id);
      if (!active.current) return;
      await load();
      if (active.current) toast('info', t('addr.removed'));
    } catch (e) {
      if (active.current) toast('error', errorMessage(e));
    } finally {
      actionLock.current = false;
      if (active.current) {
        setRemoving(false);
        setRemoveTarget(null);
      }
    }
  }, [api, load, removeTarget, t, signedIn]);

  const selectCurrentLocation = useCallback(async () => {
    if (!active.current || actionLock.current || locating) return;
    actionLock.current = true;
    setLocating(true);
    try {
      const fix = await requestLocation();
      if (!active.current) return;
      if (!fix) {
        toast('error', t('addr.locationUnavailable'));
        return;
      }
      // Current location remains usable locally if account sync is offline;
      // a signed-in buyer also updates the server-side primary pin. Do not
      // leave the screen when that server sync fails: the buyer can retry
      // instead of carrying a silently inconsistent selected pin.
      let serverSyncFailed = false;
      if (signedIn) {
        try {
          await api.setDeliveryPin(fix.lat, fix.lng);
        } catch (e) {
          serverSyncFailed = true;
          if (active.current) toast('error', t('addr.selectionFailed').replace('{error}', errorMessage(e)));
        }
      }
      if (active.current && !serverSyncFailed) navigation.goBack();
    } finally {
      actionLock.current = false;
      if (active.current) setLocating(false);
    }
  }, [api, locating, navigation, requestLocation, signedIn, t]);

  const styles = useMemo(() => makeStyles(colors), [colors]);

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
    <ScrollView
      style={styles.root}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
      contentContainerStyle={styles.scrollContent}
      keyboardShouldPersistTaps="handled"
    >
      <ScreenHeader title={t('addr.title')} onBack={() => navigation.goBack()} />

      <TouchableOpacity
        style={[styles.gpsBtn, { borderColor: colors.border, backgroundColor: colors.surface }]}
        testID="address-use-gps"
        onPress={() => void selectCurrentLocation()}
        disabled={locating}
        accessibilityRole="button"
        accessibilityLabel={t('addr.gps')}
        accessibilityState={{ disabled: locating, busy: locating }}
      >
        {locating ? (
          <ActivityIndicator size="small" color={colors.accent} />
        ) : (
          <Feather name="navigation" size={16} color={colors.accent}  importantForAccessibility="no" />
        )}
        <Text style={[type.bodyStrong, { color: colors.accent }]}>{t('addr.gps')}</Text>
      </TouchableOpacity>

      {/* List */}
      {!signedIn ? (
        <EmptyStateView kind="address" title={t('aux.signInTitle')} body={t('aux.signInBody')} />
      ) : loading ? (
        <SkeletonView blocks={ADDR_SKELETON} />
      ) : error ? (
        <EmptyStateView kind="error" onCTA={() => void load()} />
      ) : addresses.length === 0 ? (
        <EmptyStateView kind="address" onCTA={() => line1Ref.current?.focus?.()} />
      ) : (
        addresses.map((a) => {
          const selected =
            lat != null &&
            lng != null &&
            a.lat != null &&
            a.lng != null &&
            Math.abs(Number(a.lat) - lat) < 1e-4 &&
            Math.abs(Number(a.lng) - lng) < 1e-4;
          const lines = pinLines(a, t('addr.saved'));
          const choose = async () => {
            if (a.lat == null || a.lng == null) {
              toast('info', t('addr.noGps'));
              return;
            }
            if (!active.current || actionLock.current) return;
            actionLock.current = true;
            setSelectingAddressId(a.id);
            try {
              // The server owns the active delivery pin. Do not navigate away
              // until its selection succeeds and the client context is aligned.
              await api.useDeliveryPin(a.id);
              if (!active.current) return;
              await setLocation(Number(a.lat), Number(a.lng), a.label ?? undefined);
              if (active.current) navigation.goBack();
            } catch (e) {
              if (active.current) toast('error', errorMessage(e));
              // Stay on the picker so the buyer can retry or choose another pin.
            } finally {
              actionLock.current = false;
              if (active.current) setSelectingAddressId(null);
            }
          };
          return (
          <View key={a.id} style={[styles.card, styles.cardBg, selected && { borderColor: colors.accent, borderWidth: 1 }]}>
            <TouchableOpacity
              style={styles.cardBody}
              testID={lines.title.trim().toLowerCase() === 'home' ? 'address-saved-home' : `address-saved-${String(a.id)}`}
              onPress={() => void choose()}
              disabled={selectingAddressId !== null}
              accessibilityRole="button"
              accessibilityLabel={t('addr.deliverToA11y').replace('{name}', lines.title)}
              accessibilityState={{ selected, busy: selectingAddressId === a.id, disabled: selectingAddressId !== null }}
            >
              <Text style={[styles.addrLabel, styles.addrLabelText]}>{lines.title}</Text>
              {lines.detail ? <Text style={[styles.addrDetail, styles.addrDetailText]}>{lines.detail}</Text> : null}
              {selectingAddressId === a.id ? (
                <ActivityIndicator size="small" color={colors.accent} />
              ) : (
                <Text style={[styles.addrDetail, { color: colors.accent }]}>{selected ? t('addr.here') : t('addr.setDefault')}</Text>
              )}
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => setRemoveTarget({ id: a.id, name: lines.title })}
              disabled={selectingAddressId !== null || removing}
              style={styles.iconBtn}
              accessibilityRole="button"
              accessibilityLabel={t('addr.removeA11y').replace('{name}', lines.title)}
              accessibilityState={{ disabled: selectingAddressId !== null || removing }}
            >
              <Feather name="trash-2" size={16} color={colors.danger}  importantForAccessibility="no" />
            </TouchableOpacity>
          </View>
          );
        })
      )}

      {/* Add form */}
      {signedIn ? <View testID="address-add-form" style={styles.form}>
        <Text style={[type.bodyStrong, { color: colors.text }]} accessibilityRole="header">{t('addr.addAddress')}</Text>
        <TextInput
          ref={line1Ref}
          style={styles.input}
          placeholder={t('addr.line1')}
          value={line1}
          onChangeText={setLine1}
          placeholderTextColor={colors.textMuted}
          accessibilityLabel={t('addr.addressLine1A11y')}
        />
        <TextInput
          style={styles.input}
          placeholder={t('addr.label')}
          value={label}
          onChangeText={setLabel}
          placeholderTextColor={colors.textMuted}
          accessibilityLabel={t('addr.labelA11y')}
        />
        <TextInput
          style={styles.input}
          placeholder={t('addr.locality')}
          value={locality}
          onChangeText={setLocality}
          placeholderTextColor={colors.textMuted}
          accessibilityLabel={t('addr.locality')}
        />
        <TextInput
          style={styles.input}
          placeholder={t('addr.landmark')}
          value={landmark}
          onChangeText={setLandmark}
          placeholderTextColor={colors.textMuted}
          accessibilityLabel={t('addr.landmark')}
        />
        <TextInput
          style={styles.input}
          placeholder={t('addr.block')}
          value={blockName}
          onChangeText={setBlockName}
          placeholderTextColor={colors.textMuted}
          accessibilityLabel={t('addr.block')}
        />
        <TextInput
          style={styles.input}
          placeholder={t('addr.district')}
          value={district}
          onChangeText={setDistrict}
          placeholderTextColor={colors.textMuted}
          accessibilityLabel={t('addr.district')}
        />
        <TextInput
          style={styles.input}
          placeholder={t('addr.pincode')}
          value={pincode}
          onChangeText={setPincode}
          keyboardType="number-pad"
          maxLength={6}
          placeholderTextColor={colors.textMuted}
          accessibilityLabel={t('addr.pincode')}
        />
        <TouchableOpacity
          testID="address-draft-pin"
          style={[styles.gpsBtn, { borderColor: draftPin ? colors.accent : colors.border, backgroundColor: colors.surface }]}
          onPress={() => void captureAddressPin()}
          disabled={pinningDraft || adding}
          accessibilityRole="button"
          accessibilityLabel={t('addr.pinForAddress')}
          accessibilityState={{ disabled: pinningDraft || adding, busy: pinningDraft }}
        >
          {pinningDraft ? (
            <ActivityIndicator size="small" color={colors.accent} />
          ) : (
            <Feather name="map-pin" size={16} color={colors.accent}  importantForAccessibility="no" />
          )}
          <Text style={[type.bodyStrong, { color: colors.accent }]}>
            {draftPin ? t('addr.pinCaptured') : t('addr.pinForAddress')}
          </Text>
        </TouchableOpacity>
        {draftPin && Platform.OS !== 'web' ? (
          <View style={{ gap: 8 }}>
            <TouchableOpacity
              testID="address-adjust-map"
              style={[styles.gpsBtn, { borderColor: colors.border, backgroundColor: colors.surface }]}
              onPress={() => setEditingDraftPin((open) => !open)}
              disabled={adding || pinningDraft}
              accessibilityRole="button"
              accessibilityLabel={t('addr.adjustPin')}
              accessibilityState={{ selected: editingDraftPin, disabled: adding || pinningDraft }}
            >
              <Feather name="map" size={16} color={colors.accent}  importantForAccessibility="no" />
              <Text style={[type.bodyStrong, { color: colors.accent }]}>{t('addr.adjustPin')}</Text>
            </TouchableOpacity>
            {editingDraftPin ? (
              <AddressPinMap
                key={`${draftPin.lat}:${draftPin.lng}`}
                initialLocation={draftPin}
                onCancel={() => setEditingDraftPin(false)}
                onConfirm={(point) => {
                  setDraftPin(point);
                  setEditingDraftPin(false);
                  toast('success', t('addr.pinAdjusted'));
                }}
              />
            ) : null}
          </View>
        ) : null}
        <TouchableOpacity
          style={[styles.addBtn, { backgroundColor: colors.accent }, (adding || !line1.trim() || !draftPin) && { opacity: DISABLED_OPACITY }]}
          onPress={() => void addAddress()}
          disabled={adding || !line1.trim() || !draftPin}
          accessibilityRole="button"
          accessibilityLabel={t('addr.addAddress')}
          accessibilityState={{ disabled: adding || !line1.trim() || !draftPin, busy: adding }}
        >
          {adding ? (
            <ActivityIndicator size="small" color={colors.textOnAccentPrimary} />
          ) : (
            <Text style={styles.addBtnText}>{t('addr.add')}</Text>
          )}
        </TouchableOpacity>
      </View> : null}

    </ScrollView>
    <DialogModal
      visible={removeTarget !== null}
      title={t('addr.removeTitle')}
      body={t('addr.removeBody').replace('{name}', removeTarget?.name ?? '')}
      loading={removing}
      onClose={() => { if (!removing) setRemoveTarget(null); }}
      actions={[
        { label: t('addr.cancel'), kind: 'secondary', onPress: () => setRemoveTarget(null) },
        { label: t('addr.remove'), kind: 'destructive', onPress: removeAddress },
      ]}
    />
    </KeyboardAvoidingView>
  );
}

function makeStyles(colors: ReturnType<typeof useTheme>['colors']) {
  return StyleSheet.create({
    root: { flex: 1, backgroundColor: colors.bgRaised, padding: 16, maxWidth: maxContentWidth(), alignSelf: 'center', width: '100%' },
    header: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 16 },
    backBtn: { width: MIN_TAP_TARGET, height: MIN_TAP_TARGET, alignItems: 'center', justifyContent: 'center', marginLeft: -12 },
    title: { ...type.title, color: colors.text },
    gpsBtn: {
      flexDirection: 'row', alignItems: 'center', gap: 8, padding: 12,
      borderWidth: 1, borderRadius: 10, marginBottom: 16, minHeight: MIN_TAP_TARGET,
    },
    form: { gap: 8, marginBottom: 16 },
    input: {
      borderWidth: 1, borderColor: colors.borderStrong, borderRadius: 10, padding: 10,
      minHeight: MIN_TAP_TARGET, backgroundColor: colors.surface, color: colors.text, fontSize: 14,
    },
    addBtn: { paddingVertical: 12, minHeight: MIN_TAP_TARGET, justifyContent: 'center', borderRadius: 10, alignItems: 'center' },
    addBtnText: { color: colors.textOnAccentPrimary, fontWeight: '600', fontSize: 14 },
    card: {
      flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12,
      borderRadius: 10, borderWidth: StyleSheet.hairlineWidth, marginBottom: 8,
    },
    addrLabel: { fontWeight: '600', fontSize: 14 },
    addrDetail: { fontSize: 12, marginTop: 2, flexShrink: 1 },
    scrollContent: { paddingBottom: 40 },
    cardBg: { backgroundColor: colors.surface, borderColor: colors.border },
    cardBody: { flex: 1 },
    addrLabelText: { color: colors.text },
    addrDetailText: { color: colors.textMuted },
    iconBtn: { width: MIN_TAP_TARGET, height: MIN_TAP_TARGET, alignItems: 'center', justifyContent: 'center' },
  });
}
