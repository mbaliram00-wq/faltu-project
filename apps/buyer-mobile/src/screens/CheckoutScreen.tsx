/**
 * Checkout — confirmation mode: address, promo, tip, note, pay.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { DISABLED_OPACITY } from '@faltu/web-tokens/rn';
import { useNavigation, useRoute } from '@react-navigation/native';
import { useTheme } from '../theme/ThemeProvider';
import { type, MIN_TAP_TARGET } from '../theme/type';
import { useCart } from '../state/CartProvider';
import { useCatalog } from '../state/CatalogContext';
import { useBuyerApi, errorMessage } from '../hooks/useBuyerApi';
import { useSecureAuth } from '../state/SecureAuthProvider';
import { useLocation } from '../state/LocationContext';
import { requireBiometric } from '../infrastructure/biometric';
import { BillSummary } from '../components/BillSummary';
import { ScreenHeader } from '../components/ScreenHeader';
import { elevation } from '../theme/elevation';
import { EmptyStateView } from '../components/EmptyStateView';
import { formatPaisa } from '../components/PriceText';
import { toast } from '../components/ToastContainer';
import { maxContentWidth } from '../theme/adaptive';

const METHODS = ['UPI', 'CARD', 'COD'] as const;

export function CheckoutScreen() {
  const { colors, radius } = useTheme();
  const navigation = useNavigation();
  const route = useRoute<any>();
  const { cart, checkout: doCheckout, loadCart, checkoutState } = useCart();
  const { products, stores } = useCatalog();
  const api = useBuyerApi();
  const { token } = useSecureAuth();
  const { citySlug } = useLocation();

  const [promoCode, setPromoCode] = useState(String(route.params?.promoCode ?? ''));
  const [deliveryNote, setDeliveryNote] = useState(String(route.params?.deliveryNote ?? ''));
  const [tipRupees, setTipRupees] = useState(String(route.params?.tipRupees ?? ''));
  const [method, setMethod] = useState<(typeof METHODS)[number]>('UPI');
  const [addresses, setAddresses] = useState<any[]>([]);
  const [eta, setEta] = useState<number | null>(null);
  const [serviceable, setServiceable] = useState<boolean | null>(null);
  const [error, setError] = useState('');
  const inFlight = useRef(false);

  const lines = useMemo(
    () =>
      (cart?.items ?? []).map((line: any) => {
        const p = products.find((x: any) => String(x.id) === String(line.productId));
        return {
          ...line,
          name: line.name ?? p?.name,
          unitPricePaisa: line.unitPricePaisa ?? p?.pricePaisa ?? 0,
          savingsPaisa: line.savingsPaisa ?? p?.savingsPaisa ?? 0,
        };
      }),
    [cart, products],
  );
  const subtotalPaisa = lines.reduce((s: number, i: any) => s + i.unitPricePaisa * (i.quantity ?? 0), 0);
  const savingsPaisa = lines.reduce((s: number, i: any) => s + (i.savingsPaisa ?? 0) * (i.quantity ?? 0), 0);
  const pin = addresses[0];
  const placing = checkoutState.phase === 'CHECKING_OUT' || checkoutState.phase === 'PAYMENT_PENDING';

  const loadPins = useCallback(async () => {
    try {
      const r = await api.listDeliveryPins();
      const items = r.items ?? [];
      setAddresses(items);
      const a = items[0];
      if (a?.lat != null && a?.lng != null) {
        const svc = await api.raw.checkServiceability({ lat: Number(a.lat), lng: Number(a.lng) });
        setServiceable(svc.serviceable);
        setEta(svc.best?.etaMinutes ?? null);
      } else {
        setServiceable(null);
      }
      setError('');
    } catch (e) {
      setError(errorMessage(e));
    }
  }, [api]);

  useEffect(() => { void loadPins(); }, [loadPins]);
  useEffect(() => {
    if (route.params?.promoCode) setPromoCode(String(route.params.promoCode));
  }, [route.params?.promoCode]);

  const pay = useCallback(async () => {
    if (inFlight.current) return;
    if (!token) {
      toast('info', 'Sign in to pay. Your cart is saved.');
      (navigation as any).navigate('orders');
      return;
    }
    if (serviceable === false) {
      toast('error', 'Not serviceable at this pin');
      return;
    }
    const authed = await requireBiometric('Authenticate to checkout');
    if (!authed) { toast('info', 'Checkout cancelled'); return; }
    inFlight.current = true;
    try {
      const tip = Math.min(Math.max(Math.round(Number(tipRupees) * 100) || 0, 0), 50_000);
      const order = await doCheckout({
        // citySlug = city ("gurgaon"), NOT storeId; '' lets server use its default
        citySlug: citySlug ?? '',
        paymentMethod: method === 'COD' ? 'COD' : 'PREPAID',
        ...(deliveryNote.trim() ? { deliveryNote: deliveryNote.trim() } : {}),
        ...(promoCode.trim() ? { promoCode: promoCode.trim() } : {}),
        ...(tip > 0 ? { tipPaisa: tip } : {}),
        ...(pin ? { lat: pin.lat, lng: pin.lng } : {}),
      });
      await loadCart();
      toast('success', 'Order placed');
      (navigation as any).navigate('orderSuccess', { orderId: order.id, totalPaisa: order.totalPaisa ?? subtotalPaisa, eta });
    } catch (e) {
      toast('error', 'Payment failed. Your cart is safe.');
      setError(errorMessage(e));
    } finally {
      inFlight.current = false;
    }
  }, [token, serviceable, tipRupees, doCheckout, cart, deliveryNote, promoCode, pin, loadCart, navigation, subtotalPaisa, eta, citySlug, method]);

  const styles = useMemo(() => makeStyles(colors), [colors]);
  const store = stores.find((s: any) => String(s.id) === String(cart?.storeId));
  const minOrderPaisa = store?.minOrderPaisa ?? 0;
  const needMore = minOrderPaisa > 0 ? Math.max(0, minOrderPaisa - subtotalPaisa) : 0;
  const blocked = placing || lines.length === 0 || needMore > 0 || serviceable === false;

  if (lines.length === 0) {
    return (
      <View style={styles.root}>
        <ScreenHeader title="Checkout" onBack={() => navigation.goBack()} />
        <EmptyStateView kind="cart" onCTA={() => (navigation as any).navigate('home')} />
      </View>
    );
  }

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView style={styles.root} contentContainerStyle={{ paddingBottom: 96 }} keyboardShouldPersistTaps="handled">
        <ScreenHeader title="Checkout" onBack={() => navigation.goBack()} />

        <Text style={styles.section}>Deliver to</Text>
        <TouchableOpacity
          style={[styles.card, { borderRadius: radius.md }]}
          onPress={() => (navigation as any).navigate('home', { screen: 'addressPicker' })}
          accessibilityRole="button"
          accessibilityLabel="Change address"
        >
          <Feather name="map-pin" size={16} color={colors.accent} />
          <View style={{ flex: 1 }}>
            <Text style={[type.bodyStrong, { color: colors.text }]}>{pin?.label ?? 'Add a delivery pin'}</Text>
            <Text style={styles.muted}>
              {pin ? `${Number(pin.lat ?? 0).toFixed(3)}, ${Number(pin.lng ?? 0).toFixed(3)}` : 'Required for checkout'}
            </Text>
            {eta != null ? <Text style={[type.caption, { color: colors.accent }]}>{eta} min</Text> : null}
            {serviceable === false ? <Text style={[type.caption, { color: colors.statusError }]}>Out of range</Text> : null}
          </View>
          <Feather name="chevron-right" size={16} color={colors.textMuted} />
        </TouchableOpacity>

        <Text style={styles.section}>Items ({lines.length})</Text>
        {lines.map((it: any) => (
          <View key={String(it.productId)} style={styles.row}>
            <Text style={[type.body, { color: colors.text, flex: 1 }]} numberOfLines={1}>
              {String(it.name ?? it.productId).slice(0, 40)} × {it.quantity}
            </Text>
            <Text style={[type.caption, { color: colors.textSecondary }]}>{formatPaisa(it.unitPricePaisa * it.quantity)}</Text>
          </View>
        ))}

        <View style={styles.row}>
          <TextInput
            style={[styles.input, { flex: 1 }]}
            placeholder="Promo code"
            value={promoCode}
            onChangeText={setPromoCode}
            autoCapitalize="characters"
            placeholderTextColor={colors.textMuted}
            accessibilityLabel="Promo code"
          />
          <TouchableOpacity
            onPress={() => (navigation as any).navigate('offers')}
            style={[styles.linkBtn, { borderColor: colors.border, borderRadius: radius.sm }]}
            accessibilityRole="button"
            accessibilityLabel="See offers"
          >
            <Text style={[type.label, { color: colors.accent }]}>Offers</Text>
          </TouchableOpacity>
        </View>
        <TextInput
          style={styles.input}
          placeholder="Delivery note (optional)"
          value={deliveryNote}
          onChangeText={setDeliveryNote}
          placeholderTextColor={colors.textMuted}
          accessibilityLabel="Delivery note"
        />
        <TextInput
          style={styles.input}
          placeholder="Tip ₹"
          keyboardType="numeric"
          value={tipRupees}
          onChangeText={setTipRupees}
          placeholderTextColor={colors.textMuted}
          accessibilityLabel="Tip amount in rupees"
        />

        <Text style={styles.section}>Pay with</Text>
        <View style={styles.row}>
          {METHODS.map((m) => (
            <TouchableOpacity
              key={m}
              onPress={() => setMethod(m)}
              style={[
                styles.chip,
                {
                  borderColor: method === m ? colors.accent : colors.border,
                  backgroundColor: method === m ? colors.accentPale : colors.surface,
                  borderRadius: radius.full,
                },
              ]}
              accessibilityRole="button"
              accessibilityState={{ selected: method === m }}
              accessibilityLabel={m}
            >
              <Text style={[type.label, { color: method === m ? colors.accentDeep : colors.text }]}>{m}</Text>
            </TouchableOpacity>
          ))}
        </View>

        <BillSummary subtotalPaisa={subtotalPaisa} savingsPaisa={savingsPaisa} />
        {needMore > 0 ? <Text style={[type.caption, { color: colors.statusError, marginTop: 8 }]}>Add {formatPaisa(needMore)} more to meet minimum.</Text> : null}
        {error ? <Text style={[type.caption, { color: colors.statusError, marginTop: 8 }]}>{error}</Text> : null}
      </ScrollView>

      <View style={[styles.bar, { backgroundColor: colors.surface, borderTopColor: colors.border }, elevation(colors.shadow, 'sticky')]}>
        <View style={{ flex: 1 }}>
          <Text style={[type.caption, { color: colors.textMuted }]}>To pay</Text>
          <Text style={[type.section, { color: colors.price }]}>{formatPaisa(subtotalPaisa)}</Text>
        </View>
        <TouchableOpacity
          style={[styles.payBtn, { backgroundColor: colors.accent, opacity: blocked ? DISABLED_OPACITY : 1, borderRadius: radius.sm }]}
          disabled={blocked}
          onPress={() => void pay()}
          accessibilityRole="button"
          accessibilityState={{ disabled: blocked, busy: placing }}
          accessibilityLabel={`Pay ${formatPaisa(subtotalPaisa)}`}
        >
          <Text style={[type.bodyStrong, { color: colors.textOnAccent }]}>{placing ? 'Placing…' : `Pay ${formatPaisa(subtotalPaisa)}`}</Text>
        </TouchableOpacity>
      </View>
    </KeyboardAvoidingView>
  );
}

function makeStyles(colors: ReturnType<typeof useTheme>['colors']) {
  return StyleSheet.create({
    root: { flex: 1, padding: 16, backgroundColor: colors.bgRaised, maxWidth: maxContentWidth(), alignSelf: 'center', width: '100%' },
    section: { ...type.section, color: colors.text, marginTop: 16, marginBottom: 8 },
    muted: { color: colors.textMuted, fontSize: 13 },
    card: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
    row: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 8 },
    input: { borderWidth: 1, borderColor: colors.borderStrong, borderRadius: 8, padding: 8, minHeight: 44, marginTop: 8, backgroundColor: colors.surface, color: colors.text, fontSize: 14, flex: 1 },
    chip: { minHeight: 40, paddingHorizontal: 14, justifyContent: 'center', borderWidth: 1 },
    linkBtn: { minHeight: 44, paddingHorizontal: 12, justifyContent: 'center', borderWidth: 1, marginTop: 8 },
    bar: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 16, borderTopWidth: 1, maxWidth: maxContentWidth(), alignSelf: 'center', width: '100%' },
    payBtn: { minHeight: MIN_TAP_TARGET + 4, paddingHorizontal: 22, justifyContent: 'center' },
  });
}
