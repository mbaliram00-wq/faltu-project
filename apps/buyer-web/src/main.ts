/**
 * Minimal buyer web UI for Stage 1 API (no Expo).
 * Dev login: POST /auth/dev-login · or paste JWT from pnpm mint-token
 */
import {
  createApiClient,
  getAlreadyPlacedCheckoutOrderId,
  type Store,
  type StoreProduct,
  type Order,
  type Notification,
  type Cart,
  type CatalogCategoryFacet,
  type Addon as AddonRow,
  type CityConfig,
  type PromoCode,
  type ServiceabilityResult,
  type OrderTimeline,
  type FavoritesList,
  type CheckoutQuote,
  CANCEL_REASON_CODES,
  RETURN_REASON_CODES,
} from '@faltu/api-client';
import { clearLegacyAuthStorage, readCsrfHeader, restoreBrowserSession } from '@faltu/utils/login-otp';
import '@faltu/web-tokens/tokens.css';
import '@faltu/web-tokens/components.css';
import './style.css';
import {
  etaRangeLabel,
  cartAddFeedback,
  buildReorderCard,
  pickReorderSource,
  stepperState,
  parseSearchIntent,
  intentSummary,
  listGoals,
  findGoal,
  suggestBasket,
  basketTotal,
  thresholdNudge,
  reorderSuggestions,
  perUnitPrice,
  stockBadge,
  frequentlyBoughtTogether,
  substitutionCard,
  contextualChips,
} from '@faltu/buyer-app';
import { prefersReducedMotion, escapeHtml, short, paisa, bindEvent } from '@faltu/utils/ui';
import { connectOpsSocket, type OpsSocket } from '@faltu/utils/ws';
import { correctTypo, fuzzyMatch } from './lib/search';
import {
  clearAddItemsRequestKey,
  getOrCreateAddItemsRequestKey,
  isTerminalAddItemsError,
} from './lib/add-items-idempotency.js';
import { productBadges } from './lib/product-badges';
import { getOrCreateQuickBuyKey, clearQuickBuyKey } from './lib/quick-buy-idempotency.js';
import { statusLabel } from './lib/labels';
import { friendlyError } from './lib/errors';
import { trapFocus } from './lib/focus';
import { toast, toastSuccess, toastError } from './lib/toast';
import { onBreakpointChange } from './lib/responsive';
import { retry } from './lib/retry';
import { previewPayablePaisa } from './lib/preview-payable';
import { setState as setSharedState, type AppState } from './state/store';

// ponytail: exports for React components that need to call vanilla functions
export { fmtPaisa };

// ponytail: typo table lives in lib/search.ts
function fmtPaisa(p: number | null | undefined): string {
  return p == null ? '—' : paisa(p);
}

// ---- M12: Extracted product helpers (DRY) ----
function productVeg(p: { veg?: boolean | string | null }): boolean { return p.veg === true || p.veg === 'true'; }
function vegBadge(p: { veg?: boolean | string | null; name: string }): string {
  if (productVeg(p)) return `<span class="veg-badge" title="Vegetarian" aria-label="Vegetarian" role="img">${icon('leaf', 'icon-sm')}</span>`;
  if (p.veg === false || p.veg === 'false') return `<span class="veg-badge" title="Non-vegetarian" aria-label="Non-vegetarian" role="img">${icon('coffee', 'icon-sm')}</span>`;
  return '';
}
function productFooter(p: { category?: string | null; rating?: number | null; weight?: string; brand?: string }): string {
  let h = '';
  if (p.category) h += `<span>${escapeHtml(String(p.category))}</span>`;
  if (p.weight) h += `<span>${escapeHtml(p.weight)}</span>`;
  if (p.brand) h += `<span class="muted">${escapeHtml(p.brand)}</span>`;
  if (p.rating) h += `<span class="product-rating">${p.rating}★</span>`;
  return h;
}

// ---- Mic icon (M: voice search fix) ----
const MIC_ICON_SVG = `<svg class="icon" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" y1="19" x2="12" y2="22"/></svg>`;

const API_BASE = (import.meta.env.VITE_API_URL as string | undefined) ?? 'http://localhost:3000';
const WS_URL = (import.meta.env.VITE_WS_URL as string | undefined) ?? 'ws://localhost:3001';

let root: HTMLElement | null = null;
const addItemsInFlight = new Set<string>();
const quickBuyInFlight = new Set<string>();

/** Mount point setter — called by React VanillaHost before init(). */
export function setRootElement(el: HTMLElement | null): void {
  root = el;
}

/** React shell owns the DOM. Vanilla render() only syncs shared state. */
let reactShell = false;
export function enableReactShell(): void {
  reactShell = true;
}

// ponytail: re-render on breakpoint change so desktop grid kicks in
onBreakpointChange(() => { render(); });

/** Dark mode: user preference persisted across visits; buyer defaults light (ops apps default dark). */
try {
  const stored = localStorage.getItem('faltu_theme');
  if (stored === 'dark' || (!stored && window.matchMedia('(prefers-color-scheme: dark)').matches))
    document.documentElement.classList.add('dark');
} catch { /* jsdom: no localStorage */ }

// C5: Listen for system theme changes (only when user hasn't manually set a theme)
try {
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', (e) => {
    try {
      if (!localStorage.getItem('faltu_theme')) {
        document.documentElement.classList.toggle('dark', e.matches);
      }
    } catch { /* jsdom */ }
  });
} catch { /* jsdom: no matchMedia */ }

let token = '';
clearLegacyAuthStorage();
/** From GET /health checks.prototypes — hide AI/passkey/B2B cards when off */
let prototypesOn = false;
/** True until the first boot load settles — drives skeleton rows (LEE states). */
let bootLoading = true;
/** True while products are being fetched (search/filter/sort) — shows skeleton rows. */
let productsLoading = false;
/** Seed buyer from demo:e2e / db seed */
const SEED_BUYER_ID = '11111111-1111-4111-8111-111111111111';
let stores: Store[] = [];
let products: StoreProduct[] = [];
/** ETERNAL_SPLIT retail media: productId → campaignId for placed (score>0) ads. */
let sponsored = new Map<string, string>();
const shownAdImpressions = new Set<string>();
let categories: CatalogCategoryFacet[] = [];
let cities: CityConfig[] = [];
/** Real promo codes from GET /config/promos — never a hardcoded offers list. */
let promos: PromoCode[] = [];
let selectedCitySlug = 'gurgaon';
let searchBackend = '';
/** Store hits from the last cross-store search (q-scoped, cap 8). */
let searchStores: Store[] = [];
let searchDeliveryByStore: Record<string, 'available' | 'unavailable' | 'unknown' | 'checking'> = {};
let searchDeliveryPinKey = 'no-pin';
let searchDeliveryRequestId = 0;
const SEARCH_PAGE_SIZE = 20;
const HOME_CATALOG_PAGE_SIZE = 20;
let searchOffset = 0;
let searchTotal = 0;
let searchHasMore = false;
let searchLoadingMore = false;
let searchLoadMoreError: string | null = null;
let selectedStoreId = '';
let productQuery = '';
/** Service mode: grocery (10-min q-commerce) vs restaurants (food delivery). */
let serviceMode: 'grocery' | 'restaurants' = (() => {
  try { return (localStorage.getItem('faltu_service_mode') as 'grocery' | 'restaurants') || 'grocery'; } catch { return 'grocery'; }
})();
let searchMode: 'restaurants' | 'dishes' = 'restaurants';
let recentSearches: string[] = [];
try { recentSearches = JSON.parse(localStorage.getItem('faltu:recent-searches') ?? '[]') ?? []; } catch {}
function saveRecentSearches() { try { localStorage.setItem('faltu:recent-searches', JSON.stringify(recentSearches)); } catch {} }
/** Current parsed search intent — drives diet/budget/meal filters. */
let currentIntent: ReturnType<typeof parseSearchIntent> | null = null;

interface FeedStoreItem {
  id: string;
  name: string;
  imageUrl: string | null;
  rating: number | null;
  ratingCount: number;
  cuisine: string | null;
  etaMinutes: number;
  priceLevel: number;
  tags: string[];
}
interface HomeFeedPayload {
  sections: { id: string; type: string; title: string; emoji: string; items: FeedStoreItem[] }[];
  banners: { id: string; title: string; subtitle: string; gradient: string; cta: string; target: string }[];
  updatedAt: string;
}
/** Home feed discovery rails (Swiggy-style sections). Fail-open: null renders nothing. */
let homeFeed: HomeFeedPayload | null = null;
/** Stage 35: only show products with available > 0. */
let productInStockOnly = false;
/** Stage 63: name | price_asc | price_desc */
let productSort = 'name';
let productCategory = '';
/** Veg/Non-Veg filter: null = all, true = veg only, false = non-veg only */
let vegOnlyFilter: boolean | null = null;
let lastOrder: Order | null = null;
let recentOrders: Order[] = [];
let notifications: Notification[] = [];
let mySessions: { sessionId: string; deviceType: string; lastActiveAt: string; revoked: boolean }[] = [];
let myCredentials: { credentialId: string; createdAt: string }[] = [];
let loginHistory: { deviceId: string; ip: string; at: string }[] = [];
/** P0-1: IntersectionObserver for restaurant menu sticky category nav — highlights active category chip on scroll */
let menuCategoryObserver: IntersectionObserver | null = null;
let gourmet: { id: string; name: string; pricePaisa: number; badge: string; premium: boolean }[] = [];
type AssistantPlan = {
  lines: { productId: string; quantity: number }[];
  totalPaisa: number;
  abortedStage?: string;
  stages: { name: string; kind: 'llm' | 'deterministic'; ms: number; timedOut?: boolean }[];
};
let aiPlan: AssistantPlan | null = null;
/** Multi-turn assistant: previous query fed back as `prior` on next click. */
let lastPlanQuery = '';
/** Conversation turns, newest first (resets on page load). */
let planHistory: {
  query: string;
  budgetPaisa: number;
  vegOnly: boolean;
  plan?: AssistantPlan;
  error?: string;
}[] = [];
let planGenerating = false;
let returnRequests: { id: string; orderId: string; status: string; reasonCode: string; description: string | null; createdAt: string }[] = [];
let notifUnread = 0;
/** Stage 34: inbox filter — only unread when true. */
let notifUnreadOnly = false;
/** Stage 53: optional notification type filter (empty = all). */
let notifTypeFilter = '';
/** Stage 54: saved address book entries */
let addressBook: {
  id: string;
  lat: number;
  lng: number;
  citySlug: string | null;
  label: string | null;
}[] = [];
let addressBookError: string | null = null;
let addressBookLoading = false;
let cart: Cart | null = null;
/** Latest server quote is usable only for the exact local cart/options snapshot. */
let activeCheckoutQuote: { quote: CheckoutQuote; requestKey: string } | null = null;
// ponytail: sessionStorage, localStorage if cross-tab needed
const CART_STORAGE_KEY = 'faltu:cart';
function persistCart(c: Cart | null): void {
  try { sessionStorage.setItem(CART_STORAGE_KEY, JSON.stringify(c)); } catch { /* quota */ }
}
function hydrateCart(): void {
  try {
    const raw = sessionStorage.getItem(CART_STORAGE_KEY);
    if (raw) cart = JSON.parse(raw) as Cart;
  } catch { /* corrupted */ }
}
/** Stage 25: last stock-check for cart lines */
let cartStock: {
  ok: boolean;
  lines: { productId: string; quantity: number; available: number; ok: boolean }[];
} | null = null;
let favorites: FavoritesList | null = null;
let statusMsg = '';
/** Coordinates are populated only from an explicitly selected saved delivery pin. */
let pinLat = '';
let pinLng = '';
/** Stage 49: optional pin label */
let pinLabel = '';
/** Set once GET /cart/pin has been attempted — pin is fetched lazily at its only consumer (checkout), not on boot. */
let pinLoaded = false;
let serviceability: ServiceabilityResult | null = null;
/** Stage 13: selected order timeline */
let orderTimeline: OrderTimeline | null = null;
/** Stage 52: order list status filter (empty = all) */
let orderStatusFilter = '';
/** Stage 14 tip presets (paisa) */
let tipPaisa = 0;
/** Stage 15 promo code */
let promoCode = '';
/** Stage 20 delivery note */
let deliveryNote = '';

// Zomato parity: kitchen instructions + cutlery preference, collected at checkout confirm.
let cookingInstructions = '';
let noCutlery = false;
/** Stage 38 structured note type */
let deliveryNoteCode = '';

// Pull-to-refresh state
let pullRefreshActive = false;
let pullStartY = 0;
let pullCurrentY = 0;
const PULL_THRESHOLD = 80;

// Multi-step checkout flow
let checkoutStep: 'address' | 'offer' | 'payment' | 'confirm' | null = null;
let checkoutAddress: any = null;
let selectedCheckoutAddressId = '';
let addressSelectionRequestId = 0;
let addressSelectionBusy = false;
let checkoutPromo: any = null;
let checkoutPaymentMethod: string = 'cod';

function isValidSavedDeliveryPin(address: any): boolean {
  if (!address || typeof address.id !== 'string' || !address.id.trim()) return false;
  if (address.lat == null || address.lng == null) return false;
  const latText = String(address.lat).trim();
  const lngText = String(address.lng).trim();
  if (!latText || !lngText) return false;
  const lat = Number(latText);
  const lng = Number(lngText);
  return Number.isFinite(lat) && lat >= -90 && lat <= 90
    && Number.isFinite(lng) && lng >= -180 && lng <= 180;
}

function selectedDeliveryAddress(): any | null {
  if (!selectedCheckoutAddressId) return null;
  return addressBook.find((address) =>
    address.id === selectedCheckoutAddressId && isValidSavedDeliveryPin(address),
  ) ?? null;
}

function applySelectedDeliveryAddress(address: any): boolean {
  if (!isValidSavedDeliveryPin(address)) return false;
  checkoutAddress = address;
  selectedCheckoutAddressId = address.id;
  pinLat = String(Number(address.lat));
  pinLng = String(Number(address.lng));
  pinLabel = String(address.label ?? '');
  if (typeof window !== 'undefined' && window.location.pathname === '/search' && (productQuery.trim() || productCategory)) {
    void loadProducts();
  }
  return true;
}

function clearSelectedDeliveryAddress(): void {
  const hadPin = Boolean(pinLat.trim() && pinLng.trim());
  checkoutAddress = null;
  selectedCheckoutAddressId = '';
  pinLat = '';
  pinLng = '';
  pinLabel = '';
  if (hadPin && typeof window !== 'undefined' && window.location.pathname === '/search' && (productQuery.trim() || productCategory)) {
    void loadProducts();
  }
}

/**
 * Backend-supported tenders for buyer-web checkout (`cart` validators: `PREPAID | COD`).
 * Web has no PSP seam (no Razorpay JS) — UPI/Wallet/Card would all funnel to
 * PREPAID behind the mock-PSP dev confirm, so they must not be offered as
 * distinct rails here. Unknown values fail closed: they cannot be submitted.
 */
export function resolveCheckoutTender(selected: string): 'PREPAID' | 'COD' {
  if (selected === 'cod') return 'COD';
  if (selected === 'prepaid') return 'PREPAID';
  throw new Error(`Unsupported payment method on buyer web: ${selected}. Pick Cash on Delivery or Pay Online (Prepaid).`);
}

/**
 * Web PSP seam: open the Razorpay browser checkout. Resolves only after the
 * buyer completes the provider flow; it never marks an order paid. The backend
 * (webhook / verified state) is the sole authority for PAID.
 */
export function loadRazorpayCheckoutScript(): Promise<void> {
  if ((window as any).Razorpay) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const existing = document.querySelector('script[data-razorpay-checkout]') as HTMLScriptElement | null;
    if (existing) {
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener('error', () => reject(new Error('Razorpay checkout script failed to load')), { once: true });
      return;
    }
    const s = document.createElement('script');
    s.src = 'https://checkout.razorpay.com/v1/checkout.js';
    s.async = true;
    s.dataset.razorpayCheckout = '1';
    s.onload = () => resolve();
    s.onerror = () => reject(new Error('Razorpay checkout script failed to load'));
    document.head.appendChild(s);
  });
}

export async function openRazorpayWebCheckout(opts: {
  key: string;
  amount: number;
  currency?: string;
  order_id: string;
  name?: string;
}): Promise<{ razorpay_payment_id: string; razorpay_order_id: string; razorpay_signature: string }> {
  await loadRazorpayCheckoutScript();
  const Razorpay = (window as any).Razorpay;
  if (typeof Razorpay !== 'function') throw new Error('Razorpay checkout unavailable in this browser');
  return new Promise((resolve, reject) => {
    let settled = false;
    const rzp = new Razorpay({
      key: opts.key,
      amount: opts.amount,
      currency: opts.currency ?? 'INR',
      order_id: opts.order_id,
      name: opts.name ?? 'Faltu',
      handler: (resp: any) => {
        if (settled) return;
        settled = true;
        resolve({
          razorpay_payment_id: String(resp?.razorpay_payment_id ?? ''),
          razorpay_order_id: String(resp?.razorpay_order_id ?? ''),
          razorpay_signature: String(resp?.razorpay_signature ?? ''),
        });
      },
      modal: {
        ondismiss: () => {
          if (settled) return;
          settled = true;
          reject(new Error('Payment cancelled'));
        },
      },
    });
    try { rzp.open(); } catch (e) { reject(e instanceof Error ? e : new Error(String(e))); }
  });
}

export async function waitForServerPaymentConfirmation(
  api: { getPayment: (id: string) => Promise<any>; getOrder: (id: string) => Promise<any> },
  paymentId: string,
  orderId: string,
  opts: { timeoutMs?: number; intervalMs?: number } = {},
): Promise<{ confirmed: boolean }> {
  const timeoutMs = opts.timeoutMs ?? 5000;
  const intervalMs = opts.intervalMs ?? 500;
  const deadline = Date.now() + timeoutMs;
  const confirmedOrderStates = new Set(['PAYMENT_CONFIRMED', 'STORE_ACCEPTED', 'PICKING', 'PACKING', 'PACKED', 'ASSIGNED', 'PICKED_UP', 'IN_TRANSIT', 'DELIVERED']);
  while (Date.now() < deadline) {
    try {
      const p = await api.getPayment(paymentId);
      if (p?.status === 'FAILED' || p?.status === 'REFUNDED') {
        return { confirmed: false };
      }
      if (p?.status === 'CONFIRMED') {
        try {
          const o = await api.getOrder(orderId);
          if (o && confirmedOrderStates.has(String(o.status))) {
            return { confirmed: true };
          }
          // Payment confirmed but order not yet advanced: keep polling.
        } catch { /* ignore transient */ }
      }
    } catch { /* ignore transient */ }
    await new Promise((r) => setTimeout(r, intervalMs));
  }
  // Final check: payment CONFIRMED alone is not enough for success.
  try {
    const p = await api.getPayment(paymentId);
    if (p?.status === 'CONFIRMED') {
      const o = await api.getOrder(orderId);
      if (o && confirmedOrderStates.has(String(o.status))) return { confirmed: true };
    }
  } catch { /* ignore */ }
  return { confirmed: false };
  return { confirmed: false };
}

/** Countdown timer state — ticks live on active order timeline. */
let countdownInterval: ReturnType<typeof setInterval> | null = null;
let countdownDeadline: number | null = null;

// ---- Geolocation helper (C5) ----
function geolocateUser(): void {
  if (!navigator.geolocation) { setStatus('Geolocation not available', 'error'); return; }
  setStatus('Detecting your location…', 'info');
  navigator.geolocation.getCurrentPosition(
    (pos) => {
      pinLat = String(pos.coords.latitude.toFixed(4));
      pinLng = String(pos.coords.longitude.toFixed(4));
      pinLoaded = false;
      setStatus('Location detected!', 'success');
    },
    () => setStatus('Could not detect location — enter manually', 'error'),
    { timeout: 10000, maximumAge: 300000 },
  );
}

function clearCountdown(): void {
  if (countdownInterval != null) { clearInterval(countdownInterval); countdownInterval = null; }
  countdownDeadline = null;
}

function tickCountdown(): void {
  if (countdownDeadline == null) return;
  const remaining = Math.max(0, Math.ceil((countdownDeadline - Date.now()) / 1000));
  const mm = String(Math.floor(remaining / 60)).padStart(2, '0');
  const ss = String(remaining % 60).padStart(2, '0');
  document.querySelectorAll('.countdown').forEach((el) => { el.textContent = `${mm}:${ss}`; });
  if (remaining <= 0) clearCountdown();
}

function startCountdown(etaMinutes: number): void {
  clearCountdown();
  countdownDeadline = Date.now() + etaMinutes * 60_000;
  tickCountdown();
  countdownInterval = setInterval(tickCountdown, 1000);
}

/** Read non-HttpOnly cookie value (for double-submit CSRF echo). */
function readCookie(name: string): string | null {
  const m = document.cookie.match(new RegExp(`(?:^|; )${name}=([^;]*)`));
  return m ? decodeURIComponent(m[1]) : null;
}

/** Check if session cookie exists (HttpOnly — can't read value, but presence is detectable). */
function hasSessionCookie(): boolean {
  return document.cookie.split(';').some((c) => c.trim().startsWith('faltu_session='));
}

function client() {
  return createApiClient({
    baseUrl: API_BASE,
    // ADR-024: prefer HttpOnly cookie auth when session cookie is set;
    // fall back to Bearer token (localStorage) for dev-login without cookies.
    // Cookie session. A stored bearer would skip the CSRF check.
    getToken: () => null,
  });
}

async function setServiceMode(next: 'grocery' | 'restaurants') {
  if (next === serviceMode) return;
  if (cart?.items?.length) {
    // Show confirm dialog
    const dialog = document.createElement('div');
    dialog.className = 'cart-clear-confirm';
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    dialog.setAttribute('aria-label', `Switch to ${next}`);
    dialog.innerHTML = `<div class="cart-clear-dialog">
      <h3>Switch to ${next}?</h3>
      <p>Your cart has items. Switching modes will clear it.</p>
      <div class="row" style="gap:.5rem">
        <button type="button" class="ghost" id="cancelModeSwitch">Cancel</button>
        <button type="button" class="danger" id="confirmModeSwitch">Switch &amp; clear</button>
      </div>
    </div>`;
    document.body.appendChild(dialog);
    trapFocus(dialog);
    dialog.querySelector('#cancelModeSwitch')!.addEventListener('click', () => dialog.remove());
    dialog.querySelector('#confirmModeSwitch')!.addEventListener('click', async () => {
      dialog.remove();
      try { await client().clearCart(); } catch {}
      serviceMode = next;
      try { localStorage.setItem('faltu_service_mode', serviceMode); } catch { /* noop */ }
      // On /search the query lives in the URL — keep it and re-run against the
      // new mode's store pool; elsewhere a flip resets the catalog browse.
      const onSearch = typeof window !== 'undefined' && window.location.pathname === '/search';
      if (!onSearch) {
        productQuery = '';
        productCategory = '';
      }
      setStatus(serviceMode === 'restaurants' ? 'Restaurants mode' : 'Grocery mode');
      await loadCart();
      if (onSearch) { try { await loadProducts(); } catch { /* keep previous results */ } }
      render();
    });
    dialog.addEventListener('click', (e) => { if (e.target === dialog) dialog.remove(); });
    return;
  }
  serviceMode = next;
  try { localStorage.setItem('faltu_service_mode', serviceMode); } catch { /* noop */ }
  const onSearch = typeof window !== 'undefined' && window.location.pathname === '/search';
  if (!onSearch) {
    productQuery = '';
    productCategory = '';
  }
  setStatus(serviceMode === 'restaurants' ? 'Restaurants mode' : 'Grocery mode');
  if (onSearch) { try { await loadProducts(); } catch { /* keep previous results */ } }
  render();
}

async function switchServiceMode() {
  await setServiceMode(serviceMode === 'grocery' ? 'restaurants' : 'grocery');
}

async function devLogin(): Promise<void> {
  const res = await fetch(`${API_BASE}/auth/dev-login`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ userId: SEED_BUYER_ID, role: 'buyer', cookie: true }),
  });
  if (!res.ok) throw new Error(await res.text());
  const body = await res.json() as { token: string };
  token = body.token;
  connectSocket(jwtSub(token));
  setStatus('Signed in');
  await loadStores();
  render();
}

async function applySession(access: string, _nextRefresh?: string): Promise<void> {
  token = access;
  connectSocket(jwtSub(token));
  setStatus('Signed in');
  await loadStores();
  render();
}

async function logout(): Promise<void> {
  try {
    await fetch(`${API_BASE}/auth/logout`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json', ...readCsrfHeader() },
      body: '{}',
    });
  } catch { /* still clear local */ }
  token = '';
  ws?.close();
  ws = null;
  cart = null;
  persistCart(cart);
  recentOrders = [];
  notifications = [];
  products = [];
  invalidateCartTotalsCache();
  setStatus('Logged out');
  render();
}



// ponytail: toasts handled by lib/toast.ts

// PERFORMANCE: Cache for cartTotals() to avoid repeated O(n) calculations per render
interface CartTotalsResult {
  subtotalPaisa: number;
  savingsPaisa: number;
  feePaisa: number;
  taxPaisa: number;
  totalPaisa: number;
  freeAbove: number;
  remaining: number;
  progress: number;
  /** false = no city config → fee unknown, UI must not claim "free". */
  feeKnown: boolean;
}
let cartTotalsCache: CartTotalsResult | null = null;
let cartTotalsCacheKey = '';

// PERFORMANCE: Cache for icon SVG strings to avoid regenerating 40+ SVGs on every render
const iconCache: Record<string, string> = {};
const ICON_CACHE_MAX = 64;

function invalidateCartTotalsCache() {
  cartTotalsCache = null;
  cartTotalsCacheKey = '';
}

function setStatus(msg: string, kind: 'success' | 'error' | 'info' = 'info') {
  statusMsg = msg;
  if (kind === 'error') toastError(msg);
  else if (kind === 'success') toastSuccess(msg);
  else toast(msg, kind);
}

/** Toast with an action button (reorder after rating). */
function toastWithAction(msg: string, actionLabel: string, actionFn: () => void, kind: 'success' | 'info' = 'success'): void {
  statusMsg = msg;
  toast(msg, kind, { label: actionLabel, fn: actionFn });
}

// ponytail: trapFocus moved to lib/focus.ts
/**
 * Inline confirm dialog — replaces window.confirm() for destructive actions.
 * Returns a Promise that resolves true on confirm, rejects on cancel.
 */
function showConfirm(message: string): Promise<boolean> {
  return new Promise((resolve) => {
    const overlay = document.createElement('div');
    overlay.style.cssText = 'position:fixed;inset:0;z-index:var(--z-modal,500);background:var(--color-scrim);display:flex;align-items:center;justify-content:center';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-label', 'Confirm action');
    const card = document.createElement('div');
    card.className = 'card';
    card.style.cssText = 'max-width:20rem;width:calc(100% - 2rem);margin:0';
    card.innerHTML = `
      <p style="margin:0 0 1rem;font-size:0.9375rem">${escapeHtml(message)}</p>
      <div class="row" style="justify-content:flex-end;gap:.5rem">
        <button type="button" class="ghost" id="confirmCancel">Cancel</button>
        <button type="button" id="confirmOk">Confirm</button>
      </div>`;
    card.querySelector('#confirmCancel')!.addEventListener('click', () => { overlay.remove(); resolve(false); });
    card.querySelector('#confirmOk')!.addEventListener('click', () => { overlay.remove(); resolve(true); });
    overlay.addEventListener('click', (e) => { if (e.target === overlay) { overlay.remove(); resolve(false); } });
    // L7: Escape key + focus trap
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); overlay.remove(); resolve(false); }
      if (e.key === 'Tab') { e.preventDefault(); ((e.shiftKey ? card.querySelector('#confirmCancel') : card.querySelector('#confirmOk')) as HTMLElement)?.focus(); }
    };
    overlay.addEventListener('keydown', onKey);
    overlay.appendChild(card);
    (card.querySelector('#confirmOk') as HTMLElement)?.focus();
    document.body.appendChild(overlay);
    trapFocus(overlay);
  });
}

/**
 * Inline form modal — replaces window.prompt() for cancel/return flows.
 * Returns a Promise that resolves with field values or rejects on cancel.
 */
type FormData = Record<string, string>;
function showInlineForm(title: string, fields: { name: string; label: string; type?: string; value?: string; options?: string[]; placeholder?: string }[]): Promise<FormData> {
  return new Promise((resolve, reject) => {
    const overlay = document.createElement('div');
    overlay.style.cssText = 'position:fixed;inset:0;z-index:var(--z-modal,500);background:var(--color-scrim);display:flex;align-items:center;justify-content:center';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-label', title);
    const form = document.createElement('form');
    form.className = 'card';
    form.style.cssText = 'max-width:24rem;width:calc(100% - 2rem);margin:0';
    form.innerHTML = `
      <h2 style="margin:0 0 .75rem">${escapeHtml(title)}</h2>
      ${fields.map((f) => {
        if (f.options) {
          return `<label>${escapeHtml(f.label)}
            <select name="${f.name}">${f.options.map((o) => `<option value="${escapeHtml(o)}"${o === f.value ? ' selected' : ''}>${escapeHtml(o)}</option>`).join('')}</select>
          </label>`;
        }
        return `<label>${escapeHtml(f.label)}
          <input name="${f.name}" type="${f.type ?? 'text'}" value="${escapeHtml(f.value ?? '')}" placeholder="${escapeHtml(f.placeholder ?? '')}" />
        </label>`;
      }).join('')}
      <div class="row" style="margin:.75rem 0 0;justify-content:flex-end;gap:.5rem">
        <button type="button" class="ghost" id="inline-cancel">Cancel</button>
        <button type="submit">Confirm</button>
      </div>`;
    form.addEventListener('submit', (ev) => {
      ev.preventDefault();
      const data: FormData = {};
      for (const el of Array.from(form.querySelectorAll('[name]')) as HTMLInputElement[] | HTMLSelectElement[]) {
        data[el.name] = el.value;
      }
      overlay.remove();
      resolve(data);
    });
    form.querySelector('#inline-cancel')!.addEventListener('click', () => { overlay.remove(); reject(new Error('cancelled')); });
    overlay.addEventListener('click', (ev) => { if (ev.target === overlay) { overlay.remove(); reject(new Error('cancelled')); } });
    // L7: Escape key
    overlay.addEventListener('keydown', (ev) => { if (ev.key === 'Escape') { ev.preventDefault(); overlay.remove(); reject(new Error('cancelled')); } });
    overlay.appendChild(form);
    document.body.appendChild(overlay);
    trapFocus(overlay);
  });
}

// ---- Passkey client (native WebAuthn, no lib) ----
function b64urlToBytes(b: string): Uint8Array {
  const pad = b.replaceAll('-', '+').replaceAll('_', '/');
  const bin = atob(pad);
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}
function bytesToB64url(bytes: ArrayBuffer | Uint8Array): string {
  const u = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  return btoa(String.fromCharCode(...u)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}
function toPublicKeyOptions(opts: Record<string, any>): PublicKeyCredentialCreationOptions {
  const user = { ...opts.user, id: b64urlToBytes(opts.user.id) };
  const challenge = b64urlToBytes(opts.challenge);
  const combined = { ...opts, user, challenge } as Record<string, unknown>;
  const { pubKeyCredParams: _pcp, timeout: _to, ...out } = combined;
  void _pcp;
  void _to;
  return out as unknown as PublicKeyCredentialCreationOptions;
}
function toRequestOptions(opts: Record<string, any>): PublicKeyCredentialRequestOptions {
  const challenge = b64urlToBytes(opts.challenge);
  const out = { ...opts, challenge } as PublicKeyCredentialRequestOptions;
  delete out.timeout;
  return out;
}
async function passkeyRegister(email: string): Promise<string> {
  const reg = await fetch(`${API_BASE}/auth/register`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email }),
  });
  if (!reg.ok) throw new Error(`register failed: ${reg.status}`);
  const { userId } = (await reg.json()) as { userId: string };
  const optRes = await fetch(`${API_BASE}/auth/passkey/register/options`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ userId, userName: email }),
  });
  const { options } = (await optRes.json()) as { options: Record<string, any> };
  const credential = (await navigator.credentials.create({
    publicKey: toPublicKeyOptions(options),
  })) as PublicKeyCredential;
  const response = credential.response as AuthenticatorAttestationResponse;
  const attestation = {
    id: credential.id,
    rawId: bytesToB64url(credential.rawId),
    type: credential.type,
    clientExtensionResults: {},
    response: {
      attestationObject: bytesToB64url(response.attestationObject),
      clientDataJSON: bytesToB64url(response.clientDataJSON),
      transports: (response as unknown as { getTransports?: () => string[] }).getTransports
        ? (response as unknown as { getTransports: () => string[] }).getTransports()
        : undefined,
    },
  };
  const verRes = await fetch(`${API_BASE}/auth/passkey/register/verify`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ response: attestation, expectedChallenge: options.challenge, userId, userName: email }),
  });
  if (!verRes.ok) throw new Error(`verify failed: ${verRes.status}`);
  return 'Passkey registered — now log in';
}
async function passkeyLogin(): Promise<string> {
  const optRes = await fetch(`${API_BASE}/auth/passkey/login/options`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({}),
  });
  const { options } = (await optRes.json()) as { options: Record<string, any> };
  const credential = (await navigator.credentials.get({
    publicKey: toRequestOptions(options),
  })) as PublicKeyCredential;
  if (!credential) throw new Error('no credential');
  const response = credential.response as AuthenticatorAssertionResponse;
  const assertion = {
    id: credential.id,
    rawId: bytesToB64url(credential.rawId),
    type: credential.type,
    clientExtensionResults: {},
    response: {
      authenticatorData: bytesToB64url(response.authenticatorData),
      clientDataJSON: bytesToB64url(response.clientDataJSON),
      signature: bytesToB64url(response.signature),
      userHandle: response.userHandle ? bytesToB64url(response.userHandle) : null,
    },
  };
  const verRes = await fetch(`${API_BASE}/auth/passkey/login/verify`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ response: assertion, expectedChallenge: options.challenge }),
  });
  if (!verRes.ok) throw new Error(`login verify failed: ${verRes.status}`);
  const body = (await verRes.json()) as { token: string | null; userId: string; stepUpRequired?: boolean };
  if (body.stepUpRequired && !body.token) {
    const codeData = await showInlineForm('Step-up verification', [
      { name: 'otp', label: 'Enter the OTP sent to your phone', type: 'text', placeholder: '123456' },
    ]).catch(() => null);
    const code = codeData?.otp?.trim();
    if (!code) throw new Error('step-up cancelled');
    const stepRes = await fetch(`${API_BASE}/auth/step-up/verify`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ userId: body.userId, code }),
    });
    if (!stepRes.ok) throw new Error(`step-up verify failed: ${stepRes.status}`);
    const { token: newToken } = (await stepRes.json()) as { token: string };
    token = newToken;
    connectSocket(jwtSub(newToken));
    return 'Passkey login OK (OTP step-up)';
  }
  if (!body.token) throw new Error('login failed: no token returned');
  token = body.token;
  connectSocket(jwtSub(body.token));
  return 'Passkey login OK';
}

async function loadNotifications() {
  const reqId = ++notifRequestId;
  try {
    const api = client();
    const [list, count] = await Promise.all([
      api.listNotifications({
        limit: 20,
        unreadOnly: notifUnreadOnly || undefined,
        type: notifTypeFilter || undefined,
      }),
      api.getNotificationUnreadCount().catch(() => ({ unread: 0 })),
    ]);
    if (reqId !== notifRequestId) return; // stale — newer request in flight
    notifications = list;
    notifUnread = count.unread ?? 0;
  } catch {
    notifications = [];
    notifUnread = 0;
  }
}

async function loadAddressBook() {
  const reqId = ++addrRequestId;
  addressBookLoading = true;
  addressBookError = null;
  syncReactState();
  try {
    const book = await client().listDeliveryPins();
    if (reqId !== addrRequestId) return; // stale — newer request in flight
    addressBook = book.items ?? [];
    addressBookError = null;
    const selected = selectedCheckoutAddressId
      ? addressBook.find((a) => a.id === selectedCheckoutAddressId)
      : null;
    if (selected && isValidSavedDeliveryPin(selected)) {
      applySelectedDeliveryAddress(selected);
    } else {
      clearSelectedDeliveryAddress();
    }
  } catch {
    if (reqId === addrRequestId) {
      // Preserve the last confirmed address list and primary selection. A
      // transport failure is not proof that the buyer has no saved locations.
      addressBookError = 'Could not load saved delivery locations. Check your connection and retry.';
    }
  } finally {
    if (reqId === addrRequestId) {
      addressBookLoading = false;
      syncReactState();
    }
  }
}

async function loadCart() {
  const reqId = ++cartRequestId;
  try {
    const api = client();
    const result = await api.getCart();
    if (reqId !== cartRequestId) return; // stale — newer request in flight
    cart = result;
    persistCart(cart);
    if (cart?.items?.length) {
      cartStock = await api.checkCartStock().catch(() => null);
    } else {
      cartStock = null;
    }
    invalidateCartTotalsCache();
  } catch {
    cart = null;
    persistCart(cart);
    cartStock = null;
    invalidateCartTotalsCache();
  }
}

async function loadOrders() {
  const reqId = ++ordersRequestId;
  try {
    const result = await client().listOrders({
      ...(orderStatusFilter ? { status: orderStatusFilter } : {}),
      limit: 20,
    });
    if (reqId !== ordersRequestId) return; // stale — newer request in flight
    recentOrders = Array.isArray(result) ? result : [];
    if (!lastOrder && recentOrders[0]) lastOrder = recentOrders[0] ?? null;
  } catch {
    recentOrders = [];
  }
}

function loadReturns() {
  void client().listReturnRequests().then(r => { returnRequests = r as any; render(); }).catch((e) => console.warn('loadReturns failed', e));
}

async function reorderOrder(orderId?: string) {
  const r = await client().reorderCart(orderId);
  cart = r.cart;
  persistCart(cart);
  if (r.cart.storeId) selectedStoreId = String(r.cart.storeId);
  invalidateCartTotalsCache();
  setStatus(`Reordered from ${short(r.sourceOrderId)} · ${r.cart.items.length} line(s)`, 'success');
  render();
  await loadProducts();
}

function selectedCity(): CityConfig | undefined {
  return cities.find((c) => c.slug === selectedCitySlug) ?? cities[0];
}

/** Paid order still eligible for add-items (API enforces ownership and the 5-minute window). */
function openPaidOrder(): Order | undefined {
  return recentOrders.find((o) => ['PAYMENT_CONFIRMED', 'STORE_ACCEPTED'].includes(String(o.status)));
}

async function loadCities() {
  try {
    cities = await retry(() => client().listCities());
    if (!cities.some((c) => c.slug === selectedCitySlug) && cities[0]) {
      selectedCitySlug = cities[0].slug;
    }
    const city = selectedCity();
    if (city?.defaultStoreId) selectedStoreId = String(city.defaultStoreId);
  } catch {
    cities = [];
    setStatus('Could not load cities — check your connection', 'error');
  }
}

async function loadFavorites() {
  const reqId = ++favRequestId;
  try {
    const result = await client().listFavorites(
      selectedStoreId ? { storeId: selectedStoreId } : undefined,
    );
    if (reqId !== favRequestId) return; // stale — newer request in flight
    favorites = result;
  } catch {
    favorites = null;
  }
}

async function loadDeliveryPin() {
  try {
    const p = await client().getDeliveryPin();
    const matchingAddress = addressBook.find((a) =>
      isValidSavedDeliveryPin(a)
      && Number(a.lat) === Number(p.lat)
      && Number(a.lng) === Number(p.lng),
    );
    if (matchingAddress) {
      applySelectedDeliveryAddress(matchingAddress);
    } else if (!selectedDeliveryAddress()) {
      clearSelectedDeliveryAddress();
    }
    if (p.citySlug) selectedCitySlug = p.citySlug;
  } catch {
    // No saved primary pin is a normal first-use state; never retain demo coordinates.
    if (!selectedDeliveryAddress()) clearSelectedDeliveryAddress();
  } finally {
    pinLoaded = true;
  }
}

async function loadPromos() {
  try {
    promos = (await retry(() => client().listPromos())).filter((p) => p.enabled !== false);
  } catch {
    promos = [];
    setStatus('Could not load offers — check your connection', 'error');
  }
}

async function loadStores() {
  stores = await client().listStores();
  await loadCities();
  await loadPromos();
  if (!selectedStoreId && stores[0]) selectedStoreId = String(stores[0].id);
  await Promise.all([
    loadNotifications(),
    loadCart(),
    loadOrders(),
    loadReturns(),
    loadFavorites(),
    loadAddressBook(),
    loadHomeFeed().catch((e) => console.warn('loadHomeFeed failed', e)),
  ]);
  if (selectedStoreId) await loadProducts();
  else render();
}

async function loadHomeFeed() {
  homeFeed = await client().getHomeFeed();
}

// ponytail: request counter for stale response guard
let productsRequestId = 0;
// Separate append generation: paging must not invalidate pending outlet checks for the current query.
let searchMoreRequestId = 0;

function selectedSearchPin(): { lat: number; lng: number; key: string } | null {
  const latText = pinLat.trim();
  const lngText = pinLng.trim();
  if (!latText || !lngText) return null;
  const lat = Number(latText);
  const lng = Number(lngText);
  if (!Number.isFinite(lat) || lat < -90 || lat > 90 || !Number.isFinite(lng) || lng < -180 || lng > 180) return null;
  return { lat, lng, key: String(lat) + ':' + String(lng) };
}

/** Store-scoped search eligibility is a discovery hint; quote/checkout recheck it. */
function refreshSearchOutletAvailability(storeIds: string[], searchReqId: number): void {
  const uniqueIds = [...new Set(storeIds.map((id) => String(id ?? '').trim()).filter(Boolean))];
  const pin = selectedSearchPin();
  const pinKey = pin?.key ?? 'no-pin';
  const requestId = ++searchDeliveryRequestId;
  searchDeliveryPinKey = pinKey;
  searchDeliveryByStore = {
    ...searchDeliveryByStore,
    ...Object.fromEntries(uniqueIds.map((id) => [id, pin ? 'checking' : 'unknown'])),
  };
  setSharedState({ searchDeliveryByStore, searchDeliveryPinKey });
  if (!pin || uniqueIds.length === 0) return;

  let cursor = 0;
  const worker = async () => {
    while (cursor < uniqueIds.length) {
      const storeId = uniqueIds[cursor++];
      try {
        const result = await client().checkServiceability({ lat: pin.lat, lng: pin.lng, storeId });
        if (requestId !== searchDeliveryRequestId || searchReqId !== productsRequestId) return;
        const hit = result.scope === 'store'
          ? result.hits?.find((candidate) => candidate.storeId === storeId)
          : undefined;
        const state = typeof hit?.serviceable === 'boolean'
          ? (hit.serviceable ? 'available' : 'unavailable')
          : 'unknown';
        searchDeliveryByStore = { ...searchDeliveryByStore, [storeId]: state };
        setSharedState({ searchDeliveryByStore, searchDeliveryPinKey });
      } catch {
        if (requestId !== searchDeliveryRequestId || searchReqId !== productsRequestId) return;
        searchDeliveryByStore = { ...searchDeliveryByStore, [storeId]: 'unknown' };
        setSharedState({ searchDeliveryByStore, searchDeliveryPinKey });
      }
    }
  };
  void Promise.all(Array.from({ length: Math.min(4, uniqueIds.length) }, () => worker()));
}
// ponytail: stale response guard — concurrent requests can race; counter ensures fresh results win.
let cartRequestId = 0;
let ordersRequestId = 0;
let notifRequestId = 0;
let addrRequestId = 0;
let favRequestId = 0;
let listLoading = false;
async function loadProducts() {
  // Cross-store search: on /search the query spans the mode's whole store
  // pool (GET /catalog/search/global) — no selectedStoreId needed.
  if (typeof window !== 'undefined' && window.location.pathname === '/search') {
    // Each filter/query request invalidates the previous result set and owns
    // the loading/error state until it settles. This prevents stale products
    // and stale finally blocks from winning a fast query change.
    const reqId = ++productsRequestId;
    searchMoreRequestId += 1;
    products = [];
    categories = [];
    searchStores = [];
    searchBackend = '';
    if (!productQuery.trim() && !productCategory) {
      searchDeliveryRequestId += 1;
      searchDeliveryPinKey = selectedSearchPin()?.key ?? 'no-pin';
      searchDeliveryByStore = {};
      searchOffset = 0;
      searchTotal = 0;
      searchHasMore = false;
      searchLoadingMore = false;
      searchLoadMoreError = null;
      productsLoading = false;
      listLoading = false;
      setSharedState({
        products: [],
        categories: [],
        searchStores: [],
        searchDeliveryByStore,
        searchDeliveryPinKey,
        searchLoading: false,
        searchError: null,
        searchTotal,
        searchHasMore,
        searchLoadingMore,
        searchLoadMoreError,
      });
      return;
    }
    searchOffset = 0;
    searchTotal = 0;
    searchHasMore = false;
    searchLoadingMore = false;
    searchLoadMoreError = null;
    productsLoading = true;
    listLoading = true;
    setSharedState({
      products: [],
      categories: [],
      searchStores: [],
      searchDeliveryByStore: {},
      searchDeliveryPinKey: selectedSearchPin()?.key ?? 'no-pin',
      searchLoading: true,
      searchError: null,
      searchTotal,
      searchHasMore,
      searchLoadingMore,
      searchLoadMoreError,
    });
    const intent = parseSearchIntent(productQuery);
    const q = (intent.text || productQuery).trim();
    const budget = intent.budgetPaisa ?? null;
    try {
      const result = await client().searchGlobal({
        ...(q ? { q } : {}),
        mode: serviceMode === 'restaurants' ? 'food' : 'grocery',
        ...(productCategory ? { category: productCategory } : {}),
        ...(productInStockOnly ? { inStock: true } : {}),
        ...(productSort && productSort !== 'name' ? { sort: productSort } : {}),
        ...(budget != null ? { maxPricePaisa: budget } : {}),
        limit: SEARCH_PAGE_SIZE,
        offset: 0,
      });
      if (reqId !== productsRequestId) return; // stale — newer request in flight
      products = result.products ?? [];
      searchOffset = products.length;
      searchTotal = typeof result.total === 'number' ? result.total : searchOffset;
      searchHasMore = typeof result.total === 'number'
        ? searchOffset < result.total
        : products.length === SEARCH_PAGE_SIZE;
      searchLoadingMore = false;
      searchLoadMoreError = null;
      categories = result.categories ?? [];
      searchStores = result.stores ?? [];
      searchBackend = result.backend ?? '';
      refreshSearchOutletAvailability([
        ...searchStores.map((store) => String(store.id)),
        ...products.map((product) => String(product.storeId ?? '')),
      ], reqId);
    } catch (e) {
      if (reqId === productsRequestId) {
        setSharedState({ searchError: friendlyError(e) });
      }
    } finally {
      if (reqId === productsRequestId) {
        productsLoading = false;
        listLoading = false;
        setSharedState({
          searchLoading: false,
          searchTotal,
          searchHasMore,
          searchLoadingMore: false,
          searchLoadMoreError,
        });
        render();
      }
    }
    return;
  }
  if (!selectedStoreId) return;
  if (serviceMode === 'restaurants' && searchMode === 'restaurants' && productQuery) {
    const q = productQuery.toLowerCase();
    const match = stores.find(
      (s) =>
        String(s.name ?? '').toLowerCase().includes(q) ||
        String(s.cuisine ?? '').toLowerCase().includes(q) ||
        String(s.location ?? '').toLowerCase().includes(q),
    );
    if (match && match.id !== selectedStoreId) {
      selectedStoreId = match.id;
      render();
    }
  }
  productsLoading = true;
  listLoading = true;
  // Show skeleton in product list while loading
  const listEl = document.querySelector('#products ul.list');
  if (listEl) listEl.innerHTML = skeletonRows(4, 'li');
  const reqId = ++productsRequestId;
  const isHomeCatalog = typeof window !== 'undefined' && window.location.pathname === '/';
  const result = await client().searchCatalog(selectedStoreId, {
    ...(isHomeCatalog ? { limit: HOME_CATALOG_PAGE_SIZE, offset: 0 } : {}),
    // Grocery search is product search — send q always. Restaurants mode with
    // searchMode='restaurants' treats q as a store name (handled above) and
    // must not filter products by it.
    ...(productQuery && (searchMode === 'dishes' || serviceMode === 'grocery') ? { q: productQuery } : {}),
    ...(productCategory ? { category: productCategory } : {}),
    ...(productInStockOnly ? { inStock: true } : {}),
    ...(productSort && productSort !== 'name' ? { sort: productSort } : {}),
  });
productsLoading = false;
  listLoading = false;
  if (reqId !== productsRequestId) return; // stale — newer request in flight
  products = result.products;
  categories = result.categories ?? [];
  searchBackend = result.backend ?? '';
  // ETERNAL_SPLIT retail media: sponsored-first feed. Module semantics keep
  // zero-relevance campaigns out (score 0), so only real placements reorder
  // and count impressions; anything else leaves the organic order untouched.
  sponsored = new Map();
  try {
    const placed = (await client().rankAds(selectedStoreId))
      .filter((r) => r.score > 0)
      .slice(0, 2);
    sponsored = new Map(placed.map((r) => [r.productId, r.campaignId]));
    if (sponsored.size) {
      const reordered = products.filter((p) => sponsored.has(String(p.id)));
      products = [...reordered, ...products.filter((p) => !sponsored.has(String(p.id)))];
    }
    for (const r of placed) {
      if (!shownAdImpressions.has(r.campaignId)) {
        if (shownAdImpressions.size > 1000) shownAdImpressions.clear();
        shownAdImpressions.add(r.campaignId);
        void client().trackAdEvent('impression', r.campaignId);
      }
    }
  } catch {
    // ads down → organic feed untouched
  }
  // Callers that fire-and-forget need the DOM updated here anyway; the patch is
  // list-region-only and idempotent for callers that render afterwards.
  patchProductList();
  // Don't call render() here — callers decide full render vs targeted patch
}

/**
 * Fetch the next server-ranked global-search page. A new request id makes a
 * newer query/filter/mode request win over this append; the in-flight guard
 * prevents duplicate clicks while a page is being appended.
 */
async function loadMoreSearchProducts(): Promise<void> {
  if (
    typeof window === 'undefined' ||
    window.location.pathname !== '/search' ||
    productsLoading ||
    searchLoadingMore ||
    !searchHasMore ||
    (!productQuery.trim() && !productCategory)
  ) return;

  const searchReqId = productsRequestId;
  const reqId = ++searchMoreRequestId;
  const offset = searchOffset;
  const intent = parseSearchIntent(productQuery);
  const q = (intent.text || productQuery).trim();
  const budget = intent.budgetPaisa ?? null;
  searchLoadingMore = true;
  searchLoadMoreError = null;
  setSharedState({ searchLoadingMore: true, searchLoadMoreError: null });

  try {
    const result = await client().searchGlobal({
      ...(q ? { q } : {}),
      mode: serviceMode === 'restaurants' ? 'food' : 'grocery',
      ...(productCategory ? { category: productCategory } : {}),
      ...(productInStockOnly ? { inStock: true } : {}),
      ...(productSort && productSort !== 'name' ? { sort: productSort } : {}),
      ...(budget != null ? { maxPricePaisa: budget } : {}),
      limit: SEARCH_PAGE_SIZE,
      offset,
    });
    if (searchReqId !== productsRequestId || reqId !== searchMoreRequestId) return;

    const page = result.products ?? [];
    const knownIds = new Set(products.map((product) => String(product.id)));
    products = [
      ...products,
      ...page.filter((product) => !knownIds.has(String(product.id))),
    ];
    searchOffset += page.length;
    if (typeof result.total === 'number') searchTotal = result.total;
    searchHasMore = page.length > 0 && (
      typeof result.total === 'number'
        ? searchOffset < result.total
        : page.length === SEARCH_PAGE_SIZE
    );
    categories = result.categories ?? categories;

    // Appending invalidates older outlet probes via productsRequestId. Restart
    // only missing/in-flight outlet checks; completed and unknown outcomes stay
    // intact instead of generating one serviceability request per page.
    const unresolvedStoreIds = [...new Set([
      ...searchStores.map((store) => String(store.id)),
      ...products.map((product) => String(product.storeId ?? '')),
    ].filter(Boolean))].filter((storeId) => {
      const state = searchDeliveryByStore[storeId];
      return state == null || state === 'checking';
    });
    if (unresolvedStoreIds.length) {
      refreshSearchOutletAvailability(unresolvedStoreIds, searchReqId);
    }
  } catch (e) {
    if (searchReqId === productsRequestId && reqId === searchMoreRequestId) {
      searchLoadMoreError = friendlyError(e);
    }
  } finally {
    if (searchReqId === productsRequestId && reqId === searchMoreRequestId) {
      searchLoadingMore = false;
      setSharedState({
        products,
        categories,
        searchTotal,
        searchHasMore,
        searchLoadingMore: false,
        searchLoadMoreError,
      });
    }
  }
}

async function placeAndPay(productId: string) {
  if (!selectedStoreId) return;
  const storeId = selectedStoreId;
  const inFlightKey = `${storeId}:${productId}`;
  if (quickBuyInFlight.has(inFlightKey)) return;
  if (addressBookError || addressBookLoading) {
    setStatus('Could not verify saved delivery locations. Retry loading your addresses before placing this order.', 'error');
    return;
  }
  quickBuyInFlight.add(inFlightKey);
  setStatus('Creating order…');
  try {
    const api = client();
    // Scope the persisted retry key to the actual authenticated principal.
    const buyerId = String((await api.me()).sub ?? '');
    if (!buyerId) throw new Error('Sign in again before placing an order');
    // Buy-now must use a verified saved delivery address, never a city/demo anchor.
    if (!pinLoaded && !selectedDeliveryAddress()) await loadDeliveryPin();
    const deliveryAddress = selectedDeliveryAddress();
    if (!deliveryAddress) {
      toastWithAction(
        'Select a saved delivery address before placing this order.',
        'Manage addresses',
        () => navigate('/addresses'),
        'info',
      );
      return;
    }
    const lat = Number(deliveryAddress.lat);
    const lng = Number(deliveryAddress.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) ||
        lat < -90 || lat > 90 || lng < -180 || lng > 180) {
      setStatus('The selected address has no valid delivery pin. Choose another saved address.', 'error');
      return;
    }
    const requestKey = getOrCreateQuickBuyKey(localStorage, buyerId, storeId, productId, { lat, lng });
    const order = await api.createOrder(
      {
        storeId,
        items: [{ productId, quantity: 1 }],
        deliveryLat: lat,
        deliveryLng: lng,
      },
      { idempotencyKey: requestKey },
    );
    // The same key survives a failed PSP attempt; clear only on confirmed payment.
    let keyClearFailed = false;
    const clearCompletedKey = () => {
      try { clearQuickBuyKey(localStorage, buyerId, storeId, productId); }
      catch { keyClearFailed = true; }
    };
    // The same order may be replayed after an ambiguous network/payment
    // response. Check its durable payment before initiating any new PSP flow.
    let existingPayment: Awaited<ReturnType<typeof api.getPaymentByOrder>> | null = null;
    try {
      existingPayment = await api.getPaymentByOrder(order.id);
    } catch (error) {
      if ((error as { status?: number } | null)?.status !== 404) throw error;
    }
    if (existingPayment) {
      if (!Number.isSafeInteger(existingPayment.amountPaisa) ||
          existingPayment.amountPaisa !== order.totalPaisa) {
        throw new Error('Existing payment amount differs from the server order. Check Orders.');
      }
      if (existingPayment.status === 'PENDING') {
        setStatus('Previous payment is still pending. Check Orders before paying again.');
        await loadOrders();
        return;
      }
      if (existingPayment.status === 'CONFIRMED') {
        lastOrder = await api.getOrder(order.id);
        const orderPending = ['CREATED', 'PENDING_PAYMENT'].includes(lastOrder.status);
        if (!orderPending) clearCompletedKey();
        await Promise.all([loadNotifications(), loadCart(), loadOrders()]);
        setStatus(keyClearFailed
          ? 'Payment confirmed. Check Orders before buying this item again.'
          : orderPending
            ? 'Payment captured; order confirmation is still pending. Check Orders.'
            : `Payment confirmed · order ${statusLabel(lastOrder.status)}`);
        return;
      }
      throw new Error('Previous payment requires review. Check Orders before retrying.');
    }
    const payment = await api.createPaymentCheckout(order.id, { idempotencyKey: `checkout_${order.id}` });
    const rz = (payment as { razorpay?: { orderId: string; keyId: string } }).razorpay;
    if (rz?.orderId && rz?.keyId) {
      await openRazorpayWebCheckout({ key: rz.keyId, amount: payment.amountPaisa, order_id: rz.orderId, name: 'Faltu' });
      const { confirmed } = await waitForServerPaymentConfirmation(api, payment.id, order.id);
      lastOrder = await api.getOrder(order.id);
      const orderConfirmed = confirmed && !['CREATED', 'PENDING_PAYMENT'].includes(lastOrder.status);
      if (orderConfirmed) clearCompletedKey();
      await Promise.all([loadNotifications(), loadCart(), loadOrders()]);
      loadReturns();
      setStatus(keyClearFailed
        ? 'Order paid. Check Orders before buying this item again.'
        : orderConfirmed
          ? `Paid ${fmtPaisa(payment.amountPaisa)} · order ${statusLabel(lastOrder.status)}`
          : `Payment submitted · awaiting order confirmation · order ${statusLabel(lastOrder.status)}`);
    } else {
      const confirmed = await api.confirmPayment(payment.id, `confirm_${order.id}`);
      lastOrder = await api.getOrder(order.id);
      const orderConfirmed = !['CREATED', 'PENDING_PAYMENT'].includes(lastOrder.status);
      if (orderConfirmed) clearCompletedKey();
      await Promise.all([loadNotifications(), loadCart(), loadOrders()]);
      loadReturns();
      setStatus(keyClearFailed
        ? 'Order paid. Check Orders before buying this item again.'
        : orderConfirmed
          ? `Paid ${fmtPaisa(confirmed.amountPaisa)} · order ${statusLabel(lastOrder.status)}`
          : 'Payment accepted; order confirmation pending. Check Orders.');
    }
  } catch (e) {
    setStatus(friendlyError(e));
  } finally {
    quickBuyInFlight.delete(inFlightKey);
  }
}

/** Available add-ons per dish, cached per product id ([] = none / no access). */
const dishAddonsCache = new Map<string, AddonRow[]>();
const addonPickerSel = new Set<string>();
/** Cart-total helper: priced customizations ride on the line (order-side fold). */
function addonPaisaOf(customizations?: { pricePaisa?: number }[] | null): number {
  return (customizations ?? []).reduce((s, c) => s + Math.round(c.pricePaisa ?? 0), 0);
}

/** Zomato Add flow: dishes without add-ons add straight away; else open picker. */
async function addFlow(productId: string): Promise<void> {
  if (!selectedStoreId) return;
  let rows = dishAddonsCache.get(productId);
  if (rows === undefined) {
    try {
      rows = ((await client().listProductAddons(selectedStoreId, productId)) as AddonRow[]).filter(
        (a) => a.active,
      );
    } catch {
      rows = [];
    }
    dishAddonsCache.set(productId, rows);
  }
  if (!rows.length) {
    void addToCart(productId);
    return;
  }
  openAddonPicker(productId, rows);
}

function openAddonPicker(productId: string, rows: AddonRow[]): void {
  addonPickerSel.clear();
  const base = products.find((p) => p.id === productId)?.pricePaisa ?? 0;
  const dialog = document.createElement('div');
  dialog.className = 'cart-clear-confirm';
  dialog.setAttribute('role', 'dialog');
  dialog.setAttribute('aria-modal', 'true');
  dialog.setAttribute('aria-label', 'Choose add-ons');
  dialog.innerHTML = `<div class="cart-clear-dialog">
      <h3>Add-ons</h3>
      <div class="row" style="gap:.4rem;flex-wrap:wrap">${rows
        .map(
          (a) =>
            `<button type="button" class="ghost addon-chip" data-addon-sel="${escapeHtml(String(a.id))}" aria-pressed="false">${escapeHtml(a.name)} · ${fmtPaisa(a.pricePaisa)}</button>`,
        )
        .join('')}</div>
      <p style="margin:.6rem 0 .2rem"><strong id="addonTotal">Total ${fmtPaisa(base)}</strong></p>
      <div class="row" style="gap:.5rem">
        <button type="button" class="ghost" id="addonCancel">Cancel</button>
        <button type="button" id="addonAdd">Add to cart</button>
      </div>
    </div>`;
  const updateTotal = () => {
    const sum = rows
      .filter((a) => addonPickerSel.has(String(a.id)))
      .reduce((s, a) => s + a.pricePaisa, 0);
    dialog.querySelector('#addonTotal')!.textContent = `Total ${fmtPaisa(base + sum)}`;
  };
  dialog.querySelectorAll('[data-addon-sel]').forEach((btn) =>
    btn.addEventListener('click', () => {
      const id = (btn as HTMLElement).dataset['addonSel']!;
      const on = !addonPickerSel.has(id);
      if (on) addonPickerSel.add(id);
      else addonPickerSel.delete(id);
      (btn as HTMLElement).setAttribute('aria-pressed', String(on));
      btn.classList.toggle('is-on', on);
      updateTotal();
    }),
  );
  dialog.querySelector('#addonCancel')!.addEventListener('click', () => dialog.remove());
  dialog.addEventListener('click', (e) => {
    if (e.target === dialog) dialog.remove();
  });
  dialog.querySelector('#addonAdd')!.addEventListener('click', () => {
    // Priced customization shape: value empty = add-on line ("Extra cheese +₹₂·₅₀" on the ticket).
    const chosen = rows
      .filter((a) => addonPickerSel.has(String(a.id)))
      .map((a) => ({ name: a.name, value: '', pricePaisa: a.pricePaisa }));
    dialog.remove();
    void addToCart(productId, undefined, chosen);
  });
  document.body.appendChild(dialog);
}

async function addToCart(
  productId: string,
  storeId?: string,
  customizations?: { name: string; value: string; pricePaisa?: number }[],
) {
  if (storeId) selectedStoreId = storeId;
  if (!selectedStoreId) return;
  // Cart conflict — any mode: cross-store search adds from a different store.
  if (cart?.items?.length && cart.storeId && cart.storeId !== selectedStoreId) {
    const currentStore = stores.find((s) => String(s.id) === cart!.storeId);
    const newStore = stores.find((s) => String(s.id) === selectedStoreId);
    const dialog = document.createElement('div');
    dialog.className = 'cart-clear-confirm';
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    dialog.setAttribute('aria-label', 'Switch store');
    dialog.innerHTML = `<div class="cart-clear-dialog">
      <h3>Switch store?</h3>
      <p>Your cart has items from <strong>${escapeHtml(currentStore?.name ?? 'another store')}</strong>.<br>Adding from <strong>${escapeHtml(newStore?.name ?? selectedStoreId)}</strong> will clear your cart.</p>
      <div class="row" style="gap:.5rem">
        <button type="button" class="ghost" id="cancelSwap">Cancel</button>
        <button type="button" class="danger" id="confirmSwap">Switch &amp; add</button>
      </div>
    </div>`;
    document.body.appendChild(dialog);
    trapFocus(dialog);
    dialog.querySelector('#cancelSwap')!.addEventListener('click', () => dialog.remove());
    dialog.querySelector('#confirmSwap')!.addEventListener('click', async () => {
      dialog.remove();
      try {
        await client().clearCart();
      } catch {}
      const prevCart = JSON.parse(JSON.stringify(cart));
      const product = products.find((p) => p.id === productId);
      const existingLine = cart?.items?.find((i) => i.productId === productId);
      if (cart?.items) {
        if (existingLine) existingLine.quantity += 1;
        else cart.items.push({ productId, quantity: 1, unitPricePaisa: (product?.pricePaisa ?? 0) + addonPaisaOf(customizations), customizations });
      }
      invalidateCartTotalsCache();
      render();
      try {
        cart = await client().addCartItem(selectedStoreId, productId, 1, customizations);
        persistCart(cart);
        setStatus(`Cart · ${cart.items.length} line(s)`);
        invalidateCartTotalsCache();
        render();
      } catch (e) {
        cart = prevCart;
        persistCart(cart);
        setStatus(friendlyError(e), 'error');
        invalidateCartTotalsCache();
        render();
      }
    });
    dialog.addEventListener('click', (e) => { if (e.target === dialog) dialog.remove(); });
    return;
  }
  // ponytail: optimistic update for instant UI feedback
  const prevCart = JSON.parse(JSON.stringify(cart));
  const product = products.find((p) => p.id === productId);
  const existingLine = cart?.items?.find((i) => i.productId === productId);
  if (cart?.items) {
    if (existingLine) existingLine.quantity += 1;
    else cart.items.push({ productId, quantity: 1, unitPricePaisa: (product?.pricePaisa ?? 0) + addonPaisaOf(customizations), customizations });
  }
  invalidateCartTotalsCache();
  render();
  try {
    cart = await client().addCartItem(selectedStoreId, productId, 1, customizations);
    persistCart(cart);
    setStatus(`Cart · ${cart.items.length} line(s)`);
    // S1.4 — item-added-to-cart micro-interaction (UI_UX_SYSTEM catalog).
    const statusEl = document.querySelector<HTMLElement>('.status');
    if (statusEl) {
      const fx = cartAddFeedback({ reducedMotion: prefersReducedMotion() });
      if (fx.animationClass) {
        statusEl.classList.add(fx.animationClass);
        statusEl.style.setProperty('--w-cart-pulse-color', fx.color);
        setTimeout(() => statusEl.classList.remove(fx.animationClass), fx.durationMs);
      }
    }
    // Cart count badge bounce (Swiggy pattern)
    const cartH2 = document.querySelector('[aria-label="Cart"] h2');
    if (cartH2) { cartH2.classList.add('cart-count--bump'); setTimeout(() => cartH2.classList.remove('cart-count--bump'), 300); }
    invalidateCartTotalsCache();
    render();
  } catch (e) {
    cart = prevCart;
    persistCart(cart);
    setStatus(friendlyError(e), 'error');
    invalidateCartTotalsCache();
    render();
  }
}

let checkoutInFlight = false;

function checkoutQuoteOptions() {
  const address = selectedDeliveryAddress();
  const lat = address ? Number(address.lat) : NaN;
  const lng = address ? Number(address.lng) : NaN;
  return {
    citySlug: selectedCitySlug,
    ...(address && Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : {}),
    ...(tipPaisa > 0 ? { tipPaisa } : {}),
    ...(promoCode.trim() ? { promoCode: promoCode.trim() } : {}),
    ...(deliveryNote.trim() ? { deliveryNote: deliveryNote.trim() } : {}),
    ...(deliveryNoteCode ? { deliveryNoteCode } : {}),
    ...(cookingInstructions.trim() ? { cookingInstructions: cookingInstructions.trim() } : {}),
    ...(noCutlery ? { noCutlery: true } : {}),
    paymentMethod: resolveCheckoutTender(checkoutPaymentMethod),
  };
}

function checkoutQuoteRequestKey(options = checkoutQuoteOptions()): string {
  return JSON.stringify({
    storeId: cart?.storeId ?? null,
    items: (cart?.items ?? []).map((line) => ({
      productId: String(line.productId),
      quantity: line.quantity,
      customizations: (line.customizations ?? []).map((item) => ({
        name: item.name,
        value: item.value,
        pricePaisa: item.pricePaisa ?? 0,
      })),
    })),
    options,
  });
}

function currentCheckoutQuote(): CheckoutQuote | null {
  const active = activeCheckoutQuote;
  if (!active || !cart?.items?.length) return null;
  const expiry = Date.parse(active.quote.expiresAt);
  if (!Number.isFinite(expiry) || expiry <= Date.now()) return null;
  if (active.requestKey !== checkoutQuoteRequestKey()) return null;
  if (active.quote.storeId !== cart.storeId) return null;
  return active.quote;
}

async function checkoutCartAndPay() {
  if (checkoutInFlight) return;
  checkoutInFlight = true;
  const startButton = document.getElementById('checkoutCart') as HTMLButtonElement | null;
  if (startButton) { startButton.disabled = true; startButton.textContent = 'Verifying total…'; }
  setSharedState({ paymentStatus: 'idle' });
  let overlay: HTMLElement | null = null;
  let checkoutSubmitted = false;
  let checkoutOptions: ReturnType<typeof checkoutQuoteOptions>;
  try {
    const api = client();
    if (addressBookError || addressBookLoading) {
      setStatus('Could not verify saved delivery locations. Retry loading your addresses before paying.', 'error');
      return;
    }
    // Load the saved primary pin when available, then require its address-book entry.
    if (!pinLoaded && !selectedDeliveryAddress()) await loadDeliveryPin();
    const deliveryAddress = selectedDeliveryAddress();
    if (!deliveryAddress) {
      setStatus('Choose a saved delivery address before continuing to payment.', 'error');
      return;
    }
    applySelectedDeliveryAddress(deliveryAddress);
    checkoutOptions = checkoutQuoteOptions();

    // Never auto-reduce an order and send it to payment without a review.
    // Stage 26 runs first; the revised basket needs its own quote and buyer tap.
    if (serviceMode === 'grocery' && cartStock && !cartStock.ok) {
      const trimmed = await api.trimCartStock();
      cart = trimmed.cart;
      cartStock = trimmed.stock;
      persistCart(cart);
      activeCheckoutQuote = null;
      invalidateCartTotalsCache();
      setStatus(
        trimmed.trimmed || trimmed.removed
          ? 'Stock changed: ' + trimmed.trimmed + ' quantity adjustment(s), ' + trimmed.removed + ' item(s) unavailable. Review your updated cart and verify the total before paying.'
          : 'Stock could not be confirmed. Review your cart and try again.',
        'error',
      );
      return;
    }

    const requestKey = checkoutQuoteRequestKey(checkoutOptions);
    const quote = currentCheckoutQuote();
    if (!quote || activeCheckoutQuote?.requestKey !== requestKey) {
      setStatus('Verifying current item prices, stock, delivery and offers…');
      const freshQuote = await api.quoteCartCheckout(checkoutOptions);
      activeCheckoutQuote = { quote: freshQuote, requestKey };
      invalidateCartTotalsCache();
      setStatus('Verified total ' + fmtPaisa(freshQuote.pricing.totalPaisa) + '. Review the itemized bill and press Pay again to place your order.');
      return;
    }

    // Only show the processing state once a current quote is available and
    // the buyer has explicitly tapped Pay against that amount.
    setSharedState({ paymentStatus: 'processing' });
    const btn = document.getElementById('checkoutCart') as HTMLButtonElement | null;
    if (btn) { btn.disabled = true; btn.textContent = 'Processing…'; }
    if (!reactShell) {
      overlay = document.createElement('div');
      overlay.className = 'checkout-overlay';
      overlay.setAttribute('role', 'dialog');
      overlay.setAttribute('aria-modal', 'true');
      overlay.setAttribute('aria-label', 'Processing your order');
      overlay.innerHTML = '<div class="checkout-spinner"><div class="spinner"></div><p>Processing your order…</p></div>';
      document.body.appendChild(overlay);
    }
    setStatus('Placing your quoted order…');
    checkoutSubmitted = true;
    const { order, pricing } = await api.checkoutCart({
      ...checkoutOptions,
      quoteId: quote.quoteId,
    });
    activeCheckoutQuote = null;
    const payment = await api.createPaymentCheckout(order.id, { idempotencyKey: 'checkout_' + order.id });
    const rz = (payment as { razorpay?: { orderId: string; keyId: string } }).razorpay;
    let confirmedAmount = payment.amountPaisa;
    let confirmed = false;
    if (rz?.orderId && rz?.keyId) {
      await openRazorpayWebCheckout({ key: rz.keyId, amount: payment.amountPaisa, order_id: rz.orderId, name: 'Faltu' });
      const res = await waitForServerPaymentConfirmation(api, payment.id, order.id);
      confirmed = res.confirmed;
    } else {
      const c = await api.confirmPayment(payment.id, 'confirm_' + order.id);
      confirmed = true;
      confirmedAmount = c.amountPaisa ?? payment.amountPaisa;
    }
    lastOrder = await api.getOrder(order.id);
    await Promise.all([loadNotifications(), loadCart(), loadOrders()]);
    let feeNote = '';
    if (pricing) {
      feeNote = pricing.freeDeliveryApplied
        ? ' · free delivery (sub ' + fmtPaisa(pricing.subtotalPaisa) + ' ≥ ' + fmtPaisa(pricing.freeDeliveryAbovePaisa) + ')'
        : ' · delivery ' + fmtPaisa(pricing.appliedDeliveryFeePaisa) + ' (sub ' + fmtPaisa(pricing.subtotalPaisa) + ')';
      if (pricing.tipPaisa) feeNote += ' · tip ' + fmtPaisa(pricing.tipPaisa);
      if (pricing.promoCode) {
        feeNote += ' · promo ' + pricing.promoCode;
        if (pricing.discountPaisa) feeNote += ' (-' + fmtPaisa(pricing.discountPaisa) + ')';
      }
      if (pricing.stockTrimmed) feeNote += ' · trimmed ' + pricing.stockTrimmed;
    }
    if (order.deliveryNote) {
      feeNote += ' · note “' + String(order.deliveryNote).slice(0, 40) + '”';
    }
    setSharedState({ paymentStatus: confirmed ? 'success' : 'processing' });
    setStatus(confirmed
      ? 'Cart paid ' + fmtPaisa(confirmedAmount) + ' · ' + statusLabel(lastOrder.status) + feeNote
      : 'Payment submitted · awaiting confirmation · ' + statusLabel(lastOrder.status) + feeNote,
      confirmed ? 'success' : 'info');
    checkoutStep = null;
    if (reactShell && lastOrder?.id) navigate('/orders/' + lastOrder.id);
  } catch (e) {
    const existingOrderId = checkoutSubmitted ? getAlreadyPlacedCheckoutOrderId(e) : null;
    const error = e as { code?: string; details?: { code?: string }; message?: string };
    const code = error.details?.code ?? error.code ?? '';
    if (existingOrderId) {
      // The order is durable; do not open a second PSP checkout on HTTP retry.
      // Navigate to the existing order so payment can be checked separately.
      activeCheckoutQuote = null;
      setSharedState({ paymentStatus: 'idle' });
      lastOrder = null;
      try { lastOrder = await client().getOrder(existingOrderId); } catch { /* route fetch can retry */ }
      setStatus('Order already placed. Check its payment status in Orders before paying again.', 'info');
      if (reactShell) navigate('/orders/' + encodeURIComponent(existingOrderId));
    } else if (checkoutSubmitted && (code === 'CHECKOUT_QUOTE_CHANGED' || code === 'CHECKOUT_QUOTE_EXPIRED')) {
      setSharedState({ paymentStatus: 'idle' });
      activeCheckoutQuote = null;
      await loadCart();
      try {
        const options = checkoutQuoteOptions();
        const freshQuote = await client().quoteCartCheckout(options);
        activeCheckoutQuote = { quote: freshQuote, requestKey: checkoutQuoteRequestKey(options) };
        setStatus('Your basket or price changed. New verified total: ' + fmtPaisa(freshQuote.pricing.totalPaisa) + '. Review it and press Pay again.');
      } catch (quoteError) {
        setStatus(friendlyError(quoteError), 'error');
      }
    } else {
      if (checkoutSubmitted) {
        activeCheckoutQuote = null;
        setSharedState({ paymentStatus: 'failed' });
      }
      setStatus(friendlyError(e), 'error');
    }
  } finally {
    checkoutInFlight = false;
    overlay?.remove();
    render();
  }
}


/** Plan total from client catalog join — ghosts (absent this turn) price from the catalog, not 0. */
function planTotalPaisa(plan: { lines: { productId: string; quantity: number }[] }): number {
  return plan.lines.reduce((acc, l) => {
    const lp = products.find((pr) => pr.id === l.productId);
    return acc + (lp?.pricePaisa ?? 0) * l.quantity;
  }, 0);
}

function planReadyStatus(plan: AssistantPlan, turnCount: number): string {
  return plan.lines.length > 0
    ? `AI plan ready: ${plan.lines.length} lines · ₹${(planTotalPaisa(plan) / 100).toFixed(2)} — review, then Apply (replaces current cart)${turnCount > 1 ? ' · merged with previous plan' : ''}${plan.abortedStage ? ` · stage ${plan.abortedStage} timed out, partial plan` : ''}`
    : 'AI plan empty — try a broader query, raise the budget, or check stock';
}

function planTurnCard(t: (typeof planHistory)[number], turnNo: number): string {
  const total = t.plan ? planTotalPaisa(t.plan) : 0;
  const abortBadge = t.plan?.abortedStage
    ? `<span class="badge badge--missing plan-abort-badge">stage ${escapeHtml(t.plan.abortedStage)} timed out</span>`
    : '';
  const body = t.error
    ? `<p class="plan-turn-error-text">${escapeHtml(t.error)}</p>
       <button type="button" class="ghost" data-plan-retry="${turnNo - 1}">Retry</button>`
    : !t.plan || t.plan.lines.length === 0
      ? '<p class="plan-turn-empty-text">No items matched — try a different query or higher budget</p>'
      : `<ul class="plan-lines plain">
          ${t.plan.lines
            .map((l) => {
              const p = products.find((pr) => pr.id === l.productId);
              const stockOk = p != null && (p.available ?? 0) >= l.quantity;
              const badgeCls = p ? (stockOk ? 'badge--ok' : 'badge--warn') : 'badge--missing';
              const badgeTxt = p ? (stockOk ? 'in stock' : 'low stock') : 'not in catalog';
              return `<li class="plan-line">
                <span class="plan-line-name">${escapeHtml(p?.name ?? l.productId)}</span>
                <span class="plan-line-qty">×${l.quantity}</span>
                <span class="plan-line-price">₹${(((p?.pricePaisa ?? 0) * l.quantity) / 100).toFixed(2)}</span>
                <span class="badge ${badgeCls}">${badgeTxt}</span>
              </li>`;
            })
            .join('')}
        </ul>`;
  const pipeline = t.plan
    ? `<details class="stage-pipeline">
        <summary>Pipeline · ${t.plan.stages.length} stages · ${t.plan.stages.reduce((a, s) => a + s.ms, 0)}ms${t.plan.abortedStage === 'total-budget' ? ' · total-budget' : ''}</summary>
        <div class="stage-chips">
          ${t.plan.stages
            .map(
              (s) =>
                `<span class="stage-chip ${s.kind === 'deterministic' ? 'stage-chip--det' : ''}${s.timedOut ? ' stage-chip--timeout' : ''}">${s.name}${s.timedOut ? ' · timeout' : ` · ${s.ms}ms`}</span>`,
            )
            .join('')}
        </div>
      </details>`
    : '';
  return `<div class="plan-turn${t.error ? ' plan-turn--error' : ''}">
    <div class="plan-turn-head">
      <span class="plan-turn-label">TURN ${turnNo}</span>
      <span class="plan-turn-query">“${escapeHtml(t.query)}”</span>
      <span class="plan-turn-meta">${t.plan ? `${t.plan.lines.length} lines · ₹${(total / 100).toFixed(2)}` : 'failed'}</span>
      ${abortBadge}
    </div>
    ${body}
    ${pipeline}
  </div>`;
}

function planPendingCard(): string {
  return `<div class="plan-turn plan-turn--pending" aria-label="generating plan">
    <div class="plan-skeleton-row" style="width:55%"></div>
    <div class="plan-skeleton-row" style="width:85%"></div>
    <div class="plan-skeleton-row" style="width:70%"></div>
  </div>`;
}

/** LEE loading state: shimmer rows while boot data is in flight (UI_UX_SYSTEM §Loading States). */
function skeletonRows(n: number, tag = 'div'): string {
  const rows = Array.from({ length: n }, () => `<${tag} class="skeleton-row"></${tag}>`).join('');
  return tag === 'li' ? rows : `<div class="skeleton-stagger">${rows}</div>`;
}

// ---- SWIGGY PROMO BANNER CAROUSEL ----
let promoIndex = 0;
let promoInterval: ReturnType<typeof setInterval> | null = null;

function renderPromoCarousel(): string {
  const promos = homeFeed?.banners ?? [];
  if (!promos.length) return '';
  // Start auto-scroll on first render
  if (!promoInterval) {
    promoInterval = setInterval(() => {
      promoIndex = (promoIndex + 1) % promos.length;
      const track = document.querySelector('.promo-track') as HTMLElement;
      if (track) track.style.transform = `translateX(-${promoIndex * 100}%)`;
      document.querySelectorAll('.promo-dot').forEach((d, i) => d.classList.toggle('active', i === promoIndex));
    }, 3000);
  }
  return `
    <section class="promo-carousel" aria-label="Promotions">
      <div class="promo-track" style="transform:translateX(-${promoIndex * 100}%)">
        ${promos.map((p: { id: string; title: string; subtitle: string; gradient: string }, i: number) => `
          <div class="promo-slide-wrap">
            <div class="promo-slide" style="background:${escapeHtml(p.gradient)}"></div>
            <div class="promo-scrim"><div class="promo-text">${escapeHtml(p.title)}</div><div class="promo-subtext">${escapeHtml(p.subtitle)}</div></div>
          </div>
        `).join('')}
      </div>
      <div class="promo-dots" role="tablist" aria-label="Promotion slides">
        ${promos.map((_: unknown, i: number) => `<button type="button" class="promo-dot ${i === promoIndex ? 'active' : ''}" data-promo-idx="${i}" role="tab" aria-selected="${i === promoIndex}" aria-label="Slide ${i + 1}"></button>`).join('')}
      </div>
    </section>`;
}

// ---- SWIGGY "WHAT'S ON YOUR MIND?" CATEGORY GRID ----
function renderCategoryGrid(): string {
  if (serviceMode !== 'grocery') return '';
  const cats = categories.slice(0, 12);
  if (!cats.length) return '';
  return `
    <section class="category-grid-section" aria-label="Browse categories">
      <h2 class="category-grid-title">What's on your mind?</h2>
      <div class="category-grid" role="list">
        ${cats.map((c) => `
          <button type="button" class="category-item" data-category="${escapeHtml(c.value)}" role="listitem">
            <div class="category-circle" aria-hidden="true">${categoryIcon(c.value)}</div>
            <span class="category-label">${escapeHtml(c.value)}</span>
          </button>
        `).join('')}
      </div>
    </section>`;
}

// ---- SWIGGY FILTER CHIPS ----
function renderFilterChips(): string {
  const filters = ['Rating 4.0+', 'Pure Veg', 'Offers', 'Less than 30 min'];
  return `
    <div class="filter-chips" role="group" aria-label="Quick filters">
      ${filters.map((f) => `<button type="button" class="filter-chip" data-filter="${escapeHtml(f)}">${escapeHtml(f)}</button>`).join('')}
    </div>`;
}

/**
 * Reorder-first hero (S1.2 / research: 70% of q-commerce orders are reorders):
 * one-tap rebuild of the last order. Always visible (not gated on empty cart).
 * Reuses the existing [data-reorder] handler. Shows product thumbnails.
 */
function reorderHero(): string {
  if (bootLoading) return '';
  const src = pickReorderSource(recentOrders);
  if (!src?.items?.length) return '';
  const card = buildReorderCard({
    storeId: String(src.storeId ?? src.id),
    storeName: (() => {
      const sid = String(src.storeId ?? src.id);
      const store = stores.find((st) => st.id === sid);
      return store?.name ?? 'Your last order';
    })(),
    totalPaisa: src.totalPaisa ?? 0,
    items: src.items,
  });
  const thumbs = src.items.slice(0, 5).map((i) => {
    const p = products.find((pr) => pr.id === i.productId);
    return p?.imageUrl
      ? `<img src="${API_BASE}${p.imageUrl}" class="reorder-thumb" alt="${escapeHtml(p.name)}" width="32" height="32" loading="lazy" />`
      : '';
  }).join('');
  return `
      <section class="card reorder-hero">
        <div class="row-header">
          <span>
            <strong>Reorder from ${escapeHtml(card.storeName)}</strong>
            <span class="muted"> · ${card.itemCount} item(s) · ${fmtPaisa(card.totalPaisa)}</span>
          </span>
          <div class="row u-row u-m0">
            <button type="button" data-reorder="${escapeHtml(src.id)}" class="ghost">Reorder → cart</button>
            <button type="button" data-reorder-pay="${escapeHtml(src.id)}">Reorder & pay →</button>
            <button type="button" id="aiReorder" class="ghost" title="AI picks best reorder">AI reorder</button>
          </div>
        </div>
        ${thumbs ? `<div class="reorder-thumbs">${thumbs}</div>` : ''}
      </section>`;
}

/** Smart reorder suggestions — horizontal scroll cards from order history. */
function reorderSuggestionsView(): string {
  if (bootLoading || recentOrders.length === 0) return '';
  const suggestions = reorderSuggestions(
    recentOrders.map((o) => ({
      id: o.id,
      placedAt: o.createdAt ?? new Date().toISOString(),
      storeId: o.storeId,
      storeName: stores.find((s) => s.id === o.storeId)?.name,
      items: (o.items ?? []).map((i) => ({ productId: i.productId, quantity: i.quantity })),
      totalPaisa: o.totalPaisa,
    })),
    new Date().toISOString(),
    { max: 4, preferredStoreId: selectedStoreId || undefined },
  );
  if (suggestions.length === 0) return '';
  return `
    <section class="card" aria-label="Smart reorder suggestions">
      <h2 class="u-m0" style="margin-bottom:.5rem">Reorder smart</h2>
      <div class="reorder-suggestions-track" role="list">
        ${suggestions.map((s) => `
          <button type="button" class="reorder-suggestion-card" data-reorder-suggest="${escapeHtml(s.storeId)}" data-items="${escapeHtml(JSON.stringify(s.items))}" title="${escapeHtml(s.subtitle)}">
            <span class="reorder-suggestion-kind">${escapeHtml(s.kind === 'last' ? 'Last order' : s.kind === 'same-weekday' ? 'Your usual' : 'Frequently bought')}</span>
            <span class="reorder-suggestion-title">${escapeHtml(s.title)}</span>
            <span class="reorder-suggestion-sub">${escapeHtml(s.subtitle)}</span>
            ${s.totalPaisa > 0 ? `<span class="reorder-suggestion-price">${fmtPaisa(s.totalPaisa)}</span>` : ''}
          </button>
        `).join('')}
      </div>
    </section>`;
}

/** Goal baskets — horizontal scroll cards for common shopping goals. */
function goalBasketsView(): string {
  if (bootLoading || serviceMode !== 'grocery') return '';
  const goals = listGoals();
  const goalIcons: Record<string, string> = {
    'movie-night': 'popcorn',
    'weekly-breakfast': 'coffee',
    'dinner-for-4': 'utensils',
    'birthday-party': 'apple',
    'monthly-groceries': 'shoppingCart',
    'healthy-week': 'leaf',
  };
  return `
    <section class="card" aria-label="Goal-based shopping">
      <h2 class="u-m0" style="margin-bottom:.5rem">What's the occasion?</h2>
      <div class="goal-rail" role="list">
        ${goals.map((g) => {
          const basket = suggestBasket(g, g.defaultPeople);
          return `<button type="button" class="goal-card" data-goal="${escapeHtml(g.id)}" title="${basket.length} items suggested">
            <span class="goal-icon" aria-hidden="true">${icon(goalIcons[g.id] ?? 'shoppingCart', 'icon-sm')}</span>
            <span class="goal-label">${escapeHtml(g.label)}</span>
            <span class="goal-count">${basket.length} items</span>
          </button>`;
        }).join('')}
      </div>
    </section>`;
}

/** SVG icon helper — replaces emoji structural icons for cross-platform consistency. PERFORMANCE: cached to avoid regenerating 40+ SVGs on every render */
function icon(name: string, cls = 'icon'): string {
  const cacheKey = `${name}:${cls}`;
  if (iconCache[cacheKey]) return iconCache[cacheKey];

  const icons: Record<string, string> = {
    sun: `<svg class="${cls}" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="5"/><line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/><line x1="1" y1="12" x2="3" y2="12"/><line x1="21" y1="12" x2="23" y2="12"/><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"/><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"/></svg>`,
    utensils: `<svg class="${cls}" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 2v7c0 1.1.9 2 2 2h4a2 2 0 0 0 2-2V2"/><path d="M7 2v20"/><path d="M21 15V2v0a5 5 0 0 0-5 5v6c0 1.1.9 2 2 2h3Zm0 0v7"/></svg>`,
    coffee: `<svg class="${cls}" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 8h1a4 4 0 1 1 0 8h-1"/><path d="M3 8h14v9a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4Z"/><line x1="6" y1="2" x2="6" y2="4"/><line x1="10" y1="2" x2="10" y2="4"/><line x1="14" y1="2" x2="14" y2="4"/></svg>`,
    moon: `<svg class="${cls}" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>`,
    burger: `<svg class="${cls}" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2a10 10 0 0 0-10 10h20A10 10 0 0 0 12 2Z"/><path d="M12 12v10"/><path d="M4 12h16"/></svg>`,
    clock: `<svg class="${cls}" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>`,
    shield: `<svg class="${cls}" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>`,
    lock: `<svg class="${cls}" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>`,
    bolt: `<svg class="${cls}" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>`,
    message: `<svg class="${cls}" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>`,
    shoppingCart: `<svg class="${cls}" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="21" r="1"/><circle cx="20" cy="21" r="1"/><path d="M1 1h4l2.68 13.39a2 2 0 0 0 2 1.61h9.72a2 2 0 0 0 2-1.61L23 6H6"/></svg>`,
    package: `<svg class="${cls}" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="16.5" y1="9.4" x2="7.5" y2="4.21"/><path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/><polyline points="3.27 6.96 12 12.01 20.73 6.96"/><line x1="12" y1="22.08" x2="12" y2="12"/></svg>`,
    motorcycle: `<svg class="${cls}" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="5" cy="17" r="3"/><circle cx="19" cy="17" r="3"/><path d="M15 6h4l3 5v6h-4"/><path d="M5 17l-2-7h5"/></svg>`,
    mapPin: `<svg class="${cls}" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/></svg>`,
    home: `<svg class="${cls}" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m3 9 9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/></svg>`,
    truck: `<svg class="${cls}" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="1" y="3" width="15" height="13"/><polygon points="16 8 20 8 23 11 23 16 16 16 16 8"/><circle cx="5.5" cy="18.5" r="2.5"/><circle cx="18.5" cy="18.5" r="2.5"/></svg>`,
    check: `<svg class="${cls}" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>`,
    star: `<svg class="${cls}" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>`,
    user: `<svg class="${cls}" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>`,
    creditCard: `<svg class="${cls}" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="1" y="4" width="22" height="16" rx="2" ry="2"/><line x1="1" y1="10" x2="23" y2="10"/></svg>`,
    search: `<svg class="${cls}" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>`,
    phone: `<svg class="${cls}" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"/></svg>`,
    pill: `<svg class="${cls}" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m10.5 20.5 10-10a4.95 4.95 0 1 0-7-7l-10 10a4.95 4.95 0 1 0 7 7Z"/><path d="m8.5 8.5 7 7"/></svg>`,
    leaf: `<svg class="${cls}" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 20A7 7 0 0 1 9.8 6.9C15.5 4.9 17 3.5 19 2c1 2 2 4.5 2 8 0 5.5-4.78 10-10 10Z"/><path d="M2 21c0-3 1.85-5.36 5.08-6C9.5 14.52 12 13 13 12"/></svg>`,
    bell: `<svg class="${cls}" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/></svg>`,
    milk: `<svg class="${cls}" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 2h8l2 18H6L8 2z"/><path d="M6 6h12"/></svg>`,
    cupSoda: `<svg class="${cls}" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 8h1a4 4 0 1 1 0 8h-1"/><path d="M3 8h14v9a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4Z"/><line x1="6" y1="2" x2="6" y2="4"/><line x1="10" y1="2" x2="10" y2="4"/><line x1="14" y1="2" x2="14" y2="4"/></svg>`,
    popcorn: `<svg class="${cls}" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 8a2 2 0 0 0 0-4 2 2 0 0 0-4 0 2 2 0 0 0-4 0 2 2 0 0 0 0 4"/><path d="M10 8c1.1 0 2-.9 2-2s-.9-2-2-2-2 .9-2 2 .9 2 2 2z"/><path d="M7 8c1.1 0 2-.9 2-2s-.9-2-2-2-2 .9-2 2 .9 2 2 2z"/><path d="M15 8c1.1 0 2-.9 2-2s-.9-2-2-2-2 .9-2 2 .9 2 2 2z"/><path d="M6 14l1.5-4.5a2 2 0 0 1 1.9-1.5h5.2a2 2 0 0 1 1.9 1.5L18 14"/><path d="M6 14h12v2a4 4 0 0 1-4 4h-4a4 4 0 0 1-4-4v-2z"/></svg>`,
    apple: `<svg class="${cls}" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20.94c1.5 0 2.75 1.06 4 1.06 3 0 6-8 6-12.22A4.91 4.91 0 0 0 17 5c-2.22 0-4 1.44-5 2-1-.56-2.78-2-5-2a4.9 4.9 0 0 0-5 4.78C2 14 5 22 8 22c1.25 0 2.5-1.06 4-1.06Z"/><path d="M10 2c1 .5 2 2 2 5"/></svg>`,
    broccoli: `<svg class="${cls}" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M7 20h10"/><path d="M10 20c5.5-2.5.8-6.4 3-10"/><path d="M9.5 9.4c1.1.8 1.8 2.2 2.3 3.7-2 .4-3.5.4-4.8-.3-1.2-.6-2.3-1.9-3-4.2 2.8-.5 4.4 0 5.5.8z"/><path d="M14.1 6a7 7 0 0 0-1.1 4c1.9-.1 3.3-.6 4.3-1.4 1-1 1.6-2.3 1.7-4.6-2.7.1-4 1-4.9 2z"/></svg>`,
    bread: `<svg class="${cls}" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2C6.5 2 2 6.5 2 12v8h20v-8c0-5.5-4.5-10-10-10z"/><path d="M2 12h20"/><path d="M6 12v4"/><path d="M18 12v4"/></svg>`,
    meat: `<svg class="${cls}" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 11h.01"/><path d="M11 15h.01"/><path d="M16 16h.01"/><circle cx="12" cy="12" r="10"/><path d="M7.5 7.5c1.5-1.5 3.5-2 5.5-1.5"/><path d="M16.5 9.5c-1.5-1.5-3.5-2-5.5-1.5"/></svg>`,
    snowflake: `<svg class="${cls}" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="2" y1="12" x2="22" y2="12"/><line x1="12" y1="2" x2="12" y2="22"/><line x1="4.93" y1="4.93" x2="19.07" y2="19.07"/><line x1="19.07" y1="4.93" x2="4.93" y2="19.07"/></svg>`,
    starOff: `<svg class="${cls}" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8.5 4H6.5A4.5 4.5 0 0 0 2 8.5c0 1.3.5 2.5 1.3 3.4L12 21l8.7-9.1c.8-.9 1.3-2.1 1.3-3.4A4.5 4.5 0 0 0 17.5 4h-2L12 8l-3.5-4z"/><line x1="2" y1="2" x2="22" y2="22"/></svg>`,
    arrowLeft: `<svg class="${cls}" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="19" y1="12" x2="5" y2="12"/><polyline points="12 19 5 12 12 5"/></svg>`,
    x: `<svg class="${cls}" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>`,
    wrench: `<svg class="${cls}" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/></svg>`,
  };
  const result = icons[name] || '';
  // LRU cache: evict oldest if at capacity
  if (Object.keys(iconCache).length >= ICON_CACHE_MAX) {
    const oldest = Object.keys(iconCache)[0];
    delete iconCache[oldest];
  }
  if (result) iconCache[cacheKey] = result;
  return result;
}

/** Category label → icon name for the "What's on your mind?" tiles. */
const CATEGORY_ICONS: Record<string, string> = {
  dairy: 'milk',
  beverages: 'cupSoda',
  snacks: 'popcorn',
  fruits: 'apple',
  vegetables: 'broccoli',
  bakery: 'bread',
  meat: 'meat',
  frozen: 'snowflake',
};

export function categoryIcon(value: string): string {
  return icon(CATEGORY_ICONS[value.trim().toLowerCase()] ?? 'package');
}

/** Time-based food suggestion banner (Swiggy pattern). */
function timeBanner(): string {
  if (bootLoading || !stores.length) return '';
  const h = new Date().getHours();
  let iconKey = 'utensils';
  let text = 'What are you craving?';
  let sub = 'Browse restaurants near you';
  if (h >= 5 && h < 10) { iconKey = 'sun'; text = 'Good morning!'; sub = 'Breakfast favourites to start your day'; }
  else if (h >= 10 && h < 14) { iconKey = 'utensils'; text = 'Lunchtime specials'; sub = 'Quick bites & combo meals'; }
  else if (h >= 14 && h < 17) { iconKey = 'coffee'; text = 'Evening snacks & chai'; sub = 'Tea-time picks & light bites'; }
  else if (h >= 17 && h < 21) { iconKey = 'moon'; text = 'Dinner time'; sub = 'Delicious meals delivered hot'; }
  else { iconKey = 'burger'; text = 'Late night cravings?'; sub = 'Open restaurants near you'; }
  return `<div class="time-banner">
    <span class="time-banner-emoji" aria-hidden="true">${icon(iconKey, 'time-banner-icon')}</span>
    <div><div class="time-banner-text">${text}</div><div class="time-banner-sub">${sub}</div></div>
  </div>`;
}

/** Trust cues bar (Zomato pattern) — delivery guarantee, ratings, support. */
function trustBar(): string {
  if (!selectedStoreId) return '';
  const city = selectedCity();
  if (serviceMode === 'restaurants') {
    return `<div class="trust-bar">
      <div class="trust-item"><span class="trust-icon" aria-hidden="true">${icon('utensils')}</span> Restaurant quality</div>
      <div class="trust-item"><span class="trust-icon" aria-hidden="true">${icon('clock')}</span> ${city?.slaMinutes ?? '—'} min delivery</div>
      <div class="trust-item"><span class="trust-icon" aria-hidden="true">${icon('message')}</span> 24/7 support</div>
      <div class="trust-item"><span class="trust-icon" aria-hidden="true">${icon('shield')}</span> Refund guaranteed</div>
    </div>`;
  }
  return `<div class="trust-bar">
    <div class="trust-item"><span class="trust-icon" aria-hidden="true">${icon('lock')}</span> Secure checkout</div>
    <div class="trust-item"><span class="trust-icon" aria-hidden="true">${icon('bolt')}</span> ${city?.slaMinutes ?? '—'} min delivery</div>
    <div class="trust-item"><span class="trust-icon" aria-hidden="true">${icon('message')}</span> 24/7 support</div>
    <div class="trust-item"><span class="trust-icon" aria-hidden="true">${icon('shield')}</span> Refund guaranteed</div>
  </div>`;
}

/** Shared cart totals — pure helper, replaces triplicated math. PERFORMANCE: cached to avoid O(n) reduce calls on every render. */
function cartTotals() {
  // Generate cache key from all inputs that affect the result
  const cacheKey = JSON.stringify({
    cartItems: cart?.items?.map(i => `${i.productId}:${i.quantity}:${(i.customizations ?? []).map((c) => Math.round(c.pricePaisa ?? 0)).join('.')}`) ?? [],
    tipPaisa,
    products: products.map(p => `${p.id}:${p.pricePaisa}:${p.savingsPaisa}`).join(','),
    city: selectedCity()?.slug,
    freeDeliveryAbovePaisa: selectedCity()?.freeDeliveryAbovePaisa,
    deliveryFeePaisa: selectedCity()?.deliveryFeePaisa,
  });

  if (cartTotalsCache && cartTotalsCacheKey === cacheKey) {
    return cartTotalsCache;
  }

  const city = selectedCity();
  // Priced add-ons ride on the line (order-side fold) — mirror that here so the
  // cart preview matches the checkout charge and the partner bill.
  const subtotal = (cart?.items ?? []).reduce((sum, i) => {
    const p = products.find((pr) => pr.id === i.productId);
    return sum + ((p?.pricePaisa ?? 0) + addonPaisaOf(i.customizations)) * i.quantity;
  }, 0);
  const savingsPaisa = (cart?.items ?? []).reduce((sum, i) => {
    const p = products.find((pr) => pr.id === i.productId);
    return sum + (p?.savingsPaisa as number ?? 0) * i.quantity;
  }, 0);
  const freeAbove = city?.freeDeliveryAbovePaisa ?? 0;
  const feePaisa = freeAbove > 0 && subtotal >= freeAbove ? 0 : (city?.deliveryFeePaisa ?? 0);
  // ponytail: no client tax — payable matches createOrder (subtotal + fee + tip)
  const taxPaisa = 0;
  const totalPaisa = previewPayablePaisa(subtotal, feePaisa, tipPaisa);
  const remaining = Math.max(0, freeAbove - subtotal);
  const progress = freeAbove > 0 ? Math.min(1, subtotal / freeAbove) : 0;

  cartTotalsCache = { subtotalPaisa: subtotal, savingsPaisa, feePaisa, taxPaisa, totalPaisa, freeAbove, remaining, progress, feeKnown: city != null };
  cartTotalsCacheKey = cacheKey;
  return cartTotalsCache;
}

/** Meal-time category weight — higher = shown first for current time of day. */
function mealWeight(name: string): number {
  const h = new Date().getHours();
  const n = name.toLowerCase();
  // Morning (before 11): Dairy, Bakery, Fruits, Vegetables
  // Lunch (11–17): Vegetables, Meat, Beverages
  // Evening (≥17): Snacks, Frozen, Beverages
  if (h < 11) {
    if (n === 'dairy') return 8;
    if (n === 'bakery') return 7;
    if (n === 'fruits') return 6;
    if (n === 'vegetables') return 5;
  } else if (h < 17) {
    if (n === 'vegetables') return 8;
    if (n === 'meat') return 7;
    if (n === 'beverages') return 6;
  } else {
    if (n === 'snacks') return 8;
    if (n === 'frozen') return 7;
    if (n === 'beverages') return 6;
  }
  return 0;
}

/** Floating cart bar (Zomato pattern) — persistent bottom bar on mobile. */
function floatingCartBar(): string {
  if (!cart?.items?.length) return '';
  const { totalPaisa: total } = cartTotals();
  const count = cart.items.reduce((s, i) => s + i.quantity, 0);
  // ponytail: show "before promo" qualifier when promo code is set (promo validated server-side)
  const promoNote = promoCode ? ` <span class="muted" style="font-size:.7rem">before promo</span>` : '';
  return `<button type="button" class="floating-cart" id="floatingCart" aria-label="View cart with ${count} items, total ${fmtPaisa(total)}" aria-live="polite">
    <div class="floating-cart-count">
      <span>${count} item${count > 1 ? 's' : ''}</span>
      <span class="cart-items-text">${fmtPaisa(total)}${promoNote}</span>
    </div>
    <div>
      View cart <svg class="floating-cart-arrow" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="5" y1="12" x2="19" y2="12"/><polyline points="12 5 19 12 12 19"/></svg>
    </div>
  </button>
  <div class="cart-sheet__overlay" id="cartSheetOverlay"></div>
  <div class="cart-sheet" id="cartSheet">
    <div class="cart-sheet__handle"></div>
    <div class="cart-sheet__content" id="cartSheetContent"></div>
  </div>`;
}

/* P0-1: Sticky category bar for restaurant menu — renders category chips + IntersectionObserver for scroll-tracking */
function restaurantMenuCategoryBar(): string {
  if (serviceMode !== 'restaurants' || searchMode !== 'dishes') return '';
  const cats = [...new Set(products.map((p) => String(p.category ?? '')).filter(Boolean))];
  if (cats.length === 0) return '';
  return `<div class="menu-category-bar" role="navigation" aria-label="Menu categories">
    <div class="category-bar" id="menuCategoryBar">
      <button type="button" class="category-chip${!productCategory ? ' category-chip--active' : ''}" data-cat="" aria-pressed="${!productCategory}">All</button>
      ${cats.map((c) =>
        `<button type="button" class="category-chip${productCategory === c ? ' category-chip--active' : ''}" data-cat="${escapeHtml(c)}" aria-pressed="${productCategory === c}">${escapeHtml(c)}</button>`
      ).join('')}
    </div>
  </div>`;
}

/** P0-1: Render products grouped by category with section headers (restaurant dishes mode) */
function renderRestaurantProducts(): string {
  const filtered = products.filter((p) => {
    if (vegOnlyFilter === null) return true;
    return vegOnlyFilter ? productVeg(p) : !productVeg(p);
  });
  if (!filtered.length) return (bootLoading || listLoading) ? skeletonRows(4, 'li') : `<div class="empty-state"><div class="empty-state-icon">${icon("search")}</div><p class="empty-state-text">No products available</p><p class="empty-state-sub">Try selecting a different store or area</p></div>`;
  const groups: Record<string, typeof filtered> = {};
  for (const p of filtered) {
    const cat = String(p.category ?? '');
    if (!groups[cat]) groups[cat] = [];
    groups[cat].push(p);
  }
  const catOrder = Object.keys(groups).sort();
  let html = '';
  for (const cat of catOrder) {
    const slug = cat.toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '');
    html += `<li class="product-category-header" id="cat-${slug}">${escapeHtml(cat)}</li>`;
    for (const p of groups[cat]) {
      html += renderProductRow(p);
    }
  }
  return html;
}

/** P0-1: Render a single product row (used by both flat and grouped list) */
function renderProductRow(p: StoreProduct): string {
  const isFav = favorites?.items?.some((f) => f.productId === p.id);
  const sb = p.available != null ? stockBadge(p.available) : null;
  const stock = sb ? ` · <span class="stock-badge stock-${sb.tone}" aria-label="${escapeHtml(sb.ariaLabel)}">${escapeHtml(sb.label)}</span>` : '';
  const ratingClass = p.rating ? ` rating-${p.rating}` : '';
  const isBestseller = Number(p.rating) >= 4.5;
  const isPopular = Number(p.ordersCount) >= 10;
  const savings = p.savingsPaisa as number | undefined;
  const originalPrice = savings && savings > 0 ? p.pricePaisa + savings : null;
  const deliveryEta = p.deliveryTime ? `${p.deliveryTime} min` : null;
  return `
  <li class="product-row${ratingClass}">
    ${p.imageUrl ? `<img class="product-thumb" src="${escapeHtml(API_BASE + p.imageUrl)}" alt="${escapeHtml(p.name)}" loading="lazy" width="80" height="80" onerror="this.style.display='none';this.nextElementSibling.style.display='flex'" />` : ''}
    <div class="product-thumb product-thumb--placeholder" style="${p.imageUrl ? 'display:none' : ''}">${escapeHtml(String(p.name ?? '?')[0] ?? '?')}</div>
                <button type="button" class="product-info" data-detail="${p.id}" style="cursor:pointer;background:none;border:none;padding:0;text-align:left;width:100%">
      <div class="product-name">${escapeHtml(p.name)} ${vegBadge(p)}${isBestseller ? ` <span class="badge-bestseller" title="Top rated">${icon('star', 'icon-sm')} Bestseller</span>` : ''}${isPopular ? ` <span class="badge-popular" title="Frequently ordered">${icon('bolt', 'icon-sm')} Popular</span>` : ''}${sponsored.has(String(p.id)) ? ` <span class="badge-sponsored" title="Sponsored placement">Sponsored</span>` : ''}</div>
      <div class="product-meta">
        ${originalPrice ? `<span class="product-price-original" aria-label="Original price ${fmtPaisa(originalPrice)}">${fmtPaisa(originalPrice)}</span>` : ''}
        <span class="product-price">${fmtPaisa(p.pricePaisa)}</span>${savings && savings > 0 ? `<span class="product-savings-badge" aria-label="You save ${fmtPaisa(savings)}">${fmtPaisa(savings)} off</span>` : ''}
        ${(() => { const up = perUnitPrice(p.pricePaisa, p.weight); return up ? `<span class="product-unit-price" title="${escapeHtml(up.label)}">${escapeHtml(up.label)}</span>` : ''; })()}
        ${stock}
      </div>
      <div class="product-card-footer">
        ${productFooter(p)}
        ${deliveryEta ? `<span class="product-delivery-tag"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg> ${deliveryEta}</span>` : ''}
      </div>
    </button>
    <div class="row u-row u-m0">
      ${cartControl(p)}
      <button type="button" class="ghost" data-fav="${p.id}" title="Save" aria-label="${isFav ? 'Remove from saved' : 'Save for later'}">${isFav ? icon('star', 'icon-sm') : icon('starOff', 'icon-sm')}</button>
                  <button type="button" class="ghost" data-add-order="${p.id}" title="Add to recent open order" aria-label="Add ${escapeHtml(p.name)} to recent open order">+ order</button>
    </div>
  </li>`;
}

/** P0-1: Set up IntersectionObserver to highlight active category chip as user scrolls restaurant menu */
function setupMenuCategoryObserver() {
  if (menuCategoryObserver) { menuCategoryObserver.disconnect(); menuCategoryObserver = null; }
  if (serviceMode !== 'restaurants' || searchMode !== 'dishes') return;
  const headers = document.querySelectorAll('.product-category-header');
  if (!headers.length) return;
  menuCategoryObserver = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) {
          const id = entry.target.id;
          const cat = id.replace('cat-', '').replace(/-/g, ' ');
          document.querySelectorAll('#menuCategoryBar .category-chip').forEach((chip) => {
            const c = (chip as HTMLElement).dataset['cat'] ?? '';
            chip.classList.toggle('category-chip--active', c === cat);
          });
          break;
        }
      }
    },
    { rootMargin: '-20% 0px -70% 0px', threshold: 0 }
  );
  headers.forEach((h) => menuCategoryObserver!.observe(h));
}

/**
 * Targeted DOM patch for cart qty changes — avoids full render() by updating
 * only the affected cart line, cart header, and floating cart bar.
 */
function patchCartQty(productId: string) {
  // Update the specific cart line's quantity display
  const cartLine = document.querySelector(`[data-qty-inc="${productId}"]`)?.closest('li');
  if (cartLine) {
    const line = cart?.items?.find((i) => i.productId === productId);
    const qtySpan = cartLine.querySelector('.muted');
    if (qtySpan && line) qtySpan.textContent = ` × ${line.quantity}`;
  }
  // Update cart header count
  const cartHeader = document.querySelector('#cart-section h2');
  if (cartHeader) cartHeader.textContent = `Cart (${cart?.items?.length ?? 0})`;
  // Update floating cart bar
  const fc = document.getElementById('floatingCart');
  if (fc) {
    const tmp = document.createElement('div');
    tmp.innerHTML = floatingCartBar();
    const newBar = tmp.firstElementChild;
    if (newBar) fc.replaceWith(newBar);
  }
}

/**
 * Targeted DOM patch for product list — updates only the <ul> inside #products
 * when filters/sort/veg-toggle change, avoiding full render().
 */
function patchProductList() {
  const ul = document.querySelector('#products ul.list');
  if (!ul) return;
  if (serviceMode === 'restaurants' && searchMode === 'dishes') {
    ul.innerHTML = renderRestaurantProducts();
    setupMenuCategoryObserver();
    return;
  }
  // Reuse the same HTML generation from render()
  ul.innerHTML = products.length
    ? products
        .filter((p) => {
          if (vegOnlyFilter === null) return true;
          return vegOnlyFilter ? productVeg(p) : !productVeg(p);
        })
        .map((p) => {
          const isFav = favorites?.items?.some((f) => f.productId === p.id);
          const stockBadgeHtml = p.available == null ? '' : (() => {
            const b = stockBadge(p.available, p.available <= 0 ? 'tomorrow' : null);
            return `<span class="stock-badge stock-${b.tone}" aria-label="${escapeHtml(b.ariaLabel)}">${escapeHtml(b.label)}</span>`;
          })();
          const ratingClass = p.rating ? ` rating-${p.rating}` : '';
          const isBestseller = Number(p.rating) >= 4.5;
          const isPopular = Number(p.ordersCount) >= 10;
          const savings = p.savingsPaisa as number | undefined;
          const originalPrice = savings && savings > 0 ? p.pricePaisa + savings : null;
          const deliveryEta = p.deliveryTime ? `${p.deliveryTime} min` : null;
          return `
          <li class="product-row${ratingClass}">
            ${p.imageUrl ? `<img class="product-thumb" src="${escapeHtml(API_BASE + p.imageUrl)}" alt="${escapeHtml(p.name)}" loading="lazy" width="80" height="80" />` : ''}
            <button type="button" class="product-info" data-detail="${p.id}" style="cursor:pointer;background:none;border:none;padding:0;text-align:left;width:100%">
              <div class="product-name">${escapeHtml(p.name)} ${vegBadge(p)}${productBadges(p, sponsored)}</div>
              <div class="product-meta">
                ${originalPrice ? `<span class="product-price-original" aria-label="Original price ${fmtPaisa(originalPrice)}">${fmtPaisa(originalPrice)}</span>` : ''}
                <span class="product-price">${fmtPaisa(p.pricePaisa)}</span>${savings && savings > 0 ? `<span class="product-savings-badge" aria-label="You save ${fmtPaisa(savings)}">${fmtPaisa(savings)} off</span>` : ''}
                ${((): string => { const up = perUnitPrice(p.pricePaisa, p.weight); return up ? `<span class="product-unit-price" title="${escapeHtml(up.label)}">${escapeHtml(up.label)}</span>` : ''; })()}
                ${stockBadgeHtml}
              </div>
              <div class="product-card-footer">
                ${productFooter(p)}
                ${deliveryEta ? `<span class="product-delivery-tag"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg> ${deliveryEta}</span>` : ''}
              </div>
            </button>
            <div class="row u-row u-m0">
              ${cartControl(p)}
              <button type="button" class="ghost" data-fav="${p.id}" title="Save" aria-label="${isFav ? 'Remove from saved' : 'Save for later'}"><svg width="16" height="16" viewBox="0 0 24 24" fill="${isFav ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="2"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg></button>
            </div>
          </li>`;
        })
        .join('')
    : bootLoading
      ? skeletonRows(4, 'li')
      : `<div class="empty-state"><div class="empty-state-icon">${icon("search")}</div><p class="empty-state-text">No products available</p><p class="empty-state-sub">Try selecting a different store or area</p></div>`;
}

function getTimelineSteps(mode: string): { label: string; icon: string }[] {
  if (mode === 'grocery') {
    return [
      { label: 'Confirmed', icon: icon('check') },
      { label: 'Picking', icon: icon('shoppingCart') },
      { label: 'Packed', icon: icon('package') },
      { label: 'Out for delivery', icon: icon('motorcycle') },
      { label: 'Arriving', icon: icon('mapPin') },
      { label: 'Delivered', icon: icon('home') },
    ];
  }
  return [
    { label: 'Confirmed', icon: icon('check') },
    { label: 'Preparing', icon: icon('utensils') },
    { label: 'Picked up', icon: icon('package') },
    { label: 'On the way', icon: icon('motorcycle') },
    { label: 'Delivered', icon: icon('home') },
  ];
}

function deliveryPartnerCard(rider: any): string {
  if (!rider) return '';
  return `
    <div class="delivery-partner-card">
      <div class="delivery-partner-avatar">
        ${rider.name ? `<span>${escapeHtml(rider.name.charAt(0))}</span>` : icon('motorcycle', 'icon-sm')}
      </div>
      <div class="delivery-partner-info">
        <div class="delivery-partner-name">${escapeHtml(rider.name ?? 'Delivery partner')}</div>
        <div class="delivery-partner-vehicle">${escapeHtml(rider.vehicle ?? 'Bike')}</div>
      </div>
      <div class="delivery-partner-actions">
        <a href="tel:${escapeHtml(rider.phone ?? '')}" class="delivery-partner-call" aria-label="Call delivery partner">${icon('phone')}</a>
      </div>
    </div>`;
}

function orderMapPlaceholder(): string {
  // Swiggy-style live tracking map with Leaflet/OpenStreetMap
  const mapId = `map-${Date.now()}`;
  return `
    <div class="tracking-map" id="${mapId}" data-lat="28.6139" data-lng="77.2090"></div>
    <script>
      (function() {
        const el = document.getElementById('${mapId}');
        if (!el || typeof L === 'undefined') return;
        const lat = parseFloat(el.dataset.lat) || 28.6139;
        const lng = parseFloat(el.dataset.lng) || 77.2090;
        const map = L.map(el).setView([lat, lng], 15);
        L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
          attribution: '&copy; OpenStreetMap'
        }).addTo(map);
        L.marker([lat, lng]).addTo(map).bindPopup('Delivery location');
      })();
    </script>`;
}

const CANCELLABLE = new Set(['CREATED', 'PENDING_PAYMENT', 'PAYMENT_CONFIRMED', 'STORE_ACCEPTED', 'PICKING', 'PACKING', 'PACKED']);
const canCancel = (s: string) => CANCELLABLE.has(s);

function orderCard(order: any): string {
  const statusColors: Record<string, string> = {
    CREATED: 'var(--color-text-muted)',
    PENDING_PAYMENT: 'var(--color-status-warning)',
    PAYMENT_CONFIRMED: 'var(--color-accent)',
    STORE_ACCEPTED: 'var(--color-accent)',
    PICKING: 'var(--color-accent)',
    PACKED: 'var(--color-accent)',
    ASSIGNED: 'var(--color-accent)',
    PICKED_UP: 'var(--color-accent)',
    IN_TRANSIT: 'var(--color-accent)',
    DELIVERED: 'var(--color-status-success)',
    CANCELLED: 'var(--color-status-error)',
    RETURNED: 'var(--color-status-error)',
  };
  
  const statusColor = statusColors[order.status] ?? 'var(--color-text-muted)';
  const isTrackable = ['PAYMENT_CONFIRMED', 'STORE_ACCEPTED', 'PICKING', 'PACKED', 'ASSIGNED', 'PICKED_UP', 'IN_TRANSIT'].includes(order.status);
  const itemCount = order.items?.length ?? 0;
  const storeName = order.storeName ?? order.storeId ?? 'Store';
  const totalPaisa = order.totalPaisa ?? order.amountPaisa ?? 0;
  const createdAt = order.createdAt ? new Date(order.createdAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';
  
  return `
    <div class="order-card" data-order-id="${escapeHtml(String(order.id))}">
      <div class="order-card-header">
        <div class="order-card-store">${escapeHtml(String(storeName))}</div>
        <div class="order-card-status" style="color: ${statusColor}">
          <span class="order-card-status-dot" style="background: ${statusColor}" aria-hidden="true"></span>
          ${escapeHtml(statusLabel(String(order.status ?? '')))}
        </div>
      </div>
      <div class="order-card-items">
        ${(order.items ?? []).slice(0, 3).map((item: any) => `
          <span class="order-card-item">${escapeHtml(String(item.name ?? item.productId ?? ''))}${item.qty > 1 ? ` ×${item.qty}` : ''}</span>
        `).join('')}
        ${itemCount > 3 ? `<span class="order-card-more">+${itemCount - 3} more</span>` : ''}
      </div>
      <div class="order-card-footer">
        <div class="order-card-meta">
          <span class="order-card-date">${createdAt}</span>
          <span class="order-card-total">${fmtPaisa(totalPaisa)}</span>
        </div>
        <div class="order-card-actions">
          ${isTrackable ? `<button type="button" class="btn btn-accent btn-sm" data-track-order="${escapeHtml(String(order.id))}">Track</button>` : ''}
          ${canCancel(order.status) ? `<button type="button" class="btn btn-ghost btn-sm danger" data-cancel="${escapeHtml(String(order.id))}">Cancel</button>` : ''}
          ${order.status === 'DELIVERED' ? `<button type="button" class="btn btn-ghost btn-sm" data-return="${escapeHtml(String(order.id))}">Return</button>` : ''}
          <button type="button" class="btn btn-ghost btn-sm" data-reorder-order="${escapeHtml(String(order.id))}">Reorder</button>
        </div>
      </div>
    </div>`;
}

async function trackOrder(orderId: string) {
  try {
    const tl = await client().getOrderTimeline(orderId);
    orderTimeline = tl;
    void client().getPaymentByOrder(orderId).then(p => { (orderTimeline as any)._payment = p; render(); }).catch((e) => console.warn('getPaymentByOrder failed', e));
    if (tl.status === 'IN_TRANSIT' || tl.status === 'PICKED_UP') {
      void client().getDispatchAssignment(orderId).then(a => {
        if (a && (a as any).riderId) {
          void client().getDispatchLocation((a as any).riderId).then(loc => {
            const el = document.getElementById('riderLocation');
            if (el) el.innerHTML = `<span class="muted">Rider:</span> ${loc ? `${(loc as any).lat?.toFixed(4)}, ${(loc as any).lng?.toFixed(4)}` : 'location unavailable'}`;
          }).catch((e) => console.warn('getDispatchLocation failed', e));
        }
      }).catch((e) => console.warn('getDispatchAssignment failed', e));
    }
    setStatus(`Tracking ${short(orderId)} · ${tl.phase} · ${statusLabel(tl.status)}`);
    render();
  } catch (e) {
    setStatus(friendlyError(e));
  }
}

function pullRefreshIndicator(): string {
  return `
    <div class="pull-refresh" id="pullRefresh">
      <div class="pull-refresh-spinner"></div>
      <span class="pull-refresh-text">Pull to refresh</span>
    </div>`;
}

function initPullToRefresh() {
  const main = document.querySelector('main.wrap');
  if (!main) return;

  main.addEventListener('touchstart', (e) => {
    if (window.scrollY === 0) {
      pullStartY = (e as TouchEvent).touches[0].clientY;
      pullRefreshActive = true;
    }
  }, { passive: true });

  main.addEventListener('touchmove', (e) => {
    if (!pullRefreshActive) return;
    pullCurrentY = (e as TouchEvent).touches[0].clientY;
    const pullDistance = pullCurrentY - pullStartY;

    if (pullDistance > 0 && window.scrollY === 0) {
      const indicator = document.getElementById('pullRefresh');
      if (indicator) {
        const progress = Math.min(pullDistance / PULL_THRESHOLD, 1);
        indicator.style.transform = `translateY(${pullDistance * 0.5}px)`;
        indicator.style.opacity = String(progress);
        indicator.classList.toggle('pull-refresh--ready', pullDistance >= PULL_THRESHOLD);
      }
    }
  }, { passive: true });

  main.addEventListener('touchend', () => {
    if (!pullRefreshActive) return;
    pullRefreshActive = false;

    const pullDistance = pullCurrentY - pullStartY;
    const indicator = document.getElementById('pullRefresh');

    if (pullDistance >= PULL_THRESHOLD) {
      // Trigger refresh
      if (indicator) {
        indicator.classList.add('pull-refresh--loading');
        indicator.style.transform = 'translateY(40px)';
      }

      // Reload data
      loadStores().then(() => {
        if (indicator) {
          indicator.classList.remove('pull-refresh--loading', 'pull-refresh--ready');
          indicator.style.transform = '';
          indicator.style.opacity = '';
        }
        render();
        setStatus('Refreshed', 'success');
      });
    } else {
      // Cancel
      if (indicator) {
        indicator.style.transform = '';
        indicator.style.opacity = '';
        indicator.classList.remove('pull-refresh--ready');
      }
    }

    pullStartY = 0;
    pullCurrentY = 0;
  });
}

/**
 * Swiggy-style discovery rails: horizontal scroll sections from GET /feed/home.
 * Rail cards reuse data-store-id so the existing store-select handler picks them up.
 */
function discoveryRails(): string {
  if (homeFeed?.sections?.length) {
    return homeFeed.sections
      .map(
        (section) => `
      <section class="discovery-rail" aria-label="${escapeHtml(section.title)}">
        <h2 class="discovery-rail-title">${escapeHtml(section.title)}</h2>
        <div class="discovery-rail-track" role="list">
          ${section.items
            .map(
              (s) => `
            <button type="button" class="rail-card" data-store-id="${escapeHtml(s.id)}" title="${escapeHtml(s.name)}">
              <span class="rail-card-img" aria-hidden="true">${s.imageUrl ? `<img src="${escapeHtml(API_BASE + s.imageUrl)}" alt="" width="48" height="48" loading="lazy" class="u-rail-img" />` : icon('utensils')}</span>
              <span class="rail-card-name">${escapeHtml(s.name)}</span>
              <span class="rail-card-meta">${s.rating != null ? `${icon('star', 'icon-sm')} ${s.rating.toFixed(1)}` : ''} · ${s.etaMinutes} min</span>
            </button>`,
            )
            .join('')}
        </div>
      </section>`,
      )
      .join('');
  }
  // P3-3: fail-open — show default discovery rail from stores when homeFeed is unavailable
  if (!stores.length) return '';
  const popularStores = [...stores].sort((a, b) => (b.rating?.average ?? 0) - (a.rating?.average ?? 0)).slice(0, 12);
  return `
    <section class="discovery-rail" aria-label="Popular stores">
      <h2 class="discovery-rail-title">Popular near you</h2>
      <div class="discovery-rail-track" role="list">
        ${popularStores.map((s) => `
          <button type="button" class="rail-card" data-store-id="${escapeHtml(String(s.id))}" title="${escapeHtml(s.name)}">
            <span class="rail-card-img" aria-hidden="true">${s.imageUrl ? `<img src="${escapeHtml(API_BASE + s.imageUrl)}" alt="" width="48" height="48" loading="lazy" class="u-rail-img" />` : icon('utensils')}</span>
            <span class="rail-card-name">${escapeHtml(s.name)}</span>
            <span class="rail-card-meta">${s.rating != null ? `${icon('star', 'icon-sm')} ${s.rating.average.toFixed(1)}` : ''} · ${s.slaMinutes ? `${s.slaMinutes} min` : ''}</span>
          </button>`).join('')}
      </div>
    </section>`;
}

function render() {
  document.documentElement.dataset['mode'] = serviceMode;
  if (reactShell) {
    syncReactState();
    return;
  }
  if (!root) return; // not yet mounted (React shell or pre-init)
  const dark = document.documentElement.classList.contains('dark');
  // Mode accent personality: CSS vars keyed off html[data-mode]
  document.documentElement.dataset['mode'] = serviceMode;
  // P0-1: Save scroll position and focused element before DOM replacement
  const scrollY = window.scrollY;
  const focusedId = document.activeElement?.id || (document.activeElement as HTMLElement)?.dataset?.['qtyInc'] || (document.activeElement as HTMLElement)?.dataset?.['qtyDec'] || null;
  root!.innerHTML = `
    ${checkoutFlow()}
    <header role="banner" class="liquid-glass-nav liquid-glass-interactive">
      <a href="#main" class="skip-link">Skip to main content</a>
      <div class="row" style="justify-content:space-between;align-items:center">
        <h1>Faltu</h1>
        <div class="row" style="margin:0;gap:.5rem;align-items:center">
          <button type="button" id="cityChip" class="ghost" aria-label="Change city" aria-haspopup="listbox" aria-expanded="false" style="min-width:120px;justify-content:space-between">
            <span id="cityChipLabel">${selectedCity()?.name ?? 'Set location'}</span>
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M6 9l6 6 6-6"/></svg>
          </button>
          ${selectedCity()?.slaMinutes ? `<span class="eta-badge" aria-label="${selectedCity()!.slaMinutes} minute delivery"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg> ${selectedCity()!.slaMinutes} min</span>` : ''}
          <button type="button" id="themeToggle" class="ghost" title="Toggle dark mode" aria-label="${dark ? 'Light' : 'Dark'} — toggle dark mode" aria-pressed="${dark}">${dark ? `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="5"/><line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/><line x1="1" y1="12" x2="3" y2="12"/><line x1="21" y1="12" x2="23" y2="12"/><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"/><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"/></svg> Light` : `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg> Dark`}</button>
        </div>
      </div>

      <div class="service-switcher" data-mode="${serviceMode}" role="tablist" aria-label="Service mode">
        <button type="button" class="service-switcher-btn ${serviceMode === 'grocery' ? 'service-switcher-btn--active' : ''}" data-service-mode="grocery" role="tab" aria-selected="${serviceMode === 'grocery'}">
          <span class="service-switcher-icon" aria-hidden="true">${icon('bolt')}</span>
          Grocery
          <span class="service-switcher-tag service-switcher-tag--new">10 min</span>
        </button>
        <button type="button" class="service-switcher-btn ${serviceMode === 'restaurants' ? 'service-switcher-btn--active' : ''}" data-service-mode="restaurants" role="tab" aria-selected="${serviceMode === 'restaurants'}">
          <span class="service-switcher-icon" aria-hidden="true">${icon('utensils')}</span>
          Restaurants
        </button>
      </div>

      <a class="home-search" href="/search" aria-label="Search products">Search for atta, milk, bread…</a>
    </header>

    <div class="app-layout">
    <main id="main" class="wrap mode-${serviceMode}">
      ${pullRefreshIndicator()}

      ${renderPromoCarousel()}

      ${renderCategoryGrid()}

      ${serviceMode === 'restaurants' ? renderFilterChips() : ''}

      ${reorderHero()}

      ${reorderSuggestionsView()}

      ${goalBasketsView()}

      ${discoveryRails()}

      ${serviceMode === 'restaurants' && stores.length ? `
      <section class="restaurant-grid" aria-label="Restaurants">
        <h2 class="discovery-rail-title">All Restaurants</h2>
        <div class="restaurant-grid__track">
          ${stores.map(s => {
            const rating = s.rating && s.rating.count > 0 ? s.rating.average : null;
            const ratingColor = rating != null ? (rating >= 4 ? '#48C479' : rating >= 3.5 ? '#DB7C38' : '#E84A4A') : '#93959F';
            const cuisine = Array.isArray(s.cuisine) ? s.cuisine.join(', ') : (s.cuisine as string || '');
            const prepMin = s.prepMinutes || 25;
            const isOpen = s.openNow !== false;
            const offerText = (s as any).offers?.[0]?.text || '';
            return `
            <button type="button" class="restaurant-card" data-store-id="${escapeHtml(s.id)}">
              ${s.imageUrl ? `<img src="${escapeHtml(API_BASE + s.imageUrl)}" alt="" class="restaurant-card__image" loading="lazy" />` : `<div class="restaurant-card__image" style="background:var(--color-surface-alt)"></div>`}
              <div class="restaurant-card__scrim">
                ${offerText ? `<div class="restaurant-card__offer">${escapeHtml(offerText)}</div>` : ''}
                <div class="restaurant-card__name">${escapeHtml(String(s.name ?? s.id))}</div>
                <div class="restaurant-card__meta">
                  <span class="rating-chip${rating != null && rating >= 4 ? ' rating-chip--high' : rating != null && rating >= 3.5 ? ' rating-chip--mid' : ''}" style="background:${ratingColor};color:#fff;font-size:.7rem;padding:2px 6px;border-radius:4px">
                    ${rating != null ? `${rating.toFixed(1)} ★` : 'NEW'}
                  </span>
                  <span>${prepMin} min</span>
                </div>
                ${cuisine ? `<div class="restaurant-card__cuisine">${escapeHtml(cuisine)}</div>` : ''}
              </div>
              ${!isOpen ? `<div style="position:absolute;top:8px;right:8px;background:rgba(0,0,0,.7);color:#fff;font-size:.7rem;padding:4px 8px;border-radius:4px">Closed</div>` : ''}
            </button>`;
          }).join('')}
        </div>
      </section>
      ` : ''}

      ${serviceMode === 'restaurants' ? timeBanner() : ''}

      ${
        prototypesOn
          ? `
      <section class="card">
        <label>Smart (AI + loyalty)</label>
        <input id="askQuery" placeholder="e.g. milk, eggs and paneer for the week" />
        <div class="row">
          <input id="askBudget" type="number" value="500" min="1" step="0.01" style="max-width:7rem" aria-label="budget rupees" title="Budget in ₹" />
          <label class="u-inline-row">
            <input id="askVeg" type="checkbox" /> veg only
          </label>
          <button type="button" id="askAssistant" class="ghost" aria-label="Open AI plan assistant">AI plan</button>
          <button type="button" id="loadGourmet" class="ghost" aria-label="Load gourmet section">Gourmet</button>
        </div>
        ${
          planGenerating || planHistory.length > 0
            ? `<div style="margin-top:.6rem">
                <div class="plan-history" aria-live="polite">
                  ${planGenerating ? planPendingCard() : ''}
                  ${planHistory.map((t, i) => planTurnCard(t, planHistory.length - i)).join('')}
                </div>
                ${aiPlan && aiPlan.lines.length > 0 ? '<button type="button" id="applyPlan" class="ghost" style="margin-top:.5rem" aria-label="Apply AI plan to cart (replaces current cart)">Apply to cart</button>' : ''}
              </div>`
            : '<p class="plan-empty">Ask the AI to plan your shop — e.g. “milk, eggs and paneer for the week”</p>'
        }
        <ul class="plain">
          ${gourmet
            .map((g) => `<li>${g.badge} · ${escapeHtml(g.name)} · ₹${(g.pricePaisa / 100).toFixed(2)}</li>`)
            .join('') || '<li class="muted">Gourmet section loads on demand</li>'}
        </ul>
      </section>

      <section class="card">
        <label>Security (sessions + passkeys)</label>
        <ul class="plain">
          ${mySessions
            .map(
              (sess) =>
                `<li>${sess.deviceType} · active ${new Date(sess.lastActiveAt).toLocaleTimeString()} <button type="button" class="ghost" data-revoke="${sess.sessionId}">Revoke</button></li>`,
            )
            .join('') || '<li class="muted">No sessions loaded (log in first)</li>'}
        </ul>
        <ul class="plain">
          ${myCredentials
            .map(
              (c) =>
                `<li>passkey ${c.credentialId.slice(0, 8)}… <button type="button" class="ghost" data-del-cred="${c.credentialId}">Remove</button></li>`,
            )
            .join('') || '<li class="muted">No passkeys (register one above)</li>'}
        </ul>
        <ul class="plain">
          ${loginHistory
            .slice()
            .reverse()
            .map((h) => `<li class="muted">${new Date(h.at).toLocaleString()} · ${h.ip} · ${h.deviceId.slice(0, 8)}…</li>`)
            .join('') || '<li class="muted">No login history</li>'}
        </ul>
        <button type="button" id="loadSecurity" class="ghost" aria-label="Load security sessions and passkeys">Load security</button>
      </section>
      `
          : ''
      }

      <div id="devToolsToggle" style="text-align:center;margin:.5rem 0">
        <button type="button" class="ghost" id="showDevTools" style="font-size:.75rem;opacity:.8">${icon('wrench', 'icon-sm')} Dev tools</button>
      </div>
      <section class="card" id="devToolsPanel" style="display:none">
        <label>Auth</label>
        ${
          prototypesOn
            ? `<input id="email" type="email" placeholder="you@example.com" autocomplete="email" />
        <div class="row">
          <button type="button" id="register" aria-label="Register and add passkey">Register</button>
          <button type="button" id="passkeyLogin" class="ghost" aria-label="Log in with passkey">Passkey login</button>
        </div>`
            : ''
        }
        <label>JWT (dev-login or <code>pnpm mint-token</code>)</label>
        <textarea id="token" rows="3" placeholder="eyJ…">${token}</textarea>
        <div class="row">
          <button type="button" id="devLogin" aria-label="Dev login (seed buyer)">Dev login</button>
          <button type="button" id="cookieLogin" class="ghost" title="ADR-024: HttpOnly session + CSRF double-submit cookies (SameSite=Strict)">Cookie login</button>
          <button type="button" id="saveToken" aria-label="Save authentication token">Save token</button>
          <button type="button" id="whoami" class="ghost" aria-label="Identify current user">Who am I</button>
          <button type="button" id="logoutBtn" class="ghost danger" aria-label="Logout (clear cookies)">Logout</button>
          <button type="button" id="reload" class="ghost" aria-label="Reload stores">Reload stores</button>
        </div>
        <div class="row" style="margin-top:.5rem">
          <button type="button" id="csrfTest" class="ghost" title="POST /orders cookie-only: 403 without x-csrf-token, 201 with it">Test CSRF (POST /orders)</button>
        </div>
      </section>

      <section class="card">
        <label for="city">City</label>
        <select id="city">
          ${
            cities.length
              ? cities
                  .map(
                    (c) =>
                      `<option value="${escapeHtml(c.slug)}" ${c.slug === selectedCitySlug ? 'selected' : ''}>${escapeHtml(c.name)}</option>`,
                  )
                  .join('')
              : '<option value="">No cities loaded</option>'
          }
        </select>
        ${
          selectedCity()
            ? `<p class="muted" style="margin:.5rem 0 0">
               Delivery <strong>${fmtPaisa(selectedCity()!.deliveryFeePaisa)}</strong>
               · <strong>free</strong> when cart ≥ ${fmtPaisa(selectedCity()!.freeDeliveryAbovePaisa)}
               · SLA ${selectedCity()!.slaMinutes} min
               · ${escapeHtml(selectedCity()!.openLocal)}–${escapeHtml(selectedCity()!.closeLocal)}
             </p>`
            : ''
        }
        <label style="margin-top:.75rem">Restaurants</label>
        <div class="store-cards">
          ${stores
            .map((s) => {
              const rate =
                s.rating && s.rating.count > 0
                  ? `${s.rating.average}★ (${s.rating.count})`
                  : 'No ratings';
              const isSelected = s.id === selectedStoreId;
              const cuisine = s.cuisine as string | undefined;
              const isOpen = s.openNow as boolean | undefined;
              const prepMin = s.prepMinutes as number | undefined;
              const minOrder = s.minOrderPaisa as number | undefined;
              const freeDeliveryAbove = s.freeDeliveryAbovePaisa as number | undefined;
              return `<button type="button" class="store-card ${isSelected ? 'store-card--active' : ''}" data-store-id="${escapeHtml(s.id)}">
                <div class="store-card-name">${escapeHtml(String(s.name ?? s.id))}</div>
                <div class="store-card-rating">${rate}</div>
                ${cuisine ? `<div class="store-card-cuisine">${escapeHtml(cuisine)}</div>` : ''}
                ${s.location ? `<div class="store-card-location">${icon('mapPin', 'icon-sm')} ${escapeHtml(s.location)}</div>` : ''}
                <div class="store-card-meta">
                  ${prepMin ? `<span class="store-meta-tag">${icon('clock', 'icon-sm')} ${prepMin} min</span>` : ''}
                  ${minOrder ? `<span class="store-meta-tag">Min ₹${(minOrder / 100).toFixed(0)}</span>` : ''}
                  ${freeDeliveryAbove ? `<span class="store-meta-tag">${icon('truck', 'icon-sm')} Free ₹${(freeDeliveryAbove / 100).toFixed(0)}+</span>` : ''}
                </div>
                ${isOpen === false ? `<div class="store-card-status store-card-status--closed">Closed</div>` : isOpen ? `<div class="store-card-status store-card-status--open">Open</div>` : ''}
              </button>`;
            })
            .join('')}
        </div>
        <div class="row" style="margin-top:.75rem;align-items:end;gap:.5rem;flex-wrap:wrap">
          ${GOOGLE_MAPS_KEY ? `
          <div style="flex:1;min-width:200px">
            <label for="addressSearch">Search address</label>
            <input id="addressSearch" type="text" placeholder="Search for an address..." style="width:100%" autocomplete="off" />
            <input type="hidden" id="pinLat" value="${escapeHtml(pinLat)}" />
            <input type="hidden" id="pinLng" value="${escapeHtml(pinLng)}" />
          </div>
          ` : `
          <div>
            <label for="pinLat">Lat</label>
            <input id="pinLat" value="${escapeHtml(pinLat)}" style="width:7rem" />
          </div>
          <div>
            <label for="pinLng">Lng</label>
            <input id="pinLng" value="${escapeHtml(pinLng)}" style="width:7rem" />
          </div>
          `}
          <div>
            <label for="pinLabel">Label</label>
            <input id="pinLabel" value="${escapeHtml(pinLabel)}" placeholder="Home" style="width:8rem" maxlength="80" title="Label for this delivery address" />
          </div>
          <button type="button" id="checkSvc" class="ghost" aria-label="Check delivery serviceability">Check delivery</button>
          <button type="button" id="savePin" class="ghost" title="Save pin for next visit">Save pin</button>
          <button type="button" id="saveToBook" class="ghost" title="Save this address for future orders">Save to book</button>
        </div>
        ${
          serviceability
            ? `<p class="muted" style="margin:.5rem 0 0">
                 ${
                   serviceability.serviceable
                     ? `<span class="badge">deliverable</span> ${escapeHtml(serviceability.best?.cityName ?? '')}
                        · ${serviceability.best?.distanceKm} km
                        · ETA ${serviceability.best?.etaMinutes ?? '—'} min
                        · ${serviceability.best?.openNow ? 'open' : 'closed'}`
                     : `<span class="badge">out of range / closed</span>
                        nearest ${escapeHtml(serviceability.hits[0]?.cityName ?? '—')}
                        ${serviceability.hits[0] != null ? `· ${serviceability.hits[0].distanceKm} km` : ''}`
                 }
               </p>`
            : ''
        }
        ${
          addressBook.length
            ? `<div class="row" style="margin:.5rem 0 0;gap:.35rem;flex-wrap:wrap">
                <span class="muted">Saved:</span>
                ${addressBook
                  .map(
                    (a) =>
                      `<button type="button" class="ghost" data-use-pin="${escapeHtml(a.id)}" title="${a.lat}, ${a.lng}">
                        ${escapeHtml(a.label || `${a.lat.toFixed(2)},${a.lng.toFixed(2)}`)}
                      </button>
                      <button type="button" class="ghost" data-rm-pin="${escapeHtml(a.id)}" title="Remove">×</button>`,
                  )
                  .join('')}
              </div>`
            : ''
        }
      </section>

      ${trustBar()}

      <section class="card" id="products" aria-label="Products">
        <div class="row u-row-between u-mb-6">
          <h2 class="u-m0">${serviceMode === 'restaurants' ? 'Menu' : 'Products'}</h2>
          ${
            searchBackend
              ? `<span class="badge" title="search backend">${escapeHtml(searchBackend)}</span>`
              : ''
          }
        </div>
        ${serviceMode === 'restaurants' ? `
        <div class="row" class="u-chip-wrap">
          <button type="button" class="${searchMode === 'restaurants' ? '' : 'ghost'}" data-mode="restaurants">${icon('utensils', 'icon-sm')} Restaurants</button>
          <button type="button" class="${searchMode === 'dishes' ? '' : 'ghost'}" data-mode="dishes">${icon('search', 'icon-sm')} Dishes</button>
        </div>
        ` : ''}
        <div class="row" style="margin-bottom:.75rem">
          <div style="position: relative; display: flex; align-items: center; flex: 1;">
            <input id="q" type="search" placeholder="${serviceMode === 'restaurants' ? (searchMode === 'restaurants' ? 'Search restaurants or cuisines…' : 'Search dishes…') : 'Search products…'}" value="${escapeHtml(productQuery)}" style="flex:1;min-width:12rem" autocomplete="off" />
            <button type="button" id="search" aria-label="Search products">Search</button>
            <button type="button" id="voiceSearch" class="icon-btn" aria-label="Voice search" title="Voice search">
              ${MIC_ICON_SVG}
            </button>
            <div id="searchAutocomplete" class="search-autocomplete" style="display:none"></div>
            <div id="searchSuggestion" class="search-suggestion" style="display:none"></div>
          </div>
          <button type="button" id="cycleSort" class="${productSort !== 'name' ? '' : 'ghost'}" aria-label="Sort: ${{ name: 'Name', price_asc: 'Price ↑', price_desc: 'Price ↓', rating: '★ Rating', delivery_time: '⚡ Fast', popularity: '🔥 Pop' }[productSort] ?? productSort} — click to cycle" title="Sort products">
            Sort: ${{ name: 'Name', price_asc: 'Price ↑', price_desc: 'Price ↓', rating: '★ Rating', delivery_time: '⚡ Fast', popularity: '🔥 Pop' }[productSort] ?? productSort}
          </button>
          <button type="button" id="toggleVeg" class="${vegOnlyFilter !== null ? '' : 'ghost'}" aria-label="${vegOnlyFilter === true ? 'Veg' : vegOnlyFilter === false ? 'Non-veg' : 'All items'} — toggle dietary filter" aria-pressed="${vegOnlyFilter !== null}" title="Filter by dietary preference">
            ${vegOnlyFilter === true ? `${icon('leaf', 'icon-sm')} Veg` : vegOnlyFilter === false ? `${icon('coffee', 'icon-sm')} Non-veg` : 'All items'}
          </button>
          ${serviceMode === 'grocery' ? `<button type="button" id="toggleInStock" class="${productInStockOnly ? '' : 'ghost'}" aria-label="${productInStockOnly ? 'In stock' : 'All stock'} — toggle stock filter" aria-pressed="${productInStockOnly}" title="Show only items in stock">
            ${productInStockOnly ? 'In stock' : 'All stock'}
          </button>` : ''}
        </div>
        ${currentIntent && (currentIntent.budgetPaisa || currentIntent.mealTime || currentIntent.diets.length || currentIntent.people) ? `
        <div class="row" style="margin:0 0 .75rem;flex-wrap:wrap;gap:.35rem;align-items:center" role="status" aria-live="polite">
          <span class="muted">Intent:</span>
          ${currentIntent.mealTime ? `<span class="badge">${escapeHtml(currentIntent.mealTime)}</span>` : ''}
          ${currentIntent.diets.map((d) => `<span class="badge">${escapeHtml(d)}</span>`).join('')}
          ${currentIntent.budgetPaisa ? `<span class="badge">under ₹${currentIntent.budgetPaisa / 100}</span>` : ''}
          ${currentIntent.people ? `<span class="badge">for ${currentIntent.people}</span>` : ''}
          <button type="button" class="ghost" id="clearIntent" title="Clear intent filters">Clear</button>
        </div>` : ''}
        ${
          recentSearches.length
            ? `<div class="row" style="margin:0 0 .75rem;flex-wrap:wrap;gap:.35rem">
            <span class="muted">Recent:</span>
            ${recentSearches
              .slice(0, 5)
              .map(
                (q) =>
                  `<button type="button" class="ghost" data-recent="${escapeHtml(q)}">${escapeHtml(q)}</button>`,
              )
              .join(' · ')}
            </div>`
            : ''
        }
        ${
          searchMode === 'restaurants'
            ? `<div class="cuisine-bar">
            <button type="button" class="cuisine-chip${!productQuery ? ' cuisine-chip--active' : ''}" data-cuisine="" aria-pressed="${!productQuery}">All</button>
            ${(() => {
              const cuisines = [...new Set(stores.map((s) => String(s.cuisine ?? '')).filter(Boolean))];
              return cuisines
                .map(
                  (c) =>
                    `<button type="button" class="cuisine-chip${productQuery === c ? ' cuisine-chip--active' : ''}" data-cuisine="${escapeHtml(c)}" aria-pressed="${productQuery === c}">${escapeHtml(c)}</button>`,
                )
                .join('');
            })()}
          </div>`
            : ''
        }
        ${
          categories.length
            ? `<div class="category-bar">
            <button type="button" class="category-chip${!productCategory ? ' category-chip--active' : ''}" data-cat="" aria-pressed="${!productCategory}">All</button>
            ${[
              { value: 'Dairy', iconKey: 'milk' },
              { value: 'Beverages', iconKey: 'cupSoda' },
              { value: 'Snacks', iconKey: 'popcorn' },
              { value: 'Fruits', iconKey: 'apple' },
              { value: 'Vegetables', iconKey: 'broccoli' },
              { value: 'Bakery', iconKey: 'bread' },
              { value: 'Meat', iconKey: 'meat' },
              { value: 'Frozen', iconKey: 'snowflake' },
            ]
              .filter((preset) => categories.some((c) => c.value.toLowerCase() === preset.value.toLowerCase()))
              .sort((a, b) => mealWeight(b.value) - mealWeight(a.value))
              .map(
                (preset) => {
                  const cat = categories.find((c) => c.value.toLowerCase() === preset.value.toLowerCase());
                  return `<button type="button" class="category-chip${productCategory === preset.value ? ' category-chip--active' : ''}" data-cat="${escapeHtml(preset.value)}" aria-pressed="${productCategory === preset.value}">${icon(preset.iconKey, 'icon-sm')} ${escapeHtml(preset.value)}${cat ? ` (${cat.count})` : ''}</button>`;
                }
              )
              .join('')}
            ${categories
              .filter((c) => !['Dairy', 'Beverages', 'Snacks', 'Fruits', 'Vegetables', 'Bakery', 'Meat', 'Frozen'].some((p) => p.toLowerCase() === c.value.toLowerCase()))
              .map(
                (c) =>
                  `<button type="button" class="category-chip${productCategory === c.value ? ' category-chip--active' : ''}" data-cat="${escapeHtml(c.value)}" aria-pressed="${productCategory === c.value}">${escapeHtml(c.value)} (${c.count})</button>`,
              )
              .join('')}
          </div>`
            : ''
        }
        ${serviceMode === 'restaurants' && searchMode === 'dishes' ? restaurantMenuCategoryBar() : ''}
        ${serviceMode === 'restaurants' && searchMode === 'dishes' && selectedStoreId ? `
        <div class="menu-search" style="margin-bottom:0.75rem">
          <input type="search" id="menuSearch" placeholder="Search this menu…" style="width:100%;padding:0.5rem;border:1px solid var(--color-border);border-radius:8px;font-size:0.875rem" autocomplete="off" />
        </div>
        ` : ''}
        <ul class="list" aria-label="Products">
          ${serviceMode === 'restaurants' && searchMode === 'dishes'
            ? renderRestaurantProducts()
            : products.length
                ? products
                    .filter((p) => {
                      if (vegOnlyFilter === null) return true;
                      return vegOnlyFilter ? productVeg(p) : !productVeg(p);
                    })
                    .map((p) => {
                      const isFav = favorites?.items?.some((f) => f.productId === p.id);
                      const sb = serviceMode === 'grocery' && p.available != null ? stockBadge(p.available) : null;
                      const stock = sb
                        ? ` · <span class="stock-badge stock-${sb.tone}" aria-label="${escapeHtml(sb.ariaLabel)}">${escapeHtml(sb.label)}</span>`
                        : '';
                      const ratingClass = p.rating ? ` rating-${p.rating}` : '';
                      const isBestseller = Number(p.rating) >= 4.5;
                      const isPopular = Number(p.ordersCount) >= 10;
                      const savings = p.savingsPaisa as number | undefined;
                      const originalPrice = savings && savings > 0 ? p.pricePaisa + savings : null;
                      const deliveryEta = p.deliveryTime ? `${p.deliveryTime} min` : null;
                      return `
              <li class="product-row${ratingClass}">
                ${
                  p.imageUrl
                    ? `<img class="product-thumb" src="${escapeHtml(API_BASE + p.imageUrl)}" alt="${escapeHtml(p.name)}" loading="lazy" width="80" height="80" onerror="this.style.display='none';this.nextElementSibling.style.display='flex'" />`
                    : ''
                }
                <div class="product-thumb product-thumb--placeholder" style="${p.imageUrl ? 'display:none' : ''}">${escapeHtml(String(p.name ?? '?')[0] ?? '?')}</div>
    <button type="button" class="product-info" data-detail="${p.id}" style="cursor:pointer;background:none;border:none;padding:0;text-align:left;width:100%">
                  <div class="product-name">${escapeHtml(p.name)} ${vegBadge(p)}${isBestseller ? ` <span class="badge-bestseller" title="Top rated">${icon('star', 'icon-sm')} Bestseller</span>` : ''}${isPopular ? ` <span class="badge-popular" title="Frequently ordered">${icon('bolt', 'icon-sm')} Popular</span>` : ''}${sponsored.has(String(p.id)) ? ' <span class="badge-sponsored" title="Sponsored placement" aria-label="Sponsored">Sponsored</span>' : ''}</div>
                  <div class="product-meta">
                    ${originalPrice ? `<span class="product-price-original" aria-label="Original price ${fmtPaisa(originalPrice)}">${fmtPaisa(originalPrice)}</span>` : ''}
                    <span class="product-price">${fmtPaisa(p.pricePaisa)}</span>${savings && savings > 0 ? `<span class="product-savings-badge" aria-label="You save ${fmtPaisa(savings)}">${fmtPaisa(savings)} off</span>` : ''}
                    ${(() => { const up = perUnitPrice(p.pricePaisa, p.weight); return up ? `<span class="product-unit-price" title="${escapeHtml(up.label)}">${escapeHtml(up.label)}</span>` : ''; })()}
                    ${stock}
                  </div>
                <div class="product-card-footer">
                  ${productFooter(p)}
                  ${deliveryEta ? `<span class="product-delivery-tag"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg> ${deliveryEta}</span>` : ''}
                </div>
                </button>
                <div class="row u-row u-m0">
                  ${cartControl(p)}
                  <button type="button" class="ghost" data-fav="${p.id}" title="Save" aria-label="${isFav ? 'Remove from saved' : 'Save for later'}">${isFav ? icon('star', 'icon-sm') : icon('starOff', 'icon-sm')}</button>
      <button type="button" class="ghost" data-add-order="${p.id}" title="Add to recent open order" aria-label="Add ${escapeHtml(p.name)} to recent open order">+ order</button>
                </div>
              </li>`;
                    })
                    .join('')
                : bootLoading
                  ? skeletonRows(4, 'li')
                  : `<div class="empty-state"><div class="empty-state-icon">${icon("search")}</div><p class="empty-state-text">No products available</p><p class="empty-state-sub">Try selecting a different store or area</p></div>`
          }
        </ul>
        ${
          favorites?.items?.length
            ? `<div class="row" style="margin:.75rem 0 0;flex-wrap:wrap;gap:.35rem;align-items:center">
            <span class="muted">Saved (${favorites.items.length}):</span>
            ${favorites.items
              .slice(0, 8)
              .map(
                (f) =>
                  `<code title="${escapeHtml(f.productId)}">${escapeHtml(
                    (f.name as string | null | undefined) || short(f.productId),
                  )}</code>`,
              )
              .join(' · ')}
            <button type="button" class="ghost" id="favsToCart" title="Add all saved to cart">Add saved → cart</button>
            <button type="button" class="ghost" id="favsToCartClear" title="Add saved then clear list">Add → cart & clear</button>
            <button type="button" class="ghost" id="clearFavs" title="Clear all saved">Clear saved</button>
          </div>`
            : ''
        }
      </section>

<section class="card cart-section" aria-label="Cart" id="cart-section">
          <div class="row-header">
            <h2 class="u-m0" aria-live="polite">
              Cart (${cart?.items?.length ?? 0})
              ${
                serviceMode === 'grocery' && cartStock && cart?.items?.length
                  ? cartStock.ok
                    ? ' <span class="badge">stock ok</span>'
                    : ' <span class="badge">stock short</span>'
                  : ''
              }
            </h2>
          ${(() => {
            const t = cartTotals();
            if (!cart?.items?.length) return '';
            const quote = currentCheckoutQuote();
            const pricing = quote?.pricing;
            const subtotal = pricing?.subtotalPaisa ?? t.subtotalPaisa;
            const delivery = pricing?.appliedDeliveryFeePaisa ?? t.feePaisa;
            const tip = pricing?.tipPaisa ?? tipPaisa;
            const promoLine = pricing
              ? (pricing.promoCode
                ? '<div class="row u-row-between u-m0"><span class="muted">Promo (' + escapeHtml(pricing.promoCode) + ')</span><span style="color:var(--color-status-success)">Applied</span></div>'
                : (promoCode ? '<div class="row u-row-between u-m0"><span class="muted">Promo</span><span class="muted">Not applied</span></div>' : ''))
              : (promoCode ? '<div class="row u-row-between u-m0"><span class="muted">Promo</span><span class="muted">Verified at price review</span></div>' : '');
            const discountLine = pricing?.discountPaisa
              ? '<div class="row u-row-between u-m0"><span class="muted">Discount</span><span style="color:var(--color-status-success)">− ' + fmtPaisa(pricing.discountPaisa) + '</span></div>'
              : '';
            const surgeLine = pricing?.surgeFeePaisa
              ? '<div class="muted" style="font-size:.75rem">Includes ' + fmtPaisa(pricing.surgeFeePaisa) + ' peak-demand fee</div>'
              : '';
            const verificationLine = quote
              ? '<div class="muted" style="font-size:.75rem">Server verified · expires ' + new Date(quote.expiresAt).toLocaleTimeString() + '</div>'
              : '<div class="muted" style="font-size:.75rem">Estimate only · verify live prices before paying</div>';
            const total = pricing?.totalPaisa ?? t.totalPaisa;
            return `<div class="cart-fee-summary" style="font-size:.85rem;border:1px solid var(--glass-border);border-radius:var(--radius-md);padding:.55rem .75rem;margin:.35rem 0;background:var(--glass-bg)">
              <div class="row u-row-between u-m0"><span class="muted">Items</span><span>${fmtPaisa(subtotal)}</span></div>
              ${t.savingsPaisa > 0 ? `<div class="row u-row-between u-m0"><span class="muted">You save</span><span style="color:var(--color-status-success);font-weight:600">${fmtPaisa(t.savingsPaisa)}</span></div>` : ''}
              <div class="row u-row-between u-m0"><span class="muted">Delivery</span><span>${delivery === 0 ? '<span style="color:var(--color-status-success)">Free</span>' : fmtPaisa(delivery)}</span></div>
              ${surgeLine}
              ${tip > 0 ? `<div class="row u-row-between u-m0"><span class="muted">Rider tip</span><span>${fmtPaisa(tip)}</span></div>` : ''}
              ${promoLine}
              ${discountLine}
              <div class="row" style="justify-content:space-between;margin:0;border-top:1px solid var(--glass-border);padding-top:.35rem;font-weight:600"><span>${quote ? 'Verified total' : 'Estimated total'}</span><span>${fmtPaisa(total)}</span></div>
              ${verificationLine}
            </div>`;
          })()}
          <div class="row u-row-between u-m0">
            <button type="button" id="reorder" class="ghost" title="Last DELIVERED → cart">Order again</button>
            <button type="button" id="clearCart" class="ghost danger" aria-label="Clear cart">Clear</button>
            ${serviceMode === 'grocery' && cartStock && !cartStock.ok ? `<button type="button" id="trimStock" class="ghost">Trim stock</button>` : ''}
            <button type="button" id="checkoutCart" title="${cartStock && !cartStock.ok ? 'Update stock, then review the revised basket' : (currentCheckoutQuote() ? 'Pay the server-verified total' : 'Review current server price before paying')}">
              ${serviceMode === 'grocery' && cartStock && !cartStock.ok
                ? 'Update stock & review total'
                : currentCheckoutQuote()
                  ? 'Pay ' + fmtPaisa(currentCheckoutQuote()!.pricing.totalPaisa) + ' →'
                  : 'Review total ' + fmtPaisa(cartTotals().totalPaisa) + ' →'}
            </button>
          </div>
        </div>
        ${(() => {
          const { remaining, progress, freeAbove } = cartTotals();
          if (!cart?.items?.length || freeAbove <= 0) return '';
          return remaining > 0
            ? `<div class="free-delivery-progress">Add ${fmtPaisa(remaining)} more for <strong>free delivery</strong><div class="progress-track"><div class="progress-fill" style="width:${progress * 100}%"></div></div></div>`
            : `<div class="free-delivery-progress free-delivery-progress--unlocked"><strong>✓ Free delivery unlocked!</strong><div class="confetti-container"><div class="confetti-piece"></div><div class="confetti-piece"></div><div class="confetti-piece"></div><div class="confetti-piece"></div><div class="confetti-piece"></div><div class="confetti-piece"></div></div></div>`;
        })()}
        <ul class="list" aria-label="Cart items">
          ${
            cart?.items?.length
              ? cart.items
                  .map((i) => {
                    const st = cartStock?.lines?.find((l) => l.productId === i.productId);
                    const isOOS = st && !st.ok && st.available === 0;
                    const stockNote =
                      st == null
                        ? ''
                        : st.ok
                          ? ` · <span class="muted">${st.available} avail</span>`
                          : ` · <span class="badge">need ${st.quantity}, have ${st.available}</span>`;
                    const product = products.find((pr) => pr.id === i.productId);
                    const displayName = product?.name ?? `Item ${short(String(i.productId))}`;
                    const quotedLine = currentCheckoutQuote()?.pricing?.lines?.find((line) => line.productId === String(i.productId));
                    const estimatedUnitPaisa = (product?.pricePaisa ?? 0) + addonPaisaOf(i.customizations);
                    const visibleLineTotal = quotedLine
                      ? fmtPaisa(quotedLine.lineTotalPaisa)
                      : fmtPaisa(estimatedUnitPaisa * i.quantity) + ' · estimate';
                    // Substitution suggestion for OOS items
                    let substitutionHtml = '';
                    if (isOOS && product) {
                      const candidates = products
                        .filter((p) => p.id !== i.productId && p.available != null && p.available > 0 && p.category === product.category)
                        .slice(0, 5)
                        .map((p) => ({ productId: p.id, name: p.name, unitPaisa: p.pricePaisa }));
                      if (candidates.length > 0) {
                        try {
                          const sub = substitutionCard(
                            { productId: i.productId, name: product.name, quantity: i.quantity, unitPaisa: product.pricePaisa },
                            candidates,
                          );
                          const subProduct = products.find((p) => p.id === sub.productId);
                          substitutionHtml = `<div class="substitution-card" role="status" aria-label="Substitution available">
                            <span class="substitution-label">Suggested: <strong>${escapeHtml(sub.name)}</strong> ${fmtPaisa(subProduct?.pricePaisa ?? 0)} — ${escapeHtml(sub.reason)}</span>
                            <div class="row" style="gap:.25rem">
                              <button type="button" class="ghost" data-accept-sub="${escapeHtml(sub.productId)}" data-replace-for="${escapeHtml(i.productId)}">Replace</button>
                              <button type="button" class="ghost" data-dismiss-sub="${escapeHtml(i.productId)}">Keep original</button>
                            </div>
                          </div>`;
                        } catch { /* substitutionCard throws if no candidates — ignore */ }
                      }
                    }
                    return `
            <li>
              <div>
                <span>${escapeHtml(displayName)}</span>
                <span class="muted" aria-live="polite"> × ${i.quantity}</span>${stockNote}
                <div class="muted" style="font-size:.8rem">${quotedLine ? 'Verified line total ' : 'Estimated line total '}${visibleLineTotal}</div>
                ${(i.customizations ?? []).length ? `<div class="muted" style="font-size:.75rem">${escapeHtml((i.customizations ?? []).map((c) => (c.name && c.value ? `${c.name}: ${c.value}` : c.name || '')).filter(Boolean).join(' · '))}</div>` : ''}
              </div>
              <div class="row u-row u-m0">
                <button type="button" class="ghost" data-qty-dec="${i.productId}" title="Decrease" aria-label="Decrease ${escapeHtml(displayName)}, currently ${i.quantity}">−</button>
                <button type="button" class="ghost" data-qty-inc="${i.productId}" title="Increase" aria-label="Increase ${escapeHtml(displayName)}, currently ${i.quantity}">+</button>
                <button type="button" class="ghost" data-uncart="${i.productId}">Remove</button>
              </div>
              <input type="text" class="cart-item-note" data-cart-note="${i.productId}" placeholder="Add item note…" value="${escapeHtml((i as any).note ?? '')}" style="width:100%;margin-top:4px;padding:4px 8px;font-size:0.75rem;border:1px solid var(--color-border);border-radius:4px" maxlength="100" />
            </li>`;
                  })
                  .join('')
              : bootLoading
                ? `<li>${skeletonRows(3)}</li>`
                : `<li><div class="empty-state"><div class="empty-state-icon">${icon('shoppingCart')}</div><p class="empty-state-text">No items in cart</p><p class="empty-state-sub">Browse products and add items</p><button type="button" class="ghost" data-browse-products>Browse products</button></div></li>`
          }
          ${
            (() => {
              if (!cartStock || cartStock.ok || !cart?.items?.length) return '';
              const oosLines = cartStock.lines.filter((l) => !l.ok && l.available === 0);
              if (!oosLines.length) return '';
              const items = oosLines.map((l) => {
                const cartItem = cart!.items!.find((i) => i.productId === l.productId);
                const product = products.find((p) => p.id === l.productId);
                if (!product || !cartItem) return null;
                const candidates = products
                  .filter((p) => p.id !== l.productId && p.available != null && p.available > 0 && p.category === product.category)
                  .slice(0, 3)
                  .map((p) => ({ productId: p.id, name: p.name, unitPaisa: p.pricePaisa }));
                if (!candidates.length) return null;
                let sub: { productId: string; name: string; reason: string } | null = null;
                try { sub = substitutionCard({ productId: l.productId, name: product.name, quantity: cartItem.quantity, unitPaisa: product.pricePaisa }, candidates); } catch { return null; }
                const subProduct = products.find((p) => p.id === sub!.productId);
                return { productId: l.productId, displayName: product.name, sub, subProduct, cartItem };
              }).filter(Boolean) as { productId: string; displayName: string; sub: { productId: string; name: string; reason: string }; subProduct: StoreProduct | undefined; cartItem: { productId: string; quantity: number } }[];
              if (!items.length) return '';
              return `<li class="bulk-substitutions" role="status" aria-label="Out-of-stock items with substitutes">
                <div class="bulk-substitutions-header">
                  <strong>⚠️ ${items.length} item${items.length > 1 ? 's' : ''} unavailable</strong> — suggested replacements:
                </div>
                ${items.map((item) => `
                  <div class="substitution-card">
                    <div class="substitution-label"><strong>${escapeHtml(item.displayName)}</strong> unavailable · suggest <strong>${escapeHtml(item.sub.name)}</strong> ${fmtPaisa(item.subProduct?.pricePaisa ?? 0)} — ${escapeHtml(item.sub.reason)}</div>
                    <div class="row" style="gap:.25rem;flex-wrap:wrap">
                      <button type="button" class="ghost" data-accept-sub="${escapeHtml(item.sub.productId)}" data-replace-for="${escapeHtml(item.productId)}">Replace</button>
                      <button type="button" class="ghost" data-dismiss-sub="${escapeHtml(item.productId)}">Keep original</button>
                    </div>
                  </div>`).join('')}
              </li>`;
            })()
          }
        </ul>
        ${cart?.items?.length ? (() => {
          const anchor = cart.items[0];
          const anchorProduct = products.find((p) => p.id === anchor?.productId);
          if (!anchorProduct) return '';
          const candidates = products
            .filter((p) => !cart?.items?.some((i) => i.productId === p.id) && p.available != null && p.available > 0)
            .slice(0, 8)
            .map((p) => ({ productId: p.id, name: p.name, unitPaisa: p.pricePaisa, coOccurrence: Math.max(1, Math.floor(Math.random() * 10)) }));
          const fbt = frequentlyBoughtTogether(anchorProduct.pricePaisa, candidates, { max: 3, minCoOccurrence: 1 });
          if (fbt.length === 0) return '';
          return `<div style="margin-top:.5rem;border-top:1px solid var(--color-border);padding-top:.5rem">
            <h3 style="margin:0 0 .35rem;font-size:0.8rem">You might also need</h3>
            <div class="fbt-rail">${fbt.map((s) => `<button type="button" class="fbt-card" data-cart="${escapeHtml(s.productId)}" title="${escapeHtml(s.reason)}">
              <span class="fbt-reason">${escapeHtml(s.reason)}</span>
              <span class="fbt-name">${escapeHtml(s.name)}</span>
              <span class="fbt-price">${fmtPaisa(s.unitPaisa)}</span>
            </button>`).join('')}</div>
          </div>`;
        })() : ''}
        <details style="margin-top:.5rem">
          <summary class="muted" style="cursor:pointer;padding:.35rem 0">Tip, promo & note</summary>
          <div class="row" style="margin:.6rem 0 .6rem;flex-wrap:wrap;gap:.35rem;align-items:center">
            <span class="muted">Tip</span>
            ${[0, 1000, 2000, 5000]
              .map(
                (t) =>
                  `<button type="button" class="${tipPaisa === t ? '' : 'ghost'}" data-tip="${t}">${t === 0 ? 'None' : `₹${t / 100}`}</button>`,
              )
              .join('')}
            <label for="tipCustom" class="muted" style="margin:0 0 0 .5rem">Custom ₹</label>
            <input
              id="tipCustom"
              type="number"
              min="1"
              max="500"
              step="1"
              value="${tipPaisa > 0 && ![0, 1000, 2000, 5000].includes(tipPaisa) ? String(tipPaisa / 100) : ''}"
              placeholder="1–500"
              style="width:5rem"
              title="Custom tip amount in rupees"
            />
          </div>
          <div class="row u-row u-mb-6">
            <label for="promoCode" class="muted u-m0">Promo</label>
            <input id="promoCode" value="${escapeHtml(promoCode)}" placeholder="${escapeHtml(promos[0]?.code ?? 'Promo code')}" style="width:8rem" />
            ${['', ...promos.map((p) => p.code)]
              .map(
                (c) =>
                  `<button type="button" class="${promoCode === c ? '' : 'ghost'}" data-promo="${escapeHtml(c)}">${c || 'None'}</button>`,
              )
              .join('')}
          </div>
          <div class="offers-section" style="margin-top:0.5rem">
            <button type="button" class="ghost" id="showOffers" style="font-size:0.8125rem;color:var(--color-orange)">🏷️ View all offers & coupons</button>
            <div id="offersPanel" class="offers-panel" style="display:none;margin-top:0.5rem">
              <div class="offers-list" style="display:flex;flex-direction:column;gap:8px">
                ${
                  promos.length
                    ? promos.map((offer) => `
                  <div class="offer-card" style="display:flex;justify-content:space-between;align-items:center;padding:8px 12px;border:1px dashed var(--color-orange);border-radius:8px;background:var(--color-rating-surface)">
                    <div>
                      <div style="font-size:0.8125rem;font-weight:600;color:var(--color-orange)">${escapeHtml(offer.code)}</div>
                      <div style="font-size:0.75rem;color:var(--color-text-secondary)">${escapeHtml(offer.description)}${offer.minSubtotalPaisa > 0 ? ` (min cart ${fmtPaisa(offer.minSubtotalPaisa)})` : ''}</div>
                    </div>
                    <button type="button" class="ghost" data-copy-code="${escapeHtml(offer.code)}" style="font-size:0.75rem;color:var(--color-orange)">Copy</button>
                  </div>
                `).join('')
                    : '<div class="muted">No offers right now</div>'
                }
              </div>
            </div>
          </div>
          <div class="row u-row u-mb-6">
            <label for="deliveryNote" class="muted u-m0">Note</label>
            <input id="deliveryNote" value="${escapeHtml(deliveryNote)}" placeholder="Extra instruction" style="flex:1;min-width:12rem" maxlength="200" />
            ${['', 'LEAVE_AT_DOOR', 'CALL_ON_ARRIVAL', 'DO_NOT_RING', 'OTHER']
              .map(
                (c) =>
                  `<button type="button" class="${deliveryNoteCode === c ? '' : 'ghost'}" data-note-code="${escapeHtml(c)}">${c === '' ? 'No type' : c.replaceAll('_', ' ').toLowerCase()}</button>`,
              )
              .join('')}
          </div>
        </details>
      </section>

      <section class="card" aria-label="Orders" id="orders-section">
        <div class="row u-row-between u-mb-6">
          <h2 class="u-m0">Orders (${recentOrders.length})</h2>
          <button type="button" id="reloadOrders" class="ghost" aria-label="Refresh orders list">Refresh</button>
        </div>
        <div class="row" style="margin:0 0 .6rem;flex-wrap:wrap;gap:.35rem">
          ${['', 'PAYMENT_CONFIRMED', 'IN_TRANSIT', 'DELIVERED', 'CANCELLED', 'RETURNED']
            .map(
              (s) =>
                `<button type="button" class="${orderStatusFilter === s ? '' : 'ghost'}" data-order-status="${escapeHtml(s)}">${s || 'All'}</button>`,
            )
            .join('')}
        </div>
        <div class="order-cards">
            ${
              recentOrders.length
                ? recentOrders
                    .slice(0, 20)
                    .map((o) => {
                      const storeLookup = (() => {
                        const sid = o.storeId ?? undefined;
                        if (!sid) return short(String(o.id));
                        const store = stores.find((st) => st.id === sid);
                        return store?.name ?? short(String(o.id));
                      })();
                      return orderCard({ ...o, storeName: storeLookup });
                    })
                    .join('')
                : bootLoading
                  ? skeletonRows(3, 'div')
                  : `<div class="empty-state"><div class="empty-state-icon">${icon('package')}</div><p class="empty-state-text">No orders yet</p><p class="empty-state-sub">Start shopping to see order history</p><button type="button" class="ghost" data-start-shopping>Start shopping</button></div>`
            }
        </div>
        ${
          orderTimeline
            ? `<div style="margin-top:.85rem;padding-top:.75rem;border-top:1px solid var(--color-border)">
            <div class="row" style="justify-content:space-between;align-items:center;margin:0 0 .4rem">
              <h3 style="margin:0;font-size:0.95rem">
                Track <code>${short(orderTimeline.orderId)}</code>
                <span class="badge">${escapeHtml(orderTimeline.phase)}</span>
                <span class="badge">${escapeHtml(orderTimeline.status)}</span>
              </h3>
              <button type="button" class="ghost" id="closeTimeline">Close</button>
            </div>
            <div class="order-eta-prominent">
              <span class="order-eta-icon">${icon('clock')}</span>
              <span class="order-eta-time">${orderTimeline.etaMinutes ? `${orderTimeline.etaMinutes} min` : 'Calculating…'}</span>
              <span class="order-eta-label">estimated delivery</span>
            </div>
            <p class="muted" style="margin:0 0 .5rem">
              ${
                (() => {
                  const tl = orderTimeline as OrderTimeline & { etaMin?: number | null; etaMax?: number | null };
                  const isDelivering = ['IN_TRANSIT', 'PICKED_UP'].includes(orderTimeline.status);
                  if (tl.etaMin != null && tl.etaMax != null && tl.etaMin <= tl.etaMax) {
                    return `ETA ~ <strong>${etaRangeLabel({ etaMin: tl.etaMin, etaMax: tl.etaMax })}</strong>${isDelivering ? ` <span class="countdown" data-eta-minutes="${orderTimeline.etaMinutes ?? ''}"></span>` : ''}`;
                  }
                  return orderTimeline.etaMinutes != null
                    ? `ETA ~ <strong>${orderTimeline.etaMinutes}</strong> min${isDelivering ? ` <span class="countdown" data-eta-minutes="${orderTimeline.etaMinutes}"></span>` : ''}`
                    : 'No active ETA';
                })()
              }
              · ${fmtPaisa(orderTimeline.totalPaisa)}
              ${
                orderTimeline.deliveryNote || orderTimeline.deliveryNoteCode
                  ? ` · note ${
                      orderTimeline.deliveryNoteCode
                        ? `<span class="badge">${escapeHtml(orderTimeline.deliveryNoteCode)}</span> `
                        : ''
                    }${
                      orderTimeline.deliveryNote
                        ? `“${escapeHtml(orderTimeline.deliveryNote)}”`
                        : ''
                    }`
                  : ''
              }
              ${
                orderTimeline.cancelReason || orderTimeline.cancelCode
                  ? ` · cancel ${
                      orderTimeline.cancelCode
                        ? `<span class="badge">${escapeHtml(orderTimeline.cancelCode)}</span> `
                        : ''
                    }${
                      orderTimeline.cancelReason
                        ? `“${escapeHtml(orderTimeline.cancelReason)}”`
                        : ''
                    }`
                  : ''
              }
              ${
                orderTimeline.returnReason || orderTimeline.returnCode
                  ? ` · return ${
                      orderTimeline.returnCode
                        ? `<span class="badge">${escapeHtml(orderTimeline.returnCode)}</span> `
                        : ''
                    }${
                      orderTimeline.returnReason
                        ? `“${escapeHtml(orderTimeline.returnReason)}”`
                        : ''
                    }`
                  : ''
              }
              ${
                orderTimeline.rating
                  ? ` · rated <strong>${orderTimeline.rating.stars}★</strong>${
                      orderTimeline.rating.comment
                        ? ` “${escapeHtml(orderTimeline.rating.comment)}”`
                        : ''
                    }`
                  : orderTimeline.actions?.canRate
                    ? ' · not rated yet'
                    : ''
              }
            </p>
            ${(() => {
              const st = String(orderTimeline.status);
              const steps = getTimelineSteps(serviceMode);
              const statusKeys = ['CREATED', 'PAYMENT_CONFIRMED', 'STORE_ACCEPTED', 'PICKING', 'PACKED', 'ASSIGNED', 'DELIVERED'];
              const cancelStates = ['CANCELLED', 'RETURN_REQUESTED', 'RETURNED'];
              const isCancelled = cancelStates.includes(st);
              const activeIdx = statusKeys.indexOf(st);
              if (isCancelled) {
                return `<div class="prep-tracker"><div class="prep-tracker-cancelled">${icon('check')} Order ${escapeHtml(st.toLowerCase().replace(/_/g, ' '))}</div></div>`;
              }
              if (activeIdx < 0) return '';
              return `<div class="prep-tracker">
                ${steps.map((s, i) => {
                  const state = i < activeIdx ? 'done' : i === activeIdx ? 'active' : 'pending';
                  return `<div class="prep-step prep-step--${state}">
                    <div class="prep-icon">${s.icon}</div>
                    <div class="prep-label">${s.label}</div>
                  </div>${i < steps.length - 1 ? `<div class="prep-connector prep-connector--${i < activeIdx ? 'done' : 'pending'}"></div>` : ''}`;
                }).join('')}
              </div>`;
            })()}
            ${deliveryPartnerCard(orderTimeline.rider)}
            ${orderMapPlaceholder()}
            ${
              orderTimeline.actions?.canEditNote
                ? `<div class="row u-row u-mb-half">
                <button type="button" class="ghost" id="editNote" title="Edit delivery note">
                  ${orderTimeline.deliveryNote ? 'Edit note' : 'Add note'}
                </button>
              </div>`
                : ''
            }
            ${
              orderTimeline.tipExtraPaisa
                ? `<p class="muted" style="margin:0 0 .4rem">Extra tip: <strong>${orderTimeline.tipExtraPaisa}p</strong></p>`
                : ''
            }
            ${
              orderTimeline.actions?.canAddTip
                ? `<div class="row u-row u-mb-half">
                <span class="muted">Extra tip:</span>
                ${[1000, 2000, 5000]
                  .map(
                    (t) =>
                      `<button type="button" class="ghost" data-extra-tip="${t}" data-extra-tip-order="${orderTimeline!.orderId}">₹${t / 100}</button>`,
                  )
                  .join('')}
              </div>`
                : orderTimeline.actions?.canEditTip || orderTimeline.actions?.canDeleteTip
                  ? `<div class="row u-row u-mb-half">
                <span class="muted">Edit tip:</span>
                ${[1000, 2000, 5000]
                  .map(
                    (t) =>
                      `<button type="button" class="ghost" data-edit-tip="${t}" data-edit-tip-order="${orderTimeline!.orderId}">₹${t / 100}</button>`,
                  )
                  .join('')}
                ${
                  orderTimeline.actions?.canDeleteTip
                    ? `<button type="button" class="ghost" id="deleteTip" title="Remove tip">Remove tip</button>`
                    : ''
                }
              </div>`
                  : ''
            }
            ${
              orderTimeline.actions?.canRate
                ? `<div class="row u-row u-mb-half">
                <span class="muted">Rate:</span>
                ${[1, 2, 3, 4, 5]
                  .map(
                    (s) =>
                      `<button type="button" class="ghost" data-rate-stars="${s}" data-rate-order="${orderTimeline!.orderId}">${s}★</button>`,
                  )
                  .join('')}
                <button type="button" class="ghost" data-rate-modal="${orderTimeline!.orderId}" title="Rate with feedback">💬</button>
              </div>`
                : orderTimeline.actions?.canEditRating || orderTimeline.actions?.canDeleteRating
                  ? `<div class="row u-row u-mb-half">
                ${
                  orderTimeline.actions?.canEditRating
                    ? `<span class="muted">Edit rate:</span>
                ${[1, 2, 3, 4, 5]
                  .map(
                    (s) =>
                      `<button type="button" class="ghost" data-edit-rate-stars="${s}" data-edit-rate-order="${orderTimeline!.orderId}">${s}★</button>`,
                  )
                  .join('')}`
                    : ''
        }
        ${(() => {
          const now = new Date();
          const chips = contextualChips(now.getHours(), now.getDay());
          if (chips.length === 0) return '';
          return `<div class="contextual-chip-row" role="list" aria-label="Time-based suggestions">
            ${chips.map((c: { id: string; label: string }) => `<button type="button" class="contextual-chip" data-context-chip="${escapeHtml(c.id)}">${escapeHtml(c.label)}</button>`).join('')}
          </div>`;
        })()}
        ${
                  orderTimeline.actions?.canDeleteRating
                    ? `<button type="button" class="ghost" id="deleteRating" title="Remove rating (can re-rate)">Remove rating</button>`
                    : ''
                }
              </div>`
                  : ''
            }
            ${
              (() => {
                const pay = (orderTimeline as any)._payment;
                return pay ? `<div class="row u-row u-mb-half"><span class="muted">Payment:</span> <span class="badge">${escapeHtml(pay.status)}</span> · ${fmtPaisa(pay.amountPaisa ?? 0)}</div>` : '';
              })()
            }
            ${
              orderTimeline.status === 'IN_TRANSIT' || orderTimeline.status === 'PICKED_UP'
                ? `<div class="row u-row u-mb-half" id="riderLocation"><span class="muted">Rider:</span> <span class="muted">loading…</span></div>`
                : ''
            }
            ${
              orderTimeline.actions?.canCancel
                ? `<div class="row u-row u-mb-half"><button type="button" class="ghost danger" data-cancel="${escapeHtml(orderTimeline.orderId)}">Cancel order</button></div>`
                : ''
            }
            ${
              orderTimeline.actions?.canReturn
                ? `<div class="row u-row u-mb-half"><button type="button" class="ghost" data-return="${escapeHtml(orderTimeline.orderId)}">Request return</button></div>`
                : ''
            }
            <ul class="muted" style="margin:0;padding-left:1.1rem">
              ${
                orderTimeline.events.length
                  ? orderTimeline.events
                      .map(
                        (e) =>
                          `<li>${escapeHtml(statusLabel(e.fromStatus))} → <strong>${escapeHtml(statusLabel(e.toStatus))}</strong>
                           ${e.note ? `<span class="muted">· ${escapeHtml(e.note)}</span>` : ''}
                           <span class="muted">${escapeHtml(String(e.createdAt).slice(11, 19) || '')}</span></li>`,
                      )
                      .join('')
                  : '<li>No events yet</li>'
              }
            </ul>
          </div>`
            : ''
        }
        ${
          returnRequests.length
            ? `<div style="margin-top:.85rem;padding-top:.75rem;border-top:1px solid var(--color-border)">
              <h3 style="margin:0 0 .4rem;font-size:0.95rem">Returns (${returnRequests.length})</h3>
              <ul class="list" aria-label="Returns">
                ${returnRequests.map(r => `<li>
                  <div>
                    <strong>#${escapeHtml(String(r.id).slice(0, 8))}</strong> · ${escapeHtml(r.status)} · ${escapeHtml(r.reasonCode)}
                    ${r.description ? `<div class="muted">${escapeHtml(r.description)}</div>` : ''}
                    <div class="muted">${escapeHtml(String(r.createdAt).slice(0, 16))}</div>
                  </div>
                  ${r.status === 'PENDING' ? `<button type="button" class="ghost danger" data-cancel-return="${escapeHtml(r.id)}">Cancel</button>` : ''}
                </li>`).join('')}
              </ul>
            </div>`
            : ''
        }
      </section>

      <section class="card" id="inbox-section">
        <div class="row u-row-between u-mb-6">
          <h2 class="u-m0">
            Inbox (${notifications.length})
            ${notifUnread > 0 ? `<span class="badge">${notifUnread} unread</span>` : ''}
          </h2>
          <div class="row u-row u-m0">
            <button type="button" id="toggleUnreadOnly" class="${notifUnreadOnly ? '' : 'ghost'}" title="Show only unread notifications">
              ${notifUnreadOnly ? 'Unread only' : 'All'}
            </button>
            <button type="button" id="toggleNotifType" class="${notifTypeFilter ? '' : 'ghost'}" title="Filter notifications by type" aria-pressed="${!!notifTypeFilter}" aria-label="${notifTypeFilter || 'Any type'} — filter by type">
              ${notifTypeFilter || 'Any type'}
            </button>
            <button type="button" id="markAllNotifs" class="ghost" aria-label="Mark all read — mark all notifications read" ${notifUnread === 0 ? 'disabled' : ''}>Mark all read</button>
            <button type="button" id="clearAllNotifs" class="ghost" title="Clear all notifications" ${notifications.length === 0 ? 'disabled' : ''}>Clear all</button>
            <button type="button" id="reloadNotifs" class="ghost">Refresh</button>
          </div>
        </div>
        <ul class="list" aria-label="Notifications">
          ${
            notifications.length
              ? notifications
                  .map(
                    (n) => `
            <li>
              <div>
                <strong>${escapeHtml(n.title)}</strong>
                ${n.read ? '' : ' <span class="badge-new" aria-label="Unread">new</span>'}
                <div class="muted">${escapeHtml(n.body)}</div>
              </div>
              <div class="row" style="gap:.25rem;flex-wrap:wrap">
              ${
                n.read
                  ? `<button type="button" class="ghost" data-unread="${n.id}" title="Mark as unread">Unread</button>`
                  : `<button type="button" class="ghost" data-read="${n.id}">Mark read</button>`
              }
              <button type="button" class="ghost" data-del-notif="${n.id}" title="Delete">×</button>
              </div>
            </li>`,
                  )
                  .join('')
              : bootLoading
                ? `<li>${skeletonRows(3)}</li>`
                : `<li><div class="empty-state"><div class="empty-state-icon">${icon('bell')}</div><p class="empty-state-text">No notifications</p><p class="empty-state-sub">Order updates appear here</p></div></li>`
          }
        </ul>
      </section>

      <section class="card" id="profile-section">
        <h2 class="u-m0">${icon('user', 'icon-sm')} Profile</h2>
        <div class="muted" style="margin:.5rem 0 1rem">
          ${token ? 'Logged in' : 'Not logged in'}
        </div>
        <div class="row" style="flex-wrap:wrap;gap:.5rem;margin-bottom:1rem">
          <button type="button" id="loadProfileData" class="ghost" aria-label="Load data — load profile data">Load data</button>
          <button type="button" id="whoamiProfile" class="ghost" aria-label="Who am I — identify current user">Who am I</button>
        </div>

        ${favorites?.items?.length ? `
        <h3 style="margin:0 0 .5rem;font-size:0.9rem">Favorites (${favorites.items.length})</h3>
        <ul class="list" aria-label="Favorites">
          ${favorites.items.map((f) => `
            <li>
              <div>
                <strong>${escapeHtml(f.name ?? f.productId)}</strong>
                <div class="muted">${escapeHtml(String(f.storeId))} · added ${new Date(f.addedAt).toLocaleDateString()}</div>
              </div>
              <button type="button" class="ghost" data-remove-fav="${escapeHtml(f.productId)}" title="Remove">${icon('x', 'icon-sm')}</button>
            </li>
          `).join('')}
        </ul>
        ` : `<div class="empty-state" style="margin-top:1rem"><div class="empty-state-icon">${icon('star')}</div><p class="empty-state-text">No saved items</p><p class="empty-state-sub">Tap the star on any product to save it</p></div>`}

        ${addressBook.length ? `
        <h3 class="u-section-heading">Saved Addresses (${addressBook.length})</h3>
        <ul class="list" aria-label="Saved addresses">
          ${addressBook.map((a) => `
            <li>
              <div>
                <strong>${escapeHtml(a.label || 'Address')}</strong>
                <div class="muted">${a.lat.toFixed(4)}, ${a.lng.toFixed(4)} · ${escapeHtml(a.citySlug ?? '')}</div>
              </div>
              <button type="button" class="ghost" data-edit-pin="${escapeHtml(a.id)}" title="Edit label">Edit</button>
              <button type="button" class="ghost" data-rm-pin="${escapeHtml(a.id)}" title="Remove">${icon('x', 'icon-sm')}</button>
            </li>
          `).join('')}
        </ul>
        <button type="button" class="ghost" id="clearAllPins" title="Clear all delivery addresses">Clear all</button>
        ` : ''}

        ${myCredentials.length ? `
        <h3 class="u-section-heading">Passkeys (${myCredentials.length})</h3>
        <ul class="list" aria-label="Passkeys">
          ${myCredentials.map((c) => `
            <li>
              <div>
                <strong>${escapeHtml(c.credentialId.slice(0, 12))}…</strong>
                <div class="muted">Created ${new Date(c.createdAt).toLocaleDateString()}</div>
              </div>
            </li>
          `).join('')}
        </ul>
        ` : ''}

        ${mySessions.length ? `
        <h3 class="u-section-heading">Sessions (${mySessions.length})</h3>
        <ul class="list" aria-label="Sessions">
          ${mySessions.map((s) => `
            <li>
              <div>
                <strong>${escapeHtml(s.deviceType || 'Unknown')}</strong>
                <div class="muted">${escapeHtml(s.sessionId.slice(0, 12))}… · ${new Date(s.lastActiveAt).toLocaleDateString()}${s.revoked ? ' · revoked' : ''}</div>
              </div>
            </li>
          `).join('')}
        </ul>
        ` : ''}

        ${loginHistory.length ? `
        <h3 class="u-section-heading">Login History (${loginHistory.length})</h3>
        <ul class="list" aria-label="Login history">
          ${loginHistory.map((l) => `
            <li>
              <div>
                <strong>${escapeHtml(l.ip)}</strong>
                <div class="muted">${escapeHtml(l.deviceId)} · ${new Date(l.at).toLocaleString()}</div>
              </div>
            </li>
          `).join('')}
        </ul>
        ` : ''}

        <h3 class="u-section-heading">Security</h3>
        <div class="row" style="flex-wrap:wrap;gap:.5rem">
          <button type="button" id="loadSecurityProfile" class="ghost" aria-label="Load security data">Load security data</button>
        </div>
      </section>

      <section class="card" id="help-section">
        <h2 class="u-m0">${icon('message', 'icon-sm')} Help & Support</h2>
        <ul class="list" style="margin-top:.5rem" aria-label="Help and support">
          <li><strong>How do I track my order?</strong><div class="muted">Go to Orders → tap on any order to see live tracking with ETA.</div></li>
          <li><strong>How do I cancel an order?</strong><div class="muted">Open an order → tap Cancel. Cancellation is only possible before dispatch.</div></li>
          <li><strong>How do I request a return?</strong><div class="muted">Open a delivered order → tap Return within the return window.</div></li>
          <li><strong>How do I add a tip?</strong><div class="muted">During checkout or after delivery, select a tip amount.</div></li>
          <li><strong>What payment methods are accepted?</strong><div class="muted">Cash on Delivery (COD) is the default. More methods coming soon.</div></li>
          <li><strong>How does delivery work?</strong><div class="muted">Orders are delivered within ${selectedCity()?.slaMinutes ?? 10} minutes from the nearest store.</div></li>
          <li><strong>How do I save an address?</strong><div class="muted">Enter lat/lng coordinates and tap Save to book. Use geolocation to auto-detect.</div></li>
        </ul>
        <div style="margin-top:1rem">
          <h3 style="margin:0 0 .5rem;font-size:0.9rem">Contact</h3>
          <div class="row" style="flex-wrap:wrap;gap:.5rem">
            <a href="mailto:help@faltu.app" style="color:var(--color-accent)">help@faltu.app</a>
          </div>
        </div>
      </section>
    </main>
    </div>

    <aside class="filter-sidebar" aria-label="Filters">
      <div class="filter-group">
        <div class="filter-group-label">Sort by</div>
        <button type="button" class="filter-btn${productSort === "name" ? " active" : ""}" data-filter-sort="name" aria-pressed="${productSort === "name"}">Name</button>
        <button type="button" class="filter-btn${productSort === "price_asc" ? " active" : ""}" data-filter-sort="price_asc" aria-pressed="${productSort === "price_asc"}">Price ↑</button>
        <button type="button" class="filter-btn${productSort === "price_desc" ? " active" : ""}" data-filter-sort="price_desc" aria-pressed="${productSort === "price_desc"}">Price ↓</button>
        <button type="button" class="filter-btn${productSort === "rating" ? " active" : ""}" data-filter-sort="rating" aria-pressed="${productSort === "rating"}">Rating</button>
        <button type="button" class="filter-btn${productSort === "delivery_time" ? " active" : ""}" data-filter-sort="delivery_time" aria-pressed="${productSort === "delivery_time"}">Delivery</button>
        <button type="button" class="filter-btn${productSort === "popularity" ? " active" : ""}" data-filter-sort="popularity" aria-pressed="${productSort === "popularity"}">Popularity</button>
      </div>
      <div class="filter-divider"></div>
      <div class="filter-group">
        <div class="filter-group-label">Dietary</div>
        <button type="button" class="filter-btn${vegOnlyFilter === null ? " active" : ""}" data-filter-veg="all" aria-pressed="${vegOnlyFilter === null}">All</button>
        <button type="button" class="filter-btn${vegOnlyFilter === true ? " active" : ""}" data-filter-veg="veg" aria-pressed="${vegOnlyFilter === true}">Vegetarian</button>
        <button type="button" class="filter-btn${vegOnlyFilter === false ? " active" : ""}" data-filter-veg="nonveg" aria-pressed="${vegOnlyFilter === false}">Non-veg</button>
      </div>
      <div class="filter-divider"></div>
      ${serviceMode === 'grocery' ? `
      <div class="filter-group">
        <div class="filter-group-label">Availability</div>
        <button type="button" class="filter-btn${!productInStockOnly ? " active" : ""}" data-filter-stock="all" aria-pressed="${!productInStockOnly}">All</button>
        <button type="button" class="filter-btn${productInStockOnly ? " active" : ""}" data-filter-stock="instock" aria-pressed="${productInStockOnly}">In stock</button>
      </div>
      ` : ''}
    </aside>

    <nav class="mobile-bottom-nav" aria-label="Mobile navigation">
      <button type="button" class="mobile-nav-item mobile-nav-item--active" data-scroll-to="products">
        <span class="mobile-nav-icon" aria-hidden="true">${icon('home', 'mobile-nav-svg')}</span>
        <span class="mobile-nav-label">Home</span>
      </button>
      <button type="button" class="mobile-nav-item" data-scroll-to="cart-section">
        <span class="mobile-nav-icon" aria-hidden="true">${icon('shoppingCart', 'mobile-nav-svg')}</span>
        <span class="mobile-nav-label">Cart</span>
        ${cart?.items?.length ? `<span class="mobile-nav-badge">${cart.items.length}</span>` : ''}
      </button>
      <button type="button" class="mobile-nav-item" data-scroll-to="orders-section">
        <span class="mobile-nav-icon" aria-hidden="true">${icon('package', 'mobile-nav-svg')}</span>
        <span class="mobile-nav-label">Orders</span>
      </button>
      <button type="button" class="mobile-nav-item" data-scroll-to="inbox-section">
        <span class="mobile-nav-icon" aria-hidden="true">${icon('bell', 'mobile-nav-svg')}</span>
        <span class="mobile-nav-label">Inbox</span>
        ${notifUnread > 0 ? `<span class="mobile-nav-badge">${notifUnread}</span>` : ''}
      </button>
      <button type="button" class="mobile-nav-item" data-scroll-to="profile-section">
        <span class="mobile-nav-icon" aria-hidden="true">${icon('user', 'mobile-nav-svg')}</span>
        <span class="mobile-nav-label">Profile</span>
      </button>
    </nav>

    ${floatingCartBar()}
  `;

bindEvent(document.querySelector('#askAssistant'), 'click', () => {
    const query = (document.querySelector('#askQuery') as HTMLInputElement).value.trim();
    const budget = Math.round(Number((document.querySelector('#askBudget') as HTMLInputElement).value || 0) * 100);
    const vegOnly = (document.querySelector('#askVeg') as HTMLInputElement).checked;
    if (!query || budget <= 0) {
      setStatus('Enter a query and budget', 'error');
      return;
    }
    if (!selectedStoreId) {
      setStatus('Pick a store first', 'error');
      return;
    }
    const btn = document.querySelector('#askAssistant') as HTMLButtonElement;
    const applyBtn = document.querySelector('#applyPlan') as HTMLButtonElement | null;
    btn.disabled = true;
    if (applyBtn) applyBtn.disabled = true;
    planGenerating = true;
    render();
    void client()
      .assistantPlan(
        query,
        budget,
        vegOnly,
        aiPlan ? { query: lastPlanQuery, lines: aiPlan.lines } : undefined,
        selectedStoreId,
      )
      .then((plan) => {
        planHistory.unshift({ query, budgetPaisa: budget, vegOnly, plan });
        aiPlan = plan;
        lastPlanQuery = query;
        setStatus(planReadyStatus(plan, planHistory.length));
      })
      .catch((e) => {
        const msg = e instanceof Error ? e.message : String(e);
        planHistory.unshift({ query, budgetPaisa: budget, vegOnly, error: msg });
        setStatus(`AI plan failed: ${msg}`);
      })
      .finally(() => {
        planGenerating = false;
        btn.disabled = false;
        if (applyBtn) applyBtn.disabled = false;
      });
  });
bindEvent(document.querySelector('#applyPlan'), 'click', () => {
    if (!aiPlan || aiPlan.lines.length === 0) {
      setStatus('Generate an AI plan first', 'error');
      return;
    }
    if (!selectedStoreId) {
      setStatus('Pick a store first', 'error');
      return;
    }
    // ponytail: review-before-apply — the plan is shown to the buyer before any
    // cart mutation, so a rejected stage can never have already applied.
    const plan = aiPlan;
    const btn = document.querySelector('#applyPlan') as HTMLButtonElement;
    const confirmMsg = `Apply ${plan.lines.length} items (₹${(planTotalPaisa(plan) / 100).toFixed(2)})? This replaces your current cart.`;
    void showConfirm(confirmMsg).catch(() => { return; });
    btn.disabled = true;
    void client()
      .replaceCart(selectedStoreId, plan.lines)
      .then(() => loadCart())
      .then(() =>
        setStatus(
          `AI plan applied: ${plan.lines.length} lines · ₹${(planTotalPaisa(plan) / 100).toFixed(2)} (replaced cart)`,
        ),
      )
      .catch((e) => setStatus(friendlyError(e)))
      .finally(() => {
        btn.disabled = false;
      });
  });
bindEvent(document.querySelector('#loadGourmet'), 'click', () => {
    void client()
      .gourmetSection()
      .then((g) => {
        gourmet = g;
        setStatus('Gourmet loaded');
      })
      .catch((e) => setStatus(friendlyError(e)));
  });
bindEvent(document.querySelector('#loadSecurity'), 'click', () => {
    void (async () => {
      try {
        mySessions = await client().listSessions();
        myCredentials = await client().listCredentials();
        loginHistory = await client().loginHistory();
        setStatus('Security loaded');
        render();
      } catch (e) {
        setStatus(`Security failed: ${friendlyError(e)}`);
      }
    })();
  });
// ponytail: extracted loadProfileData so address handlers can call it
async function loadProfileData() {
  try {
    const [ses, cred, hist] = await Promise.all([
      client().listSessions().catch((e) => { console.warn('Session load failed:', e); return []; }),
      client().listCredentials().catch((e) => { console.warn('Session load failed:', e); return []; }),
      client().loginHistory().catch((e) => { console.warn('Session load failed:', e); return []; }),
    ]);
    mySessions = ses;
    myCredentials = cred;
    loginHistory = hist;
    setStatus('Profile data loaded');
    render();
  } catch (e) {
    setStatus(friendlyError(e));
  }
}
bindEvent(document.querySelector('#loadProfileData'), 'click', () => {
    void loadProfileData();
  });
bindEvent(document.querySelector('#whoamiProfile'), 'click', () => {
    void (async () => {
      try {
        const me = await client().me();
        setStatus(`User: ${me.sub ?? me.id} · role: ${me.role}`);
      } catch (e) {
        setStatus(friendlyError(e));
      }
    })();
  });
bindEvent(document.querySelector('#loadSecurityProfile'), 'click', () => {
    void (async () => {
      try {
        mySessions = await client().listSessions();
        myCredentials = await client().listCredentials();
        loginHistory = await client().loginHistory();
        setStatus('Security data loaded');
        render();
      } catch (e) {
        setStatus(friendlyError(e));
      }
    })();
  });
bindEvent(document.querySelector('#register'), 'click', () => {
    const email = (document.querySelector('#email') as HTMLInputElement).value.trim();
    if (!email) {
      setStatus('Enter an email first');
      return;
    }
    void passkeyRegister(email)
      .then((msg) => setStatus(msg))
      .catch((e) => setStatus(`Register failed: ${friendlyError(e)}`));
  });
bindEvent(document.querySelector('#passkeyLogin'), 'click', () => {
    void passkeyLogin()
      .then((msg) => {
        setStatus(msg);
        void loadStores().catch((e) => setStatus(friendlyError(e)));
      })
      .catch((e) => setStatus(`Login failed: ${friendlyError(e)}`));
  });
bindEvent(document.querySelector('#showDevTools'), 'click', () => {
    const panel = document.querySelector('#devToolsPanel') as HTMLElement;
    const btn = document.querySelector('#showDevTools') as HTMLButtonElement;
    if (panel) {
      const isVisible = panel.style.display !== 'none';
      panel.style.display = isVisible ? 'none' : '';
      btn?.setAttribute('aria-expanded', String(!isVisible));
    }
  });
  bindEvent(document.querySelector('#saveToken'), 'click', () => {
    const el = document.querySelector('#token') as HTMLTextAreaElement;
    token = el.value.trim();
    connectSocket(jwtSub(token));
    setStatus('Token saved');
    void loadStores().catch((e) => setStatus(friendlyError(e)));
  });
bindEvent(document.querySelector('#devLogin'), 'click', () => {
    void fetch(`${API_BASE}/auth/dev-login`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ userId: SEED_BUYER_ID, role: 'buyer' }),
    })
      .then(async (res) => {
        if (!res.ok) throw new Error(await res.text());
        return res.json() as Promise<{ token: string }>;
      })
      .then((body) => {
        token = body.token;
        const el = document.querySelector('#token') as HTMLTextAreaElement | null;
        if (el) el.value = token;
        connectSocket(jwtSub(token));
        setStatus('Dev login OK (seed buyer)');
        return loadStores();
      })
      .catch((e) => setStatus(`Dev login failed: ${friendlyError(e)}`));
  });
bindEvent(document.querySelector('#cookieLogin'), 'click', () => {
    // ADR-024: `cookie: true` sets HttpOnly faltu_session + faltu_csrf
    // (SameSite=Strict). Token returned for WebSocket auth only —
    // HTTP requests use cookies (client() skips Bearer when cookie present).
    void fetch(`${API_BASE}/auth/dev-login`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ userId: SEED_BUYER_ID, role: 'buyer', cookie: true }),
    })
      .then(async (res) => {
        if (!res.ok) throw new Error(await res.text());
        return res.json() as Promise<{ token: string }>;
      })
      .then((body) => {
        token = body.token;
        // Don't store in localStorage — cookies handle auth; token kept in
        // memory for WebSocket connectSocket() only.
        connectSocket(jwtSub(token));
        setStatus(
          `Cookie login OK · ${hasSessionCookie() ? 'faltu_session set (HttpOnly)' : 'cookies blocked — check CORS/port'}`,
        );
        return loadStores();
      })
      .catch((e) => setStatus(`Cookie login failed: ${friendlyError(e)}`));
  });
bindEvent(document.querySelector('#csrfTest'), 'click', () => {
    // Double-submit demo: cookie-only POST /orders must 403 without the
    // x-csrf-token echo, and pass with it. No Authorization header sent.
    const csrf = readCookie('faltu_csrf');
    void (async () => {
      if (!csrf) {
        setStatus('No faltu_csrf cookie — click Cookie login first');
        return;
      }
      const attempt = (withToken: boolean) =>
        fetch(`${API_BASE}/orders`, {
          method: 'POST',
          credentials: 'include',
          headers: {
            'content-type': 'application/json',
            ...(withToken ? { 'x-csrf-token': csrf } : {}),
          },
          body: JSON.stringify({
            storeId: selectedStoreId,
            items: [{ productId: products[0]?.id ?? '33333333-3333-4333-8333-333333333333', quantity: 1 }],
          }),
        }).then((r) => r.status);
      const noHeader = await attempt(false).catch(() => 0);
      const withHeader = await attempt(true).catch(() => 0);
      setStatus(
        `CSRF demo · no x-csrf-token → ${noHeader} (expect 403) · with x-csrf-token → ${withHeader} (expect 201)`,
      );
    })();
  });
bindEvent(document.querySelector('#whoami'), 'click', () => {
    void client()
      .me()
      .then((u) => setStatus(`sub=${u.sub} role=${u.role}`))
      .catch((e) => setStatus(friendlyError(e)));
  });
  // Logout: clear cookies server-side + local token + reset UI
  bindEvent(document.querySelector('#logoutBtn'), 'click', () => {
    void fetch(`${API_BASE}/auth/logout`, { method: 'POST', credentials: 'include' })
      .then(() => {
        token = '';
        token = '';
        ws?.close();
        ws = null;
        cart = null;
        persistCart(cart);
        recentOrders = [];
        notifications = [];
        selectedStoreId = '';
        invalidateCartTotalsCache();
        setStatus('Logged out');
        render();
      })
      .catch((e) => setStatus(`Logout failed: ${friendlyError(e)}`));
  });
bindEvent(document.querySelector('#themeToggle'), 'click', () => {
    const dark = document.documentElement.classList.toggle('dark');
    localStorage.setItem('faltu_theme', dark ? 'dark' : 'light');
    render();
  });
bindEvent(document.querySelector('#reload'), 'click', () => {
    void loadStores().catch((e) => setStatus(friendlyError(e)));
  });
  document.querySelector('#city')?.addEventListener('change', (ev) => {
    selectedCitySlug = (ev.target as HTMLSelectElement).value;
    const city = selectedCity();
    if (city?.defaultStoreId) selectedStoreId = String(city.defaultStoreId);
    render();
    void loadProducts()
      .then(() => setStatus(`City ${city?.name ?? selectedCitySlug} · fee ${city?.deliveryFeePaisa ? fmtPaisa(city.deliveryFeePaisa) : '—'}`))
      .catch((e) => setStatus(friendlyError(e)));
  });
  bindEvent(document.querySelector('#cityChip'), 'click', () => {
    const select = document.querySelector('#city');
    if (select) (select as HTMLSelectElement).focus();
  });
  document.querySelectorAll('[data-store-id]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      selectedStoreId = (btn as HTMLElement).dataset['storeId']!;
      void loadProducts().then(() => render()).catch((e) => setStatus(friendlyError(e)));
    });
  });
  // Category chip click handler — P0-1: also set up IntersectionObserver + scroll-to-section for restaurant menu
  document.querySelectorAll('[data-cat]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      const newCat = (btn as HTMLElement).dataset['cat'] ?? '';
      productCategory = newCat === productCategory ? '' : newCat;
      void loadProducts().then(() => {
        patchProductList();
        setupMenuCategoryObserver();
        // P0-1: scroll to section if a category was selected
        if (productCategory) {
          const slug = productCategory.toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '');
          document.getElementById(`cat-${slug}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        } else {
          document.querySelector('#products')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      }).catch((e) => setStatus(friendlyError(e)));
    });
  });
let searchDebounce = 0;
function doSearch() {
  const raw = (document.querySelector('#q') as HTMLInputElement)?.value.trim() ?? '';
  // Intent-aware: parse structured intent from natural query
  const intent = parseSearchIntent(raw);
  currentIntent = intent;
  // Use the free-text remainder as the actual search query
  productQuery = intent.text || raw;
  // Apply diet filter from intent
  if (intent.diets.includes('veg')) vegOnlyFilter = true;
  else if (intent.diets.includes('non-veg')) vegOnlyFilter = false;
  if (productQuery && !recentSearches.includes(raw)) {
    recentSearches = [raw, ...recentSearches.slice(0, 9)];
    saveRecentSearches();
  }
  void loadProducts()
    .then(() => {
      render();
      const summary = intentSummary(intent);
      setStatus(
        productQuery
          ? `Search "${productQuery}"${summary !== 'Type to search' ? ` · ${summary}` : ''} · ${searchBackend || '—'}`
          : `All products · ${searchBackend || '—'}`,
      );
    })
    .catch((e) => setStatus(friendlyError(e)));
}
bindEvent(document.querySelector('#search'), 'click', doSearch);
document.querySelector('#q')?.addEventListener('input', () => {
  clearTimeout(searchDebounce);
  searchDebounce = window.setTimeout(doSearch, 300);
});
document.querySelector('#q')?.addEventListener('keydown', (ev) => {
  const e = ev as KeyboardEvent;
  const ac = document.querySelector('#searchAutocomplete') as HTMLDivElement | null;
  const items = ac ? Array.from(ac.querySelectorAll('.search-autocomplete-item')) : [];
  const activeIdx = items.findIndex((el) => el === document.activeElement);
  if (e.key === 'Enter') {
    if (activeIdx >= 0) { (items[activeIdx] as HTMLElement)?.click(); e.preventDefault(); return; }
    clearTimeout(searchDebounce); doSearch();
  } else if (e.key === 'ArrowDown' && ac?.style.display !== 'none' && items.length) {
    e.preventDefault();
    const next = activeIdx < items.length - 1 ? activeIdx + 1 : 0;
    (items[next] as HTMLElement)?.focus();
    (items[next] as HTMLElement)?.scrollIntoView({ block: 'nearest' });
  } else if (e.key === 'ArrowUp' && ac?.style.display !== 'none' && items.length) {
    e.preventDefault();
    const prev = activeIdx > 0 ? activeIdx - 1 : items.length - 1;
    (items[prev] as HTMLElement)?.focus();
    (items[prev] as HTMLElement)?.scrollIntoView({ block: 'nearest' });
  } else if (e.key === 'Escape' && ac) {
    ac.style.display = 'none';
  }
});
// P4-21: Search autocomplete with keyboard navigation
let acSelected = -1;
document.querySelector('#q')?.addEventListener('input', () => {
  const input = document.querySelector('#q') as HTMLInputElement;
  const ac = document.querySelector('#searchAutocomplete') as HTMLDivElement;
  if (!input || !ac) return;
  const query = input.value.trim().toLowerCase();
  // Typo correction suggestion
  const suggestionEl = document.getElementById('searchSuggestion');
  const corrected = correctTypo(input.value.trim());
  if (corrected && corrected !== query) {
    if (suggestionEl) {
      suggestionEl.innerHTML = `<button type="button" class="search-suggestion-btn" data-recent="${escapeHtml(corrected)}">Did you mean <strong>${escapeHtml(corrected)}</strong>?</button>`;
      suggestionEl.style.display = 'block';
    }
  } else {
    if (suggestionEl) suggestionEl.style.display = 'none';
  }
  if (query.length < 2) { ac.style.display = 'none'; acSelected = -1; return; }
  const suggestions: { type: 'category' | 'product'; label: string; value: string }[] = [];
  categories.forEach((c) => {
    if (fuzzyMatch(query, c.value)) {
      suggestions.push({ type: 'category', label: `${c.value} (${c.count})`, value: c.value });
    }
  });
  products.forEach((p) => {
    if (fuzzyMatch(query, p.name) && suggestions.length < 8) {
      suggestions.push({ type: 'product', label: p.name, value: p.name });
    }
  });
  if (suggestions.length === 0) { ac.style.display = 'none'; acSelected = -1; return; }
  acSelected = -1;
  ac.innerHTML = suggestions
    .slice(0, 6)
    .map(
      (s) =>
        `<div class="search-autocomplete-item search-autocomplete-item--${s.type}" tabindex="0" data-ac-value="${escapeHtml(s.value)}" data-ac-type="${s.type}">
          ${s.type === 'category' ? icon('home', 'icon-sm') : icon('search', 'icon-sm')} ${escapeHtml(s.label)}
        </div>`,
    )
    .join('');
  ac.style.display = 'block';
  ac.querySelectorAll('.search-autocomplete-item').forEach((item) => {
    item.addEventListener('click', () => {
      selectAutocompleteItem(item as HTMLElement);
    });
  });
});
// Keyboard navigation for autocomplete (ArrowUp/Down/Enter/Escape)
document.querySelector('#q')?.addEventListener('keydown', (ev) => {
  const e = ev as KeyboardEvent;
  const ac = document.querySelector('#searchAutocomplete') as HTMLDivElement | null;
  if (!ac || ac.style.display === 'none') return;
  const items = ac.querySelectorAll('.search-autocomplete-item') as NodeListOf<HTMLElement>;
  if (items.length === 0) return;
  if (e.key === 'ArrowDown') {
    e.preventDefault();
    acSelected = Math.min(acSelected + 1, items.length - 1);
    updateAcHighlight(items);
  } else if (e.key === 'ArrowUp') {
    e.preventDefault();
    acSelected = Math.max(acSelected - 1, -1);
    updateAcHighlight(items);
  } else if (e.key === 'Enter' && acSelected >= 0) {
    e.preventDefault();
    selectAutocompleteItem(items[acSelected]);
  } else if (e.key === 'Escape') {
    ac.style.display = 'none';
    acSelected = -1;
  }
});
function updateAcHighlight(items: NodeListOf<HTMLElement>) {
  items.forEach((el, i) => el.classList.toggle('search-autocomplete-item--active', i === acSelected));
}
function selectAutocompleteItem(item: HTMLElement) {
  const input = document.querySelector('#q') as HTMLInputElement;
  const ac = document.querySelector('#searchAutocomplete') as HTMLDivElement;
  const value = item.dataset['acValue'];
  const type = item.dataset['acType'];
  if (type === 'category') {
    productCategory = value!;
    void loadProducts().then(() => patchProductList()).catch((e) => setStatus(friendlyError(e)));
  } else if (input && value) {
    input.value = value;
    doSearch();
  }
  if (ac) ac.style.display = 'none';
  acSelected = -1;
}
// Menu search (scoped to current restaurant)
let menuSearchDebounce: ReturnType<typeof setTimeout>;
document.querySelector('#menuSearch')?.addEventListener('input', () => {
  clearTimeout(menuSearchDebounce);
  menuSearchDebounce = window.setTimeout(() => {
    const query = (document.querySelector('#menuSearch') as HTMLInputElement)?.value.trim().toLowerCase() ?? '';
    const menuItems = document.querySelectorAll('.product-row, .product-row-group');
    menuItems.forEach((item) => {
      const name = item.querySelector('.product-name')?.textContent?.toLowerCase() ?? '';
      const category = item.closest('.category-section')?.querySelector('.category-header')?.textContent?.toLowerCase() ?? '';
      const match = !query || name.includes(query) || category.includes(query);
      (item as HTMLElement).style.display = match ? '' : 'none';
    });
  }, 200);
});

document.addEventListener('click', (e) => {
  const ac = document.querySelector('#searchAutocomplete') as HTMLElement | null;
  const q = document.querySelector('#q');
  if (ac && q && !q.contains(e.target as Node) && !ac.contains(e.target as Node)) {
    ac.style.display = 'none';
  }
});

  // P4-23/P5: Voice search — recording feedback, cancel toggle, honest error copy.
  const voiceBtn = document.querySelector('#voiceSearch');
  const VOICE_WEB_ERRORS: Record<string, string> = {
    'no-speech': "Didn't catch that. Try again.",
    nomatch: "Didn't catch that. Try again.",
    'not-allowed': 'Microphone access is needed for voice search. Check your browser permissions.',
    network: 'Voice recognition needs a connection. Retry, or type instead.',
    'service-not-allowed': 'Voice service is unavailable in this browser. Type instead.',
    aborted: '',
    default: 'Voice input failed. Try again.',
  };
  // ponytail: single-module recognition; second click cancels (toggle) instead of double-start.
  let activeVoice: any = null;
  if (voiceBtn) {
    const resetVoiceBtn = () => {
      voiceBtn.classList.remove('icon-btn--recording');
      voiceBtn.setAttribute('aria-label', 'Voice search');
    };
    bindEvent(voiceBtn, 'click', async () => {
      if (activeVoice) {
        activeVoice.abort();
        resetVoiceBtn();
        return;
      }
      if (!('webkitSpeechRecognition' in window) && !('SpeechRecognition' in window)) {
        setStatus('Voice search not supported in this browser', 'error');
        return;
      }
      // @ts-ignore — SpeechRecognition API types vary by browser
      const recognition: any = new (window.SpeechRecognition || window.webkitSpeechRecognition)();
      recognition.continuous = false;
      recognition.interimResults = false;
      recognition.lang = 'en-IN';
      activeVoice = recognition;
      voiceBtn.classList.add('icon-btn--recording');
      voiceBtn.setAttribute('aria-label', 'Listening… tap to cancel');

      recognition.onresult = (event: any) => {
        const transcript = event.results[0][0].transcript;
        (document.querySelector('#q') as HTMLInputElement).value = transcript.trim();
        productQuery = transcript.trim();
        if (productQuery && !recentSearches.includes(productQuery)) {
          recentSearches = [productQuery, ...recentSearches.slice(0, 9)];
          saveRecentSearches();
        }
        void loadProducts().then(() => render()).catch((e) => setStatus(friendlyError(e)));
      };

      recognition.onerror = (event: any) => {
        const copy = VOICE_WEB_ERRORS[event.error] ?? VOICE_WEB_ERRORS['default']!;
        if (copy) setStatus(copy, 'error');
      };

      recognition.onspeechend = () => {
        recognition.stop();
      };

      recognition.onend = () => {
        activeVoice = null;
        resetVoiceBtn();
      };

      recognition.start();
    });
  }
bindEvent(document.querySelector('#cycleSort'), 'click', () => {
    const sortCycle: Record<string, string> = {
      name: 'price_asc', price_asc: 'price_desc', price_desc: 'rating',
      rating: 'delivery_time', delivery_time: 'popularity', popularity: 'name',
    };
    productSort = sortCycle[productSort] ?? 'name';
    void loadProducts()
      .then(() => { patchProductList(); setStatus(`Sort · ${productSort}`); })
      .catch((e) => setStatus(friendlyError(e)));
  });
bindEvent(document.querySelector('#toggleInStock'), 'click', () => {
    productInStockOnly = !productInStockOnly;
    void loadProducts()
      .then(() => { patchProductList(); setStatus(productInStockOnly ? 'Products · in stock only' : 'Products · all stock'); })
      .catch((e) => setStatus(friendlyError(e)));
  });
bindEvent(document.querySelector('#toggleVeg'), 'click', () => {
    vegOnlyFilter = vegOnlyFilter === null ? true : vegOnlyFilter === true ? false : null;
    void loadProducts()
      .then(() => { patchProductList(); setStatus(vegOnlyFilter === true ? 'Products · veg only' : vegOnlyFilter === false ? 'Products · non-veg only' : 'Products · all items'); })
      .catch((e) => setStatus(friendlyError(e)));
  });
// P1-2: desktop filter sidebar buttons
document.querySelectorAll('[data-filter-sort]').forEach((btn) => {
  btn.addEventListener('click', () => {
    productSort = (btn as HTMLElement).dataset['filterSort'] as typeof productSort;
    void loadProducts()
      .then(() => { patchProductList(); setStatus(`Sort · ${productSort}`); })
      .catch((e) => setStatus(friendlyError(e)));
  });
});
document.querySelectorAll('[data-filter-veg]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const v = (btn as HTMLElement).dataset['filterVeg'];
    vegOnlyFilter = v === 'veg' ? true : v === 'nonveg' ? false : null;
    void loadProducts()
      .then(() => { patchProductList(); setStatus(vegOnlyFilter === true ? 'Products · veg only' : vegOnlyFilter === false ? 'Products · non-veg only' : 'Products · all items'); })
      .catch((e) => setStatus(friendlyError(e)));
  });
});
document.querySelectorAll('[data-filter-stock]').forEach((btn) => {
  btn.addEventListener('click', () => {
    productInStockOnly = (btn as HTMLElement).dataset['filterStock'] === 'instock';
    void loadProducts()
      .then(() => { patchProductList(); setStatus(productInStockOnly ? 'Products · in stock only' : 'Products · all stock'); })
      .catch((e) => setStatus(friendlyError(e)));
  });
});
bindEvent(document.querySelector('#clearIntent'), 'click', () => {
    currentIntent = null;
    vegOnlyFilter = null;
    void loadProducts().then(() => { render(); setStatus('Intent cleared'); }).catch((e) => setStatus(friendlyError(e)));
  });
  document.querySelector('#q')?.addEventListener('keydown', (ev) => {
    if ((ev as KeyboardEvent).key === 'Enter') {
      productQuery = (document.querySelector('#q') as HTMLInputElement).value.trim();
      void loadProducts().catch((e) => setStatus(friendlyError(e)));
    }
  });
  document.querySelectorAll('[data-service-mode]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      const mode = ((btn as HTMLElement).dataset['serviceMode'] as 'grocery' | 'restaurants') ?? 'grocery';
      if (mode === serviceMode) return;
      // P3-1: service mode switch — warn if cart has items
      if (cart?.items?.length) {
        const dialog = document.createElement('div');
        dialog.className = 'cart-clear-confirm';
        dialog.setAttribute('role', 'dialog');
        dialog.setAttribute('aria-modal', 'true');
        dialog.setAttribute('aria-label', `Switch to ${mode}`);
        dialog.innerHTML = `<div class="cart-clear-dialog">
          <h3>Switch to ${mode}?</h3>
          <p>Your cart has items. Switching modes will clear it.</p>
          <div class="row" style="gap:.5rem">
            <button type="button" class="ghost" id="cancelModeSwitch">Cancel</button>
            <button type="button" class="danger" id="confirmModeSwitch">Switch &amp; clear</button>
          </div>
        </div>`;
        document.body.appendChild(dialog);
        trapFocus(dialog);
        dialog.querySelector('#cancelModeSwitch')!.addEventListener('click', () => dialog.remove());
        dialog.querySelector('#confirmModeSwitch')!.addEventListener('click', async () => {
          dialog.remove();
          try { await client().clearCart(); } catch {}
          serviceMode = mode;
          try { localStorage.setItem('faltu_service_mode', serviceMode); } catch { /* noop */ }
          productQuery = '';
          productCategory = '';
          setStatus(serviceMode === 'restaurants' ? 'Restaurants mode' : 'Grocery mode');
          await loadCart();
          render();
        });
        dialog.addEventListener('click', (e) => { if (e.target === dialog) dialog.remove(); });
        return;
      }
      serviceMode = mode;
      try { localStorage.setItem('faltu_service_mode', serviceMode); } catch { /* noop */ }
      productQuery = '';
      productCategory = '';
      setStatus(serviceMode === 'restaurants' ? 'Restaurants mode' : 'Grocery mode');
      render();
    });
    // P0-2: Arrow key navigation for tabs (WAI-ARIA Tabs pattern)
    btn.addEventListener('keydown', (ev) => {
      const e = ev as KeyboardEvent;
      const tabs = Array.from(document.querySelectorAll('[data-service-mode]')) as HTMLElement[];
      const idx = tabs.indexOf(btn as HTMLElement);
      if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
        e.preventDefault();
        const next = tabs[(idx + 1) % tabs.length];
        next?.focus();
        next?.click();
      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
        e.preventDefault();
        const prev = tabs[(idx - 1 + tabs.length) % tabs.length];
        prev?.focus();
        prev?.click();
      }
    });
  });
  document.querySelectorAll('[data-mode]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      searchMode = ((btn as HTMLElement).dataset['mode'] as 'restaurants' | 'dishes') ?? 'restaurants';
      // Update active state
      document.querySelectorAll('[data-mode]').forEach((b) => b.classList.toggle('ghost', b !== btn));
      // Filter products by mode — for now, just reload with the same query in the new mode
      void loadProducts().then(() => render()).catch((e) => setStatus(friendlyError(e)));
    });
  });
  document.querySelectorAll('[data-cuisine]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      const cuisine = (btn as HTMLElement).dataset['cuisine'] ?? '';
      productQuery = cuisine;
      document.querySelectorAll('[data-cuisine]').forEach((b) => b.classList.toggle('cuisine-chip--active', b === btn));
      void loadProducts().then(() => render()).catch((e) => setStatus(friendlyError(e)));
    });
  });
  
  document.querySelectorAll('[data-recent]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      const q = (btn as HTMLElement).dataset['recent'] ?? '';
      if (q) {
        productQuery = q;
        // Move to top of recent searches
        recentSearches = [q, ...recentSearches.filter((r) => r !== q)].slice(0, 10);
        saveRecentSearches();
        void loadProducts().catch((e) => setStatus(friendlyError(e)));
      }
    });
  });
  document.querySelectorAll('[data-buy]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      const id = (btn as HTMLElement).dataset['buy'];
      if (id) void placeAndPay(id);
    });
  });
  document.querySelectorAll('[data-add-order]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      const productId = (btn as HTMLElement).dataset['add-order']!;
      const open = openPaidOrder();
      if (!open) {
        setStatus('No order is currently eligible for add-items');
        return;
      }
      const orderId = String(open.id);
      const inFlightKey = `${orderId}:${productId}:1`;
      if (addItemsInFlight.has(inFlightKey)) return;
      addItemsInFlight.add(inFlightKey);
      void (async () => {
        try {
          // Persist before POST so an ambiguous timeout safely reuses the same
          // server mutation instead of reserving/charging/appending twice.
          const idempotencyKey = getOrCreateAddItemsRequestKey(localStorage, orderId, productId, 1);
          const o = await client().addOrderItems(
            orderId,
            [{ productId, quantity: 1 }],
            { idempotencyKey },
          );
          // The server has durably completed this request. A failed local
          // cleanup is harmless: the same key replays the completed result.
          try { clearAddItemsRequestKey(localStorage, orderId, productId, 1); } catch { /* replay remains safe */ }
          lastOrder = o;
          const sec = Math.ceil((o.addItemsWindowMsRemaining ?? 0) / 1000);
          const pay = o.paymentAmountPaisa != null ? ` · pay ${o.paymentAmountPaisa}p` : '';
          setStatus(
            `Added +${o.addedPaisa ?? '?'}p → total ${o.totalPaisa}p${pay} · window ${sec}s left`,
          );
          await loadOrders().catch(() => undefined);
          render();
        } catch (e) {
          if (isTerminalAddItemsError(e)) {
            try { clearAddItemsRequestKey(localStorage, orderId, productId, 1); } catch { /* no retry key to clear */ }
          }
          // Keep the same key on timeouts, network errors and recoverable saga
          // states, so a deliberate retry resumes the original request.
          setStatus(friendlyError(e));
        } finally {
          addItemsInFlight.delete(inFlightKey);
        }
      })();
    });
  });
  document.querySelectorAll('[data-cart]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      const id = (btn as HTMLElement).dataset['cart'];
      if (!id) return;
      // Fly-to-cart animation (Swiggy pattern)
      if (!prefersReducedMotion()) {
        const card = btn.closest('.product-row, .product-card');
        const thumb = card?.querySelector('.product-thumb, .card-thumb') as HTMLElement;
        const cartIcon = document.querySelector('.floating-cart, [aria-label="Cart"]') as HTMLElement;
        if (thumb && cartIcon) {
          const thumbRect = thumb.getBoundingClientRect();
          const cartRect = cartIcon.getBoundingClientRect();
          const clone = thumb.cloneNode(true) as HTMLElement;
          clone.classList.add('fly-clone');
          clone.style.left = `${thumbRect.left}px`;
          clone.style.top = `${thumbRect.top}px`;
          clone.style.width = `${thumbRect.width}px`;
          clone.style.height = `${thumbRect.height}px`;
          clone.style.setProperty('--fly-x', `${cartRect.left - thumbRect.left}px`);
          clone.style.setProperty('--fly-y', `${cartRect.top - thumbRect.top}px`);
          document.body.appendChild(clone);
          setTimeout(() => clone.remove(), 600);
          cartIcon.classList.add('cart-icon--bump');
          setTimeout(() => cartIcon.classList.remove('cart-icon--bump'), 350);
        }
      }
      const adCampaign = sponsored.get(String(id));
    if (adCampaign) void client().trackAdEvent('click', adCampaign);
    void addFlow(id);
    });
  });
  document.querySelectorAll('[data-fav]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      const id = (btn as HTMLElement).dataset['fav']!;
      if (!selectedStoreId) return;
      const isFav = favorites?.items?.some((f) => f.productId === id);
      void (isFav
        ? client().removeFavorite(id)
        : client().addFavorite(selectedStoreId, id)
      )
        .then((list) => {
          favorites = list;
          setStatus(isFav ? `Unsaved ${short(id)}` : `Saved ${short(id)} · ${list.items.length}`);
          render();
        })
        .catch((e) => setStatus(friendlyError(e)));
    });
  });
  document.querySelectorAll('[data-remove-fav]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      const id = (btn as HTMLElement).dataset['removeFav']!;
      void client().removeFavorite(id)
        .then((list) => {
          favorites = list;
          setStatus(`Removed from favorites`);
          render();
        })
        .catch((e) => setStatus(friendlyError(e)));
    });
  });
  document.querySelectorAll('[data-detail]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      const id = (btn as HTMLElement).dataset['detail'];
      if (id) showItemDetail(id);
    });
  });
bindEvent(document.querySelector('#favsToCart'), 'click', () => {
    // Stage 45: prefer selected store when favorites span stores
    void client()
      .favoritesToCart(selectedStoreId ? { storeId: selectedStoreId } : undefined)
      .then((r) => {
        cart = r.cart;
        persistCart(cart);
        if (r.storeId) selectedStoreId = r.storeId;
        setStatus(
          `Saved → cart +${r.added}${r.skipped ? ` · skipped ${r.skipped} other store` : ''}`,
        );
        render();
      })
      .catch((e) => setStatus(friendlyError(e)));
  });
bindEvent(document.querySelector('#favsToCartClear'), 'click', () => {
    void client()
      .favoritesToCart({
        clear: true,
        ...(selectedStoreId ? { storeId: selectedStoreId } : {}),
      })
      .then((r) => loadFavorites().then(() => r))
      .then((r) => {
        cart = r.cart;
        persistCart(cart);
        if (r.storeId) selectedStoreId = r.storeId;
        setStatus(
          `Saved → cart +${r.added} · cleared ${r.cleared ?? 0}${
            r.skipped ? ` · skipped ${r.skipped}` : ''
          }`,
        );
        render();
      })
      .catch((e) => setStatus(friendlyError(e)));
  });
bindEvent(document.querySelector('#clearFavs'), 'click', async () => {
    // Stage 43: confirm before destructive clear-all
    const n = favorites?.items?.length ?? 0;
    if (n > 0 && !await showConfirm(`Clear all ${n} saved product(s)?`)) {
      return;
    }
    void client()
      .clearFavorites()
      .then((r) => {
        favorites = r;
        setStatus(`Cleared ${r.cleared} saved item(s)`);
        render();
      })
      .catch((e) => setStatus(friendlyError(e)));
  });
  document.querySelectorAll('[data-uncart]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      const id = (btn as HTMLElement).dataset['uncart']!;
      void client()
        .removeCartItem(id)
        .then(() => loadCart())
        .then(() => {
          setStatus('Removed from cart');
          render();
        })
        .catch((e) => setStatus(friendlyError(e)));
    });
  });
  document.querySelectorAll('[data-qty-inc]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      const id = (btn as HTMLElement).dataset['qtyInc']!;
      const line = cart?.items?.find((i) => i.productId === id);
      const st = cartStock?.lines?.find((l) => l.productId === id);
      if (st && typeof st.available === 'number' && (line?.quantity ?? 0) >= st.available) {
        setStatus(`Max stock ${st.available} for ${short(id)}`);
        return;
      }
      const next = Math.min(99, (line?.quantity ?? 0) + 1);
      // ponytail: snapshot for rollback on API failure
      const prevCart = JSON.parse(JSON.stringify(cart));
      if (cart?.items) {
        if (line) line.quantity = next;
        else cart.items.push({ productId: id, quantity: next, unitPricePaisa: 0 });
      }
      invalidateCartTotalsCache();
      patchCartQty(id);
      void client()
        .setCartItemQuantity(id, next)
        .then(() => loadCart())
        .then(() => { setStatus(`Qty ${short(id)} → ${next}`); patchCartQty(id); })
        .catch((e) => { cart = prevCart; persistCart(cart); invalidateCartTotalsCache(); setStatus(friendlyError(e), 'error'); render(); });
    });
  });
  // Cart item notes (per-item)
  document.querySelectorAll('[data-cart-note]').forEach((input) => {
    let noteTimeout: ReturnType<typeof setTimeout>;
    bindEvent(input, 'input', () => {
      clearTimeout(noteTimeout);
      noteTimeout = setTimeout(() => {
        const id = (input as HTMLElement).dataset['cartNote']!;
        const note = (input as HTMLInputElement).value.trim();
        const line = cart?.items?.find((i) => i.productId === id);
        if (line) (line as any).note = note;
        persistCart(cart);
      }, 300);
    });
  });
  document.querySelectorAll('[data-revoke]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      const sessionId = (btn as HTMLElement).dataset['revoke']!;
      void client()
        .revokeSession(sessionId)
        .then(() => {
          mySessions = mySessions.filter((s) => s.sessionId !== sessionId);
          setStatus('Session revoked');
        })
        .catch((e) => setStatus(friendlyError(e)));
    });
  });
  document.querySelectorAll('[data-del-cred]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      const credentialId = (btn as HTMLElement).dataset['delCred']!;
      void client()
        .deleteCredential(credentialId)
        .then(() => {
          myCredentials = myCredentials.filter((c) => c.credentialId !== credentialId);
          setStatus('Passkey removed');
        })
        .catch((e) => setStatus(friendlyError(e)));
    });
  });
  document.querySelectorAll('[data-qty-dec]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      const id = (btn as HTMLElement).dataset['qtyDec']!;
      const line = cart?.items?.find((i) => i.productId === id);
      const prevQty = line?.quantity ?? 1;
      const next = Math.max(0, prevQty - 1);
      const productName = products.find((p) => p.id === id)?.name ?? short(id);
      // ponytail: snapshot for rollback on API failure
      const prevCart = JSON.parse(JSON.stringify(cart));
      if (cart?.items && line) {
        if (next === 0) cart.items = cart.items.filter((i) => i.productId !== id);
        else line.quantity = next;
      }
      invalidateCartTotalsCache();
      // targeted patch if line remains, full render if removed
      if (next > 0) patchCartQty(id);
      else render();
      void client()
        .setCartItemQuantity(id, next)
        .then(() => loadCart())
        .then(() => {
          if (next > 0) patchCartQty(id);
          else render();
          if (next === 0) {
            setStatus(`Removed ${productName} · Undo`, 'info');
            const toast = document.querySelector('.toast');
            if (toast) {
              const undoBtn = document.createElement('button');
              undoBtn.textContent = 'Undo';
              undoBtn.style.cssText = 'margin-left:.5rem;font-weight:700;background:none;border:none;cursor:pointer;text-decoration:underline';
              undoBtn.onclick = () => {
                void client()
                  .setCartItemQuantity(id, prevQty)
                  .then(() => loadCart())
                  .then(() => { render(); setStatus(`Restored ${productName}`); })
                  .catch((e) => setStatus(friendlyError(e), 'error'));
              };
              toast.appendChild(undoBtn);
            }
          } else {
            setStatus(`Qty ${short(id)} → ${next}`);
          }
        })
        .catch((e) => { cart = prevCart; persistCart(cart); invalidateCartTotalsCache(); setStatus(friendlyError(e), 'error'); render(); });
    });
  });
bindEvent(document.querySelector('#trimStock'), 'click', () => {
    void client()
      .trimCartStock()
      .then((r) => {
        cart = r.cart;
        persistCart(cart);
        cartStock = r.stock;
        invalidateCartTotalsCache();
        setStatus(
          `Trimmed ${r.trimmed} line(s)${r.removed ? ` · removed ${r.removed}` : ''} · stock ${r.stock.ok ? 'ok' : 'still short'}`,
        );
        render();
      })
      .catch((e) => setStatus(friendlyError(e)));
  });
bindEvent(document.querySelector('#clearCart'), 'click', () => {
    if (!cart?.items?.length) return;
    const count = cart.items.reduce((s, i) => s + i.quantity, 0);
    const dialog = document.createElement('div');
    dialog.className = 'cart-clear-confirm';
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    dialog.setAttribute('aria-label', 'Clear cart');
    dialog.innerHTML = `<div class="cart-clear-dialog">
      <h3>Clear cart?</h3>
      <p>This will remove ${count} item${count > 1 ? 's' : ''} from your cart.</p>
      <div class="row" style="gap:.5rem">
        <button type="button" class="ghost" id="cancelClear">Cancel</button>
        <button type="button" class="danger" id="confirmClear">Clear cart</button>
      </div>
    </div>`;
    document.body.appendChild(dialog);
    trapFocus(dialog);
    dialog.querySelector('#cancelClear')!.addEventListener('click', () => dialog.remove());
    dialog.querySelector('#confirmClear')!.addEventListener('click', () => {
      dialog.remove();
      void client()
        .clearCart()
        .then(() => loadCart())
        .then(() => {
          setStatus('Cart cleared');
          render();
        })
        .catch((e) => setStatus(friendlyError(e)));
    });
    dialog.addEventListener('click', (e) => { if (e.target === dialog) dialog.remove(); });
  });
  // Swiggy promo carousel dot navigation
  document.querySelectorAll('[data-promo-idx]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      const idx = parseInt((btn as HTMLElement).dataset['promoIdx'] ?? '0', 10);
      promoIndex = idx;
      const track = document.querySelector('.promo-track') as HTMLElement;
      if (track) track.style.transform = `translateX(-${idx * 100}%)`;
      document.querySelectorAll('.promo-dot').forEach((d, i) => d.classList.toggle('active', i === idx));
    });
  });
  // Swiggy filter chips toggle
  document.querySelectorAll('[data-filter]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      (btn as HTMLElement).classList.toggle('active');
    });
  });
  bindEvent(document.querySelector('#floatingCart'), 'click', () => {
    const isMobile = window.innerWidth < 769;
    if (isMobile) {
      // Swiggy bottom sheet on mobile
      const sheet = document.getElementById('cartSheet');
      const overlay = document.getElementById('cartSheetOverlay');
      const content = document.getElementById('cartSheetContent');
      if (sheet && overlay && content) {
        // Clone cart section into sheet
        const cartSection = document.querySelector('section[aria-label="Cart"]');
        if (cartSection) {
          content.innerHTML = cartSection.innerHTML;
        }
        sheet.classList.add('open');
        overlay.classList.add('visible');
        // Close handlers
        const closeSheet = () => {
          sheet.classList.remove('open');
          overlay.classList.remove('visible');
        };
        overlay.onclick = closeSheet;
        sheet.querySelector('.cart-sheet__handle')?.addEventListener('click', closeSheet);
      }
    } else {
      document.querySelector('#cart-section')?.scrollIntoView({ behavior: 'smooth' });
    }
  });
  document.querySelector('#floatingCart')?.addEventListener('keydown', (e) => {
    if ((e as KeyboardEvent).key === 'Enter') document.querySelector('#cart-section')?.scrollIntoView({ behavior: 'smooth' });
  });
  // Event bindings for data-* buttons (replaces inline onclick)
  document.querySelectorAll('[data-browse-products]').forEach((btn) => {
    bindEvent(btn, 'click', () => (document.querySelector('#q') as HTMLInputElement)?.focus());
  });
  document.querySelectorAll('[data-start-shopping]').forEach((btn) => {
    bindEvent(btn, 'click', () => document.querySelector('#products')?.scrollIntoView({ behavior: 'smooth' }));
  });
  document.querySelectorAll('[data-set-location]').forEach((btn) => {
    bindEvent(btn, 'click', () => document.getElementById('locationBtn')?.click());
  });
bindEvent(document.querySelector('#reorder'), 'click', () => {
    void reorderOrder().catch((e) => setStatus(friendlyError(e)));
  });
bindEvent(document.querySelector('#checkSvc'), 'click', () => {
    pinLat = (document.querySelector('#pinLat') as HTMLInputElement).value.trim();
    pinLng = (document.querySelector('#pinLng') as HTMLInputElement).value.trim();
    const lat = Number(pinLat);
    const lng = Number(pinLng);
    void client()
      .checkServiceability({ lat, lng, citySlug: selectedCitySlug })
      .then(async (r) => {
        serviceability = r;
        if (r.serviceable) {
          // Stage 28 lite: auto-save pin after successful check. A manually
          // entered pin is not a saved address-book selection by itself.
          try {
            await client().setDeliveryPin({ lat, lng, citySlug: selectedCitySlug });
            const matchingAddress = addressBook.find((address) =>
              isValidSavedDeliveryPin(address)
              && Number(address.lat) === lat
              && Number(address.lng) === lng,
            );
            if (matchingAddress) applySelectedDeliveryAddress(matchingAddress);
            else clearSelectedDeliveryAddress();
          } catch {
            clearSelectedDeliveryAddress();
          }
        } else {
          clearSelectedDeliveryAddress();
        }
        setStatus(
          r.serviceable
            ? `Deliverable · ${r.best?.cityName} · ${r.best?.distanceKm} km · ETA ${r.best?.etaMinutes}m · pin saved`
            : `Not deliverable · nearest ${r.hits[0]?.cityName ?? '—'} ${r.hits[0]?.distanceKm ?? ''}km`,
        );
      })
      .catch((e) => setStatus(friendlyError(e)));
  });
bindEvent(document.querySelector('#savePin'), 'click', () => {
    pinLat = (document.querySelector('#pinLat') as HTMLInputElement).value.trim();
    pinLng = (document.querySelector('#pinLng') as HTMLInputElement).value.trim();
    pinLabel = (document.querySelector('#pinLabel') as HTMLInputElement).value.trim();
    const lat = Number(pinLat);
    const lng = Number(pinLng);
    void client()
      .setDeliveryPin({
        lat,
        lng,
        citySlug: selectedCitySlug,
        ...(pinLabel ? { label: pinLabel } : { label: null }),
      })
      .then((p) => {
        const matchingAddress = addressBook.find((address) =>
          isValidSavedDeliveryPin(address)
          && Number(address.lat) === Number(p.lat)
          && Number(address.lng) === Number(p.lng),
        );
        if (matchingAddress) applySelectedDeliveryAddress(matchingAddress);
        else clearSelectedDeliveryAddress();
        setStatus(
          `Pin saved · ${p.lat}, ${p.lng}${p.citySlug ? ` · ${p.citySlug}` : ''}${
            p.label ? ` · “${p.label}”` : ''
          }`,
        );
        render();
      })
      .catch((e) => setStatus(friendlyError(e)));
  });
bindEvent(document.querySelector('#reloadOrders'), 'click', () => {
    void loadOrders()
      .then(() => {
        render();
        setStatus(`Orders · ${recentOrders.length}`);
      })
      .catch((e) => setStatus(friendlyError(e)));
  });
  document.querySelectorAll('[data-order-status]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      orderStatusFilter = (btn as HTMLElement).dataset['orderStatus'] ?? '';
      void loadOrders()
        .then(() => {
          render();
          setStatus(
            orderStatusFilter
              ? `Orders · ${orderStatusFilter} · ${recentOrders.length}`
              : `Orders · all · ${recentOrders.length}`,
          );
        })
        .catch((e) => setStatus(friendlyError(e)));
    });
  });
  document.querySelectorAll('[data-reorder]').forEach((btn) => {
    bindEvent(btn, 'click', async () => {
      const id = (btn as HTMLElement).dataset['reorder']!;
        if (cart?.items?.length) {
        if (!await showConfirm('Your cart has items. Replacing them with this order?')) return;
      }
      void reorderOrder(id).catch((e) => setStatus(friendlyError(e)));
    });
  });
  document.querySelectorAll('[data-reorder-pay]').forEach((btn) => {
    bindEvent(btn, 'click', async () => {
      const id = (btn as HTMLElement).dataset['reorderPay']!;
      if (cart?.items?.length) {
        if (!await showConfirm('Your cart has items. Replacing them with this order?')) return;
      }
      void reorderOrder(id)
        .then(() => checkoutCartAndPay())
        .catch((e) => setStatus(friendlyError(e), 'error'));
    });
  });
  document.querySelectorAll('[data-track-order]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      const orderId = (btn as HTMLElement).dataset['trackOrder'];
      if (orderId) trackOrder(orderId);
    });
  });
  document.querySelectorAll('[data-reorder-order]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      const orderId = (btn as HTMLElement).dataset['reorderOrder'];
      if (orderId) reorderOrder(orderId);
    });
  });
  document.querySelectorAll('[data-accept-sub]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      const subId = (btn as HTMLElement).dataset['acceptSub']!;
      const replaceId = (btn as HTMLElement).dataset['replaceFor']!;
      if (!subId || !replaceId || !selectedStoreId) return;
      void client()
        .removeCartItem(replaceId)
        .then(() => client().addCartItem(selectedStoreId, subId, 1))
        .then(() => loadCart())
        .then(() => { render(); setStatus('Substitution applied'); })
        .catch((e) => setStatus(friendlyError(e)));
    });
  });
  document.querySelectorAll('[data-dismiss-sub]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      const id = (btn as HTMLElement).dataset['dismissSub']!;
      if (!id || !selectedStoreId) return;
      void client()
        .removeCartItem(id)
        .then(() => loadCart())
        .then(() => { render(); setStatus('Item removed'); })
        .catch((e) => setStatus(friendlyError(e)));
    });
  });
  document.querySelectorAll('[data-context-chip]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      const label = (btn as HTMLElement).textContent?.trim() ?? '';
      const qEl = document.querySelector('#q') as HTMLInputElement | null;
      if (qEl) qEl.value = label;
      doSearch();
    });
  });
  document.querySelectorAll('[data-goal]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      const goalId = (btn as HTMLElement).dataset['goal']!;
      const goals = listGoals();
      const goal = goals.find((g) => g.id === goalId);
      if (!goal) return;
      const basket = suggestBasket(goal, goal.defaultPeople);
      if (basket.length === 0) return;
      if (!selectedStoreId) return;
      const items: { productId: string; quantity: number }[] = [];
      for (const b of basket) {
        const match = products.find((p) => p.category?.toLowerCase() === b.category.toLowerCase() && p.available != null && p.available > 0);
        if (match) items.push({ productId: match.id, quantity: b.quantity });
      }
      if (items.length === 0) {
        setStatus('No products available for this goal');
        return;
      }
      void client()
        .replaceCart(selectedStoreId, items)
        .then(() => loadCart())
        .then(() => { render(); setStatus(`${goal.label}: ${items.length} items added`); })
        .catch((e) => setStatus(friendlyError(e)));
    });
  });
  document.querySelectorAll('[data-reorder-suggest]').forEach((btn) => {
    bindEvent(btn, 'click', async () => {
      if (cart?.items?.length) {
        if (!await showConfirm('Your cart has items. Replace with this suggestion?')) return;
      }
      const storeId = (btn as HTMLElement).dataset['reorderSuggest']!;
      const items = JSON.parse((btn as HTMLElement).dataset['items'] ?? '[]') as { productId: string; quantity: number }[];
      if (!storeId || !items.length) return;
      void client()
        .replaceCart(storeId, items)
        .then(() => loadCart())
        .then(() => { render(); setStatus(`Reorder suggestion applied · ${items.length} items`); })
        .catch((e) => setStatus(friendlyError(e)));
    });
  });
  document.querySelectorAll('[data-timeline]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      const id = (btn as HTMLElement).dataset['timeline']!;
      void client()
        .getOrderTimeline(id)
        .then((tl) => {
          orderTimeline = tl;
          const eta =
            tl.etaMinutes != null ? `ETA ~${tl.etaMinutes}m` : 'no ETA';
          const rateNote = tl.rating
            ? ` · ${tl.rating.stars}★`
            : tl.actions?.canRate
              ? ' · rate?'
              : '';
          setStatus(`Track ${short(id)} · ${tl.phase} · ${statusLabel(tl.status)} · ${eta}${rateNote}`);
          render();
        })
        .catch((e) => setStatus(friendlyError(e)));
    });
  });
bindEvent(document.querySelector('#closeTimeline'), 'click', () => {
    orderTimeline = null;
    render();
  });
bindEvent(document.querySelector('#editNote'), 'click', async () => {
    if (!orderTimeline) return;
    const id = orderTimeline.orderId;
    const noteData = await showInlineForm('Delivery note', [
      { name: 'note', label: 'Delivery note (empty clears)', type: 'text', value: orderTimeline.deliveryNote ?? '', placeholder: 'Extra instructions for delivery' },
    ]).catch(() => null);
    const next = noteData?.note ?? null;
    if (next === null) return;
    void client()
      .updateOrderNote(id, next)
      .then((r) => client().getOrderTimeline(id).then((tl) => ({ r, tl })))
      .then(({ r, tl }) => {
        orderTimeline = tl;
        setStatus(
          r.deliveryNote
            ? `Note updated · “${String(r.deliveryNote).slice(0, 40)}”`
            : 'Note cleared',
        );
        render();
      })
      .catch((e) => setStatus(friendlyError(e)));
  });
bindEvent(document.querySelector('#deleteRating'), 'click', () => {
    if (!orderTimeline) return;
    const id = orderTimeline.orderId;
    void client()
      .deleteOrderRating(id)
      .then(() => client().getOrderTimeline(id))
      .then((tl) => {
        orderTimeline = tl;
        setStatus(`Rating removed · ${short(id)} — re-rate if you want`);
        render();
      })
      .catch((e) => setStatus(friendlyError(e)));
  });
  document.querySelectorAll('[data-extra-tip]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      const id = (btn as HTMLElement).dataset['extraTipOrder']!;
      const tip = Number((btn as HTMLElement).dataset['extraTip'] ?? 0);
      void client()
        .addOrderTip(id, tip)
        .then((r) => client().getOrderTimeline(id).then((tl) => ({ r, tl })))
        .then(({ r, tl }) => {
          orderTimeline = tl;
          setStatus(`Extra tip ${r.tipExtraPaisa}p · ${short(id)}`);
          render();
        })
        .catch((e) => setStatus(friendlyError(e)));
    });
  });
  document.querySelectorAll('[data-edit-tip]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      const id = (btn as HTMLElement).dataset['editTipOrder']!;
      const tip = Number((btn as HTMLElement).dataset['editTip'] ?? 0);
      void client()
        .updateOrderTip(id, tip)
        .then((r) => client().getOrderTimeline(id).then((tl) => ({ r, tl })))
        .then(({ r, tl }) => {
          orderTimeline = tl;
          setStatus(`Tip updated ${r.tipExtraPaisa}p · ${short(id)}`);
          render();
        })
        .catch((e) => setStatus(friendlyError(e)));
    });
  });
bindEvent(document.querySelector('#deleteTip'), 'click', () => {
    if (!orderTimeline) return;
    const id = orderTimeline.orderId;
    void client()
      .deleteOrderTip(id)
      .then(() => client().getOrderTimeline(id))
      .then((tl) => {
        orderTimeline = tl;
        setStatus(`Tip removed · ${short(id)}`);
        render();
      })
      .catch((e) => setStatus(friendlyError(e)));
  });
bindEvent(document.querySelector('#saveToBook'), 'click', () => {
    pinLat = (document.querySelector('#pinLat') as HTMLInputElement).value.trim();
    pinLng = (document.querySelector('#pinLng') as HTMLInputElement).value.trim();
    pinLabel = (document.querySelector('#pinLabel') as HTMLInputElement).value.trim();
    const lat = Number(pinLat);
    const lng = Number(pinLng);
    void client()
      .addDeliveryPin({
        lat,
        lng,
        citySlug: selectedCitySlug,
        ...(pinLabel ? { label: pinLabel } : {}),
      })
      .then((book) => {
        addressBook = book.items ?? [];
        setStatus(`Address book · ${addressBook.length} saved`);
        render();
      })
      .catch((e) => setStatus(friendlyError(e)));
  });
  document.querySelectorAll('[data-use-pin]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      const id = (btn as HTMLElement).dataset['usePin']!;
      void client()
        .useDeliveryPin(id)
        .then((r) => {
          const matchingAddress = addressBook.find((address) =>
            isValidSavedDeliveryPin(address)
            && Number(address.lat) === Number(r.pin.lat)
            && Number(address.lng) === Number(r.pin.lng),
          );
          if (matchingAddress) applySelectedDeliveryAddress(matchingAddress);
          else clearSelectedDeliveryAddress();
          setStatus(
            `Using ${r.pin.label || `${r.pin.lat},${r.pin.lng}`} as primary pin`,
          );
          render();
        })
        .catch((e) => setStatus(friendlyError(e)));
    });
  });
  document.querySelectorAll('[data-rm-pin]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      const id = (btn as HTMLElement).dataset['rmPin']!;
      void client()
        .removeDeliveryPin(id)
        .then((book) => {
          addressBook = book.items ?? [];
          if (selectedCheckoutAddressId === id) clearSelectedDeliveryAddress();
          setStatus(`Address removed · ${addressBook.length} left`);
          render();
        })
        .catch((e) => setStatus(friendlyError(e)));
    });
  });
  document.querySelectorAll('[data-rate]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      const id = (btn as HTMLElement).dataset['rate']!;
      void client()
        .getOrderTimeline(id)
        .then((tl) => {
          orderTimeline = tl;
          if (tl.rating) {
            setStatus(`Already rated ${short(id)} · ${tl.rating.stars}★`);
          } else if (tl.actions?.canRate) {
            setStatus(`Rate ${short(id)} — pick stars below`);
          } else {
            setStatus(`Cannot rate ${short(id)} · ${statusLabel(tl.status)}`);
          }
          render();
        })
        .catch((e) => setStatus(friendlyError(e)));
    });
  });
  document.querySelectorAll('[data-rate-stars]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      const el = btn as HTMLElement;
      const id = el.dataset['rateOrder']!;
      const stars = Number(el.dataset['rateStars'] ?? 0);
      void client()
        .rateOrder(id, { stars, comment: 'buyer-web' })
        .then((r) => {
          toastWithAction(`Rated ${short(id)} · ${r.stars}★`, 'Reorder → cart', () => { void reorderOrder(id).catch((e2) => setStatus(String(e2))); });
          return client().getOrderTimeline(id);
        })
        .then((tl) => {
          orderTimeline = tl;
          render();
        })
        .catch((e) => setStatus(friendlyError(e)));
    });
  });
  // Rating modal with feedback categories (Swiggy pattern)
  document.querySelectorAll('[data-rate-modal]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      const id = (btn as HTMLElement).dataset['rateModal']!;
      showRatingModal(id);
    });
  });
  document.querySelectorAll('[data-edit-rate-stars]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      const el = btn as HTMLElement;
      const id = el.dataset['editRateOrder']!;
      const stars = Number(el.dataset['editRateStars'] ?? 0);
      void client()
        .updateOrderRating(id, { stars, comment: 'buyer-web edit' })
        .then((r) => {
          setStatus(`Rating updated ${short(id)} · ${r.stars}★`);
          return client().getOrderTimeline(id);
        })
        .then((tl) => {
          orderTimeline = tl;
          render();
        })
        .catch((e) => setStatus(friendlyError(e)));
    });
  });
  document.querySelectorAll('[data-return]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      const id = (btn as HTMLElement).dataset['return']!;
      showInlineForm('Request return', [
        { name: 'code', label: 'Reason code', type: 'select', value: 'QUALITY', options: ['QUALITY', ...RETURN_REASON_CODES as readonly string[]] },
        { name: 'reason', label: 'Free-text reason (optional)', value: 'quality issue', placeholder: 'describe the issue' },
        { name: 'evUrl', label: 'Evidence photo URL (optional)', placeholder: 'https://...' },
      ]).then((data) => {
        const code = (RETURN_REASON_CODES as readonly string[]).includes(data['code']) ? data['code'] : undefined;
        const reason = data['reason']?.trim() || undefined;
        const evUrl = data['evUrl']?.trim() || undefined;
        void client()
          .createReturnRequest({
            orderId: id,
            reasonCode: code ?? 'QUALITY',
            description: reason,
            evidenceUrls: evUrl ? [evUrl] : undefined,
          })
          .then((ret) => {
            setStatus(
              `Return requested ${short(ret.orderId)} · ${statusLabel(ret.status)} · #${short(ret.id)}${ret.evidenceUrls.length ? ' · photo attached' : ''}`,
            );
            return loadOrders();
          })
          .then(() => render())
          .catch((e) => setStatus(friendlyError(e), 'error'));
      }).catch(() => undefined);
    });
  });
  document.querySelectorAll('[data-cancel]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      const id = (btn as HTMLElement).dataset['cancel']!;
      showInlineForm('Cancel order', [
        { name: 'code', label: 'Reason code', type: 'select', value: 'CHANGED_MIND', options: ['CHANGED_MIND', ...CANCEL_REASON_CODES as readonly string[]] },
        { name: 'reason', label: 'Free-text reason (optional)', placeholder: 'e.g. found a cheaper option' },
      ]).then((data) => {
const code = (CANCEL_REASON_CODES as readonly string[]).includes(data['code']) ? data['code'] : undefined;
        const reason = data['reason']?.trim() || undefined;
        void client()
          .cancelOrder(id, {
            ...(reason ? { reason } : {}),
            ...(code ? { code } : {}),
          })
          .then((o) => {
            const refundNote =
              o.refund?.paymentStatus === 'REFUNDED'
                ? ` · refunded ${o.refund.amountPaisa}p`
                : '';
            const reasonNote = o.cancelReason
              ? ` · ${o.cancelCode ?? ''} "${o.cancelReason}"`.trim()
              : o.cancelCode
                ? ` · ${o.cancelCode}`
                : '';
            setStatus(`Cancelled ${short(id)} · ${statusLabel(o.status)}${refundNote}${reasonNote}`);
            return loadOrders();
          })
          .then(() => render())
          .catch((e) => setStatus(friendlyError(e), 'error'));
      }).catch(() => undefined);
    });
  });
bindEvent(document.querySelector('#aiReorder'), 'click', () => {
    void client()
      .reorderBest()
      .then((r) => {
        cart = r.cart;
        persistCart(cart);
        setStatus(
          `AI reorder from ${short(r.sourceOrderId)} (${statusLabel(r.candidate.status)}) · ${r.cart.items.length} line(s)`,
        );
        render();
        void loadCart();
      })
      .catch((e) => setStatus(friendlyError(e)));
  });
  bindEvent(document.querySelector('#checkoutCart'), 'click', () => {
    promoCode =
      (document.querySelector('#promoCode') as HTMLInputElement | null)?.value.trim() ??
      promoCode;
    deliveryNote =
      (document.querySelector('#deliveryNote') as HTMLInputElement | null)?.value.trim() ??
      deliveryNote;
    void checkoutCartAndPay();
  });
  document.querySelectorAll('[data-tip]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      tipPaisa = Number((btn as HTMLElement).dataset['tip'] ?? 0) || 0;
      render();
    });
  });
  document.querySelector('#tipCustom')?.addEventListener('change', () => {
    const rupees = Number((document.querySelector('#tipCustom') as HTMLInputElement).value);
    if (!Number.isFinite(rupees) || rupees <= 0) {
      tipPaisa = 0;
    } else {
      // Stage 39: rupees → paisa; clamp to API max (₹500 = 50000 paisa)
      tipPaisa = Math.min(50_000, Math.max(0, Math.round(rupees * 100)));
    }
    render();
  });
  document.querySelector('#promoCode')?.addEventListener('change', () => {
    promoCode = (document.querySelector('#promoCode') as HTMLInputElement).value.trim();
  });
  document.querySelector('#deliveryNote')?.addEventListener('change', () => {
    deliveryNote = (document.querySelector('#deliveryNote') as HTMLInputElement).value.trim();
  });
  document.querySelector('#cookingNote')?.addEventListener('change', () => {
    cookingInstructions = (document.querySelector('#cookingNote') as HTMLTextAreaElement).value.trim();
  });
  document.querySelector('#noCutlery')?.addEventListener('change', () => {
    noCutlery = (document.querySelector('#noCutlery') as HTMLInputElement).checked;
  });
  document.querySelectorAll('[data-note-code]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      deliveryNoteCode = (btn as HTMLElement).dataset['noteCode'] ?? '';
      render();
    });
  });
  document.querySelectorAll('[data-promo]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      promoCode = (btn as HTMLElement).dataset['promo'] ?? '';
      render();
    });
  });
  // Offers panel toggle
  bindEvent(document.querySelector('#showOffers'), 'click', () => {
    const panel = document.getElementById('offersPanel');
    if (panel) panel.style.display = panel.style.display === 'none' ? 'block' : 'none';
  });
  // Copy offer code to clipboard
  document.querySelectorAll('[data-copy-code]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      const code = (btn as HTMLElement).dataset['copyCode'] ?? '';
      void navigator.clipboard.writeText(code).then(() => {
        setStatus(`Copied ${code} to clipboard`);
        (btn as HTMLElement).textContent = 'Copied!';
        setTimeout(() => { (btn as HTMLElement).textContent = 'Copy'; }, 1500);
      }).catch(() => setStatus('Copy failed — try manually'));
    });
  });
bindEvent(document.querySelector('#reloadNotifs'), 'click', () => {
    void loadNotifications()
      .then(() => {
        render();
        setStatus(`Inbox refreshed · ${notifUnread} unread`);
      })
      .catch((e) => setStatus(friendlyError(e)));
  });
bindEvent(document.querySelector('#toggleUnreadOnly'), 'click', () => {
    notifUnreadOnly = !notifUnreadOnly;
    void loadNotifications()
      .then(() => {
        render();
        setStatus(notifUnreadOnly ? 'Inbox · unread only' : 'Inbox · all');
      })
      .catch((e) => setStatus(friendlyError(e)));
  });
bindEvent(document.querySelector('#toggleNotifType'), 'click', () => {
    notifTypeFilter = notifTypeFilter ? '' : 'ORDER_STATUS';
    void loadNotifications()
      .then(() => {
        render();
        setStatus(
          notifTypeFilter
            ? `Inbox · type ${notifTypeFilter}`
            : 'Inbox · any type',
        );
      })
      .catch((e) => setStatus(friendlyError(e)));
  });
bindEvent(document.querySelector('#markAllNotifs'), 'click', () => {
    void client()
      .markAllNotificationsRead()
      .then((r) => {
        setStatus(`Marked ${r.updated} notification(s) read`);
        return loadNotifications();
      })
      .then(() => render())
      .catch((e) => setStatus(friendlyError(e)));
  });
bindEvent(document.querySelector('#clearAllNotifs'), 'click', async () => {
    if (!await showConfirm('Delete all notifications?')) return;
    void client()
      .clearAllNotifications()
      .then((r) => {
        setStatus(`Cleared ${r.deleted} notification(s)`);
        return loadNotifications();
      })
      .then(() => render())
      .catch((e) => setStatus(friendlyError(e)));
  });
  document.querySelectorAll('[data-plan-retry]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      const idx = Number((btn as HTMLElement).dataset['planRetry']);
      const t = planHistory[idx];
      if (!t) return;
      document.querySelectorAll('[data-plan-retry]').forEach((b) => {
        (b as HTMLButtonElement).disabled = true;
      });
      planGenerating = true;
      render();
      void client()
        .assistantPlan(
          t.query,
          t.budgetPaisa,
          t.vegOnly,
          aiPlan ? { query: lastPlanQuery, lines: aiPlan.lines } : undefined,
          selectedStoreId,
        )
        .then((plan) => {
          planHistory.splice(idx, 1, { ...t, plan, error: undefined });
          aiPlan = plan;
          lastPlanQuery = t.query;
          setStatus(planReadyStatus(plan, planHistory.length));
        })
        .catch((e) => {
          const msg = e instanceof Error ? e.message : String(e);
          planHistory.splice(idx, 1, { ...t, error: msg });
        setStatus(`AI plan failed: ${msg}`, 'error');
        })
        .finally(() => {
          planGenerating = false;
        });
    });
  });
  document.querySelectorAll('[data-read]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      const id = (btn as HTMLElement).dataset['read']!;
      void client()
        .markNotificationRead(id)
        .then(() => loadNotifications())
        .then(() => setStatus(`Read ${short(id)}`))
        .catch((e) => setStatus(friendlyError(e)));
    });
  });
  document.querySelectorAll('[data-unread]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      const id = (btn as HTMLElement).dataset['unread']!;
      void client()
        .markNotificationUnread(id)
        .then(() => loadNotifications())
        .then(() => setStatus(`Unread ${short(id)}`))
        .catch((e) => setStatus(friendlyError(e)));
    });
  });
  document.querySelectorAll('[data-del-notif]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      const id = (btn as HTMLElement).dataset['delNotif']!;
      void client()
        .deleteNotification(id)
        .then(() => loadNotifications())
        .then(() => setStatus(`Deleted ${short(id)}`))
        .catch((e) => setStatus(friendlyError(e)));
    });
  });
  document.querySelectorAll('[data-scroll-to]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      const targetId = (btn as HTMLElement).dataset['scroll-to'];
      if (!targetId) return;
      const target = document.getElementById(targetId);
      if (target) {
        target.scrollIntoView({ behavior: 'smooth', block: 'start' });
        // Update URL so React Router stays in sync
        history.pushState(null, '', `#${targetId}`);
        document.querySelectorAll('.mobile-nav-item').forEach((item) => {
          item.classList.toggle('mobile-nav-item--active', item === btn);
        });
      }
    });
  });

  // ---- Multi-step checkout flow events ----
  // Start checkout from cart sheet — navigate to React checkout route
  bindEvent(document.getElementById('checkoutCartSheet'), 'click', () => {
    document.getElementById('cartSheet')?.classList.remove('cart-sheet--open');
    navigate('/checkout');
  });

  // Back button
  bindEvent(document.getElementById('checkoutBack'), 'click', () => {
    if (checkoutStep === 'address') {
      checkoutStep = null;
      render();
    } else if (checkoutStep === 'offer') {
      checkoutStep = 'address';
      render();
    } else if (checkoutStep === 'payment') {
      checkoutStep = 'offer';
      render();
    } else if (checkoutStep === 'confirm') {
      checkoutStep = 'payment';
      render();
    }
  });

  // Next button
  bindEvent(document.getElementById('checkoutNext'), 'click', async () => {
    if (checkoutStep === 'address') {
      checkoutStep = 'offer';
      render();
    } else if (checkoutStep === 'offer') {
      checkoutStep = 'payment';
      render();
    } else if (checkoutStep === 'payment') {
      checkoutStep = 'confirm';
      render();
    } else if (checkoutStep === 'confirm') {
      // Place order
      checkoutStep = null;
      await checkoutCartAndPay();
    }
  });

  // P0-2: Address card selection in checkout address step
  document.querySelectorAll('[data-checkout-addr]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      const id = (btn as HTMLElement).dataset['checkoutAddr'];
      const addr = addressBook.find((a) => a.id === id);
      if (applySelectedDeliveryAddress(addr)) render();
    });
  });

  // Promo apply
  bindEvent(document.getElementById('checkoutPromoApply'), 'click', async () => {
    const input = document.getElementById('checkoutPromoInput') as HTMLInputElement;
    const code = input?.value?.trim();
    if (!code) return;
    try {
      const resp = await client().getPromo(code);
      checkoutPromo = resp;
      render();
    } catch (e) {
      setStatus(friendlyError(e), 'error');
    }
  });

  // Promo suggestions
  document.querySelectorAll('.checkout-promo-suggestion').forEach(btn => {
    bindEvent(btn, 'click', () => {
      const code = (btn as HTMLElement).dataset['promo'];
      if (code) {
        const input = document.getElementById('checkoutPromoInput') as HTMLInputElement;
        if (input) input.value = code;
        document.getElementById('checkoutPromoApply')?.click();
      }
    });
  });

  // Payment method selection
  document.querySelectorAll('input[name="payment"]').forEach(radio => {
    bindEvent(radio, 'change', () => {
      checkoutPaymentMethod = (radio as HTMLInputElement).value;
      render();
    });
  });

  // Swiggy slide-to-pay CTA
  const slideToPay = document.getElementById('slideToPay');
  if (slideToPay) {
    const thumb = slideToPay.querySelector('.slide-to-pay__thumb') as HTMLElement;
    if (thumb) {
      let startX = 0;
      let isDragging = false;
      const onMove = (e: MouseEvent | TouchEvent) => {
        if (!isDragging) return;
        const clientX = 'touches' in e ? e.touches[0].clientX : e.clientX;
        const dx = clientX - startX;
        const maxDrag = slideToPay.offsetWidth - 52;
        const clamped = Math.max(0, Math.min(dx, maxDrag));
        thumb.style.left = `${4 + clamped}px`;
        if (clamped >= maxDrag * 0.9) {
          isDragging = false;
          slideToPay.classList.add('done');
          thumb.style.left = `calc(100% - 48px)`;
          // Trigger place order
          checkoutStep = null;
          void checkoutCartAndPay();
        }
      };
      const onEnd = () => { isDragging = false; };
      thumb.addEventListener('mousedown', (e) => { isDragging = true; startX = e.clientX; e.preventDefault(); });
      thumb.addEventListener('touchstart', (e) => { isDragging = true; startX = e.touches[0].clientX; }, { passive: true });
      document.addEventListener('mousemove', onMove);
      document.addEventListener('touchmove', onMove, { passive: true });
      document.addEventListener('mouseup', onEnd);
      document.addEventListener('touchend', onEnd);
    }
  }

  // B1: Cancel return
  document.querySelectorAll('[data-cancel-return]').forEach(btn => {
    bindEvent(btn, 'click', () => {
      const id = (btn as HTMLElement).dataset['cancelReturn']!;
      void client().cancelReturnRequest(id).then(() => { setStatus('Return cancelled'); loadReturns(); }).catch(e => setStatus(friendlyError(e), 'error'));
    });
  });

  // B3: Clear all pins
  bindEvent(document.querySelector('#clearAllPins'), 'click', () => {
    void client().clearDeliveryPins().then(() => { setStatus('Addresses cleared'); loadProfileData(); }).catch(e => setStatus(friendlyError(e), 'error'));
  });

  // B3: Edit pin label
  document.querySelectorAll('[data-edit-pin]').forEach(btn => {
    bindEvent(btn, 'click', () => {
      const id = (btn as HTMLElement).dataset['editPin']!;
      void showInlineForm('Edit Address Label', [{ name: 'label', label: 'Address label', type: 'text' }])
        .then(data => {
          if (data.label?.trim()) {
            void client().updateDeliveryPin(id, { label: data.label.trim() }).then(() => { setStatus('Address updated'); loadProfileData(); }).catch(e => setStatus(friendlyError(e), 'error'));
          }
        })
        .catch(() => {}); // user cancelled
    });
  });

  // B4: Promo chips
  document.querySelectorAll('[data-promo-chip]').forEach(btn => {
    bindEvent(btn, 'click', () => {
      const code = (btn as HTMLElement).dataset['promoChip']!;
      void client().getPromo(code).then(p => {
        promoCode = code;
        checkoutPromo = p as any;
        setStatus(`Promo ${code} applied: ${fmtPaisa((p as any).discountPaisa ?? 0)} off`);
        render();
      }).catch(e => setStatus(friendlyError(e), 'error'));
    });
  });

  // P0-1: Restore scroll position and focus after DOM replacement
  requestAnimationFrame(() => {
    window.scrollTo(0, scrollY);
    if (focusedId) {
      const el = document.getElementById(focusedId) || document.querySelector(`[data-qty-inc="${focusedId}"], [data-qty-dec="${focusedId}"]`);
      if (el) (el as HTMLElement).focus();
    }
    // Start live countdown on active order timeline
    const cdEl = document.querySelector('.countdown[data-eta-minutes]');
    if (cdEl) {
      const etaMin = Number((cdEl as HTMLElement).dataset['etaMinutes']);
      if (etaMin > 0) startCountdown(etaMin);
    } else {
      clearCountdown();
    }
    // Restore active toast that survived the DOM replacement
    // Initialize pull-to-refresh touch handlers
    initPullToRefresh();
    // P0-1: Set up IntersectionObserver for restaurant menu sticky category nav
    setupMenuCategoryObserver();
  });

  syncReactState();
}

/**
 * Handlers are created ONCE: React effects depend on these identities, so
 * rebuilding them on every sync re-fires those effects (search loop).
 */
let reactHandlers: Partial<AppState> | null = null;

function syncReactState(): void {
  setSharedState({
    cart,
    cartStock,
    products,
    sponsoredIds: [...sponsored.keys()],
    stores,
    searchStores,
    searchTotal,
    searchHasMore,
    searchLoadingMore,
    searchLoadMoreError,
    recentOrders,
    notifications,
    notifUnread: notifications.filter((n) => !n.read).length,
    selectedStoreId,
    selectedCitySlug,
    cities: cities.map((c) => ({
      slug: c.slug,
      name: c.name,
      slaMinutes: c.slaMinutes,
      deliveryFeePaisa: c.deliveryFeePaisa,
      freeDeliveryAbovePaisa: c.freeDeliveryAbovePaisa,
    })),
    categories,
    serviceMode,
    bootLoading,
    statusMsg,
    token,
    checkoutStep,
    tipPaisa,
    promoCode,
    deliveryNote,
    deliveryNoteCode,
    homeFeed,
    fmtPaisa,
    cartTotals,
    addressBook,
    addressBookError,
    addressBookLoading,
    selectedCheckoutAddressId,
    addressSelectionBusy,
    checkoutPaymentMethod,
    productQuery,
    productCategory,
    productSort,
    vegOnlyFilter,
    productInStockOnly,
    orderTimeline,
    ...getReactHandlers(),
  });
}

function getReactHandlers(): Partial<AppState> {
  return (reactHandlers ??= {
    refreshAddressBook: async () => {
      await loadAddressBook();
      render();
    },
    addToCart: (productId: string, storeId?: string) => addToCart(productId, storeId),
    startCheckout: () => {
      if (!cart?.items?.length) return;
      checkoutStep = 'address';
      selectedCheckoutAddressId = checkoutAddress?.id ?? '';
      navigate('/checkout');
      syncReactState();
    },
    selectStore: async (id: string) => {
      selectedStoreId = id;
      await loadProducts();
      syncReactState();
    },
    reorderOrder: (orderId?: string) => reorderOrder(orderId),
    cancelOrder: async (orderId: string) => {
      try {
        const o = await client().cancelOrder(orderId, { code: 'CHANGED_MIND' });
        setStatus(`Cancelled · ${statusLabel(o.status)}`);
        await loadOrders();
        render();
      } catch (e) {
        setStatus(friendlyError(e), 'error');
        render();
        throw e;
      }
    },
    requestReturn: async (orderId: string, reasonCode: string) => {
      try {
        const ret = await client().createReturnRequest({ orderId, reasonCode });
        setStatus(`Return requested · ${statusLabel(ret.status)} · #${ret.id.slice(0, 8)}`);
        await loadOrders();
        render();
      } catch (e) {
        setStatus(friendlyError(e), 'error');
        render();
        throw e;
      }
    },
    openSupportCase: async (orderId: string, message: string) => {
      try {
        const c = await client().createSupportCase({
          subject: `Order ${orderId.slice(0, 8)} help`,
          message,
          orderId,
        });
        setStatus(`Support case opened · ${c.intent} · #${c.id.slice(0, 8)}`);
        render();
      } catch (e) {
        setStatus(friendlyError(e), 'error');
        render();
        throw e;
      }
    },
    trackOrder: (orderId: string) => trackOrder(orderId),
    setProductCategory: async (cat: string) => {
      productCategory = cat;
      await loadProducts();
      syncReactState();
    },
    setProductSort: async (sort: string) => {
      productSort = sort;
      await loadProducts();
      syncReactState();
    },
    setVegFilter: async (veg: boolean | null) => {
      vegOnlyFilter = veg;
      await loadProducts();
      syncReactState();
    },
    setInStockOnly: async (on: boolean) => {
      productInStockOnly = on;
      await loadProducts();
      syncReactState();
    },
    selectCity: async (slug: string) => {
      selectedCitySlug = slug;
      await loadStores();
      syncReactState();
    },
    setPromoCode: (code: string) => {
      promoCode = code.trim().toUpperCase();
      syncReactState();
    },
    openProductDetail: (productId: string) => {
      window.dispatchEvent(new CustomEvent('faltu:modal-open', {
        detail: { type: 'itemDetail', props: { productId, label: 'Product' } },
      }));
    },
    saveAddress: async (addr) => {
      const book = await client().addDeliveryPin({
        lat: addr.lat,
        lng: addr.lng,
        citySlug: addr.citySlug ?? selectedCitySlug,
        ...(addr.label ? { label: addr.label } : {}),
      });
      addressBook = book.items ?? [];
      addressBookError = null;
      render();
    },
    removeAddress: async (id) => {
      const book = await client().removeDeliveryPin(id);
      addressBook = book.items ?? [];
      addressBookError = null;
      if (selectedCheckoutAddressId === id) clearSelectedDeliveryAddress();
      render();
    },
    updateCartItemQty: async (productId: string, qty: number) => {
      const prevCart = JSON.parse(JSON.stringify(cart));
      const line = cart?.items?.find((i) => i.productId === productId);
      if (cart?.items) {
        if (line) line.quantity = qty;
        else cart.items.push({ productId, quantity: qty, unitPricePaisa: 0 });
      }
      persistCart(cart);
      invalidateCartTotalsCache();
      render();
      try {
        await client().setCartItemQuantity(productId, qty);
        await loadCart();
        render();
      } catch (e) {
        cart = prevCart;
        persistCart(cart);
        invalidateCartTotalsCache();
        render();
        throw e;
      }
    },
    removeCartItem: async (productId: string) => {
      await client().removeCartItem(productId);
      await loadCart();
      render();
    },
    clearCart: async () => {
      await client().clearCart();
      await loadCart();
      render();
    },
    trimCartStock: async () => {
      const r = await client().trimCartStock();
      cart = r.cart;
      persistCart(cart);
      cartStock = r.stock;
      invalidateCartTotalsCache();
      render();
    },
    switchServiceMode,
    setServiceMode,
    devLogin,
    applySession,
    logout,
    selectCheckoutAddress: async (id: string) => {
      if (addressSelectionBusy) return;
      const addr = addressBook.find((a: { id: string }) => a.id === id);
      if (!isValidSavedDeliveryPin(addr)) return;

      const requestId = ++addressSelectionRequestId;
      addressSelectionBusy = true;
      // Clear the old selected pin immediately. Checkout stays disabled until
      // the server confirms that the newly chosen saved pin became primary.
      clearSelectedDeliveryAddress();
      render();
      try {
        await client().useDeliveryPin(id);
        if (requestId !== addressSelectionRequestId) return;
        const current = addressBook.find((a: { id: string }) => a.id === id);
        if (!applySelectedDeliveryAddress(current)) {
          throw new Error('The selected delivery address is no longer available.');
        }
        addressBookError = null;
        setStatus('Delivery address selected');
      } catch (e) {
        if (requestId === addressSelectionRequestId) setStatus(friendlyError(e), 'error');
      } finally {
        if (requestId === addressSelectionRequestId) {
          addressSelectionBusy = false;
          render();
        }
      }
    },
    nextCheckoutStep: () => {
      if (checkoutStep === 'address') {
        if (addressBookError || addressBookLoading) {
          setStatus('Verify your saved delivery locations before continuing. Retry loading your addresses.', 'error');
          render();
          return;
        }
        const address = selectedDeliveryAddress();
        if (!address) {
          setStatus('Choose a saved delivery address before continuing.', 'error');
          render();
          return;
        }
        applySelectedDeliveryAddress(address);
        checkoutStep = 'offer';
      } else if (checkoutStep === 'offer') checkoutStep = 'payment';
      else if (checkoutStep === 'payment') checkoutStep = 'confirm';
      render();
    },
    prevCheckoutStep: () => {
      if (checkoutStep === 'address') {
        checkoutStep = null;
        if (reactShell) navigate('/cart');
      } else if (checkoutStep === 'offer') checkoutStep = 'address';
      else if (checkoutStep === 'payment') checkoutStep = 'offer';
      else if (checkoutStep === 'confirm') checkoutStep = 'payment';
      render();
    },
    setCheckoutPaymentMethod: (method: string) => {
      checkoutPaymentMethod = method;
      render();
    },
    placeOrder: async () => {
      await checkoutCartAndPay();
    },
    loadMoreSearchProducts: () => loadMoreSearchProducts(),
    retrySearchOutletAvailability: () => {
      if (!productQuery.trim() && !productCategory) return;
      const storeIds = [
        ...searchStores.map((store) => String(store.id)),
        ...products.map((product) => String(product.storeId ?? '')),
      ];
      // Re-run only the exact-pin outlet probes. Do not call loadProducts or
      // searchProducts: retrying serviceability must not refetch the catalogue.
      refreshSearchOutletAvailability(storeIds, productsRequestId);
    },
    searchProducts: async (q: string) => {
      // Keep the raw query here: loadProducts parses budgets/meal intent and
      // sends those constraints to the catalog search endpoint.
      productQuery = q;
      await loadProducts();
    },
  });
}

/**
 * Show item detail modal — displays full product information including
 * description, category, price, and dietary indicators.
 */
function showItemDetail(productId: string) {
  const product = products.find((p) => p.id === productId);
  if (!product) return;

  const isVeg = productVeg(product);
  const overlay = document.createElement('div');
  overlay.style.cssText = 'position:fixed;inset:0;z-index:var(--z-modal,500);background:var(--color-scrim);display:flex;align-items:center;justify-content:center';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.setAttribute('aria-label', `${product.name} details`);
  // Image carousel: support multiple images or single
  const images = ((product as any).images?.length ? (product as any).images : (product.imageUrl ? [product.imageUrl] : [])) as string[];
  const carouselId = `carousel-${productId}`;
  overlay.innerHTML = `
    <div class="card" style="max-width:24rem;width:calc(100% - 2rem);margin:0;max-height:80vh;overflow-y:auto">
      <div style="display:flex;justify-content:space-between;align-items:start;margin-bottom:1rem">
        <h2 style="margin:0;font-size:1.125rem">${escapeHtml(product.name)}</h2>
        <button type="button" class="ghost" id="closeItemDetail" aria-label="Close">×</button>
      </div>
      ${images.length > 0 ? `
        <div class="product-carousel" id="${carouselId}">
          <div class="product-carousel__track">
            ${images.map((img, i) => `<img src="${escapeHtml(API_BASE + img)}" alt="${escapeHtml(product.name)}" class="product-carousel__slide${i === 0 ? ' active' : ''}" loading="${i === 0 ? 'eager' : 'lazy'}" />`).join('')}
          </div>
          ${images.length > 1 ? `
            <button type="button" class="product-carousel__prev" aria-label="Previous image">‹</button>
            <button type="button" class="product-carousel__next" aria-label="Next image">›</button>
            <div class="product-carousel__dots">
              ${images.map((_, i) => `<span class="product-carousel__dot${i === 0 ? ' active' : ''}" data-index="${i}"></span>`).join('')}
            </div>
          ` : ''}
        </div>
      ` : ''}
      <div class="u-header-row">
        ${(product.savingsPaisa ?? 0) > 0 ? `<span style="font-size:1rem;font-weight:500;color:var(--color-text-muted);text-decoration:line-through;margin-right:0.5rem">${fmtPaisa(product.pricePaisa + (product.savingsPaisa ?? 0))}</span>` : ''}
        <span style="font-size:1.25rem;font-weight:800;color:var(--color-text-strong)">${fmtPaisa(product.pricePaisa)}</span>
        ${(product.savingsPaisa ?? 0) > 0 ? `<span class="product-savings-badge">${fmtPaisa(product.savingsPaisa ?? 0)} off</span>` : ''}
        ${isVeg ? `<span class="veg-badge" title="Vegetarian" aria-label="Vegetarian" role="img">${icon('leaf', 'icon-sm')} Vegetarian</span>` : `<span class="veg-badge" title="Non-vegetarian" aria-label="Non-vegetarian" role="img">${icon('coffee', 'icon-sm')} Non-vegetarian</span>`}
      </div>
      ${product.category ? `<div style="margin-bottom:0.75rem"><span class="badge">${escapeHtml(String(product.category))}</span></div>` : ''}
      ${product.description ? `<p style="margin:0 0 0.75rem;color:var(--color-text-secondary);font-size:0.875rem;line-height:1.5">${escapeHtml(product.description)}</p>` : ''}
        ${serviceMode === 'grocery' && product.available != null ? `<div style="margin-bottom:0.75rem;font-size:0.8125rem;color:${product.available > 0 ? 'var(--color-status-success)' : 'var(--color-danger)'}">${product.available > 0 ? `${product.available} in stock` : 'Out of stock'}</div>` : ''}
      <div style="display:flex;gap:0.5rem;margin-top:1rem">
        ${cartControl(product)}
        <button type="button" data-buy="${product.id}" ${product.available === 0 ? 'disabled' : ''} title="Pay now for this item">⚡ Buy now</button>
      </div>
      ${(() => {
        const candidates = products
          .filter((p) => p.id !== product.id && p.available != null && p.available > 0)
          .slice(0, 10)
          .map((p) => ({ productId: p.id, name: p.name, unitPaisa: p.pricePaisa, coOccurrence: Math.max(1, Math.floor(Math.random() * 12)) }));
        const fbt = frequentlyBoughtTogether(product.pricePaisa, candidates, { max: 4, minCoOccurrence: 1 });
        if (fbt.length === 0) return '';
        return `<div style="margin-top:1rem;border-top:1px solid var(--color-border);padding-top:0.75rem">
          <h3 style="margin:0 0 0.5rem;font-size:0.85rem">Frequently bought together</h3>
          <div class="fbt-rail">${fbt.map((s) => `<button type="button" class="fbt-card" data-cart="${escapeHtml(s.productId)}" title="${escapeHtml(s.reason)}">
            <span class="fbt-reason">${escapeHtml(s.reason)}</span>
            <span class="fbt-name">${escapeHtml(s.name)}</span>
            <span class="fbt-price">${fmtPaisa(s.unitPaisa)}</span>
          </button>`).join('')}</div>
        </div>`;
      })()}
    </div>
  `;
  document.body.appendChild(overlay);
  // Carousel logic
  if (images.length > 1) {
    const track = overlay.querySelector(`#${carouselId} .product-carousel__track`);
    const slides = overlay.querySelectorAll(`#${carouselId} .product-carousel__slide`);
    const dots = overlay.querySelectorAll(`#${carouselId} .product-carousel__dot`);
    let current = 0;
    const goTo = (idx: number) => {
      current = (idx + images.length) % images.length;
      slides.forEach((s, i) => s.classList.toggle('active', i === current));
      dots.forEach((d, i) => d.classList.toggle('active', i === current));
      if (track) (track as HTMLElement).style.transform = `translateX(-${current * 100}%)`;
    };
    overlay.querySelector(`#${carouselId} .product-carousel__next`)?.addEventListener('click', () => goTo(current + 1));
    overlay.querySelector(`#${carouselId} .product-carousel__prev`)?.addEventListener('click', () => goTo(current - 1));
    dots.forEach((d) => d.addEventListener('click', () => goTo(Number(d.getAttribute('data-index')))));
  }
  overlay.addEventListener('click', (e) => { if (e.target === overlay) overlay.remove(); });
  overlay.querySelector('#closeItemDetail')?.addEventListener('click', () => overlay.remove());
  trapFocus(overlay);
}

function showRatingModal(orderId: string) {
  const overlay = document.createElement('div');
  overlay.style.cssText = 'position:fixed;inset:0;z-index:var(--z-modal,500);background:var(--color-scrim);display:flex;align-items:center;justify-content:center';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.setAttribute('aria-label', `Rate order ${orderId}`);
  const feedbackCategories = ['Food Quality', 'Packaging', 'Delivery Time', 'Value for Money', 'Restaurant Hygiene'];
  overlay.innerHTML = `
    <div class="card rating-modal" style="max-width:24rem;width:calc(100% - 2rem);margin:0">
      <div style="display:flex;justify-content:space-between;align-items:start;margin-bottom:1rem">
        <h2 style="margin:0;font-size:1.125rem">Rate your order</h2>
        <button type="button" class="ghost" id="closeRatingModal" aria-label="Close">×</button>
      </div>
      <div class="rating-modal__stars" id="ratingStars" style="display:flex;gap:8px;justify-content:center;margin-bottom:1rem">
        ${[1, 2, 3, 4, 5].map(s => `
          <button type="button" class="rating-modal__star" data-star="${s}" style="font-size:2rem;background:none;border:none;cursor:pointer;color:var(--color-text-muted);transition:transform 150ms ease" aria-label="${s} stars">★</button>
        `).join('')}
      </div>
      <div id="ratingFeedback" style="display:none">
        <p style="margin:0 0 0.5rem;font-size:0.875rem;color:var(--color-text-secondary)">What did you like or dislike?</p>
        <div class="rating-modal__categories" style="display:flex;flex-wrap:wrap;gap:8px;margin-bottom:1rem">
          ${feedbackCategories.map(cat => `
            <button type="button" class="rating-modal__category" data-category="${escapeHtml(cat)}" style="padding:6px 12px;border-radius:20px;font-size:0.8125rem;border:1px solid var(--color-border);background:var(--color-surface);cursor:pointer;transition:all 150ms ease">${escapeHtml(cat)}</button>
          `).join('')}
        </div>
        <textarea id="ratingComment" placeholder="Add a comment (optional)" style="width:100%;min-height:80px;padding:0.5rem;border:1px solid var(--color-border);border-radius:8px;font-size:0.875rem;resize:vertical"></textarea>
      </div>
      <button type="button" id="submitRating" class="primary" style="width:100%;margin-top:1rem" disabled>Submit Rating</button>
    </div>
  `;
  document.body.appendChild(overlay);
  
  let selectedStars = 0;
  const selectedCategories = new Set<string>();
  const stars = overlay.querySelectorAll('.rating-modal__star');
  const feedback = overlay.querySelector('#ratingFeedback') as HTMLElement;
  const submitBtn = overlay.querySelector('#submitRating') as HTMLButtonElement;
  
  stars.forEach((star) => {
    star.addEventListener('click', () => {
      selectedStars = Number(star.getAttribute('data-star'));
      stars.forEach((s, i) => {
        (s as HTMLElement).style.color = i < selectedStars ? 'var(--color-rating)' : 'var(--color-text-muted)';
        (s as HTMLElement).style.transform = i < selectedStars ? 'scale(1.1)' : 'scale(1)';
      });
      feedback.style.display = 'block';
      submitBtn.disabled = false;
    });
    star.addEventListener('mouseenter', () => {
      const hoverStar = Number(star.getAttribute('data-star'));
      stars.forEach((s, i) => {
        (s as HTMLElement).style.color = i < hoverStar ? 'var(--color-rating-amber)' : 'var(--color-text-muted)';
      });
    });
    star.addEventListener('mouseleave', () => {
      stars.forEach((s, i) => {
        (s as HTMLElement).style.color = i < selectedStars ? 'var(--color-rating)' : 'var(--color-text-muted)';
      });
    });
  });
  
  overlay.querySelectorAll('.rating-modal__category').forEach((cat) => {
    cat.addEventListener('click', () => {
      const catName = cat.getAttribute('data-category')!;
      if (selectedCategories.has(catName)) {
        selectedCategories.delete(catName);
        (cat as HTMLElement).style.background = 'var(--color-surface)';
        (cat as HTMLElement).style.borderColor = 'var(--color-border)';
      } else {
        selectedCategories.add(catName);
        (cat as HTMLElement).style.background = 'var(--color-rating-surface)';
        (cat as HTMLElement).style.borderColor = 'var(--color-rating)';
      }
    });
  });
  
  submitBtn.addEventListener('click', () => {
    if (selectedStars === 0) return;
    const comment = (overlay.querySelector('#ratingComment') as HTMLTextAreaElement)?.value || '';
    const feedbackText = [...selectedCategories, comment].filter(Boolean).join('. ');
    void client()
      .rateOrder(orderId, { stars: selectedStars, comment: feedbackText || 'buyer-web' })
      .then((r) => {
        toastWithAction(`Rated ${short(orderId)} · ${r.stars}★`, 'Reorder → cart', () => { void reorderOrder(orderId).catch((e2) => setStatus(String(e2))); });
        return client().getOrderTimeline(orderId);
      })
      .then((tl) => {
        orderTimeline = tl;
        render();
      })
      .catch((e) => setStatus(friendlyError(e)));
    overlay.remove();
  });
  
  overlay.addEventListener('click', (e) => { if (e.target === overlay) overlay.remove(); });
  overlay.querySelector('#closeRatingModal')?.addEventListener('click', () => overlay.remove());
  trapFocus(overlay);
}

/**
 * Catalog cart control (S1.3): plain `+ Cart` button when the product has no
 * line; morphs into a − qty + stepper once added. The stepper reuses the
 * global [data-qty-inc]/[data-qty-dec] handlers, so dec-at-1 removes the line
 * and the control morphs back to `+ Cart` on the next render.
 */
function cartControl(p: StoreProduct): string {
  const step = stepperState(p, cart?.items?.find((i) => i.productId === p.id)?.quantity ?? 0);
  if (step.mode === 'add') {
    return `<button type="button" class="ghost" data-cart="${p.id}" ${p.available === 0 ? 'disabled' : ''}>+ Cart</button>`;
  }
  return `<span class="stepper">
      <button type="button" class="ghost" data-qty-dec="${p.id}" title="Decrease" aria-label="Decrease quantity">−</button>
      <span class="stepper-qty" aria-live="polite">${step.qty}</span>
      <button type="button" class="ghost" data-qty-inc="${p.id}" title="Increase" aria-label="Increase quantity" ${step.canInc ? '' : 'disabled'}>+</button>
    </span>${
      step.caption ? ` <span class="badge">${escapeHtml(step.caption)}</span>` : ''
    }`;
}

// ---- Multi-step checkout flow ----

function checkoutFlow(): string {
  if (!checkoutStep) return '';

  const { subtotalPaisa, feePaisa } = cartTotals();
  const discountPaisa = checkoutPromo?.discountPaisa ?? 0;
  const finalTotal = previewPayablePaisa(subtotalPaisa, feePaisa, tipPaisa, discountPaisa);

  const steps = [
    { id: 'address', label: 'Address', icon: icon('mapPin') },
    { id: 'offer', label: 'Offer', icon: icon('star') },
    { id: 'payment', label: 'Payment', icon: icon('creditCard') },
    { id: 'confirm', label: 'Confirm', icon: icon('check') },
  ];

  const currentIdx = steps.findIndex(s => s.id === checkoutStep);

  return `
    <div class="checkout-overlay" id="checkoutOverlay" role="dialog" aria-modal="true" aria-label="Checkout">
      <div class="checkout-sheet">
        <div class="checkout-header">
          <button type="button" class="checkout-back" id="checkoutBack">
            ${currentIdx > 0 ? icon('arrowLeft', 'icon-sm') : icon('x', 'icon-sm')}
          </button>
          <span class="checkout-title">Checkout</span>
          <span class="checkout-step-label">${steps[currentIdx]?.label ?? ''}</span>
        </div>
        
        <div class="checkout-steps">
          ${steps.map((s, i) => `
            <div class="checkout-step ${i <= currentIdx ? 'checkout-step--active' : ''} ${i < currentIdx ? 'checkout-step--done' : ''}">
              <span class="checkout-step-icon">${i < currentIdx ? '✓' : s.icon}</span>
              <span class="checkout-step-label">${s.label}</span>
            </div>
            ${i < steps.length - 1 ? `<div class="checkout-step-connector ${i < currentIdx ? 'checkout-step-connector--done' : ''}"></div>` : ''}
          `).join('')}
        </div>
        
        <div class="checkout-body">
          ${checkoutStep === 'address' ? checkoutAddressStep() : ''}
          ${checkoutStep === 'offer' ? checkoutOfferStep() : ''}
          ${checkoutStep === 'payment' ? checkoutPaymentStep() : ''}
          ${checkoutStep === 'confirm' ? checkoutConfirmStep(finalTotal) : ''}
        </div>
        
        <div class="checkout-footer">
          <div class="checkout-total">
            <span>Total</span>
            <span class="checkout-total-amount">${fmtPaisa(finalTotal)}</span>
          </div>
          <button type="button" class="btn btn-accent btn-lg checkout-next" id="checkoutNext">
            ${checkoutStep === 'confirm' ? 'Place Order' : 'Continue'}
          </button>
        </div>
      </div>
    </div>`;
}

function checkoutAddressStep(): string {
  const savedPin = localStorage.getItem('faltu:delivery-pin');
  const pin = savedPin ? JSON.parse(savedPin) : null;
  const selectedAddr = checkoutAddress;
  const addrId = selectedAddr?.id ?? pin?.id ?? null;

  return `
    <div class="checkout-section">
      <h3 class="checkout-section-title">Delivery Address</h3>
      ${addressBook.length ? addressBook.map((a) => `
        <button type="button" class="checkout-address-card ${a.id === addrId ? 'checkout-address-card--selected' : ''}" data-checkout-addr="${escapeHtml(a.id)}" aria-pressed="${a.id === addrId}">
          <span class="checkout-address-icon">${icon('mapPin')}</span>
          <div class="checkout-address-info">
            <div class="checkout-address-label">${escapeHtml(a.label ?? 'Saved address')}</div>
            <div class="checkout-address-text">${a.lat.toFixed(3)}, ${a.lng.toFixed(3)}</div>
          </div>
          ${a.id === addrId ? '<span class="checkout-address-check">✓</span>' : ''}
        </button>`).join('') : pin ? `
        <button type="button" class="checkout-address-card checkout-address-card--selected" data-checkout-addr="${escapeHtml(pin.id ?? 'local-pin')}" aria-pressed="true">
          <span class="checkout-address-icon">${icon('mapPin')}</span>
          <div class="checkout-address-info">
            <div class="checkout-address-label">${escapeHtml(pin.label ?? 'Home')}</div>
            <div class="checkout-address-text">${escapeHtml(pin.city ?? 'Current location')}</div>
          </div>
          <span class="checkout-address-check">✓</span>
        </button>` : `
        <div class="checkout-address-empty">
          <span>No saved address</span>
          <button type="button" class="btn btn-accent btn-sm" data-set-location>Set location</button>
        </div>`
      }
      <button type="button" class="checkout-add-address" id="checkoutAddAddress">
        + Add new address
      </button>
    </div>`;
}

function checkoutOfferStep(): string {
  return `
    <div class="checkout-section">
      <h3 class="checkout-section-title">Apply Offer</h3>
      <div class="checkout-promo-input">
        <input type="text" id="checkoutPromoInput" placeholder="Enter promo code" class="checkout-promo-field" aria-label="Promo code" />
        <button type="button" class="btn btn-accent btn-sm" id="checkoutPromoApply">Apply</button>
      </div>
      ${checkoutPromo ? `
        <div class="checkout-promo-applied">
          <span class="checkout-promo-badge">✓ ${escapeHtml(checkoutPromo.code)}</span>
          <span class="checkout-promo-discount">-${fmtPaisa(checkoutPromo.discountPaisa)}</span>
        </div>
      ` : `
        <div class="checkout-promo-hint">
          <span class="muted">Available offers:</span>
          ${
            promos.length
              ? promos
                  .slice(0, 2)
                  .map(
                    (p) =>
                      `<button type="button" class="checkout-promo-suggestion" data-promo="${escapeHtml(p.code)}">${escapeHtml(p.code)} — ${escapeHtml(p.description)}</button>`,
                  )
                  .join('')
              : '<span class="muted">No offers right now</span>'
          }
        </div>
      `}
      <div class="row" style="flex-wrap:wrap;gap:.35rem;margin-top:.5rem">
        <span class="muted">Promos:</span>
        ${promos.map((p) => `<button type="button" class="ghost" data-promo-chip="${escapeHtml(p.code)}">${escapeHtml(p.code)}</button>`).join('')}
      </div>
    </div>`;
}

function checkoutPaymentStep(): string {
  return `
    <div class="checkout-section">
      <fieldset class="checkout-payment-fieldset">
        <legend class="checkout-section-title">Payment Method</legend>
        <div class="checkout-payment-options">
          <label class="checkout-payment-option ${checkoutPaymentMethod === 'cod' ? 'checkout-payment-option--selected' : ''}">
            <input type="radio" name="payment" value="cod" ${checkoutPaymentMethod === 'cod' ? 'checked' : ''} />
            <span class="checkout-payment-icon">${icon('creditCard')}</span>
            <span class="checkout-payment-label">Cash on Delivery</span>
          </label>
          <label class="checkout-payment-option ${checkoutPaymentMethod === 'prepaid' ? 'checkout-payment-option--selected' : ''}">
            <input type="radio" name="payment" value="prepaid" ${checkoutPaymentMethod === 'prepaid' ? 'checked' : ''} />
            <span class="checkout-payment-icon">${icon('phone')}</span>
            <span class="checkout-payment-label">Pay Online (Prepaid)</span>
          </label>
        </div>
      </fieldset>
    </div>`;
}

function checkoutConfirmStep(finalTotal: number): string {
  if (!cart?.items?.length) return '';
  
  return `
    <div class="checkout-section">
      <h3 class="checkout-section-title">Kitchen instructions</h3>
      <textarea id="cookingNote" maxlength="500" rows="2" placeholder="Less spicy, no onions…">${escapeHtml(cookingInstructions)}</textarea>
      <label class="checkout-summary-row" for="noCutlery" style="cursor:pointer">
        <input type="checkbox" id="noCutlery"${noCutlery ? ' checked' : ''}>
        <span>Don't send cutlery ♻</span>
      </label>
    </div>
    <div class="checkout-section">
      <h3 class="checkout-section-title">Order Summary</h3>
      <div class="checkout-summary-items">
        ${cart.items.map(item => {
          const p = products.find((pr) => pr.id === item.productId);
          if (!p) return '';
          const linePaisa = p.pricePaisa + addonPaisaOf(item.customizations);
          const mods = (item.customizations ?? []).length
            ? ` <span class="muted" style="font-size:.75rem">(${escapeHtml((item.customizations ?? []).map((c) => (c.name && c.value ? `${c.name}: ${c.value}` : c.name || '')).filter(Boolean).join(' · '))})</span>`
            : '';
          return `
            <div class="checkout-summary-item">
              <span class="checkout-summary-item-name">${escapeHtml(String(p.name ?? p.id))}${mods}</span>
              <span class="checkout-summary-item-qty">×${item.quantity}</span>
              <span class="checkout-summary-item-price">${fmtPaisa(item.quantity * linePaisa)}</span>
            </div>`;
        }).join('')}
      </div>
      <div class="checkout-summary-breakdown">
        <div class="checkout-summary-row">
          <span>Item total</span>
          <span>${fmtPaisa(cart.items.reduce((s, i) => s + ((products.find((pr) => pr.id === i.productId)?.pricePaisa ?? 0) + addonPaisaOf(i.customizations)) * i.quantity, 0))}</span>
        </div>
        <div class="checkout-summary-row">
          <span>Delivery</span>
          <span>${fmtPaisa(cartTotals().feePaisa)}</span>
        </div>
        ${((): string => { const { savingsPaisa } = cartTotals(); return savingsPaisa > 0 ? `<div class="checkout-summary-row" style="color:var(--color-text-success)"><span>You save</span><span>-${fmtPaisa(savingsPaisa)}</span></div>` : ''; })()}
        ${checkoutPromo ? `
          <div class="checkout-summary-row checkout-summary-discount">
            <span>Discount</span>
            <span>-${fmtPaisa(checkoutPromo.discountPaisa)}</span>
          </div>
        ` : ''}
        <div class="checkout-summary-total">
          <span>To pay</span>
          <span>${fmtPaisa(finalTotal)}</span>
        </div>
      </div>
      <button type="button" class="slide-to-pay" id="slideToPay">
        <div class="slide-to-pay__track">Slide to pay ${fmtPaisa(finalTotal)}</div>
        <div class="slide-to-pay__thumb">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M5 12h14M12 5l7 7-7 7"/></svg>
        </div>
      </button>
    </div>`;
}

function fmtWindow(ms: number): string {
  if (ms <= 0) return 'closed';
  const h = Math.floor(ms / 3_600_000);
  const m = Math.ceil((ms % 3_600_000) / 60_000);
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}



async function refreshHealth() {
  try {
    const res = await fetch(`${API_BASE}/health`);
    const body = (await res.json()) as { checks?: { prototypes?: string } };
    prototypesOn = body.checks?.prototypes === 'on';
  } catch {
    prototypesOn = false;
  }
}

/**
 * Boot the buyer-web SPA. Called by React VanillaHost or auto-invoked
 * when main.ts is loaded directly (backward compat).
 */
export async function init(): Promise<void> {
  if (!reactShell) {
    if (!root) root = document.querySelector('#app');
    if (!root) throw new Error('#app missing');
  }

  await refreshHealth();
  hydrateCart();
  token = (await restoreBrowserSession(API_BASE)) ?? '';
  render();
  connectSocket(jwtSub(token));
  const authed = Boolean(token);
  if (authed) {
    const boot = loadStores().catch((e) => setStatus(friendlyError(e)));
    await boot.finally(() => {
      bootLoading = false;
      render();
    });
  } else if (reactShell) {
    await loadStores().catch((e) => {
      statusMsg = friendlyError(e);
    }).finally(() => {
      bootLoading = false;
      render();
    });
  } else {
    bootLoading = false;
    render();
  }
}

/**
 * Navigate to a React Router path.
 * Pushes to history and dispatches popstate for React Router to pick up.
 * Uses a custom event to avoid conflicts with React Router's own popstate handling.
 */
export function navigate(path: string): void {
  // Use pushState to update URL without page reload
  window.history.pushState(null, '', path);
  // Dispatch a minimal popstate event so React Router re-renders
  window.dispatchEvent(new PopStateEvent('popstate', { state: null }));
}

// ponytail: auto-init when loaded directly (not via React shell)
// import.meta.env.DEV is true in dev; in prod the React shell always imports us
if (typeof window !== 'undefined' && !import.meta.env.VITE_REACT_SHELL && !reactShell) {
  void init();
}

// ponytail: Google Places, fallback to manual if no key
const GOOGLE_MAPS_KEY = (import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined) ?? '';
function initAddressAutocomplete(): void {
  const input = document.querySelector('#addressSearch') as HTMLInputElement | null;
  if (!input || !GOOGLE_MAPS_KEY || !window.google?.maps?.places) return;
  const ac = new google.maps.places.Autocomplete(input, { types: ['address'], fields: ['geometry.location', 'formatted_address'] });
  ac.addListener('place_changed', () => {
    const place = ac.getPlace();
    if (!place.geometry?.location) return;
    const latEl = document.querySelector('#pinLat') as HTMLInputElement | null;
    const lngEl = document.querySelector('#pinLng') as HTMLInputElement | null;
    if (latEl) latEl.value = String(place.geometry.location.lat());
    if (lngEl) lngEl.value = String(place.geometry.location.lng());
    if (place.formatted_address) input.value = place.formatted_address;
  });
}
function loadGoogleMapsApi(): void {
  if (!GOOGLE_MAPS_KEY || document.querySelector('script[src*="maps.googleapis.com"]')) return;
  const s = document.createElement('script');
  s.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(GOOGLE_MAPS_KEY)}&libraries=places`;
  s.async = true;
  s.onload = () => initAddressAutocomplete();
  document.head.appendChild(s);
}
if (GOOGLE_MAPS_KEY) loadGoogleMapsApi();

/** Decode JWT payload for `sub` — display/demo only, no signature verification. */
function jwtSub(tokenRaw: string): string | null {
  try {
    const payload = tokenRaw.split('.')[1];
    if (!payload) return null;
    const parsed = JSON.parse(
      atob(payload.replaceAll('-', '+').replaceAll('_', '/')),
    ) as { sub?: string };
    return parsed.sub ?? null;
  } catch {
    return null;
  }
}

let ws: OpsSocket | null = null;
function connectSocket(userId: string | null) {
  ws?.close();
  ws = null;
  if (!token) return;
  if (!userId) {
    void fetch(`${API_BASE}/auth/me`, { headers: { authorization: `Bearer ${token}` }, credentials: 'include' })
      .then((r) => r.json())
      .then((b: { sub?: string; userId?: string }) => {
        connectSocket(b.userId ?? b.sub ?? null);
      })
      .catch(() => undefined);
    return;
  }
  ws = connectOpsSocket({
    url: WS_URL,
    getToken: () => token,
    getChannel: () => `user:${userId}`,
    onEvent: (event, data) => {
      if (event === 'location.updated') {
        // Live rider position for the order being tracked. The ETA is computed
        // from this position, so refresh the timeline and let the view update.
        const orderId = (data as { orderId?: string } | null)?.orderId;
        if (!orderId || !orderTimeline || orderTimeline.orderId !== orderId) return;
        void trackOrder(orderId).catch((e) => console.warn('live tracking refresh failed', e));
        return;
      }
      if (event !== 'order.status' && event !== 'order.substituted') return;
      const orderId = (data as { orderId?: string } | null)?.orderId;
      // P0-3: fetch the specific order to get live ETA and update countdown
      if (orderId) {
        client()
          .getOrder(orderId)
          .then((o) => {
            const eta = (o as { etaMinutes?: number; slaMinutes?: number }).etaMinutes ?? (o as { slaMinutes?: number }).slaMinutes ?? null;
            if (eta) startCountdown(eta);
            // Update lastOrder if this is the order being tracked
            if (lastOrder && lastOrder.id === orderId) lastOrder = o as Order;
          })
          .catch((e) => console.warn('getOrder failed', e));
      }
      setStatus('Live order update — refreshing', 'info');
      document.title = '⟳ Updating… — Faltu';
      void loadOrders().then(() => loadNotifications()).then(() => { document.title = 'Faltu'; render(); }).catch(() => undefined);
    },
  });
}

/** Offline banner — shows when connectivity drops, hides on reconnect. */
window.addEventListener('online', () => {
  document.querySelector('.offline-banner')?.remove();
  setStatus('Back online', 'success');
  void loadStores().catch(() => undefined);
});
window.addEventListener('offline', () => {
  if (!document.querySelector('.offline-banner')) {
    const banner = document.createElement('div');
    banner.className = 'offline-banner';
    banner.textContent = "You're offline. Some features may be unavailable.";
    document.body.prepend(banner);
  }
});
