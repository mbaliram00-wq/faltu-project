/**
 * Checkout — confirmation mode: address, promo, tip, note, pay.
 */
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  KeyboardAvoidingView,
  Linking,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { DISABLED_OPACITY } from '@faltu/web-tokens/rn';
import { getAlreadyPlacedCheckoutOrderId, isYoupiSandboxAvailable, type CheckoutQuote } from '@faltu/api-client';
import { useFocusEffect, useNavigation, useRoute } from '@react-navigation/native';
import { useTheme } from '../theme/ThemeProvider';
import { type, MIN_TAP_TARGET } from '../theme/type';
import { useCart } from '../state/CartProvider';
import { useCatalog } from '../state/CatalogContext';
import { useBuyerApi, errorMessage } from '../hooks/useBuyerApi';
import { useCartMenu } from '../hooks/useCartMenu';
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
import { checkoutBlocked, isCheckoutSubmissionBusy, serviceabilityLabel } from '../utils/checkoutGate';
import { usePromoPreview } from '../hooks/usePromoPreview';
import { checkoutErrorCopy, isUnconfirmedCheckoutError } from '../utils/checkoutError';
import { useLocale } from '../i18n/LocaleProvider';
import { resolveCheckoutLocation, type CheckoutSavedPin } from '../utils/resolveCheckoutLocation';
import { InvalidServerOrderTotalError, PendingOnlinePaymentError } from '../domain/checkout';
import { customizationExtraPaisa, formatCustomizations } from '../utils/cartLineDisplay';

const METHODS = ['COD', 'UPI'] as const;
const EMPTY_SAVED_PINS: CheckoutSavedPin[] = [];
// Tip presets in rupees — '0' clears the field (no tip), custom stays in the
// input below.
const TIP_PRESETS = ['0', '10', '20', '30'];
// One-tap presets over free text (Amazon Fresh / DoorDash pattern); tapping a
// chip writes the note, tapping again clears it — no extra state to sync.
const INSTRUCTION_CHIPS = [
  'checkout.instructionDoor',
  'checkout.callOnArrival',
  'checkout.handToGuard',
  'checkout.ringBell',
] as const;

export function CheckoutScreen() {
  const { colors, radius } = useTheme();
  const { width, fontScale } = useWindowDimensions();
  const compactFooter = width <= 360 || fontScale >= 1.3;
  const { t } = useLocale();
  const insets = useSafeAreaInsets();
  const navigation = useNavigation();
  const route = useRoute<any>();
  const { cart, checkout: doCheckout, loadCart, checkoutState } = useCart();
  const { products, stores } = useCatalog();
  const api = useBuyerApi();

  // Cart lines are thin (id + qty); restaurant menus miss the grocery home
  // catalog, so fetch the cart's store menu once — same merge CartScreen uses.
  const menuProducts = useCartMenu(cart, products, api.searchCatalog, api.raw.getProduct);
  const { token, loading: authLoading } = useSecureAuth();
  const { citySlug, lat: locLat, lng: locLng, label: locLabel } = useLocation();

  const [promoCode, setPromoCode] = useState(String(route.params?.promoCode ?? ''));
  const [deliveryNote, setDeliveryNote] = useState(String(route.params?.deliveryNote ?? ''));
  // Zomato parity: kitchen note + cutlery preference, sent with checkout.
  const [cookingNote, setCookingNote] = useState(String(route.params?.cookingNote ?? ''));
  const [noCutlery, setNoCutlery] = useState(false);
  const [tipRupees, setTipRupees] = useState(String(route.params?.tipRupees ?? ''));
  const selectedTipPaisa = Math.min(Math.max(Math.round(Number(tipRupees) * 100) || 0, 0), 50_000);
  const [method, setMethod] = useState<(typeof METHODS)[number]>('COD');
  const [upiAvailable, setUpiAvailable] = useState(false);
  const [upiChecking, setUpiChecking] = useState(__DEV__);
  const [upiRetry, setUpiRetry] = useState(0);
  useFocusEffect(useCallback(() => {
    let active = true;
    setUpiAvailable(false);
    if (!__DEV__) return () => { active = false; };
    setUpiChecking(true);
    void api.raw.getPaymentMethods()
      .then((methods) => { if (active) setUpiAvailable(isYoupiSandboxAvailable(methods)); })
      .catch(() => { if (active) setUpiAvailable(false); })
      .finally(() => { if (active) setUpiChecking(false); });
    return () => { active = false; };
  }, [api, upiRetry]));
  // A previous address check must not authorize a new buyer, outlet or pin.
  // Scope identity is in-memory only and changes before the next effect runs.
  const addressScope = useMemo(() => ({
    token, authLoading, userId: cart?.userId, storeId: cart?.storeId,
    lat: locLat, lng: locLng, label: locLabel,
  }), [token, authLoading, cart?.userId, cart?.storeId, locLat, locLng, locLabel]);
  const [addressReadScope, setAddressReadScope] = useState<typeof addressScope | null>(null);
  const [addressResults, setAddresses] = useState<CheckoutSavedPin[]>([]);
  const [pinsLoadedResult, setPinsLoaded] = useState(false);
  const [pinsCheckingResult, setPinsChecking] = useState(false);
  const [pinsLoadErrorResult, setPinsLoadError] = useState('');
  const [etaResult, setEta] = useState<number | null>(null);
  const [serviceableResult, setServiceable] = useState<boolean | null>(null);
  const [rangeLabelResult, setRangeLabel] = useState<string | null>(null);
  const addressReadCurrent = addressReadScope === addressScope;
  const addresses = addressReadCurrent ? addressResults : EMPTY_SAVED_PINS;
  const pinsLoaded = addressReadCurrent && pinsLoadedResult;
  const pinsChecking = addressReadCurrent ? pinsCheckingResult : Boolean(token && !authLoading && cart?.storeId);
  const pinsLoadError = addressReadCurrent ? pinsLoadErrorResult : '';
  const eta = addressReadCurrent ? etaResult : null;
  const serviceable = addressReadCurrent ? serviceableResult : null;
  const rangeLabel = addressReadCurrent ? rangeLabelResult : null;
  const [error, setError] = useState('');
  const [quoteResult, setCheckoutQuote] = useState<{ scope: object; value: CheckoutQuote } | null>(null);
  const [quoteLoading, setQuoteLoading] = useState(false);
  const [quoteError, setQuoteError] = useState('');
  const quoteRequestId = useRef(0);
  const quotedTender = useRef<'COD' | 'UPI' | null>(null);
  const inFlight = useRef<object | null>(null);
  const [payStarting, setPayStarting] = useState(false);
  // Quote scope can legitimately change when a committed order clears the cart.
  // Handoff ownership instead follows the initiating screen/session.
  const paymentSession = useMemo(() => ({}), [token, authLoading]);
  const activePaymentSession = useRef<object | null>(null);
  useLayoutEffect(() => {
    activePaymentSession.current = paymentSession;
    inFlight.current = null;
    setPayStarting(false);
    return () => {
      activePaymentSession.current = null;
      inFlight.current = null;
    };
  }, [paymentSession]);

  const lines = useMemo(
    () =>
      (cart?.items ?? []).map((line: any) => {
        const p =
          products.find((x: any) => String(x.storeId) === String(cart?.storeId) && String(x.id) === String(line.productId)) ??
          menuProducts.find((x: any) => String(x.id) === String(line.productId));
        const unitPrice = line.unitPricePaisa ?? p?.pricePaisa ?? 0;
        return {
          ...line,
          name: line.name ?? p?.name,
          unitPricePaisa: unitPrice,
          addonPaisa: customizationExtraPaisa(line.customizations),
          mods: formatCustomizations(line.customizations),
        };
      }),
    [cart, products, menuProducts],
  );
  // Mirror CartProvider's line math: add-on extras ride on each portion.
  const subtotalPaisa = lines.reduce(
    (s: number, i: any) => s + (i.unitPricePaisa + i.addonPaisa) * (i.quantity ?? 0),
    0,
  );

  // A cleared/absent session must not leave Checkout behind a disabled quote CTA.
  // Wait for SecureStore hydration, then replace this route with the same
  // allow-listed auth continuation used by CartScreen.
  useEffect(() => {
    if (authLoading || token || lines.length === 0) return;
    (navigation as any).replace('auth', { returnTo: 'checkout', promoCode: promoCode.trim() });
  }, [authLoading, token, lines.length, navigation, promoCode]);
  // Never substitute a different saved pin for the buyer's selected GPS destination.

  const pin = useMemo(
    () => resolveCheckoutLocation(addresses, {
      lat: locLat as number,
      lng: locLng as number,
      label: locLabel,
    }),
    [addresses, locLat, locLng, locLabel],
  );
  // PAYMENT_PENDING is the state of a *previous* order awaiting independent
  // settlement review, not an active mutation lock. New, explicitly reviewed
  // quotes must remain actionable; payStarting and the provider's inFlight
  // guard already prevent rapid duplicate submissions.
  const placing = isCheckoutSubmissionBusy(checkoutState.phase);
  const submitting = placing || payStarting;

  const quoteOptions = useMemo(() => ({
    ...(citySlug?.trim() ? { citySlug: citySlug.trim() } : {}),
    ...(pin?.lat != null && pin?.lng != null ? { lat: Number(pin.lat), lng: Number(pin.lng) } : {}),
    ...(selectedTipPaisa > 0 ? { tipPaisa: selectedTipPaisa } : {}),
    ...(promoCode.trim() ? { promoCode: promoCode.trim() } : {}),
    ...(deliveryNote.trim() ? { deliveryNote: deliveryNote.trim() } : {}),
    ...(cookingNote.trim() ? { cookingInstructions: cookingNote.trim() } : {}),
    ...(noCutlery ? { noCutlery: true } : {}),
    paymentMethod: method === 'COD' ? 'COD' as const : 'PREPAID' as const,
  }), [citySlug, pin?.lat, pin?.lng, selectedTipPaisa, promoCode, deliveryNote, cookingNote, noCutlery, method]);

  const cartQuoteKey = useMemo(() => JSON.stringify({
    storeId: cart?.storeId ?? null,
    items: (cart?.items ?? []).map((item: any) => ({
      productId: String(item.productId),
      quantity: item.quantity,
      customizations: item.customizations ?? [],
    })),
  }), [cart?.storeId, cart?.items]);

  const quoteEligible = Boolean(token && !authLoading && cart?.items?.length && pinsLoaded && pin && serviceable === true);
  const quoteScope = useMemo(() => ({}), [addressScope, pinsLoaded, serviceable, cartQuoteKey, quoteOptions, quoteEligible]);
  const checkoutQuote = quoteEligible && quoteResult?.scope === quoteScope ? quoteResult.value : null;
  const activeQuoteScope = useRef<object | null>(null);
  useLayoutEffect(() => {
    activeQuoteScope.current = quoteEligible ? quoteScope : null;
    return () => {
      activeQuoteScope.current = null;
      quoteRequestId.current += 1;
    };
  }, [quoteEligible, quoteScope]);

  const refreshQuote = useCallback(async (): Promise<CheckoutQuote | null> => {
    if (activeQuoteScope.current !== quoteScope) return null;
    const requestId = ++quoteRequestId.current;
    quotedTender.current = null;
    setCheckoutQuote(null);
    setQuoteLoading(true);
    setQuoteError('');
    try {
      const next = await api.quoteCartCheckout(quoteOptions);
      if (requestId !== quoteRequestId.current || activeQuoteScope.current !== quoteScope) return null;
      quotedTender.current = method;
      setCheckoutQuote({ scope: quoteScope, value: next });
      return next;
    } catch (e) {
      if (requestId === quoteRequestId.current) {
        setCheckoutQuote(null);
        setQuoteError(checkoutErrorCopy(e));
      }
      return null;
    } finally {
      if (requestId === quoteRequestId.current) setQuoteLoading(false);
    }
  }, [api, quoteOptions, method, quoteScope]);

  useEffect(() => {
    quotedTender.current = null;
    setCheckoutQuote(null);
    setQuoteError('');
    if (!quoteEligible) {
      setQuoteLoading(false);
      return;
    }
    setQuoteLoading(true);
    const timer = setTimeout(() => { void refreshQuote(); }, 300);
    return () => {
      clearTimeout(timer);
      quoteRequestId.current += 1;
    };
  }, [quoteEligible, quoteScope, refreshQuote]);

  useEffect(() => {
    if (!checkoutQuote) return;
    const requestId = quoteRequestId.current;
    const remaining = Date.parse(checkoutQuote.expiresAt) - Date.now();
    if (remaining <= 0) {
      setCheckoutQuote(null);
      setQuoteError(t('checkout.quoteExpired'));
      return;
    }
    const timer = setTimeout(() => {
      if (requestId !== quoteRequestId.current || activeQuoteScope.current !== quoteScope) return;
      setCheckoutQuote(null);
      setQuoteError(t('checkout.quoteExpired'));
    }, remaining);
    return () => clearTimeout(timer);
  }, [checkoutQuote, quoteScope, t]);

  const pinsRequestId = useRef(0);
  const loadPins = useCallback(async () => {
    if (!token || authLoading || !cart?.storeId) return;
    const requestId = ++pinsRequestId.current;
    setAddressReadScope(addressScope);
    setAddresses([]);
    setPinsLoaded(false);
    setPinsChecking(true);
    setPinsLoadError('');

    setServiceable(null);
    setRangeLabel(null);
    setEta(null);

    let items: any[] = [];
    let addressBookError = '';
    try {
      const response = await api.listDeliveryPins();
      if (requestId !== pinsRequestId.current) return;
      items = response.items ?? [];
      setAddresses(items);
    } catch (e) {
      if (requestId !== pinsRequestId.current) return;
      // A saved-pin read failure does not invalidate an explicitly selected GPS fix.

      setAddresses([]);
      addressBookError = errorMessage(e);
    }

    const selected = resolveCheckoutLocation(items, {
      lat: locLat as number,
      lng: locLng as number,
      label: locLabel,
    });
    if (!selected) {
      if (requestId === pinsRequestId.current) {
        setError(addressBookError);
        if (addressBookError) setPinsLoadError(addressBookError);
      }
    } else {
      try {
        // Probe the exact destination against this cart's store; the quote/order use the same coordinates.
        const serviceabilityOptions = {
          lat: selected.lat,
          lng: selected.lng,
          ...(cart?.storeId ? { storeId: String(cart.storeId) } : {}),
        };
        const svc = await api.raw.checkServiceability(serviceabilityOptions);

        if (requestId !== pinsRequestId.current) return;
        setServiceable(svc.serviceable);
        setRangeLabel(serviceabilityLabel(svc.serviceable, svc.hits?.[0]));
        setEta(svc.best?.etaMinutes ?? null);
        setError('');
        setPinsLoadError('');
      } catch (e) {
        if (requestId !== pinsRequestId.current) return;
        setError(errorMessage(e));
        setPinsLoadError(errorMessage(e));
        setServiceable(null);
      }
    }

    if (requestId === pinsRequestId.current) {
      setPinsLoaded(true);
      setPinsChecking(false);
    }
  }, [api, token, authLoading, addressScope, locLat, locLng, locLabel, cart?.storeId]);

  useFocusEffect(
    useCallback(() => {
      void loadPins();
      return () => {
        pinsRequestId.current += 1;
        setAddressReadScope(null);
      };
    }, [loadPins]),
  );
  useEffect(() => {
    if (route.params?.promoCode) setPromoCode(String(route.params.promoCode));
  }, [route.params?.promoCode]);
  // Start on COD; UPI must be an explicit choice in each sandbox checkout.

  const pay = useCallback(async () => {
    // Lock before biometric auth so rapid taps cannot open concurrent prompts
    // and race two checkout requests.
    const currentSession = () => activePaymentSession.current === paymentSession;
    if (!currentSession() || inFlight.current) return;
    const flight = {};
    inFlight.current = flight;
    setPayStarting(true);
    setError('');
    let awaitingCheckout = false;
    try {
      if (!token) {
        // Checkout lives in CartStack: replace this route so successful OTP
        // returns to one checkout screen, with Cart as the Back destination.
        (navigation as any).replace('auth', { returnTo: 'checkout', promoCode: promoCode.trim() });
        return;
      }
      // No delivery pin → refuse before biometric/network. The server's
      // require_pin flag is off by default, so it would otherwise place the
      // order against the city anchor with no delivery location.
      if (!pin) {
        setError(t('checkout.required'));
        return;
      }
      if (serviceable === false) {
        toast('error', t('checkout.notServiceablePin'));
        return;
      }
      if (method === 'UPI' && (!__DEV__ || !upiAvailable || upiChecking)) {
        setError(t('checkout.payment.upiRetryNote'));
        return;
      }
      if (activeQuoteScope.current !== quoteScope) return;
      const reviewedRequestId = quoteRequestId.current;
      const authed = await requireBiometric(t('checkout.biometricReason'));
      if (!currentSession()) return;
      if (!authed) {
        toast('info', t('checkout.cancelled'));
        return;
      }
      if (activeQuoteScope.current !== quoteScope || quoteRequestId.current !== reviewedRequestId) {
        toast('info', t('checkout.refreshTotal'));
        return;
      }
      if (!checkoutQuote || quotedTender.current !== method || Date.parse(checkoutQuote.expiresAt) <= Date.now()) {
        const refreshed = await refreshQuote();
        if (!currentSession()) return;
        toast('info', refreshed ? t('checkout.totalRefreshed') : t('checkout.totalRefreshFailed'));
        return;
      }
      awaitingCheckout = true;
      const { order, hostedCheckoutUrl, paymentPending } = await doCheckout({
        quoteId: checkoutQuote.quoteId,
        ...(citySlug?.trim() ? { citySlug: citySlug.trim() } : {}),
        paymentMethod: method === 'COD' ? 'COD' : 'PREPAID',
        ...(deliveryNote.trim() ? { deliveryNote: deliveryNote.trim() } : {}),
        ...(cookingNote.trim() ? { cookingInstructions: cookingNote.trim() } : {}),
        ...(noCutlery ? { noCutlery: true } : {}),
        ...(promoCode.trim() ? { promoCode: promoCode.trim() } : {}),
        ...(selectedTipPaisa > 0 ? { tipPaisa: selectedTipPaisa } : {}),
        ...(pin ? { lat: pin.lat, lng: pin.lng } : {}),
      });
      awaitingCheckout = false;
      if (!currentSession()) return;
      // CartProvider owns background cart reconciliation. Never delay a
      // hosted UPI handoff on another HTTP request after order creation.
      if (hostedCheckoutUrl || paymentPending || method === 'UPI') {
        if (hostedCheckoutUrl) {
          // External browser only: never trust a browser callback as paid.
          try {
            await Linking.openURL(hostedCheckoutUrl);
            if (!currentSession()) return;
            toast('info', t('checkout.payment.upiOpened'));
          } catch {
            if (!currentSession()) return;
            toast('error', t('checkout.payment.upiOpenFailed'));
          }
        } else {
          toast('info', paymentPending
            ? t('checkout.payment.upiPending')
            : t('checkout.payment.existingOrder'));
        }
        const nav = navigation as any;
        nav.navigate('orders');
        setTimeout(() => {
          if (currentSession()) nav.navigate('orders', { screen: 'orderTracking', params: { orderId: order.id } });
        }, 0);
        return;
      }
      toast('success', t('checkout.payment.cashPlaced'));
      (navigation as any).navigate('orderSuccess', { orderId: order.id, totalPaisa: order.totalPaisa ?? subtotalPaisa, eta });
    } catch (e) {
      if (!currentSession()) return;
      const existingOrderId = getAlreadyPlacedCheckoutOrderId(e);
      if (existingOrderId) {
        toast('info', t('checkout.alreadyPlaced'));
        const nav = navigation as any;
        nav.navigate('orders');
        setTimeout(() => {
          if (currentSession()) nav.navigate('orders', { screen: 'orderTracking', params: { orderId: existingOrderId } });
        }, 0);
        return;
      }
      if (e instanceof PendingOnlinePaymentError) {
        // Order insertion succeeded, but a hosted session was not obtained.
        // Never retry cart checkout or simulate a successful payment.
        toast('error', e.message);
        const nav = navigation as any;
        nav.navigate('orders');
        const orderId = e.orderId;
        setTimeout(() => {
          if (currentSession()) nav.navigate('orders', { screen: 'orderTracking', params: { orderId } });
        }, 0);
        return;
      }
      if (e instanceof InvalidServerOrderTotalError) {
        // A malformed total is not evidence that the server failed to create
        // the order. Never offer another checkout on that assumption.
        toast('info', t('checkout.orderUnconfirmed'));
        const nav = navigation as any;
        const orderId = e.orderId;
        nav.navigate('orders');
        if (typeof orderId === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(orderId)) {
          setTimeout(() => {
            if (currentSession()) nav.navigate('orders', { screen: 'orderTracking', params: { orderId } });
          }, 0);
        }
        return;
      }
      const err = e as { code?: string; details?: { code?: string } } | null;
      const code = err?.details?.code ?? err?.code;
      if (code === 'CHECKOUT_QUOTE_CHANGED' || code === 'CHECKOUT_QUOTE_EXPIRED') {
        if (activeQuoteScope.current !== quoteScope) return;
        setCheckoutQuote(null);
        const refreshed = await refreshQuote();
        if (!currentSession()) return;
        toast('info', refreshed ? t('checkout.totalChangedReview') : t('checkout.totalChangedRefresh'));
      } else if (awaitingCheckout && isUnconfirmedCheckoutError(e)) {
        // A lost response or a used quote is not proof of a failed order.
        // Keep quote-read errors separate; never invite a second submission here.
        const message = t('checkout.orderUnconfirmed');
        setError(message);
        toast('info', message);
        (navigation as any).navigate('orders');
        return;
      } else {
        toast('error', checkoutErrorCopy(e));
      }
      setError(errorMessage(e));
    } finally {
      if (currentSession() && inFlight.current === flight) {
        inFlight.current = null;
        setPayStarting(false);
      }
    }
  }, [token, serviceable, doCheckout, deliveryNote, promoCode, pin, loadCart, navigation, subtotalPaisa, eta, citySlug, method, selectedTipPaisa, checkoutQuote, refreshQuote, cookingNote, noCutlery, upiAvailable, upiChecking, quoteScope, paymentSession, t]);

  const styles = useMemo(() => makeStyles(colors), [colors]);
  // Same O(n)-per-render lookup the cart had — indexed once instead.
  const storeById = useMemo(() => {
    const m = new Map<string, any>();
    for (const s of stores as any[]) m.set(String(s.id), s);
    return m;
  }, [stores]);
  const store = storeById.get(String(cart?.storeId ?? ''));
  const minOrderPaisa = store?.minOrderPaisa ?? 0;
  const minOrderGap = minOrderPaisa > 0 ? Math.max(0, minOrderPaisa - (checkoutQuote?.pricing.subtotalPaisa ?? subtotalPaisa)) : 0;
  // Promo preview is for code feedback only; displayed and payable totals come from the quote.
  const promo = usePromoPreview(promoCode, subtotalPaisa);
  const toPayPaisa = checkoutQuote?.pricing.totalPaisa ?? 0;
  const checkoutActionLabel = method === 'UPI'
    ? t('checkout.payment.continueUpi').replace('{amount}', formatPaisa(toPayPaisa))
    : t('checkout.payment.placeCash').replace('{amount}', formatPaisa(toPayPaisa));
  const needMore = Math.max(minOrderGap, checkoutQuote ? 0 : promo.missingPaisa);
  const blocked = checkoutBlocked({
    placing: submitting,
    lineCount: lines.length,
    needMorePaisa: needMore,
    serviceable,
    pinsLoaded,
    hasPin: pin != null,
  }) || (method === 'UPI' && (!__DEV__ || !upiAvailable || upiChecking)) || quoteLoading || !checkoutQuote || quotedTender.current !== method || Date.parse(checkoutQuote.expiresAt) <= Date.now();
  const pinCoords =
    pin && pin.lat != null && pin.lng != null ? `${Number(pin.lat).toFixed(3)}, ${Number(pin.lng).toFixed(3)}` : null;
  // AddressPicker stores "Label — line1"; show the line as the subtitle and
  // keep coords as the last resort only (addressDisplay: coords are not an address).
  const pinRaw = String(pin?.label ?? '');
  const pinSplit = pinRaw.indexOf(' — ');
  const pinTitle = pinSplit > 0 ? pinRaw.slice(0, pinSplit) : pinRaw;
  const pinLine = pinSplit > 0 ? pinRaw.slice(pinSplit + 3) : '';

  // Share the visible action label with TalkBack; do not alter the pay gate.
  const payActionText = placing ? t('checkout.placing') : payStarting ? t('checkout.authenticating') : quoteLoading ? t('checkout.calculating') : checkoutQuote ? checkoutActionLabel : quoteError ? t('checkout.totalUnavailable') : !pinsLoaded || pinsChecking ? t('checkout.checkingAddress') : !pin ? t('checkout.chooseAddress') : serviceable === false ? t('checkout.notServiceable') : t('checkout.waitingTotal');

  if (lines.length === 0) {
    return (
      <View style={styles.root}>
        <ScreenHeader title={t('checkout.title')} onBack={() => navigation.goBack()} />
        <EmptyStateView kind="cart" onCTA={() => (navigation as any).navigate('home')} />
      </View>
    );
  }

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView style={styles.root} contentContainerStyle={{ paddingBottom: 96 }} keyboardShouldPersistTaps="handled">
        <ScreenHeader title={t('checkout.title')} onBack={() => navigation.goBack()} />

        <Text style={styles.section}>{t('checkout.deliverTo')}</Text>
        <TouchableOpacity
          style={[styles.card, { borderRadius: radius.md }]}
          testID="checkout-address"
          onPress={() => (navigation as any).navigate('addressPicker')}
          accessibilityRole="button"
          accessibilityLabel={pinTitle ? t('checkout.selectedAddress').replace('{address}', [pinTitle, pinLine].filter(Boolean).join(', ')) : t('checkout.changeAddress')}
        >
          <Feather name="map-pin" size={16} color={colors.accent}  importantForAccessibility="no" />
          <View style={{ flex: 1 }}>
            <Text style={[type.bodyStrong, { color: colors.text }]}>{pinTitle || (pin?.source === 'current' ? t('checkout.currentLocation') : t('checkout.addPin'))}</Text>
            <Text style={styles.muted}>
              {pin ? (pinLine || pinCoords || t('checkout.noLocation')) : t('checkout.required')}
            </Text>
            {eta != null ? <Text style={[type.caption, { color: colors.accent }]}>{eta} min</Text> : null}
            {rangeLabel ? <Text style={[type.caption, { color: colors.statusError }]}>{rangeLabel}</Text> : null}
          </View>
          <Feather name="chevron-right" size={16} color={colors.textMuted}  importantForAccessibility="no" />
        </TouchableOpacity>
        {pinsChecking ? (
          <Text style={[type.caption, { color: colors.textMuted, marginTop: 8 }]} accessibilityLiveRegion="polite">
            {t('checkout.checkingAddress')}
          </Text>
        ) : null}
        {pinsLoaded && !pinsLoadError && !pin ? (
          <Text style={[type.caption, { color: colors.statusError, marginTop: 8 }]} accessibilityRole="alert">
            {t('checkout.required')}
          </Text>
        ) : null}
        {pinsLoaded && !pinsLoadError && pin && serviceable === null ? (
          <Text style={[type.caption, { color: colors.statusError, marginTop: 8 }]} accessibilityRole="alert">
            {error || t('checkout.loadingAvailability')}
          </Text>
        ) : null}
        {pinsLoadError ? (
          <View style={{ marginTop: 8, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <Text
              style={[type.caption, { color: colors.statusError, flex: 1 }]}
              testID="checkout-address-error"
              accessibilityRole="alert"
            >
              {t('checkout.addressVerificationFailed')}
            </Text>
            <TouchableOpacity
              onPress={() => void loadPins()}
              disabled={!pinsLoaded}
              accessibilityRole="button"
              accessibilityLabel={t('checkout.retryAddress')}
              testID="checkout-address-retry"
              style={{ minHeight: MIN_TAP_TARGET, justifyContent: 'center', paddingHorizontal: 4 }}
            >
              <Text style={[type.label, { color: colors.accent }]}>{t('search.retry')}</Text>
            </TouchableOpacity>
          </View>
        ) : null}

        <Text style={styles.section}>{t('checkout.items')} ({lines.length})</Text>
        {lines.map((it: any) => {
          const quoted = checkoutQuote?.pricing.lines.find((line) => line.productId === String(it.productId));
          return (
            <View key={String(it.productId)} style={styles.row}>
              <View style={{ flex: 1, flexShrink: 1 }}>
                <Text style={[type.body, { color: colors.text }]}>
                  {String(it.name ?? it.productId)} × {it.quantity}
                </Text>
                {it.mods ? (
                  <Text style={[type.caption, { color: colors.textMuted }]} numberOfLines={2}>
                    {it.mods}
                  </Text>
                ) : null}
              </View>
              <Text style={[type.caption, { color: colors.textSecondary }]}>{quoted ? formatPaisa(quoted.lineTotalPaisa) : t('checkout.priceUpdating')}</Text>
            </View>
          );
        })}

        <View style={styles.row}>
          <TextInput
            style={[styles.input, { flex: 1 }]}
            placeholder={t('checkout.promoCode')}
            value={promoCode}
            onChangeText={setPromoCode}
            autoCapitalize="characters"
            placeholderTextColor={colors.textMuted}
            accessibilityLabel={t('checkout.promoCode')}
            testID="checkout-coupon"
            autoCorrect={false}
          />
          {promoCode.length > 0 ? (
            <TouchableOpacity onPress={() => setPromoCode('')} style={styles.clearPromo} accessibilityRole="button" accessibilityLabel={t('cart.clearPromo')} testID="checkout-promo-clear">
              <Feather name="x" size={18} color={colors.textMuted}  importantForAccessibility="no" />
            </TouchableOpacity>
          ) : null}
          <TouchableOpacity
            onPress={() => (navigation as any).navigate('offers')}
            style={[styles.linkBtn, { borderColor: colors.border, borderRadius: radius.sm }]}
            accessibilityRole="button"
            accessibilityLabel={t('checkout.seeOffers')}
          >
            <Text style={[type.label, { color: colors.accent }]}>{t('checkout.seeOffers')}</Text>
          </TouchableOpacity>
        </View>
        <Text style={styles.section}>{t('checkout.instructions')}</Text>
        <View style={styles.chipRow} testID="checkout-instructions">
          {INSTRUCTION_CHIPS.map((key) => {
            const instruction = t(key);
            const on = deliveryNote === instruction;
            return (
              <TouchableOpacity
                key={key}
                onPress={() => setDeliveryNote(on ? '' : instruction)}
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
                accessibilityLabel={instruction}
              >
                <Text style={[type.label, { color: on ? colors.accentDeep : colors.text }]}>{instruction}</Text>
              </TouchableOpacity>
            );
          })}
        </View>
        <TextInput
          style={styles.input}
          placeholder={t('checkout.deliveryNotePlaceholder')}
          value={deliveryNote}
          onChangeText={setDeliveryNote}
          placeholderTextColor={colors.textMuted}
          accessibilityLabel={t('checkout.deliveryNotePlaceholder')}
        />
        <Text style={styles.section}>{t('checkout.kitchenInstructions')}</Text>
        <TextInput
          style={styles.input}
          placeholder={t('checkout.kitchenNotePlaceholder')}
          value={cookingNote}
          onChangeText={setCookingNote}
          placeholderTextColor={colors.textMuted}
          accessibilityLabel={t('checkout.kitchenInstructions')}
        />
        <TouchableOpacity
          onPress={() => setNoCutlery(!noCutlery)}
          style={[styles.chip, { alignSelf: 'flex-start', borderColor: noCutlery ? colors.accent : colors.border, backgroundColor: noCutlery ? colors.accentPale : colors.surface, marginTop: 6 }]}
          accessibilityRole="checkbox"
          accessibilityState={{ checked: noCutlery }}
          accessibilityLabel={t('checkout.noCutlery')}
        >
          <Text style={[type.label, { color: noCutlery ? colors.accentDeep : colors.text }]}>{t('checkout.noCutlery')} ♻</Text>
        </TouchableOpacity>
        <Text style={styles.section}>{t('checkout.tipRider')}</Text>
        <View style={styles.chipRow} testID="checkout-tip">
          {TIP_PRESETS.map((amount) => {
            const on = tipRupees === amount || (amount === '0' && tipRupees === '');
            return (
              <TouchableOpacity
                key={amount}
                onPress={() => setTipRupees(amount === '0' ? '' : amount)}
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
                accessibilityLabel={amount === '0' ? t('checkout.noTip') : t('checkout.tipPreset').replace('{amount}', amount)}
              >
                <Text style={[type.label, { color: on ? colors.accentDeep : colors.text }]}>{amount === '0' ? t('checkout.noTip') : `₹${amount}`}</Text>
              </TouchableOpacity>
            );
          })}
        </View>
        <TextInput
          style={styles.input}
          placeholder={t('checkout.customTip')}
          keyboardType="numeric"
          value={tipRupees}
          onChangeText={setTipRupees}
          placeholderTextColor={colors.textMuted}
          accessibilityLabel={t('checkout.customTipLabel')}
        />

        <Text style={styles.section}>{t('checkout.payWith')}</Text>
        <View style={styles.paymentOptions} testID="checkout-payment">
          {METHODS.filter((m) => __DEV__ || m === 'COD').map((m) => {
            const selected = method === m;
            const disabled = submitting || (m === 'UPI' && (!upiAvailable || upiChecking));
            return (
              <TouchableOpacity
                key={m}
                disabled={disabled}
                onPress={() => {
                  if (inFlight.current || disabled || selected) return;
                  quoteRequestId.current += 1;
                  quotedTender.current = null;
                  setCheckoutQuote(null);
                  setQuoteError('');
                  setError('');
                  setMethod(m);
                }}
                style={[styles.paymentOption, {
                  borderColor: selected ? colors.accent : colors.border,
                  backgroundColor: selected ? colors.accentPale : colors.surface,
                  borderRadius: radius.lg,
                  opacity: disabled && !selected ? DISABLED_OPACITY : 1,
                }]}
                accessibilityRole="radio"
                accessibilityState={{ checked: selected, disabled }}
                accessibilityLabel={m === 'UPI' ? t('checkout.payment.upiTest') : t('checkout.payment.cash')}
                accessibilityHint={m === 'UPI' ? t('checkout.payment.upiHint') : t('checkout.payment.cashHint')}
              >
                <Feather name={m === 'COD' ? 'dollar-sign' : 'smartphone'} size={22} color={colors.text}  importantForAccessibility="no" />
                <View style={styles.paymentCopy}>
                  <Text style={[type.bodyStrong, { color: colors.text }]}>{m === 'UPI' ? t('checkout.payment.upiTest') : t('checkout.payment.cash')}</Text>
                  <Text style={[type.caption, { color: colors.textMuted }]}>{m === 'COD'
                    ? t('checkout.payment.cashDetail')
                    : upiChecking ? t('checkout.payment.upiChecking') : upiAvailable ? t('checkout.payment.upiHosted') : t('checkout.payment.upiUnavailable')}</Text>
                </View>
                <Feather name={selected ? 'check-circle' : 'circle'} size={20} color={selected ? colors.accentDeep : colors.textMuted}  importantForAccessibility="no" />
              </TouchableOpacity>
            );
          })}
        </View>
        <Text style={[type.caption, { color: colors.textMuted }]} accessibilityLiveRegion="polite">
          {method === 'COD' ? t('checkout.payment.cashNote') : upiAvailable
            ? t('checkout.payment.upiWarning')
            : t('checkout.payment.upiRetryNote')}
        </Text>
        {__DEV__ && !upiAvailable && !upiChecking ? (
          <TouchableOpacity accessibilityRole="button" accessibilityLabel={t('checkout.payment.upiRetry')} accessibilityState={{ disabled: submitting, busy: submitting }} disabled={submitting} onPress={() => setUpiRetry(n => n + 1)} style={styles.linkBtn}>
            <Text style={[type.label, { color: colors.accentDeep }]} >{t('checkout.payment.upiRetry')}</Text>
          </TouchableOpacity>
        ) : null}

        {promoCode.trim() ? (
          <Text
            style={[
              type.caption,
              {
                marginTop: 4,
                color: promo.error ? colors.statusError : colors.textMuted,
              },
            ]}
            testID="checkout-promo-status"
            accessibilityLiveRegion="polite"
          >
            {promo.checking
              ? t('cart.promoChecking')
              : promo.error
                ? promo.error
                : promo.missingPaisa > 0
                  ? t('cart.promoMissing').replace('{amount}', formatPaisa(promo.missingPaisa))
                  : t('checkout.promoFinal')}
          </Text>
        ) : null}

        {checkoutQuote && !quoteLoading ? (
        <BillSummary
          subtotalPaisa={checkoutQuote?.pricing.subtotalPaisa ?? 0}
          savingsPaisa={0}
          deliveryPaisa={checkoutQuote ? checkoutQuote.pricing.appliedDeliveryFeePaisa : null}
          quotedTotalPaisa={checkoutQuote?.pricing.totalPaisa ?? null}
          unknownTotalLabel={t('checkout.waitingTotal')}
          discountPaisa={checkoutQuote?.pricing.discountPaisa ?? 0}
          tipPaisa={checkoutQuote?.pricing.tipPaisa ?? 0}
          discountLabel={promoCode.trim() ? t('cart.promoLabel').replace('{code}', promoCode.trim()) : undefined}
          deliveryHint={
            checkoutQuote?.pricing.surgeFeePaisa
              ? t('checkout.peakFee').replace('{amount}', formatPaisa(checkoutQuote.pricing.surgeFeePaisa))
              : checkoutQuote && !checkoutQuote.pricing.freeDeliveryApplied && checkoutQuote.pricing.freeDeliveryAbovePaisa > checkoutQuote.pricing.subtotalPaisa
                ? t('cart.freeDelivery').replace('{amount}', formatPaisa(checkoutQuote.pricing.freeDeliveryAbovePaisa - checkoutQuote.pricing.subtotalPaisa))
                : null
          }
        />
        ) : (
          <View testID="checkout-bill-pending" style={{ marginTop: 8, padding: 12, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface }}>
            <Text style={[type.body, { color: colors.textSecondary }]} accessibilityLiveRegion="polite">{t('checkout.billPending')}</Text>
          </View>
        )}
        {needMore > 0 ? <Text style={[type.caption, { color: colors.statusError, marginTop: 8 }]} accessibilityLiveRegion="polite">{t('cart.minimum').replace('{amount}', formatPaisa(needMore))}</Text> : null}
        {quoteLoading ? <Text style={[type.caption, { color: colors.textMuted, marginTop: 8 }]} accessibilityLiveRegion="polite">{t('checkout.calculating')}</Text> : null}
        {quoteError ? (
          <View style={{ marginTop: 8, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <Text style={[type.caption, { color: colors.statusError, flex: 1 }]} testID="checkout-quote-error" accessibilityRole="alert">{quoteError}</Text>
            <TouchableOpacity accessibilityRole="button" accessibilityLabel={t('checkout.refreshTotal')} onPress={() => void refreshQuote()} disabled={quoteLoading} accessibilityState={{ disabled: quoteLoading, busy: quoteLoading }} style={styles.clearPromo} testID="checkout-quote-retry">
              <Text style={[type.label, { color: colors.accent }]}>{t('checkout.refreshTotal')}</Text>
            </TouchableOpacity>
          </View>
        ) : null}
        {error ? (
          <Text style={[type.caption, { color: colors.statusError, marginTop: 8 }]} testID="checkout-error" accessibilityRole="alert">
            {error}
          </Text>
        ) : null}
      </ScrollView>

      <View style={[styles.bar, compactFooter && styles.footerStack, { backgroundColor: colors.surface, borderTopColor: colors.border, paddingBottom: 16 + Math.max(insets.bottom, 0) }, elevation(colors.shadow, 'sticky')]}>
        <View style={{ flex: compactFooter ? 0 : 1, minWidth: 0 }}>
          <Text style={[type.caption, { color: colors.textMuted }]}>{t('checkout.toPay')}</Text>
          <Text style={[type.section, { color: colors.price }]} testID="checkout-to-pay" accessibilityLiveRegion="polite">{quoteLoading ? t('checkout.calculating') : checkoutQuote ? formatPaisa(toPayPaisa) : '—'}</Text>
        </View>
        <TouchableOpacity
          style={[styles.payBtn, compactFooter && styles.footerActionStack, { backgroundColor: colors.accent, opacity: blocked ? DISABLED_OPACITY : 1, borderRadius: radius.sm }]}
          testID="checkout-place-order"
          disabled={blocked}
          onPress={() => void pay()}
          accessibilityRole="button"
          accessibilityState={{ disabled: blocked, busy: submitting }}
          accessibilityLabel={payActionText}
        >
          <Text style={[type.bodyStrong, { color: colors.textOnAccentPrimary, flexShrink: 1, textAlign: 'center' }]}>{payActionText}</Text>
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
    input: { borderWidth: 1, borderColor: colors.borderStrong, borderRadius: 8, padding: 8, minHeight: MIN_TAP_TARGET, marginTop: 8, backgroundColor: colors.surface, color: colors.text, fontSize: 14, flex: 1 },
    chip: { minHeight: MIN_TAP_TARGET, paddingHorizontal: 14, justifyContent: 'center', borderWidth: 1 },
    chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 8 },
    paymentOptions: { gap: 8, marginBottom: 8 },
    paymentOption: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 64, padding: 12, borderWidth: 1 },
    paymentCopy: { flex: 1, gap: 4 },
    clearPromo: { minHeight: MIN_TAP_TARGET, minWidth: MIN_TAP_TARGET, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4 },
    linkBtn: { minHeight: MIN_TAP_TARGET, paddingHorizontal: 12, justifyContent: 'center', borderWidth: 1, marginTop: 8 },
    bar: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 16, borderTopWidth: 1, maxWidth: maxContentWidth(), alignSelf: 'center', width: '100%' },
    footerStack: { flexDirection: 'column', alignItems: 'stretch' },
    footerActionStack: { alignSelf: 'stretch' },
    payBtn: { minHeight: MIN_TAP_TARGET + 4, paddingHorizontal: 16, paddingVertical: 8, flexShrink: 1, justifyContent: 'center' },
  });
}
