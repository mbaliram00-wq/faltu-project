/**
 * Checkout — confirmation mode: address, promo, tip, note, pay.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CheckoutQuote } from '@faltu/api-client';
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
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Feather } from '@expo/vector-icons';
import { DISABLED_OPACITY } from '@faltu/web-tokens/rn';
import { useFocusEffect, useNavigation, useRoute } from '@react-navigation/native';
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
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { maxContentWidth } from '../theme/adaptive';
import { NO_GPS_MESSAGE, NO_PIN_MESSAGE, checkoutBlocked, serviceabilityLabel } from '../utils/checkoutGate';
import { useCityDelivery } from '../hooks/useCityDelivery';
import { usePromoPreview } from '../hooks/usePromoPreview';
import { cityFee, effectiveDeliveryFeePaisa, freeDeliveryGapPaisa } from '../utils/deliveryFee';
import { checkoutErrorCopy } from '../utils/checkoutError';
import { pdpDiscount } from '../utils/pdpState';

const METHODS = ['UPI', 'CARD', 'COD'] as const;
// Tip presets in rupees — '0' clears the field (no tip), custom stays in the
// input below.
const TIP_PRESETS = ['0', '10', '20', '30'];
const PAY_METHOD_KEY = 'faltu_last_pay_method';
// One-tap presets over free text (Amazon Fresh / DoorDash pattern); tapping a
// chip writes the note, tapping again clears it — no extra state to sync.
const INSTRUCTION_CHIPS = ['Leave at the door', 'Call on arrival', 'Hand to guard', 'Ring the bell'];

export function CheckoutScreen() {
  const { colors, radius } = useTheme();
  const insets = useSafeAreaInsets();
  const navigation = useNavigation();
  const route = useRoute<any>();
  const { cart, checkout: doCheckout, loadCart, checkoutState } = useCart();
  const { products, stores } = useCatalog();
  const api = useBuyerApi();

  // Cart lines are thin (id + qty); restaurant menus miss the grocery home
  // catalog, so fetch the cart's store menu once — same merge CartScreen uses.
  const [menuProducts, setMenuProducts] = useState<any[]>([]);
  const menuKeyRef = useRef<string | null>(null);
  useEffect(() => {
    const storeId = cart?.storeId ? String(cart.storeId) : null;
    const items = cart?.items ?? [];
    if (!storeId || items.length === 0) {
      menuKeyRef.current = null;
      setMenuProducts([]);
      return;
    }
    const missing = items.some((i: any) => !products.some((p: any) => String(p.id) === String(i.productId)));
    if (!missing || menuKeyRef.current === storeId) return;
    menuKeyRef.current = storeId;
    api
      .searchCatalog(storeId, {})
      .then((r) => setMenuProducts(r.products ?? []))
      .catch(() => {
        menuKeyRef.current = null;
      });
  }, [cart, products, api]);
  const { token } = useSecureAuth();
  const { citySlug, lat: locLat, lng: locLng } = useLocation();

  const [promoCode, setPromoCode] = useState(String(route.params?.promoCode ?? ''));
  const [deliveryNote, setDeliveryNote] = useState(String(route.params?.deliveryNote ?? ''));
  // Zomato parity: kitchen note + cutlery preference, sent with checkout.
  const [cookingNote, setCookingNote] = useState(String(route.params?.cookingNote ?? ''));
  const [noCutlery, setNoCutlery] = useState(false);
  const [tipRupees, setTipRupees] = useState(String(route.params?.tipRupees ?? ''));
  const [method, setMethod] = useState<(typeof METHODS)[number]>('UPI');
  // A tap before AsyncStorage resolves must win (ServiceContext pattern) —
  // late hydration must not flip the chip the buyer just chose.
  const methodChosen = useRef(false);
  const [addresses, setAddresses] = useState<any[]>([]);
  const [pinsLoaded, setPinsLoaded] = useState(false);
  const [eta, setEta] = useState<number | null>(null);
  const [serviceable, setServiceable] = useState<boolean | null>(null);
  const [rangeLabel, setRangeLabel] = useState<string | null>(null);
  const [quote, setQuote] = useState<CheckoutQuote | null>(null);
  const [quotedInputKey, setQuotedInputKey] = useState<string | null>(null);
  const [quoteLoading, setQuoteLoading] = useState(false);
  const [error, setError] = useState('');
  const inFlight = useRef(false);
  const selectedTipPaisa = Math.min(Math.max(Math.round(Number(tipRupees) * 100) || 0, 0), 50_000);

  const lines = useMemo(
    () =>
      (cart?.items ?? []).map((line: any) => {
        const p =
          products.find((x: any) => String(x.id) === String(line.productId)) ??
          menuProducts.find((x: any) => String(x.id) === String(line.productId));
        const baseUnitPrice = line.unitPricePaisa ?? p?.pricePaisa ?? 0;
        const customizationPaisa = (line.customizations ?? []).reduce(
          (sum: number, customization: any) => sum + Math.max(0, Math.round(Number(customization.pricePaisa) || 0)),
          0,
        );
        const unitPrice = baseUnitPrice + customizationPaisa;
        // Same MRP-derived savings rule as cart/PDP — bill agrees everywhere.
        const discount = p ? pdpDiscount(unitPrice, p.mrpPaisa, p.savingsPaisa) : null;
        return {
          ...line,
          name: line.name ?? p?.name,
          unitPricePaisa: unitPrice,
          savingsPaisa: line.savingsPaisa ?? discount?.savePaisa ?? 0,
        };
      }),
    [cart, products, menuProducts],
  );
  const subtotalPaisa = lines.reduce((s: number, i: any) => s + i.unitPricePaisa * (i.quantity ?? 0), 0);
  const savingsPaisa = lines.reduce((s: number, i: any) => s + (i.savingsPaisa ?? 0) * (i.quantity ?? 0), 0);
  const pin =
    addresses.find(
      (a) =>
        locLat != null &&
        locLng != null &&
        a.lat != null &&
        a.lng != null &&
        Math.abs(Number(a.lat) - locLat) < 1e-4 &&
        Math.abs(Number(a.lng) - locLng) < 1e-4,
    ) ?? addresses[0];
  const placing = checkoutState.phase === 'CHECKING_OUT' || checkoutState.phase === 'PAYMENT_PENDING';
  const cartQuoteKey = JSON.stringify({
    storeId: cart?.storeId ?? null,
    items: (cart?.items ?? []).map((item: any) => ({
      productId: item.productId,
      quantity: item.quantity,
      customizations: item.customizations ?? [],
    })),
  });
  const quoteInputKey = JSON.stringify({
    cartQuoteKey,
    lat: pin?.lat ?? null,
    lng: pin?.lng ?? null,
    citySlug: citySlug ?? null,
    promoCode,
    tipPaisa: selectedTipPaisa,
  });
  const quoteInputKeyRef = useRef(quoteInputKey);
  quoteInputKeyRef.current = quoteInputKey;
  useEffect(() => {
    setQuote(null);
    setQuotedInputKey(null);
  }, [quoteInputKey]);

  const loadPins = useCallback(async () => {
    try {
      const r = await api.listDeliveryPins();
      const items = r.items ?? [];
      setAddresses(items);
      const a =
        items.find(
          (x: { lat?: number; lng?: number }) =>
            locLat != null &&
            locLng != null &&
            x.lat != null &&
            x.lng != null &&
            Math.abs(Number(x.lat) - locLat) < 1e-4 &&
            Math.abs(Number(x.lng) - locLng) < 1e-4,
        ) ?? items[0];
      if (a?.lat != null && a?.lng != null) {
        const svc = await api.raw.checkServiceability({ lat: Number(a.lat), lng: Number(a.lng) });
        setServiceable(svc.serviceable);
        setRangeLabel(serviceabilityLabel(svc.serviceable, svc.hits?.[0]));
        setEta(svc.best?.etaMinutes ?? null);
      } else {
        setServiceable(null);
        setRangeLabel(null);
      }
      setError('');
    } catch (e) {
      setError(errorMessage(e));
      setServiceable(false);
    } finally {
      setPinsLoaded(true);
    }
  }, [api, locLat, locLng]);

  useFocusEffect(
    useCallback(() => {
      void loadPins();
    }, [loadPins]),
  );
  useEffect(() => {
    if (route.params?.promoCode) setPromoCode(String(route.params.promoCode));
  }, [route.params?.promoCode]);
  // Preselect the method that last placed an order (Blinkit pattern); COD is
  // never hidden, only pre-tapped.
  useEffect(() => {
    void AsyncStorage.getItem(PAY_METHOD_KEY).then((stored) => {
      if (methodChosen.current) return;
      if ((METHODS as readonly string[]).includes(stored ?? '')) setMethod(stored as (typeof METHODS)[number]);
    });
  }, []);

  const pay = useCallback(async () => {
    if (inFlight.current) return;
    if (!token) {
      toast('info', 'Sign in to pay. Your cart is saved.');
      (navigation as any).navigate('orders');
      return;
    }
    if (!pin) {
      setError(NO_PIN_MESSAGE);
      return;
    }
    if (serviceable === false) {
      toast('error', 'Not serviceable at this pin');
      return;
    }
    inFlight.current = true;
    try {
      const activeQuote =
        quote && quotedInputKey === quoteInputKey && Date.parse(quote.expiresAt) > Date.now() ? quote : null;
      if (!activeQuote) {
        setQuote(null);
        setQuotedInputKey(null);
        setQuoteLoading(true);
        const requestInputKey = quoteInputKey;
        const nextQuote = await api.raw.quoteCart({
          ...(citySlug?.trim() ? { citySlug: citySlug.trim() } : {}),
          ...(pin.lat != null && pin.lng != null ? { lat: Number(pin.lat), lng: Number(pin.lng) } : {}),
          ...(selectedTipPaisa > 0 ? { tipPaisa: selectedTipPaisa } : {}),
          ...(promoCode.trim() ? { promoCode: promoCode.trim() } : {}),
        });
        if (quoteInputKeyRef.current !== requestInputKey) {
          toast('info', 'Checkout details changed while checking the price. Review the total again.');
          return;
        }
        setQuote(nextQuote);
        setQuotedInputKey(requestInputKey);
        setQuoteLoading(false);
        setError('');
        toast('info', `Server-confirmed total: ${formatPaisa(nextQuote.totalPaisa)}. Review it, then tap Pay.`);
        return;
      }

      const authed = await requireBiometric('Authenticate to checkout');
      if (!authed) { toast('info', 'Checkout cancelled'); return; }
      const order = await doCheckout({
        quoteId: activeQuote.quoteId,
        paymentMethod: method === 'COD' ? 'COD' : 'PREPAID',
        ...(deliveryNote.trim() ? { deliveryNote: deliveryNote.trim() } : {}),
        ...(cookingNote.trim() ? { cookingInstructions: cookingNote.trim() } : {}),
        ...(noCutlery ? { noCutlery: true } : {}),
      });
      setQuote(null);
      setQuotedInputKey(null);
      await loadCart();
      void AsyncStorage.setItem(PAY_METHOD_KEY, method);
      toast('success', 'Order placed');
      (navigation as any).navigate('orderSuccess', { orderId: order.id, totalPaisa: order.totalPaisa, eta });
    } catch (e) {
      const code = (e as any)?.code ?? (e as any)?.details?.code;
      if (['CHECKOUT_QUOTE_CHANGED', 'CHECKOUT_CART_CHANGED', 'CHECKOUT_QUOTE_EXPIRED', 'CHECKOUT_QUOTE_USED'].includes(String(code))) {
        setQuote(null);
        setQuotedInputKey(null);
      }
      toast('error', checkoutErrorCopy(e));
      setError(errorMessage(e));
    } finally {
      setQuoteLoading(false);
      inFlight.current = false;
    }
  }, [token, serviceable, selectedTipPaisa, doCheckout, deliveryNote, cookingNote, noCutlery, pin, loadCart, navigation, eta, citySlug, method, promoCode, quote, quotedInputKey, api, quoteInputKey]);

  const styles = useMemo(() => makeStyles(colors), [colors]);
  // Same O(n)-per-render lookup the cart had — indexed once instead.
  const storeById = useMemo(() => {
    const m = new Map<string, any>();
    for (const s of stores as any[]) m.set(String(s.id), s);
    return m;
  }, [stores]);
  const store = storeById.get(String(cart?.storeId ?? ''));
  const minOrderPaisa = store?.minOrderPaisa ?? 0;
  const minOrderGap = minOrderPaisa > 0 ? Math.max(0, minOrderPaisa - subtotalPaisa) : 0;
  // The fee the server charges: the city's configured fee (free above the
  // threshold, waived by a free-delivery promo). null = not loaded yet.
  const promo = usePromoPreview(promoCode, subtotalPaisa);
  const { city } = useCityDelivery();
  const configFee = effectiveDeliveryFeePaisa(subtotalPaisa, cityFee(city));
  const deliveryPaisa = promo.freeDelivery && configFee != null ? 0 : configFee;
  const freeGap = freeDeliveryGapPaisa(subtotalPaisa, cityFee(city));
  const activeQuote = quote && quotedInputKey === quoteInputKey && Date.parse(quote.expiresAt) > Date.now() ? quote : null;
  const toPayPaisa = activeQuote?.totalPaisa ?? Math.max(0, subtotalPaisa + (deliveryPaisa ?? 0) - promo.discountPaisa + selectedTipPaisa);
  const needMore = Math.max(minOrderGap, promo.missingPaisa);
  const blocked = checkoutBlocked({
    placing: placing || quoteLoading,
    lineCount: lines.length,
    needMorePaisa: activeQuote ? 0 : needMore,
    serviceable,
    pinsLoaded,
    hasPin: pin != null,
  });
  const pinCoords =
    pin && pin.lat != null && pin.lng != null ? `${Number(pin.lat).toFixed(3)}, ${Number(pin.lng).toFixed(3)}` : null;
  // AddressPicker stores "Label — line1"; show the line as the subtitle and
  // keep coords as the last resort only (addressDisplay: coords are not an address).
  const pinRaw = String(pin?.label ?? '');
  const pinSplit = pinRaw.indexOf(' — ');
  const pinTitle = pinSplit > 0 ? pinRaw.slice(0, pinSplit) : pinRaw;
  const pinLine = pinSplit > 0 ? pinRaw.slice(pinSplit + 3) : '';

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
          testID="checkout-address"
          onPress={() => (navigation as any).navigate('addressPicker')}
          accessibilityRole="button"
          accessibilityLabel="Change address"
        >
          <Feather name="map-pin" size={16} color={colors.accent} />
          <View style={{ flex: 1 }}>
            <Text style={[type.bodyStrong, { color: colors.text }]}>{pinTitle || 'Add a delivery pin'}</Text>
            <Text style={styles.muted}>
              {pin ? (pinLine || pinCoords || 'No location set') : 'Required for checkout'}
            </Text>
            {eta != null ? <Text style={[type.caption, { color: colors.accent }]}>{eta} min</Text> : null}
            {rangeLabel ? <Text style={[type.caption, { color: colors.statusError }]}>{rangeLabel}</Text> : null}
          </View>
          <Feather name="chevron-right" size={16} color={colors.textMuted} />
        </TouchableOpacity>
        {pinsLoaded && !pin ? (
          <Text style={[type.caption, { color: colors.statusError, marginTop: 8 }]} accessibilityRole="alert">
            {NO_PIN_MESSAGE}
          </Text>
        ) : null}
        {pinsLoaded && pin && serviceable === null ? (
          <Text style={[type.caption, { color: colors.statusError, marginTop: 8 }]} accessibilityRole="alert">
            {NO_GPS_MESSAGE}
          </Text>
        ) : null}

        <Text style={styles.section}>Items ({lines.length})</Text>
        {lines.map((it: any) => {
          const quotedLine = activeQuote?.items.find((item) => String(item.productId) === String(it.productId));
          const displayUnitPaisa = quotedLine?.unitPricePaisa ?? it.unitPricePaisa;
          const priceChanged = Boolean(quotedLine && displayUnitPaisa !== it.unitPricePaisa);
          return (
          <View key={String(it.productId)} style={styles.row}>
            <Text style={[type.body, { color: colors.text, flex: 1 }]} numberOfLines={1}>
              {String(it.name ?? it.productId).slice(0, 40)} × {it.quantity}
            </Text>
            <View style={{ alignItems: 'flex-end' }}>
              <Text style={[type.caption, { color: colors.textSecondary }]}>{formatPaisa(displayUnitPaisa * it.quantity)}</Text>
              {priceChanged ? (
                <Text style={[type.caption, { color: colors.priceSavings, fontSize: 10 }]}>
                  Updated from {formatPaisa(it.unitPricePaisa * it.quantity)}
                </Text>
              ) : null}
            </View>
          </View>
          );
        })}

        <View style={styles.row}>
          <TextInput
            style={[styles.input, { flex: 1 }]}
            placeholder="Promo code"
            value={promoCode}
            onChangeText={setPromoCode}
            autoCapitalize="characters"
            placeholderTextColor={colors.textMuted}
            accessibilityLabel="Promo code"
            testID="checkout-coupon"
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
        <Text style={styles.section}>Delivery instructions</Text>
        <View style={styles.chipRow} testID="checkout-instructions">
          {INSTRUCTION_CHIPS.map((c) => {
            const on = deliveryNote === c;
            return (
              <TouchableOpacity
                key={c}
                onPress={() => setDeliveryNote(on ? '' : c)}
                style={[
                  styles.chip,
                  {
                    borderColor: on ? colors.accent : colors.border,
                    backgroundColor: on ? colors.accentPale : colors.surface,
                    borderRadius: radius.full,
                  },
                ]}
                accessibilityRole="button"
                accessibilityState={{ selected: on }}
                accessibilityLabel={`${c}${on ? ', selected' : ''}`}
              >
                <Text style={[type.label, { color: on ? colors.accentDeep : colors.text }]}>{c}</Text>
              </TouchableOpacity>
            );
          })}
        </View>
        <TextInput
          style={styles.input}
          placeholder="Delivery note (optional)"
          value={deliveryNote}
          onChangeText={setDeliveryNote}
          placeholderTextColor={colors.textMuted}
          accessibilityLabel="Delivery note"
        />
        <Text style={styles.section}>Kitchen instructions</Text>
        <TextInput
          style={styles.input}
          placeholder="Kitchen note — less spicy, no onions…"
          value={cookingNote}
          onChangeText={setCookingNote}
          placeholderTextColor={colors.textMuted}
          accessibilityLabel="Kitchen cooking instructions"
        />
        <TouchableOpacity
          onPress={() => setNoCutlery(!noCutlery)}
          style={[styles.chip, { alignSelf: 'flex-start', borderColor: noCutlery ? colors.accent : colors.border, backgroundColor: noCutlery ? colors.accentPale : colors.surface, marginTop: 6 }]}
          accessibilityRole="checkbox"
          accessibilityState={{ checked: noCutlery }}
          accessibilityLabel="Don't send cutlery"
        >
          <Text style={[type.label, { color: noCutlery ? colors.accentDeep : colors.text }]}>Don't send cutlery ♻</Text>
        </TouchableOpacity>
        <Text style={styles.section}>Tip your rider</Text>
        <View style={styles.chipRow} testID="checkout-tip">
          {TIP_PRESETS.map((t) => {
            const on = tipRupees === t || (t === '0' && tipRupees === '');
            return (
              <TouchableOpacity
                key={t}
                onPress={() => setTipRupees(t === '0' ? '' : t)}
                style={[
                  styles.chip,
                  {
                    borderColor: on ? colors.accent : colors.border,
                    backgroundColor: on ? colors.accentPale : colors.surface,
                    borderRadius: radius.full,
                  },
                ]}
                accessibilityRole="button"
                accessibilityState={{ selected: on }}
                accessibilityLabel={`Tip ₹${t}${on ? ', selected' : ''}`}
              >
                <Text style={[type.label, { color: on ? colors.accentDeep : colors.text }]}>₹{t}</Text>
              </TouchableOpacity>
            );
          })}
        </View>
        <TextInput
          style={styles.input}
          placeholder="Custom tip ₹"
          keyboardType="numeric"
          value={tipRupees}
          onChangeText={setTipRupees}
          placeholderTextColor={colors.textMuted}
          accessibilityLabel="Custom tip amount in rupees"
        />

        <Text style={styles.section}>Pay with</Text>
        <View style={styles.row} testID="checkout-payment">
          {METHODS.map((m) => (
            <TouchableOpacity
              key={m}
              onPress={() => {
                methodChosen.current = true;
                setMethod(m);
              }}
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

        {promoCode.trim() ? (
          <Text
            style={[
              type.caption,
              {
                marginTop: 4,
                color: activeQuote ? colors.priceSavings : promo.error ? colors.statusError : promo.checking ? colors.textMuted : colors.priceSavings,
              },
            ]}
            testID="checkout-promo-status"
            accessibilityLiveRegion="polite"
          >
            {activeQuote
              ? (activeQuote.pricing.promoCode ? `Promo ${activeQuote.pricing.promoCode} verified by server` : 'No promo discount in server quote')
              : promo.checking
                ? 'Checking code…'
                : promo.error
                ? promo.error
                : promo.missingPaisa > 0
                  ? `Add ${formatPaisa(promo.missingPaisa)} more for this promo`
                  : `Promo ${promo.preview?.code ?? promoCode.trim().toUpperCase()} applies at checkout`}
          </Text>
        ) : null}

        <BillSummary
          subtotalPaisa={activeQuote?.pricing.subtotalPaisa ?? subtotalPaisa}
          savingsPaisa={activeQuote ? 0 : savingsPaisa}
          deliveryPaisa={activeQuote?.pricing.appliedDeliveryFeePaisa ?? deliveryPaisa}
          discountPaisa={activeQuote?.pricing.discountPaisa ?? promo.discountPaisa}
          tipPaisa={activeQuote?.pricing.tipPaisa ?? selectedTipPaisa}
          discountLabel={promoCode.trim() ? `Promo (${promoCode.trim()})` : undefined}
          deliveryHint={activeQuote
            ? (activeQuote.pricing.surgeFeePaisa ? `Includes a demand-based surcharge of ${formatPaisa(activeQuote.pricing.surgeFeePaisa)}` : null)
            : (deliveryPaisa != null && freeGap > 0 ? `Add ${formatPaisa(freeGap)} more for free delivery` : null)}
        />
        {activeQuote ? <Text style={[type.caption, { color: colors.priceSavings, marginTop: 8 }]} accessibilityLiveRegion="polite">Price verified by Faltu. Quote expires {new Date(activeQuote.expiresAt).toLocaleTimeString()}.</Text> : null}
        {!activeQuote && needMore > 0 ? <Text style={[type.caption, { color: colors.statusError, marginTop: 8 }]}>Add {formatPaisa(needMore)} more to meet minimum.</Text> : null}
        {error ? (
          <Text style={[type.caption, { color: colors.statusError, marginTop: 8 }]} testID="checkout-error" accessibilityRole="alert">
            {error}
          </Text>
        ) : null}
      </ScrollView>

      <View style={[styles.bar, { backgroundColor: colors.surface, borderTopColor: colors.border, paddingBottom: 16 + Math.max(insets.bottom, 0) }, elevation(colors.shadow, 'sticky')]}>
        <View style={{ flex: 1 }}>
          <Text style={[type.caption, { color: colors.textMuted }]}>{activeQuote ? 'Server-confirmed total' : 'Estimated total'}</Text>
          <Text style={[type.section, { color: colors.price }]}>{formatPaisa(toPayPaisa)}</Text>
        </View>
        <TouchableOpacity
          style={[styles.payBtn, { backgroundColor: colors.accent, opacity: blocked ? DISABLED_OPACITY : 1, borderRadius: radius.sm }]}
          testID="checkout-place-order"
          disabled={blocked}
          onPress={() => void pay()}
          accessibilityRole="button"
          accessibilityState={{ disabled: blocked, busy: placing || quoteLoading }}
          accessibilityLabel={activeQuote ? `Pay ${formatPaisa(toPayPaisa)}` : 'Review server-confirmed total'}
        >
          <Text style={[type.bodyStrong, { color: colors.textOnAccent }]}>{placing ? 'Placing…' : quoteLoading ? 'Checking price…' : activeQuote ? `Pay ${formatPaisa(toPayPaisa)}` : 'Review final amount'}</Text>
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
    chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 8 },
    linkBtn: { minHeight: 44, paddingHorizontal: 12, justifyContent: 'center', borderWidth: 1, marginTop: 8 },
    bar: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 16, borderTopWidth: 1, maxWidth: maxContentWidth(), alignSelf: 'center', width: '100%' },
    payBtn: { minHeight: MIN_TAP_TARGET + 4, paddingHorizontal: 22, justifyContent: 'center' },
  });
}
