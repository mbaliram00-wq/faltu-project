/**
 * Minimal buyer web UI for Stage 1 API (no Expo).
 * Dev login: POST /auth/dev-login · or paste JWT from pnpm mint-token
 */
import {
  createApiClient,
  type Store,
  type StoreProduct,
  type Order,
  type Notification,
  type Cart,
  type CatalogCategoryFacet,
  type CityConfig,
  type ServiceabilityResult,
  type OrderTimeline,
  type FavoritesList,
  CANCEL_REASON_CODES,
  RETURN_REASON_CODES,
} from '@faltu/api-client';
import '../../../packages/modules/web-tokens/tokens.css';
import '../../../packages/modules/web-tokens/components.css';
import './style.css';
import {
  etaRangeLabel,
  cartAddFeedback,
  buildReorderCard,
  pickReorderSource,
  stepperState,
} from '@faltu/buyer-app';
import { prefersReducedMotion } from '@faltu/utils/ui';

function fmtPaisa(p: number | null | undefined): string {
  return p == null ? '—' : `₹${(p / 100).toFixed(p % 100 === 0 ? 0 : 2)}`;
}

const API_BASE = (import.meta.env.VITE_API_URL as string | undefined) ?? 'http://localhost:3000';
const WS_URL = (import.meta.env.VITE_WS_URL as string | undefined) ?? 'ws://localhost:3001';

const root = document.querySelector('#app');
if (!root) throw new Error('#app missing');

/** Dark mode: user preference persisted across visits; buyer defaults light (ops apps default dark). */
try {
  const stored = localStorage.getItem('faltu_theme');
  if (stored === 'dark' || (!stored && window.matchMedia('(prefers-color-scheme: dark)').matches))
    document.documentElement.classList.add('dark');
} catch { /* jsdom: no localStorage */ }

let token = (() => { try { return localStorage.getItem('faltu_token') ?? ''; } catch { return ''; } })();
/** From GET /health checks.prototypes — hide AI/passkey/B2B cards when off */
let prototypesOn = false;
/** True until the first boot load settles — drives skeleton rows (LEE states). */
let bootLoading = true;
/** Seed buyer from demo:e2e / db seed */
const SEED_BUYER_ID = '11111111-1111-4111-8111-111111111111';
let ws: WebSocket | null = null;
let stores: Store[] = [];
let products: StoreProduct[] = [];
let categories: CatalogCategoryFacet[] = [];
let cities: CityConfig[] = [];
let selectedCitySlug = 'gurgaon';
let searchBackend = '';
let selectedStoreId = '';
let productQuery = '';
/** Service mode: grocery (10-min q-commerce) vs restaurants (food delivery). */
let serviceMode: 'grocery' | 'restaurants' = (() => {
  try { return (localStorage.getItem('faltu_service_mode') as 'grocery' | 'restaurants') || 'grocery'; } catch { return 'grocery'; }
})();
let searchMode: 'restaurants' | 'dishes' = 'restaurants';
let recentSearches: string[] = [];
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
let membership: { tier: string; status: string; expiresAt: string } | null = null;
let coinsPaisa = 0;
let pharmacies: { id: string; name: string }[] = [];
let rxItems: { id: string; name: string; pricePaisa: number; schedule: string }[] = [];
let rxStatus = '';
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
let cart: Cart | null = null;
/** Stage 25: last stock-check for cart lines */
let cartStock: {
  ok: boolean;
  lines: { productId: string; quantity: number; available: number; ok: boolean }[];
} | null = null;
let favorites: FavoritesList | null = null;
let statusMsg = '';
/** Stage 7 lite demo pin (Gurgaon Sector 29) */
let pinLat = '28.46';
let pinLng = '77.03';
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
/** Stage 38 structured note type */
let deliveryNoteCode = '';

/** Countdown timer state — ticks live on active order timeline. */
let countdownInterval: ReturnType<typeof setInterval> | null = null;
let countdownDeadline: number | null = null;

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
    getToken: () => hasSessionCookie() ? null : (token || null),
  });
}

function __boundHandlers() {
  return new WeakMap<EventTarget, Map<string, () => void>>();
}
const _bound = __boundHandlers();
/** Re-render rebinds listeners — dedupe per node+type so repeated renders don't stack handlers. */
function on(el: EventTarget | null, type: string, fn: () => void) {
  if (!el) return;
  const m = _bound.get(el) ?? new Map();
  const prev = m.get(type);
  if (prev) el.removeEventListener(type, prev);
  el.addEventListener(type, fn);
  m.set(type, fn);
  _bound.set(el, m);
}

let toastTimer = 0;
function setStatus(msg: string, kind: 'success' | 'error' | 'info' = 'info') {
  statusMsg = msg;
  const container = document.querySelector('#toast-container');
  if (!container) return;
  clearTimeout(toastTimer);
  const el = document.createElement('div');
  el.className = `toast toast--${kind}`;
  el.setAttribute('role', 'status');
  const span = document.createElement('span');
  span.textContent = msg;
  el.appendChild(span);
  // P4-19: close button for all toasts (errors 8s, others 4s auto-dismiss)
  const close = document.createElement('button');
  close.className = 'toast-close';
  close.setAttribute('aria-label', 'Dismiss');
  close.textContent = '\u00d7';
  close.addEventListener('click', () => { clearTimeout(toastTimer); el.remove(); });
  el.appendChild(close);
  container.replaceChildren(el);
  toastTimer = window.setTimeout(() => el.remove(), kind === 'error' ? 8000 : 4000);
}

/** Toast with an action button (reorder after rating). */
function toastWithAction(msg: string, actionLabel: string, actionFn: () => void, kind: 'success' | 'info' = 'success'): void {
  statusMsg = msg;
  const container = document.querySelector('#toast-container');
  if (!container) return;
  clearTimeout(toastTimer);
  const el = document.createElement('div');
  el.className = `toast toast--${kind}`;
  el.setAttribute('role', 'status');
  el.style.display = 'flex';
  el.style.alignItems = 'center';
  el.style.gap = '.5rem';
  const span = document.createElement('span');
  span.textContent = msg;
  el.appendChild(span);
  const btn = document.createElement('button');
  btn.className = 'ghost';
  btn.style.cssText = 'font-size:.75rem;padding:2px 8px;border:1px solid var(--color-accent);color:var(--color-accent);border-radius:var(--radius-sm);white-space:nowrap';
  btn.textContent = actionLabel;
  btn.addEventListener('click', () => { clearTimeout(toastTimer); el.remove(); actionFn(); });
  el.appendChild(btn);
  const close = document.createElement('button');
  close.className = 'toast-close';
  close.setAttribute('aria-label', 'Dismiss');
  close.textContent = '\u00d7';
  close.addEventListener('click', () => { clearTimeout(toastTimer); el.remove(); });
  el.appendChild(close);
  container.replaceChildren(el);
  toastTimer = window.setTimeout(() => el.remove(), 6000);
}

/**
 * Modal focus trap + Escape key handler (P0-4).
 * Call after appending overlay to DOM. Returns cleanup function.
 */
function trapFocus(overlay: HTMLElement): () => void {
  const sel = 'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])';
  function handler(e: KeyboardEvent) {
    if (e.key === 'Escape') { overlay.remove(); return; }
    if (e.key !== 'Tab') return;
    const focusable = overlay.querySelectorAll<HTMLElement>(sel);
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (e.shiftKey) { if (document.activeElement === first) { e.preventDefault(); last?.focus(); } }
    else { if (document.activeElement === last) { e.preventDefault(); first?.focus(); } }
  }
  overlay.addEventListener('keydown', handler);
  overlay.querySelector<HTMLElement>(sel)?.focus();
  return () => overlay.removeEventListener('keydown', handler);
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
    const code = window.prompt('Suspicious login — enter the OTP sent to your phone');
    if (!code) throw new Error('step-up cancelled');
    const stepRes = await fetch(`${API_BASE}/auth/step-up/verify`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ userId: body.userId, code }),
    });
    if (!stepRes.ok) throw new Error(`step-up verify failed: ${stepRes.status}`);
    const { token: newToken } = (await stepRes.json()) as { token: string };
    localStorage.setItem('faltu_token', newToken);
    token = newToken;
    connectSocket(jwtSub(newToken));
    return 'Passkey login OK (OTP step-up)';
  }
  if (!body.token) throw new Error('login failed: no token returned');
  localStorage.setItem('faltu_token', body.token);
  token = body.token;
  connectSocket(jwtSub(body.token));
  return 'Passkey login OK';
}

async function loadNotifications() {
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
    notifications = list;
    notifUnread = count.unread ?? 0;
  } catch {
    notifications = [];
    notifUnread = 0;
  }
}

async function loadAddressBook() {
  try {
    const book = await client().listDeliveryPins();
    addressBook = book.items ?? [];
  } catch {
    addressBook = [];
  }
}

async function loadCart() {
  try {
    const api = client();
    cart = await api.getCart();
    if (cart?.items?.length) {
      cartStock = await api.checkCartStock().catch(() => null);
    } else {
      cartStock = null;
    }
  } catch {
    cart = null;
    cartStock = null;
  }
}

async function loadOrders() {
  try {
    recentOrders = await client().listOrders({
      ...(orderStatusFilter ? { status: orderStatusFilter } : {}),
      limit: 20,
    });
    if (!lastOrder && recentOrders[0]) lastOrder = recentOrders[0] ?? null;
  } catch {
    recentOrders = [];
  }
}

async function reorderOrder(orderId?: string) {
  const r = await client().reorderCart(orderId);
  cart = r.cart;
  if (r.cart.storeId) selectedStoreId = String(r.cart.storeId);
  setStatus(`Reordered from ${short(r.sourceOrderId)} · ${r.cart.items.length} line(s)`, 'success');
  render();
  await loadProducts();
}

function selectedCity(): CityConfig | undefined {
  return cities.find((c) => c.slug === selectedCitySlug) ?? cities[0];
}

/** Paid order still in add-items window (client uses status only; API enforces 5 min). */
function openPaidOrder(): Order | undefined {
  return recentOrders.find((o) => String(o.status) === 'PAYMENT_CONFIRMED');
}

async function loadCities() {
  try {
    cities = await client().listCities();
    if (!cities.some((c) => c.slug === selectedCitySlug) && cities[0]) {
      selectedCitySlug = cities[0].slug;
    }
    const city = selectedCity();
    if (city?.defaultStoreId) selectedStoreId = String(city.defaultStoreId);
  } catch {
    cities = [];
  }
}

async function loadFavorites() {
  try {
    // Stage 47: optional filter to selected store when set
    favorites = await client().listFavorites(
      selectedStoreId ? { storeId: selectedStoreId } : undefined,
    );
  } catch {
    favorites = null;
  }
}

async function loadDeliveryPin() {
  try {
    const p = await client().getDeliveryPin();
    pinLat = String(p.lat);
    pinLng = String(p.lng);
    pinLabel = p.label ? String(p.label) : '';
    if (p.citySlug) selectedCitySlug = p.citySlug;
  } catch {
    // GET /cart/pin 404s by design when no pin is saved — keep demo defaults, surface nothing.
  } finally {
    pinLoaded = true;
  }
}

async function loadStores() {
  stores = await client().listStores();
  await loadCities();
  if (!selectedStoreId && stores[0]) selectedStoreId = String(stores[0].id);
  await Promise.all([
    loadNotifications(),
    loadCart(),
    loadOrders(),
    loadFavorites(),
    loadAddressBook(),
  ]);
  if (selectedStoreId) await loadProducts();
  else render();
}

// ponytail: request counter for stale response guard
let productsRequestId = 0;
async function loadProducts() {
  if (!selectedStoreId) return;
  if (searchMode === 'restaurants' && productQuery) {
    const q = productQuery.toLowerCase();
    const match = stores.find(
      (s) =>
        String(s.name ?? '').toLowerCase().includes(q) ||
        String((s as any).cuisine ?? '').toLowerCase().includes(q) ||
        String(s.location ?? '').toLowerCase().includes(q),
    );
    if (match && match.id !== selectedStoreId) {
      selectedStoreId = match.id;
      render();
    }
  }
  const reqId = ++productsRequestId;
  const result = await client().searchCatalog(selectedStoreId, {
    ...(productQuery && searchMode === 'dishes' ? { q: productQuery } : {}),
    ...(productCategory ? { category: productCategory } : {}),
    ...(productInStockOnly ? { inStock: true } : {}),
    ...(productSort && productSort !== 'name' ? { sort: productSort } : {}),
  });
  if (reqId !== productsRequestId) return; // stale — newer request in flight
  products = result.products;
  categories = result.categories ?? [];
  searchBackend = result.backend ?? '';
  // Don't call render() here — callers decide full render vs targeted patch
}

async function placeAndPay(productId: string) {
  if (!selectedStoreId) return;
  setStatus('Creating order…');
  try {
    const api = client();
    const order = await api.createOrder(
      {
        storeId: selectedStoreId,
        items: [{ productId, quantity: 1 }],
      },
      { idempotencyKey: `order_${selectedStoreId}_${productId}:1` },
    );
    const payment = await api.createPaymentCheckout(order.id, { idempotencyKey: `checkout_${order.id}` });
    const confirmed = await api.confirmPayment(payment.id, `confirm_${order.id}`);
    lastOrder = await api.getOrder(order.id);
    await Promise.all([loadNotifications(), loadCart(), loadOrders()]);
    setStatus(`Paid ${confirmed.amountPaisa} paisa · order ${lastOrder.status}`);
  } catch (e) {
    setStatus(e instanceof Error ? e.message : String(e));
  }
}

async function addToCart(productId: string) {
  if (!selectedStoreId) return;
  // ponytail: optimistic update for instant UI feedback
  const prevCart = JSON.parse(JSON.stringify(cart));
  const product = products.find((p) => p.id === productId);
  const existingLine = cart?.items?.find((i) => i.productId === productId);
  if (cart?.items) {
    if (existingLine) existingLine.quantity += 1;
    else cart.items.push({ productId, quantity: 1, unitPricePaisa: product?.pricePaisa ?? 0 } as any);
  }
  render();
  try {
    cart = await client().addCartItem(selectedStoreId, productId, 1);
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
    render();
  } catch (e) {
    cart = prevCart;
    setStatus(e instanceof Error ? e.message : String(e), 'error');
    render();
  }
}

let checkoutInFlight = false;

async function checkoutCartAndPay() {
  if (checkoutInFlight) return;
  checkoutInFlight = true;
  const btn = document.getElementById('checkoutCart') as HTMLButtonElement | null;
  if (btn) { btn.disabled = true; btn.textContent = 'Processing…'; }
  // P4-18: Checkout loading overlay
  const overlay = document.createElement('div');
  overlay.className = 'checkout-overlay';
  overlay.innerHTML = '<div class="checkout-spinner"><div class="spinner"></div><p>Processing your order…</p></div>';
  document.body.appendChild(overlay);
  setStatus('Checking out cart…');
  try {
    const api = client();
    // Only consumer of the saved pin — fetch lazily here, never on boot (404 noise).
    if (!pinLoaded) await loadDeliveryPin();
    const lat = Number(pinLat);
    const lng = Number(pinLng);
    const { order, pricing } = await api.checkoutCart({
      citySlug: selectedCitySlug,
      ...(Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : {}),
      ...(tipPaisa > 0 ? { tipPaisa } : {}),
      ...(promoCode.trim() ? { promoCode: promoCode.trim() } : {}),
      ...(deliveryNote.trim() ? { deliveryNote: deliveryNote.trim() } : {}),
      ...(deliveryNoteCode ? { deliveryNoteCode } : {}),
      // Stage 46: if stock short, auto-trim then pay
      ...(cartStock && !cartStock.ok ? { trimStock: true } : {}),
    });
    const payment = await api.createPaymentCheckout(order.id, { idempotencyKey: `checkout_${order.id}` });
    const confirmed = await api.confirmPayment(payment.id, `confirm_${order.id}`);
    lastOrder = await api.getOrder(order.id);
    await Promise.all([loadNotifications(), loadCart(), loadOrders()]);
    let feeNote = '';
    if (pricing) {
      feeNote = pricing.freeDeliveryApplied
        ? ` · free delivery (sub ${pricing.subtotalPaisa}p ≥ ${pricing.freeDeliveryAbovePaisa}p)`
        : ` · delivery ${pricing.appliedDeliveryFeePaisa}p (sub ${pricing.subtotalPaisa}p)`;
      if (pricing.tipPaisa) feeNote += ` · tip ${pricing.tipPaisa}p`;
      if (pricing.promoCode) {
        feeNote += ` · promo ${pricing.promoCode}`;
        if (pricing.discountPaisa) feeNote += ` (-${pricing.discountPaisa}p)`;
      }
      if (pricing.stockTrimmed) feeNote += ` · trimmed ${pricing.stockTrimmed}`;
    }
    if (order.deliveryNote) {
      feeNote += ` · note “${String(order.deliveryNote).slice(0, 40)}”`;
    }
    setStatus(`Cart paid ${fmtPaisa(confirmed.amountPaisa)} · ${lastOrder.status}${feeNote}`, 'success');
  } catch (e) {
    setStatus(e instanceof Error ? e.message : String(e), 'error');
  } finally {
    checkoutInFlight = false;
    overlay.remove();
  }
}

function short(id: string) {
  return id.slice(0, 8);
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
  return Array.from({ length: n }, () => `<${tag} class="skeleton-row"></${tag}>`).join('');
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
          <div class="row" style="margin:0;gap:.35rem">
            <button type="button" data-reorder="${escapeHtml(src.id)}" class="ghost">Reorder → cart</button>
            <button type="button" data-reorder-pay="${escapeHtml(src.id)}">Reorder & pay →</button>
          </div>
        </div>
        ${thumbs ? `<div class="reorder-thumbs">${thumbs}</div>` : ''}
      </section>`;
}

/** Time-based food suggestion banner (Swiggy pattern). */
function timeBanner(): string {
  if (bootLoading || !stores.length) return '';
  const h = new Date().getHours();
  let emoji = '🍽️';
  let text = 'What are you craving?';
  let sub = 'Browse restaurants near you';
  if (h >= 5 && h < 10) { emoji = '🌅'; text = 'Good morning!'; sub = 'Breakfast favourites to start your day'; }
  else if (h >= 10 && h < 14) { emoji = '午餐'; text = 'Lunchtime specials'; sub = 'Quick bites & combo meals'; }
  else if (h >= 14 && h < 17) { emoji = '☕'; text = 'Evening snacks & chai'; sub = 'Tea-time picks & light bites'; }
  else if (h >= 17 && h < 21) { emoji = '🌙'; text = 'Dinner time'; sub = 'Delicious meals delivered hot'; }
  else { emoji = '🍔'; text = 'Late night cravings?'; sub = 'Open restaurants near you'; }
  return `<div class="time-banner">
    <span class="time-banner-emoji">${emoji}</span>
    <div><div class="time-banner-text">${text}</div><div class="time-banner-sub">${sub}</div></div>
  </div>`;
}

/** Trust cues bar (Zomato pattern) — delivery guarantee, ratings, support. */
function trustBar(): string {
  if (!selectedStoreId) return '';
  const city = selectedCity();
  if (serviceMode === 'restaurants') {
    return `<div class="trust-bar">
      <div class="trust-item"><span class="trust-icon">🍽️</span> Restaurant quality</div>
      <div class="trust-item"><span class="trust-icon">⏱️</span> ${city?.slaMinutes ?? '—'} min delivery</div>
      <div class="trust-item"><span class="trust-icon">💬</span> 24/7 support</div>
      <div class="trust-item"><span class="trust-icon">🛡️</span> Refund guaranteed</div>
    </div>`;
  }
  return `<div class="trust-bar">
    <div class="trust-item"><span class="trust-icon">🔒</span> Secure checkout</div>
    <div class="trust-item"><span class="trust-icon">⚡</span> ${city?.slaMinutes ?? '—'} min delivery</div>
    <div class="trust-item"><span class="trust-icon">💬</span> 24/7 support</div>
    <div class="trust-item"><span class="trust-icon">🛡️</span> Refund guaranteed</div>
  </div>`;
}

/** Shared cart totals — pure helper, replaces triplicated math. */
function cartTotals() {
  const city = selectedCity();
  const subtotal = (cart?.items ?? []).reduce((sum, i) => {
    const p = products.find((pr) => pr.id === i.productId);
    return sum + (p?.pricePaisa ?? 0) * i.quantity;
  }, 0);
  const freeAbove = city?.freeDeliveryAbovePaisa ?? 0;
  const feePaisa = freeAbove > 0 && subtotal >= freeAbove ? 0 : (city?.deliveryFeePaisa ?? 0);
  const totalPaisa = subtotal + feePaisa + tipPaisa;
  const remaining = Math.max(0, freeAbove - subtotal);
  const progress = freeAbove > 0 ? Math.min(1, subtotal / freeAbove) : 0;
  return { subtotalPaisa: subtotal, feePaisa, totalPaisa, freeAbove, remaining, progress };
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
  return `<div class="floating-cart" id="floatingCart" role="button" tabindex="0" aria-label="View cart with ${count} items, total ${fmtPaisa(total)}">
    <div class="floating-cart-count">
      <span>${count} item${count > 1 ? 's' : ''}</span>
      <span class="cart-items-text">${fmtPaisa(total)}${promoNote}</span>
    </div>
    <div>
      View cart <span class="floating-cart-arrow">→</span>
    </div>
  </div>`;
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
  // Reuse the same HTML generation from render()
  ul.innerHTML = products.length
    ? products
        .filter((p) => {
          if (vegOnlyFilter === null) return true;
          const isVeg = (p as any).veg === true || (p as any).veg === 'true';
          return vegOnlyFilter ? isVeg : !isVeg;
        })
        .map((p) => {
          const isFav = favorites?.items?.some((f) => f.productId === p.id);
          const stock =
            p.available == null
              ? ''
              : p.available <= 0
                ? ' · <span class="badge">out of stock</span>'
                : p.available <= LOW_STOCK_NUDGE
                  ? ` · <span class="badge">only ${p.available} left</span>`
                  : ` · <span class="muted">${p.available} left</span>`;
          const ratingClass = p.rating ? ` rating-${p.rating}` : '';
          const isBestseller = Number(p.rating) >= 4.5;
          const isPopular = Number((p as any).ordersCount) >= 10;
          const savings = (p as any).savingsPaisa as number | undefined;
          const deliveryEta = p.deliveryTime ? `${p.deliveryTime} min` : null;
          return `
          <li class="product-row${ratingClass}">
            ${p.imageUrl ? `<img class="product-thumb" src="${escapeHtml(API_BASE + p.imageUrl)}" alt="${escapeHtml(p.name)}" loading="lazy" width="80" height="80" />` : ''}
            <div class="product-info" data-detail="${p.id}" style="cursor:pointer">
              <div class="product-name">${escapeHtml(p.name)} ${(p as any).veg === true || (p as any).veg === 'true' ? '<span class="veg-badge" title="Vegetarian">🟢</span>' : (p as any).veg === false || (p as any).veg === 'false' ? '<span class="veg-badge" title="Non-vegetarian">🔴</span>' : ''}${isBestseller ? ' <span class="badge-bestseller" title="Top rated">🏆 Bestseller</span>' : ''}${isPopular ? ' <span class="badge-popular" title="Frequently ordered">🔥 Popular</span>' : ''}</div>
              <div class="product-meta">
                <span class="product-price">${fmtPaisa(p.pricePaisa)}${savings && savings > 0 ? `<span class="product-savings"> save ${fmtPaisa(savings)}</span>` : ''}</span>
                ${stock}
              </div>
              <div class="product-card-footer">
                ${p.category ? `<span>${escapeHtml(String(p.category))}</span>` : ''}
                ${deliveryEta ? `<span class="product-delivery-tag">⚡ ${deliveryEta}</span>` : ''}
                ${p.rating ? `<span class="product-rating">${p.rating}★</span>` : ''}
              </div>
            </div>
            <div class="row" style="margin:0;gap:.35rem;align-items:center">
              ${cartControl(p)}
              <button type="button" class="ghost" data-fav="${p.id}" title="Save" aria-label="${isFav ? 'Remove from saved' : 'Save for later'}">${isFav ? '★' : '☆'}</button>
            </div>
          </li>`;
        })
        .join('')
    : bootLoading
      ? skeletonRows(4)
      : '<li class="muted">No products (login + pick store)</li>';
}

function render() {
  const dark = document.documentElement.classList.contains('dark');
  // P0-1: Save scroll position and focused element before DOM replacement
  const scrollY = window.scrollY;
  const focusedId = document.activeElement?.id || (document.activeElement as HTMLElement)?.dataset?.['qtyInc'] || (document.activeElement as HTMLElement)?.dataset?.['qtyDec'] || null;
  // Preserve active toast across DOM replacement
  const savedToast = document.querySelector('#toast-container')?.firstElementChild as HTMLElement | null;
  root!.innerHTML = `
    <main class="wrap mode-${serviceMode}">
      <a href="#products" class="skip-link">Skip to products</a>
      <div id="toast-container" aria-live="assertive"></div>
      <div class="row" style="justify-content:space-between;align-items:center">
        <h1>Faltu</h1>
        <div class="row" style="margin:0;gap:.5rem;align-items:center">
          ${selectedCity()?.slaMinutes ? `<span class="eta-badge">⚡ ${selectedCity()!.slaMinutes} min</span>` : ''}
          <button type="button" id="themeToggle" class="ghost" title="Toggle dark mode" aria-label="Toggle dark mode">${dark ? '☀️ Light' : '🌙 Dark'}</button>
        </div>
      </div>

      <div class="service-switcher" data-mode="${serviceMode}" role="tablist" aria-label="Service mode">
        <button type="button" class="service-switcher-btn ${serviceMode === 'grocery' ? 'service-switcher-btn--active' : ''}" data-service-mode="grocery" role="tab" aria-selected="${serviceMode === 'grocery'}">
          <span class="service-switcher-icon">⚡</span>
          Grocery
          <span class="service-switcher-tag service-switcher-tag--new">10 min</span>
        </button>
        <button type="button" class="service-switcher-btn ${serviceMode === 'restaurants' ? 'service-switcher-btn--active' : ''}" data-service-mode="restaurants" role="tab" aria-selected="${serviceMode === 'restaurants'}">
          <span class="service-switcher-icon">🍽️</span>
          Restaurants
        </button>
      </div>

      ${prototypesOn ? `<p class="muted">Stage 1 demo · API <code>${API_BASE}</code> · prototypes <strong>on</strong></p>` : ''}

      ${reorderHero()}

      ${serviceMode === 'restaurants' ? timeBanner() : ''}

      ${
        prototypesOn
          ? `
      <section class="card">
        <label>Smart (AI + loyalty)</label>
        <input id="askQuery" placeholder="e.g. milk, eggs and paneer for the week" />
        <div class="row">
          <input id="askBudget" type="number" value="500" min="1" step="0.01" style="max-width:7rem" aria-label="budget rupees" title="Budget in ₹" />
          <label style="display:flex;align-items:center;gap:.3rem;margin:0">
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
        <div class="row" style="margin-top:.5rem">
          <input id="inviteCode" placeholder="INVITE-CODE" style="max-width:10rem" />
          <button type="button" id="claimInvite" class="ghost" aria-label="Claim Pro membership">Claim Pro</button>
          <button type="button" id="loadMember" class="ghost" aria-label="Load membership info">My Pro</button>
        </div>
        <p class="muted">${membership ? `Pro ${membership.status} till ${new Date(membership.expiresAt).toLocaleDateString()} · coins ₹${(coinsPaisa / 100).toFixed(2)}` : 'No membership yet'}</p>
      </section>

      <section class="card">
        <label>Pharmacy (Rx-gated)</label>
        <div class="row">
          <select id="rxPharmacy">
            <option value="">— select pharmacy —</option>
            ${pharmacies.map((p) => `<option value="${p.id}">${escapeHtml(p.name)}</option>`).join('')}
          </select>
          <button type="button" id="loadRxItems" class="ghost" aria-label="Load pharmacy items">Items</button>
          <button type="button" id="submitRx" class="ghost" aria-label="Submit prescription (Dr. Demo)">Submit Rx</button>
          <button type="button" id="buyRx" class="ghost" aria-label="Order first Rx item">Order 1st item</button>
        </div>
        <ul class="plain">
          ${rxItems
            .map(
              (i) =>
                `<li>${i.schedule} · ${escapeHtml(i.name)} · ₹${(i.pricePaisa / 100).toFixed(2)}</li>`,
            )
            .join('') || '<li class="muted">Load items after picking a pharmacy</li>'}
        </ul>
        <p class="muted">${rxStatus}</p>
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
        <button type="button" class="ghost" id="showDevTools" style="font-size:.75rem;opacity:.6">🛠 Dev tools</button>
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
        <label>City</label>
        <select id="city">
          ${
            cities.length
              ? cities
                  .map(
                    (c) =>
                      `<option value="${escapeHtml(c.slug)}" ${c.slug === selectedCitySlug ? 'selected' : ''}>${escapeHtml(c.name)}</option>`,
                  )
                  .join('')
              : '<option value="gurgaon">Gurgaon</option>'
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
              const cuisine = (s as any).cuisine as string | undefined;
              const isOpen = (s as any).openNow as boolean | undefined;
              const prepMin = (s as any).prepMinutes as number | undefined;
              const minOrder = (s as any).minOrderPaisa as number | undefined;
              const freeDeliveryAbove = (s as any).freeDeliveryAbovePaisa as number | undefined;
              return `<button type="button" class="store-card ${isSelected ? 'store-card--active' : ''}" data-store-id="${escapeHtml(s.id)}">
                <div class="store-card-name">${escapeHtml(String(s.name ?? s.id))}</div>
                <div class="store-card-rating">${rate}</div>
                ${cuisine ? `<div class="store-card-cuisine">${escapeHtml(cuisine)}</div>` : ''}
                ${s.location ? `<div class="store-card-location">📍 ${escapeHtml(s.location)}</div>` : ''}
                <div class="store-card-meta">
                  ${prepMin ? `<span class="store-meta-tag">⏱ ${prepMin} min</span>` : ''}
                  ${minOrder ? `<span class="store-meta-tag">Min ₹${(minOrder / 100).toFixed(0)}</span>` : ''}
                  ${freeDeliveryAbove ? `<span class="store-meta-tag">🚚 Free ₹${(freeDeliveryAbove / 100).toFixed(0)}+</span>` : ''}
                </div>
                ${isOpen === false ? `<div class="store-card-status store-card-status--closed">Closed</div>` : isOpen ? `<div class="store-card-status store-card-status--open">Open</div>` : ''}
              </button>`;
            })
            .join('')}
        </div>
        <div class="row" style="margin-top:.75rem;align-items:end;gap:.5rem;flex-wrap:wrap">
          <div>
            <label for="pinLat">Lat</label>
            <input id="pinLat" value="${escapeHtml(pinLat)}" style="width:7rem" />
          </div>
          <div>
            <label for="pinLng">Lng</label>
            <input id="pinLng" value="${escapeHtml(pinLng)}" style="width:7rem" />
          </div>
          <div>
            <label for="pinLabel">Label</label>
            <input id="pinLabel" value="${escapeHtml(pinLabel)}" placeholder="Home" style="width:8rem" maxlength="80" title="Stage 49 pin label" />
          </div>
          <button type="button" id="checkSvc" class="ghost" aria-label="Check delivery serviceability">Check delivery</button>
          <button type="button" id="savePin" class="ghost" title="Save pin for next visit">Save pin</button>
          <button type="button" id="saveToBook" class="ghost" title="Stage 54: add to address book">Save to book</button>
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
        <div class="row" style="justify-content:space-between;align-items:center;margin:0 0 .6rem">
          <h2 style="margin:0">${serviceMode === 'restaurants' ? 'Menu' : 'Products'}</h2>
          ${
            searchBackend
              ? `<span class="badge" title="search backend">${escapeHtml(searchBackend)}</span>`
              : ''
          }
        </div>
        ${serviceMode === 'restaurants' ? `
        <div class="row" style="margin-bottom:.5rem;flex-wrap:wrap;gap:.35rem">
          <button type="button" class="${searchMode === 'restaurants' ? '' : 'ghost'}" data-mode="restaurants">🍽️ Restaurants</button>
          <button type="button" class="${searchMode === 'dishes' ? '' : 'ghost'}" data-mode="dishes">🔍 Dishes</button>
        </div>
        ` : ''}
        <div class="row" style="margin-bottom:.75rem">
          <div style="position: relative; display: flex; align-items: center; flex: 1;">
            <input id="q" type="search" placeholder="${serviceMode === 'restaurants' ? (searchMode === 'restaurants' ? 'Search restaurants or cuisines…' : 'Search dishes…') : 'Search products…'}" value="${escapeHtml(productQuery)}" style="flex:1;min-width:12rem" autocomplete="off" />
            <button type="button" id="search" aria-label="Search products">Search</button>
            <button type="button" id="voiceSearch" class="icon-btn" aria-label="Voice search" title="Voice search">
              🎤
            </button>
            <div id="searchAutocomplete" class="search-autocomplete" style="display:none"></div>
          </div>
          <button type="button" id="cycleSort" class="${productSort !== 'name' ? '' : 'ghost'}" aria-label="Sort products" title="Stage 63 sort">
            Sort: ${productSort === 'price_asc' ? '₹↑' : productSort === 'price_desc' ? '₹↓' : 'A–Z'}
          </button>
          <button type="button" id="toggleInStock" class="${productInStockOnly ? '' : 'ghost'}" aria-label="Toggle in-stock filter" title="Stage 35 in-stock filter">
            ${productInStockOnly ? 'In stock' : 'All stock'}
          </button>
          <button type="button" id="toggleVeg" class="${vegOnlyFilter !== null ? '' : 'ghost'}" aria-label="Toggle veg/non-veg filter" title="Filter by dietary preference">
            ${vegOnlyFilter === true ? '🟢 Veg' : vegOnlyFilter === false ? '🔴 Non-veg' : 'All items'}
          </button>
        </div>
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
            <button type="button" class="cuisine-chip${!productQuery ? ' cuisine-chip--active' : ''}" data-cuisine="">All</button>
            ${(() => {
              const cuisines = [...new Set(stores.map((s) => String((s as any).cuisine ?? '')).filter(Boolean))];
              return cuisines
                .map(
                  (c) =>
                    `<button type="button" class="cuisine-chip${productQuery === c ? ' cuisine-chip--active' : ''}" data-cuisine="${escapeHtml(c)}">${escapeHtml(c)}</button>`,
                )
                .join('');
            })()}
          </div>`
            : ''
        }
        ${
          categories.length
            ? `<div class="category-bar">
            <button type="button" class="category-chip${!productCategory ? ' category-chip--active' : ''}" data-cat="">All</button>
            ${[
              { value: 'Dairy', emoji: '🥛' },
              { value: 'Beverages', emoji: '🥤' },
              { value: 'Snacks', emoji: '🍿' },
              { value: 'Fruits', emoji: '🍎' },
              { value: 'Vegetables', emoji: '🥦' },
              { value: 'Bakery', emoji: '🍞' },
              { value: 'Meat', emoji: '🥩' },
              { value: 'Frozen', emoji: '🧊' },
            ]
              .filter((preset) => categories.some((c) => c.value.toLowerCase() === preset.value.toLowerCase()))
              .sort((a, b) => mealWeight(b.value) - mealWeight(a.value))
              .map(
                (preset) => {
                  const cat = categories.find((c) => c.value.toLowerCase() === preset.value.toLowerCase());
                  return `<button type="button" class="category-chip${productCategory === preset.value ? ' category-chip--active' : ''}" data-cat="${escapeHtml(preset.value)}">${preset.emoji} ${escapeHtml(preset.value)}${cat ? ` (${cat.count})` : ''}</button>`;
                }
              )
              .join('')}
            ${categories
              .filter((c) => !['Dairy', 'Beverages', 'Snacks', 'Fruits', 'Vegetables', 'Bakery', 'Meat', 'Frozen'].some((p) => p.toLowerCase() === c.value.toLowerCase()))
              .map(
                (c) =>
                  `<button type="button" class="category-chip${productCategory === c.value ? ' category-chip--active' : ''}" data-cat="${escapeHtml(c.value)}">${escapeHtml(c.value)} (${c.count})</button>`,
              )
              .join('')}
          </div>`
            : ''
        }
        <ul class="list">
          ${
            products.length
              ? products
                  .filter((p) => {
                    if (vegOnlyFilter === null) return true;
                    const isVeg = (p as any).veg === true || (p as any).veg === 'true';
                    return vegOnlyFilter ? isVeg : !isVeg;
                  })
                  .map((p) => {
                    const isFav = favorites?.items?.some((f) => f.productId === p.id);
                    const stock =
                      p.available == null
                        ? ''
                        : p.available <= 0
                          ? ' · <span class="badge">out of stock</span>'
                          : p.available <= LOW_STOCK_NUDGE
                            ? ` · <span class="badge">only ${p.available} left</span>`
                            : ` · <span class="muted">${p.available} left</span>`;
                    const ratingClass = p.rating ? ` rating-${p.rating}` : '';
                    const isBestseller = Number(p.rating) >= 4.5;
                    const isPopular = Number((p as any).ordersCount) >= 10;
                    const savings = (p as any).savingsPaisa as number | undefined;
                    const deliveryEta = p.deliveryTime ? `${p.deliveryTime} min` : null;
                    return `
            <li class="product-row${ratingClass}">
              ${
                p.imageUrl
                  ? `<img class="product-thumb" src="${escapeHtml(API_BASE + p.imageUrl)}" alt="${escapeHtml(p.name)}" loading="lazy" width="80" height="80" />`
                  : ''
              }
              <div class="product-info" data-detail="${p.id}" style="cursor:pointer">
                <div class="product-name">${escapeHtml(p.name)} ${
                  (p as any).veg === true || (p as any).veg === 'true'
                    ? '<span class="veg-badge" title="Vegetarian">🟢</span>'
                    : (p as any).veg === false || (p as any).veg === 'false'
                      ? '<span class="veg-badge" title="Non-vegetarian">🔴</span>'
                      : ''
                }${isBestseller ? ' <span class="badge-bestseller" title="Top rated">🏆 Bestseller</span>' : ''}${isPopular ? ' <span class="badge-popular" title="Frequently ordered">🔥 Popular</span>' : ''}</div>
                <div class="product-meta">
                  <span class="product-price">${fmtPaisa(p.pricePaisa)}${savings && savings > 0 ? `<span class="product-savings"> save ${fmtPaisa(savings)}</span>` : ''}</span>
                  ${stock}
                </div>
                <div class="product-card-footer">
                  ${p.category ? `<span>${escapeHtml(String(p.category))}</span>` : ''}
                  ${deliveryEta ? `<span class="product-delivery-tag">⚡ ${deliveryEta}</span>` : ''}
                  ${p.rating ? `<span class="product-rating">${p.rating}★</span>` : ''}
                </div>
              </div>
              <div class="row" style="margin:0;gap:.35rem;align-items:center">
                ${cartControl(p)}
                <button type="button" class="ghost" data-fav="${p.id}" title="Save" aria-label="${isFav ? 'Remove from saved' : 'Save for later'}">${isFav ? '★' : '☆'}</button>
              </div>
            </li>`;
                  })
                  .join('')
              : bootLoading
                ? skeletonRows(4)
                : '<li class="muted">No products (login + pick store)</li>'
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
            <h2 style="margin:0" aria-live="polite">
              Cart (${cart?.items?.length ?? 0})
              ${
                cartStock && cart?.items?.length
                  ? cartStock.ok
                    ? ' <span class="badge">stock ok</span>'
                    : ' <span class="badge">stock short</span>'
                  : ''
              }
            </h2>
          ${(() => {
            const t = cartTotals();
            if (!cart?.items?.length) return '';
            const promoLine = promoCode ? `<div class="row" style="justify-content:space-between;margin:0"><span class="muted">Promo</span><span class="muted">applied at checkout</span></div>` : '';
            return `<div style="font-size:.85rem;border:1px solid var(--glass-border);border-radius:var(--radius-md);padding:.55rem .75rem;margin:.35rem 0;background:var(--glass-bg)">
              <div class="row" style="justify-content:space-between;margin:0"><span class="muted">Items</span><span>${fmtPaisa(t.subtotalPaisa)}</span></div>
              <div class="row" style="justify-content:space-between;margin:0"><span class="muted">Delivery</span><span>${t.feePaisa === 0 && t.freeAbove > 0 ? '<span style="color:var(--color-status-success)">Free</span>' : fmtPaisa(t.feePaisa)}</span></div>
              ${tipPaisa > 0 ? `<div class="row" style="justify-content:space-between;margin:0"><span class="muted">Tip</span><span>${fmtPaisa(tipPaisa)}</span></div>` : ''}
              ${promoLine}
              <div class="row" style="justify-content:space-between;margin:0;border-top:1px solid var(--glass-border);padding-top:.35rem;font-weight:600"><span>Total</span><span>${fmtPaisa(t.totalPaisa)}</span></div>
            </div>`;
          })()}
          <div class="row" style="margin:0">
            <button type="button" id="reorder" class="ghost" title="Last DELIVERED → cart">Order again</button>
            <button type="button" id="clearCart" class="ghost danger" aria-label="Clear cart">Clear</button>
            <button type="button" id="checkoutCart" title="${cartStock && !cartStock.ok ? 'Will auto-trim short stock (Stage 46)' : 'Checkout'}">
              ${cartStock && !cartStock.ok ? 'Trim & checkout' : `Pay ${fmtPaisa(cartTotals().totalPaisa)} →`}
            </button>
          </div>
        </div>
        ${(() => {
          const { remaining, progress, freeAbove } = cartTotals();
          if (!cart?.items?.length || freeAbove <= 0) return '';
          return remaining > 0
            ? `<div class="free-delivery-progress">Add ${fmtPaisa(remaining)} more for <strong>free delivery</strong><div class="progress-track"><div class="progress-fill" style="width:${progress * 100}%"></div></div></div>`
            : `<div class="free-delivery-progress" style="color:var(--color-status-success);position:relative"><strong>✓ Free delivery unlocked!</strong><div class="confetti-container"><div class="confetti-piece"></div><div class="confetti-piece"></div><div class="confetti-piece"></div><div class="confetti-piece"></div><div class="confetti-piece"></div><div class="confetti-piece"></div></div></div>`;
        })()}
        <ul class="list">
          ${
            cart?.items?.length
              ? cart.items
                  .map((i) => {
                    const st = cartStock?.lines?.find((l) => l.productId === i.productId);
                    const stockNote =
                      st == null
                        ? ''
                        : st.ok
                          ? ` · <span class="muted">${st.available} avail</span>`
                          : ` · <span class="badge">need ${st.quantity}, have ${st.available}</span>`;
                    const product = products.find((pr) => pr.id === i.productId);
                    const displayName = product?.name ?? `Item ${short(String(i.productId))}`;
                    return `
            <li>
              <div>
                <span>${escapeHtml(displayName)}</span>
                <span class="muted"> × ${i.quantity}</span>${stockNote}
              </div>
              <div class="row" style="margin:0;gap:.35rem">
                <button type="button" class="ghost" data-qty-dec="${i.productId}" title="Decrease">−</button>
                <button type="button" class="ghost" data-qty-inc="${i.productId}" title="Increase">+</button>
                <button type="button" class="ghost" data-uncart="${i.productId}">Remove</button>
              </div>
            </li>`;
                  })
                  .join('')
              : `<li><div class="empty-state"><div class="empty-state-icon">🛒</div><p class="empty-state-text">Your cart is empty</p><p class="empty-state-sub">Add items from the catalog to get started</p></div></li>`
          }
        </ul>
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
              min="0"
              max="500"
              step="1"
              value="${tipPaisa > 0 && ![0, 1000, 2000, 5000].includes(tipPaisa) ? String(tipPaisa / 100) : ''}"
              placeholder="0–500"
              style="width:5rem"
              title="Stage 39 custom tip (rupees → paisa)"
            />
          </div>
          <div class="row" style="margin:0 0 .6rem;flex-wrap:wrap;gap:.35rem;align-items:center">
            <label for="promoCode" class="muted" style="margin:0">Promo</label>
            <input id="promoCode" value="${escapeHtml(promoCode)}" placeholder="FREEDEL" style="width:8rem" />
            ${['', 'FREEDEL', 'WELCOME20', 'SAVE50', 'PCT10']
              .map(
                (c) =>
                  `<button type="button" class="${promoCode === c ? '' : 'ghost'}" data-promo="${escapeHtml(c)}">${c || 'None'}</button>`,
              )
              .join('')}
          </div>
          <div class="row" style="margin:0 0 .6rem;flex-wrap:wrap;gap:.35rem;align-items:center">
            <label for="deliveryNote" class="muted" style="margin:0">Note</label>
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
        <div class="row" style="justify-content:space-between;align-items:center;margin:0 0 .6rem">
          <h2 style="margin:0">Orders (${recentOrders.length})</h2>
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
                      const n = o.items?.length ?? 0;
                      const subCount =
                        o.items?.filter((it) => it.substituteOfProductId != null).length ?? 0;
                      const st = String(o.status);
                      const canReorder = n > 0;
                      const canReturn = st === 'DELIVERED';
                      const canRate = [
                        'DELIVERED',
                        'RETURN_REQUESTED',
                        'RETURNED',
                        'SETTLEMENT_PENDING',
                        'SETTLED',
                      ].includes(st);
                      const canCancel = [
                        'CREATED',
                        'PENDING_PAYMENT',
                        'PAYMENT_CONFIRMED',
                        'STORE_ACCEPTED',
                        'PICKING',
                        'PACKED',
                      ].includes(st);
                      const storeName = (() => {
                        const sid = (o as any).storeId as string | undefined;
                        if (!sid) return short(String(o.id));
                        const store = stores.find((st) => st.id === sid);
                        return store?.name ?? short(String(o.id));
                      })();
                      return `
              <div class="order-card">
                <div class="order-card-header">
                  <span class="order-store-name" title="${escapeHtml(String(o.id))}">${escapeHtml(storeName)}</span>
                  <span class="badge">${escapeHtml(st)}</span>
                </div>
                <div class="order-card-body">
                  <span class="order-card-total">${fmtPaisa(o.totalPaisa)}</span>
                  <span class="muted">${n} item${n !== 1 ? 's' : ''}${subCount > 0 ? ` · <span class="badge" title="Picker substituted during packing">${subCount} substituted</span>` : ''}${o.items?.map((it) => {
                    const op = it.substituteOfProductId != null ? ` <span class="badge badge-sub" title="Substituted for ${escapeHtml(String(it.substituteOfProductId))}">🔁</span>` : '';
                    return ` <span class="muted" title="${escapeHtml(String(it.productId))}${it.substituteOfProductId ? ` (was ${escapeHtml(String(it.substituteOfProductId))})` : ''}">×${it.quantity}</span>${op}`;
                  }).join('') ?? ''}${
                    canReturn && typeof o.returnWindowMsRemaining === 'number'
                      ? ` · window ${fmtWindow(o.returnWindowMsRemaining)}`
                      : ''
                  }</span>
                </div>
                <div class="order-card-actions row" style="margin:0;gap:.35rem;flex-wrap:wrap">
                  <button type="button" class="ghost" data-timeline="${o.id}">Track</button>
                  ${
                    canCancel
                      ? `<button type="button" class="ghost" data-cancel="${o.id}">Cancel</button>`
                      : ''
                  }
                  ${
                    canReturn && typeof o.returnWindowMsRemaining === 'number' && o.returnWindowMsRemaining > 0
                      ? `<button type="button" class="ghost" data-return="${o.id}">Return</button>`
                      : ''
                  }
                  ${
                    canRate
                      ? `<div class="rate-btn-group">
                          <button type="button" class="ghost rate-btn" data-rate="${o.id}" title="Rate this order">★ Rate</button>
                        </div>`
                      : ''
                  }
                  ${
                    canReorder
                      ? `<button type="button" class="ghost" data-reorder="${o.id}">Order again</button>`
                      : ''
                  }
                </div>
              </div>`;
                    })
                    .join('')
                : bootLoading
                  ? skeletonRows(3, 'div')
                  : '<div class="muted" style="padding:1rem">No orders yet — buy or checkout</div>'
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
              · ${orderTimeline.totalPaisa} paisa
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
              const stages = [
                { key: 'CREATED', icon: '📋', label: 'Placed' },
                { key: 'PAYMENT_CONFIRMED', icon: '💳', label: 'Paid' },
                { key: 'STORE_ACCEPTED', icon: '✅', label: 'Accepted' },
                { key: 'PICKING', icon: '🧑‍🍳', label: 'Preparing' },
                { key: 'PACKED', icon: '📦', label: 'Ready' },
                { key: 'ASSIGNED', icon: '🏍️', label: 'On the way' },
                { key: 'DELIVERED', icon: '🎉', label: 'Delivered' },
              ];
              const cancelStates = ['CANCELLED', 'RETURN_REQUESTED', 'RETURNED'];
              const isCancelled = cancelStates.includes(st);
              const activeIdx = stages.findIndex((s) => s.key === st);
              if (isCancelled) {
                return `<div class="prep-tracker"><div class="prep-tracker-cancelled">❌ Order ${escapeHtml(st.toLowerCase().replace(/_/g, ' '))}</div></div>`;
              }
              if (activeIdx < 0) return '';
              return `<div class="prep-tracker">
                ${stages.map((s, i) => {
                  const state = i < activeIdx ? 'done' : i === activeIdx ? 'active' : 'pending';
                  return `<div class="prep-step prep-step--${state}">
                    <div class="prep-icon">${s.icon}</div>
                    <div class="prep-label">${s.label}</div>
                  </div>${i < stages.length - 1 ? `<div class="prep-connector prep-connector--${i < activeIdx ? 'done' : 'pending'}"></div>` : ''}`;
                }).join('')}
              </div>`;
            })()}
            ${
              orderTimeline.actions?.canEditNote
                ? `<div class="row" style="margin:0 0 .5rem;gap:.35rem;flex-wrap:wrap">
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
                ? `<div class="row" style="margin:0 0 .5rem;gap:.35rem;flex-wrap:wrap">
                <span class="muted">Extra tip:</span>
                ${[1000, 2000, 5000]
                  .map(
                    (t) =>
                      `<button type="button" class="ghost" data-extra-tip="${t}" data-extra-tip-order="${orderTimeline!.orderId}">₹${t / 100}</button>`,
                  )
                  .join('')}
              </div>`
                : orderTimeline.actions?.canEditTip || orderTimeline.actions?.canDeleteTip
                  ? `<div class="row" style="margin:0 0 .5rem;gap:.35rem;flex-wrap:wrap">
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
                ? `<div class="row" style="margin:0 0 .5rem;gap:.35rem;flex-wrap:wrap">
                <span class="muted">Rate:</span>
                ${[1, 2, 3, 4, 5]
                  .map(
                    (s) =>
                      `<button type="button" class="ghost" data-rate-stars="${s}" data-rate-order="${orderTimeline!.orderId}">${s}★</button>`,
                  )
                  .join('')}
              </div>`
                : orderTimeline.actions?.canEditRating || orderTimeline.actions?.canDeleteRating
                  ? `<div class="row" style="margin:0 0 .5rem;gap:.35rem;flex-wrap:wrap">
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
                ${
                  orderTimeline.actions?.canDeleteRating
                    ? `<button type="button" class="ghost" id="deleteRating" title="Remove rating (can re-rate)">Remove rating</button>`
                    : ''
                }
              </div>`
                  : ''
            }
            <ul class="muted" style="margin:0;padding-left:1.1rem">
              ${
                orderTimeline.events.length
                  ? orderTimeline.events
                      .map(
                        (e) =>
                          `<li>${escapeHtml(e.fromStatus)} → <strong>${escapeHtml(e.toStatus)}</strong>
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
      </section>

      <section class="card" id="inbox-section">
        <div class="row" style="justify-content:space-between;align-items:center;margin:0 0 .6rem">
          <h2 style="margin:0">
            Inbox (${notifications.length})
            ${notifUnread > 0 ? `<span class="badge">${notifUnread} unread</span>` : ''}
          </h2>
          <div class="row" style="margin:0;gap:.35rem">
            <button type="button" id="toggleUnreadOnly" class="${notifUnreadOnly ? '' : 'ghost'}" title="Stage 34 unread filter">
              ${notifUnreadOnly ? 'Unread only' : 'All'}
            </button>
            <button type="button" id="toggleNotifType" class="${notifTypeFilter ? '' : 'ghost'}" title="Stage 53 type filter">
              ${notifTypeFilter || 'Any type'}
            </button>
            <button type="button" id="markAllNotifs" class="ghost" aria-label="Mark all notifications read" ${notifUnread === 0 ? 'disabled' : ''}>Mark all read</button>
            <button type="button" id="clearAllNotifs" class="ghost" title="Stage 65 clear inbox" ${notifications.length === 0 ? 'disabled' : ''}>Clear all</button>
            <button type="button" id="reloadNotifs" class="ghost">Refresh</button>
          </div>
        </div>
        <ul class="list">
          ${
            notifications.length
              ? notifications
                  .map(
                    (n) => `
            <li>
              <div>
                <strong>${escapeHtml(n.title)}</strong>
                ${n.read ? '' : ' <span class="badge-new">new</span>'}
                <div class="muted">${escapeHtml(n.body)}</div>
              </div>
              <div class="row" style="gap:.25rem;flex-wrap:wrap">
              ${
                n.read
                  ? `<button type="button" class="ghost" data-unread="${n.id}">Mark unread</button>`
                  : `<button type="button" class="ghost" data-read="${n.id}">Mark read</button>`
              }
              <button type="button" class="ghost" data-del-notif="${n.id}" title="Delete">×</button>
              </div>
            </li>`,
                  )
                  .join('')
              : '<li class="muted">No notifications (order status changes appear here)</li>'
          }
        </ul>
      </section>
    </main>

    <nav class="mobile-bottom-nav" aria-label="Mobile navigation">
      <button type="button" class="mobile-nav-item mobile-nav-item--active" data-scroll-to="products">
        <span class="mobile-nav-icon">🏠</span>
        <span class="mobile-nav-label">Home</span>
      </button>
      <button type="button" class="mobile-nav-item" data-scroll-to="cart-section">
        <span class="mobile-nav-icon">🛒</span>
        <span class="mobile-nav-label">Cart</span>
        ${cart?.items?.length ? `<span class="mobile-nav-badge">${cart.items.length}</span>` : ''}
      </button>
      <button type="button" class="mobile-nav-item" data-scroll-to="orders-section">
        <span class="mobile-nav-icon">📋</span>
        <span class="mobile-nav-label">Orders</span>
      </button>
      <button type="button" class="mobile-nav-item" data-scroll-to="inbox-section">
        <span class="mobile-nav-icon">🔔</span>
        <span class="mobile-nav-label">Inbox</span>
        ${notifUnread > 0 ? `<span class="mobile-nav-badge">${notifUnread}</span>` : ''}
      </button>
    </nav>

    ${floatingCartBar()}
  `;

on(document.querySelector('#askAssistant'), 'click', () => {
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
on(document.querySelector('#applyPlan'), 'click', () => {
    if (!aiPlan || aiPlan.lines.length === 0) {
      setStatus('Generate an AI plan first', 'error');
      return;
    }
    if (!selectedStoreId) {
      setStatus('Pick a store first', 'error');
      return;
    }
    const plan = aiPlan;
    const btn = document.querySelector('#applyPlan') as HTMLButtonElement;
    btn.disabled = true;
    void client()
      .replaceCart(selectedStoreId, plan.lines)
      .then(() => loadCart())
      .then(() =>
        setStatus(
          `AI plan applied: ${plan.lines.length} lines · ₹${(planTotalPaisa(plan) / 100).toFixed(2)} (replaced cart)`,
        ),
      )
      .catch((e) => setStatus(e instanceof Error ? e.message : String(e)))
      .finally(() => {
        btn.disabled = false;
      });
  });
on(document.querySelector('#loadGourmet'), 'click', () => {
    void client()
      .gourmetSection()
      .then((g) => {
        gourmet = g;
        setStatus('Gourmet loaded');
      })
      .catch((e) => setStatus(String(e)));
  });
on(document.querySelector('#claimInvite'), 'click', () => {
    const code = (document.querySelector('#inviteCode') as HTMLInputElement).value.trim();
    if (!code) {
      setStatus('Enter an invite code');
      return;
    }
    void client()
      .claimInvite(code)
      .then(() => {
        setStatus('Pro claimed!');
        void client().getCoins().then((c) => { coinsPaisa = c.balancePaisa; });
      })
      .catch((e) => setStatus(`Claim failed: ${String(e)}`));
  });
on(document.querySelector('#loadMember'), 'click', () => {
    void client()
      .getMembership()
      .then((m) => {
        membership = m;
        return client().getCoins();
      })
      .then((c) => {
        coinsPaisa = c.balancePaisa;
        setStatus('Membership loaded');
      })
      .catch((e) => setStatus(String(e)));
  });
on(document.querySelector('#loadRxItems'), 'click', () => {
    const pid = (document.querySelector('#rxPharmacy') as HTMLSelectElement).value;
    if (!pid) {
      setStatus('Pick a pharmacy first');
      return;
    }
    void client()
      .listPharmacyItems(pid)
      .then((items) => {
        rxItems = items;
        setStatus('Rx items loaded');
      })
      .catch((e) => setStatus(String(e)));
  });
on(document.querySelector('#submitRx'), 'click', () => {
    const pid = (document.querySelector('#rxPharmacy') as HTMLSelectElement).value;
    if (!pid || rxItems.length === 0) {
      setStatus('Load items first');
      return;
    }
    const rxItem = rxItems.find((i) => i.schedule === 'H') ?? rxItems[0]!;
    const expires = new Date(Date.now() + 365 * 86_400_000).toISOString();
    void client()
      .submitPrescription('Dr. Demo', expires, [rxItem.id])
      .then(() => {
        rxStatus = `Rx submitted for ${rxItem.name} — pending pharmacist review`;
        setStatus('Rx submitted');
      })
      .catch((e) => setStatus(String(e)));
  });
on(document.querySelector('#buyRx'), 'click', () => {
    const pid = (document.querySelector('#rxPharmacy') as HTMLSelectElement).value;
    if (!pid || rxItems.length === 0) {
      setStatus('Load items first');
      return;
    }
    void client()
      .createPharmacyOrder(pid, [{ itemId: rxItems[0]!.id, quantity: 1 }])
      .then((o) => {
        rxStatus = `Order ${o.status} · ₹${(o.totalPaisa / 100).toFixed(2)}`;
        setStatus('Pharmacy order placed');
      })
      .catch((e) => {
        rxStatus = `Blocked: ${String(e)}`;
        setStatus('Rx gate blocked');
      });
  });
on(document.querySelector('#loadSecurity'), 'click', () => {
    void (async () => {
      try {
        mySessions = await client().listSessions();
        myCredentials = await client().listCredentials();
        loginHistory = await client().loginHistory();
        setStatus('Security loaded');
      } catch (e) {
        setStatus(`Security failed: ${String(e)}`);
      }
    })();
  });
on(document.querySelector('#register'), 'click', () => {
    const email = (document.querySelector('#email') as HTMLInputElement).value.trim();
    if (!email) {
      setStatus('Enter an email first');
      return;
    }
    void passkeyRegister(email)
      .then((msg) => setStatus(msg))
      .catch((e) => setStatus(`Register failed: ${String(e)}`));
  });
on(document.querySelector('#passkeyLogin'), 'click', () => {
    void passkeyLogin()
      .then((msg) => {
        setStatus(msg);
        void loadStores().catch((e) => setStatus(String(e)));
      })
      .catch((e) => setStatus(`Login failed: ${String(e)}`));
  });
on(document.querySelector('#showDevTools'), 'click', () => {
    const panel = document.querySelector('#devToolsPanel') as HTMLElement;
    if (panel) panel.style.display = panel.style.display === 'none' ? '' : 'none';
  });
  on(document.querySelector('#saveToken'), 'click', () => {
    const el = document.querySelector('#token') as HTMLTextAreaElement;
    token = el.value.trim();
    localStorage.setItem('faltu_token', token);
    connectSocket(jwtSub(token));
    setStatus('Token saved');
    void loadStores().catch((e) => setStatus(String(e)));
  });
on(document.querySelector('#devLogin'), 'click', () => {
    void fetch(`${API_BASE}/auth/dev-login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ userId: SEED_BUYER_ID, role: 'buyer' }),
    })
      .then(async (res) => {
        if (!res.ok) throw new Error(await res.text());
        return res.json() as Promise<{ token: string }>;
      })
      .then((body) => {
        token = body.token;
        // ADR-024: backend always sets HttpOnly cookies; store token only as
        // fallback for environments where cookies are blocked (cross-port dev).
        try { localStorage.setItem('faltu_token', token); } catch { /* noop */ }
        const el = document.querySelector('#token') as HTMLTextAreaElement | null;
        if (el) el.value = token;
        connectSocket(jwtSub(token));
        setStatus('Dev login OK (seed buyer)');
        return loadStores();
      })
      .catch((e) => setStatus(`Dev login failed: ${String(e)}`));
  });
on(document.querySelector('#cookieLogin'), 'click', () => {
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
      .catch((e) => setStatus(`Cookie login failed: ${String(e)}`));
  });
on(document.querySelector('#csrfTest'), 'click', () => {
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
on(document.querySelector('#whoami'), 'click', () => {
    void client()
      .me()
      .then((u) => setStatus(`sub=${u.sub} role=${u.role}`))
      .catch((e) => setStatus(String(e)));
  });
  // Logout: clear cookies server-side + local token + reset UI
  on(document.querySelector('#logoutBtn'), 'click', () => {
    void fetch(`${API_BASE}/auth/logout`, { method: 'POST', credentials: 'include' })
      .then(() => {
        token = '';
        try { localStorage.removeItem('faltu_token'); } catch { /* noop */ }
        ws?.close();
        ws = null;
        cart = null;
        recentOrders = [];
        notifications = [];
        selectedStoreId = '';
        setStatus('Logged out');
        render();
      })
      .catch((e) => setStatus(`Logout failed: ${String(e)}`));
  });
on(document.querySelector('#themeToggle'), 'click', () => {
    const dark = document.documentElement.classList.toggle('dark');
    localStorage.setItem('faltu_theme', dark ? 'dark' : 'light');
    render();
  });
on(document.querySelector('#reload'), 'click', () => {
    void loadStores().catch((e) => setStatus(String(e)));
  });
  document.querySelector('#city')?.addEventListener('change', (ev) => {
    selectedCitySlug = (ev.target as HTMLSelectElement).value;
    const city = selectedCity();
    if (city?.defaultStoreId) selectedStoreId = String(city.defaultStoreId);
    render();
    void loadProducts()
      .then(() => setStatus(`City ${selectedCitySlug} · fee ${city?.deliveryFeePaisa ?? '—'}p`))
      .catch((e) => setStatus(String(e)));
  });
  document.querySelectorAll('[data-store-id]').forEach((btn) => {
    on(btn, 'click', () => {
      selectedStoreId = (btn as HTMLElement).dataset['storeId']!;
      void loadProducts().then(() => render()).catch((e) => setStatus(String(e)));
    });
  });
  // Category chip click handler
  document.querySelectorAll('[data-cat]').forEach((btn) => {
    on(btn, 'click', () => {
      productCategory = (btn as HTMLElement).dataset['cat'] ?? '';
      void loadProducts().then(() => patchProductList()).catch((e) => setStatus(String(e)));
    });
  });
let searchDebounce = 0;
function doSearch() {
  productQuery = (document.querySelector('#q') as HTMLInputElement)?.value.trim() ?? '';
  if (productQuery && !recentSearches.includes(productQuery)) {
    recentSearches = [productQuery, ...recentSearches.slice(0, 9)];
  }
  void loadProducts()
    .then(() => {
      render();
      setStatus(
        productQuery
          ? `Search "${productQuery}" · ${searchBackend || '—'}`
          : `All products · ${searchBackend || '—'}`,
      );
    })
    .catch((e) => setStatus(String(e)));
}
on(document.querySelector('#search'), 'click', doSearch);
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
  if (query.length < 2) { ac.style.display = 'none'; acSelected = -1; return; }
  const suggestions: { type: 'category' | 'product'; label: string; value: string }[] = [];
  categories.forEach((c) => {
    if (c.value.toLowerCase().includes(query)) {
      suggestions.push({ type: 'category', label: `${c.value} (${c.count})`, value: c.value });
    }
  });
  products.forEach((p) => {
    if (p.name.toLowerCase().includes(query) && suggestions.length < 8) {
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
          ${s.type === 'category' ? '📂' : '🔍'} ${escapeHtml(s.label)}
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
    void loadProducts().then(() => patchProductList()).catch((e) => setStatus(String(e)));
  } else if (input && value) {
    input.value = value;
    doSearch();
  }
  if (ac) ac.style.display = 'none';
  acSelected = -1;
}
document.addEventListener('click', (e) => {
  const ac = document.querySelector('#searchAutocomplete') as HTMLElement | null;
  const q = document.querySelector('#q');
  if (ac && q && !q.contains(e.target as Node) && !ac.contains(e.target as Node)) {
    ac.style.display = 'none';
  }
});

  // P4-23: Voice search with recording visual feedback
  const voiceBtn = document.querySelector('#voiceSearch');
  if (voiceBtn) {
    on(voiceBtn, 'click', async () => {
      if (!('webkitSpeechRecognition' in window) && !('SpeechRecognition' in window)) {
        setStatus('Voice search not supported in this browser');
        return;
      }
      // @ts-ignore — SpeechRecognition API types vary by browser
      const recognition: any = new (window.SpeechRecognition || window.webkitSpeechRecognition)();
      recognition.continuous = false;
      recognition.interimResults = false;
      recognition.lang = 'en-IN';
      voiceBtn.classList.add('icon-btn--recording');
      (voiceBtn as HTMLElement).setAttribute('aria-label', 'Listening…');

      recognition.onresult = (event: any) => {
        const transcript = event.results[0][0].transcript;
        (document.querySelector('#q') as HTMLInputElement).value = transcript.trim();
        productQuery = transcript.trim();
        if (productQuery && !recentSearches.includes(productQuery)) {
          recentSearches = [productQuery, ...recentSearches.slice(0, 9)];
        }
        void loadProducts().then(() => render()).catch((e) => setStatus(String(e)));
      };

      recognition.onerror = (event: any) => {
        setStatus('Voice recognition error: ' + event.error);
      };

      recognition.onspeechend = () => {
        recognition.stop();
        voiceBtn.classList.remove('icon-btn--recording');
        (voiceBtn as HTMLElement).setAttribute('aria-label', 'Voice search');
      };

      recognition.onend = () => {
        voiceBtn.classList.remove('icon-btn--recording');
        (voiceBtn as HTMLElement).setAttribute('aria-label', 'Voice search');
      };

      recognition.start();
    });
  }
on(document.querySelector('#cycleSort'), 'click', () => {
    productSort =
      productSort === 'name'
        ? 'price_asc'
        : productSort === 'price_asc'
          ? 'price_desc'
          : 'name';
    void loadProducts()
      .then(() => { patchProductList(); setStatus(`Sort · ${productSort}`); })
      .catch((e) => setStatus(String(e)));
  });
on(document.querySelector('#toggleInStock'), 'click', () => {
    productInStockOnly = !productInStockOnly;
    void loadProducts()
      .then(() => { patchProductList(); setStatus(productInStockOnly ? 'Products · in stock only' : 'Products · all stock'); })
      .catch((e) => setStatus(String(e)));
  });
on(document.querySelector('#toggleVeg'), 'click', () => {
    vegOnlyFilter = vegOnlyFilter === null ? true : vegOnlyFilter === true ? false : null;
    void loadProducts()
      .then(() => { patchProductList(); setStatus(vegOnlyFilter === true ? 'Products · veg only' : vegOnlyFilter === false ? 'Products · non-veg only' : 'Products · all items'); })
      .catch((e) => setStatus(String(e)));
  });
  document.querySelector('#q')?.addEventListener('keydown', (ev) => {
    if ((ev as KeyboardEvent).key === 'Enter') {
      productQuery = (document.querySelector('#q') as HTMLInputElement).value.trim();
      void loadProducts().catch((e) => setStatus(String(e)));
    }
  });
  document.querySelectorAll('[data-service-mode]').forEach((btn) => {
    on(btn, 'click', () => {
      const mode = ((btn as HTMLElement).dataset['serviceMode'] as 'grocery' | 'restaurants') ?? 'grocery';
      if (mode === serviceMode) return;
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
    on(btn, 'click', () => {
      searchMode = ((btn as HTMLElement).dataset['mode'] as 'restaurants' | 'dishes') ?? 'restaurants';
      // Update active state
      document.querySelectorAll('[data-mode]').forEach((b) => b.classList.toggle('ghost', b !== btn));
      // Filter products by mode — for now, just reload with the same query in the new mode
      void loadProducts().then(() => render()).catch((e) => setStatus(String(e)));
    });
  });
  document.querySelectorAll('[data-cuisine]').forEach((btn) => {
    on(btn, 'click', () => {
      const cuisine = (btn as HTMLElement).dataset['cuisine'] ?? '';
      productQuery = cuisine;
      document.querySelectorAll('[data-cuisine]').forEach((b) => b.classList.toggle('cuisine-chip--active', b === btn));
      void loadProducts().then(() => render()).catch((e) => setStatus(String(e)));
    });
  });
  
  document.querySelectorAll('[data-recent]').forEach((btn) => {
    on(btn, 'click', () => {
      const q = (btn as HTMLElement).dataset['recent'] ?? '';
      if (q) {
        productQuery = q;
        // Move to top of recent searches
        recentSearches = [q, ...recentSearches.filter((r) => r !== q)].slice(0, 10);
        void loadProducts().catch((e) => setStatus(String(e)));
      }
    });
  });
  document.querySelectorAll('[data-buy]').forEach((btn) => {
    on(btn, 'click', () => {
      const id = (btn as HTMLElement).dataset['buy'];
      if (id) void placeAndPay(id);
    });
  });
  document.querySelectorAll('[data-add-order]').forEach((btn) => {
    on(btn, 'click', () => {
      const productId = (btn as HTMLElement).dataset['add-order']!;
      const open = openPaidOrder();
      if (!open) {
        setStatus('No PAYMENT_CONFIRMED order in list');
        return;
      }
      void client()
        .addOrderItems(String(open.id), [{ productId, quantity: 1 }])
        .then((o) => {
          lastOrder = o;
          const sec = Math.ceil((o.addItemsWindowMsRemaining ?? 0) / 1000);
          const pay =
            o.paymentAmountPaisa != null ? ` · pay ${o.paymentAmountPaisa}p` : '';
          setStatus(
            `Added +${o.addedPaisa ?? '?'}p → total ${o.totalPaisa}p${pay} · window ${sec}s left`,
          );
          return loadOrders();
        })
        .then(() => render())
        .catch((e) => setStatus(String(e)));
    });
  });
  document.querySelectorAll('[data-cart]').forEach((btn) => {
    on(btn, 'click', () => {
      const id = (btn as HTMLElement).dataset['cart'];
      if (id) void addToCart(id);
    });
  });
  document.querySelectorAll('[data-fav]').forEach((btn) => {
    on(btn, 'click', () => {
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
        .catch((e) => setStatus(String(e)));
    });
  });
  document.querySelectorAll('[data-detail]').forEach((btn) => {
    on(btn, 'click', () => {
      const id = (btn as HTMLElement).dataset['detail'];
      if (id) showItemDetail(id);
    });
  });
on(document.querySelector('#favsToCart'), 'click', () => {
    // Stage 45: prefer selected store when favorites span stores
    void client()
      .favoritesToCart(selectedStoreId ? { storeId: selectedStoreId } : undefined)
      .then((r) => {
        cart = r.cart;
        if (r.storeId) selectedStoreId = r.storeId;
        setStatus(
          `Saved → cart +${r.added}${r.skipped ? ` · skipped ${r.skipped} other store` : ''}`,
        );
        render();
      })
      .catch((e) => setStatus(String(e)));
  });
on(document.querySelector('#favsToCartClear'), 'click', () => {
    void client()
      .favoritesToCart({
        clear: true,
        ...(selectedStoreId ? { storeId: selectedStoreId } : {}),
      })
      .then((r) => loadFavorites().then(() => r))
      .then((r) => {
        cart = r.cart;
        if (r.storeId) selectedStoreId = r.storeId;
        setStatus(
          `Saved → cart +${r.added} · cleared ${r.cleared ?? 0}${
            r.skipped ? ` · skipped ${r.skipped}` : ''
          }`,
        );
        render();
      })
      .catch((e) => setStatus(String(e)));
  });
on(document.querySelector('#clearFavs'), 'click', () => {
    // Stage 43: confirm before destructive clear-all
    const n = favorites?.items?.length ?? 0;
    if (n > 0 && !window.confirm(`Clear all ${n} saved product(s)?`)) {
      return;
    }
    void client()
      .clearFavorites()
      .then((r) => {
        favorites = r;
        setStatus(`Cleared ${r.cleared} saved item(s)`);
        render();
      })
      .catch((e) => setStatus(String(e)));
  });
  document.querySelectorAll('[data-uncart]').forEach((btn) => {
    on(btn, 'click', () => {
      const id = (btn as HTMLElement).dataset['uncart']!;
      void client()
        .removeCartItem(id)
        .then(() => loadCart())
        .then(() => {
          setStatus('Removed from cart');
          render();
        })
        .catch((e) => setStatus(String(e)));
    });
  });
  document.querySelectorAll('[data-qty-inc]').forEach((btn) => {
    on(btn, 'click', () => {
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
        else cart.items.push({ productId: id, quantity: next, unitPricePaisa: 0 } as any);
      }
      patchCartQty(id);
      void client()
        .setCartItemQuantity(id, next)
        .then(() => loadCart())
        .then(() => { setStatus(`Qty ${short(id)} → ${next}`); patchCartQty(id); })
        .catch((e) => { cart = prevCart; setStatus(String(e), 'error'); render(); });
    });
  });
  document.querySelectorAll('[data-revoke]').forEach((btn) => {
    on(btn, 'click', () => {
      const sessionId = (btn as HTMLElement).dataset['revoke']!;
      void client()
        .revokeSession(sessionId)
        .then(() => {
          mySessions = mySessions.filter((s) => s.sessionId !== sessionId);
          setStatus('Session revoked');
        })
        .catch((e) => setStatus(String(e)));
    });
  });
  document.querySelectorAll('[data-del-cred]').forEach((btn) => {
    on(btn, 'click', () => {
      const credentialId = (btn as HTMLElement).dataset['delCred']!;
      void client()
        .deleteCredential(credentialId)
        .then(() => {
          myCredentials = myCredentials.filter((c) => c.credentialId !== credentialId);
          setStatus('Passkey removed');
        })
        .catch((e) => setStatus(String(e)));
    });
  });
  document.querySelectorAll('[data-qty-dec]').forEach((btn) => {
    on(btn, 'click', () => {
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
                  .catch((e) => setStatus(String(e), 'error'));
              };
              toast.appendChild(undoBtn);
            }
          } else {
            setStatus(`Qty ${short(id)} → ${next}`);
          }
        })
        .catch((e) => { cart = prevCart; setStatus(String(e), 'error'); render(); });
    });
  });
on(document.querySelector('#trimStock'), 'click', () => {
    void client()
      .trimCartStock()
      .then((r) => {
        cart = r.cart;
        cartStock = r.stock;
        setStatus(
          `Trimmed ${r.trimmed} line(s)${r.removed ? ` · removed ${r.removed}` : ''} · stock ${r.stock.ok ? 'ok' : 'still short'}`,
        );
        render();
      })
      .catch((e) => setStatus(String(e)));
  });
on(document.querySelector('#clearCart'), 'click', () => {
    if (!cart?.items?.length) return;
    const count = cart.items.reduce((s, i) => s + i.quantity, 0);
    const dialog = document.createElement('div');
    dialog.className = 'cart-clear-confirm';
    dialog.innerHTML = `<div class="cart-clear-dialog">
      <h3>Clear cart?</h3>
      <p>This will remove ${count} item${count > 1 ? 's' : ''} from your cart.</p>
      <div class="row" style="gap:.5rem">
        <button type="button" class="ghost" id="cancelClear">Cancel</button>
        <button type="button" class="danger" id="confirmClear">Clear cart</button>
      </div>
    </div>`;
    document.body.appendChild(dialog);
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
        .catch((e) => setStatus(String(e)));
    });
    dialog.addEventListener('click', (e) => { if (e.target === dialog) dialog.remove(); });
  });
  on(document.querySelector('#floatingCart'), 'click', () => {
    document.querySelector('#cart-section')?.scrollIntoView({ behavior: 'smooth' });
  });
  document.querySelector('#floatingCart')?.addEventListener('keydown', (e) => {
    if ((e as KeyboardEvent).key === 'Enter') document.querySelector('#cart-section')?.scrollIntoView({ behavior: 'smooth' });
  });
on(document.querySelector('#reorder'), 'click', () => {
    void reorderOrder().catch((e) => setStatus(String(e)));
  });
on(document.querySelector('#checkSvc'), 'click', () => {
    pinLat = (document.querySelector('#pinLat') as HTMLInputElement).value.trim();
    pinLng = (document.querySelector('#pinLng') as HTMLInputElement).value.trim();
    const lat = Number(pinLat);
    const lng = Number(pinLng);
    void client()
      .checkServiceability({ lat, lng, citySlug: selectedCitySlug })
      .then(async (r) => {
        serviceability = r;
        if (r.serviceable) {
          // Stage 28 lite: auto-save pin after successful check
          try {
            await client().setDeliveryPin({ lat, lng, citySlug: selectedCitySlug });
          } catch {
            /* non-fatal */
          }
        }
        setStatus(
          r.serviceable
            ? `Deliverable · ${r.best?.cityName} · ${r.best?.distanceKm} km · ETA ${r.best?.etaMinutes}m · pin saved`
            : `Not deliverable · nearest ${r.hits[0]?.cityName ?? '—'} ${r.hits[0]?.distanceKm ?? ''}km`,
        );
      })
      .catch((e) => setStatus(String(e)));
  });
on(document.querySelector('#savePin'), 'click', () => {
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
        pinLabel = p.label ? String(p.label) : '';
        setStatus(
          `Pin saved · ${p.lat}, ${p.lng}${p.citySlug ? ` · ${p.citySlug}` : ''}${
            p.label ? ` · “${p.label}”` : ''
          }`,
        );
        render();
      })
      .catch((e) => setStatus(String(e)));
  });
on(document.querySelector('#reloadOrders'), 'click', () => {
    void loadOrders()
      .then(() => {
        render();
        setStatus(`Orders · ${recentOrders.length}`);
      })
      .catch((e) => setStatus(String(e)));
  });
  document.querySelectorAll('[data-order-status]').forEach((btn) => {
    on(btn, 'click', () => {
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
        .catch((e) => setStatus(String(e)));
    });
  });
  document.querySelectorAll('[data-reorder]').forEach((btn) => {
    on(btn, 'click', () => {
      const id = (btn as HTMLElement).dataset['reorder']!;
      void reorderOrder(id).catch((e) => setStatus(String(e)));
    });
  });
  document.querySelectorAll('[data-reorder-pay]').forEach((btn) => {
    on(btn, 'click', () => {
      const id = (btn as HTMLElement).dataset['reorderPay']!;
      void reorderOrder(id)
        .then(() => checkoutCartAndPay())
        .catch((e) => setStatus(String(e), 'error'));
    });
  });
  document.querySelectorAll('[data-timeline]').forEach((btn) => {
    on(btn, 'click', () => {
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
          setStatus(`Track ${short(id)} · ${tl.phase} · ${tl.status} · ${eta}${rateNote}`);
          render();
        })
        .catch((e) => setStatus(String(e)));
    });
  });
on(document.querySelector('#closeTimeline'), 'click', () => {
    orderTimeline = null;
    render();
  });
on(document.querySelector('#editNote'), 'click', () => {
    if (!orderTimeline) return;
    const id = orderTimeline.orderId;
    const next = window.prompt(
      'Delivery note (empty clears)',
      orderTimeline.deliveryNote ?? '',
    );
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
      .catch((e) => setStatus(String(e)));
  });
on(document.querySelector('#deleteRating'), 'click', () => {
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
      .catch((e) => setStatus(String(e)));
  });
  document.querySelectorAll('[data-extra-tip]').forEach((btn) => {
    on(btn, 'click', () => {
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
        .catch((e) => setStatus(String(e)));
    });
  });
  document.querySelectorAll('[data-edit-tip]').forEach((btn) => {
    on(btn, 'click', () => {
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
        .catch((e) => setStatus(String(e)));
    });
  });
on(document.querySelector('#deleteTip'), 'click', () => {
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
      .catch((e) => setStatus(String(e)));
  });
on(document.querySelector('#saveToBook'), 'click', () => {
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
      .catch((e) => setStatus(String(e)));
  });
  document.querySelectorAll('[data-use-pin]').forEach((btn) => {
    on(btn, 'click', () => {
      const id = (btn as HTMLElement).dataset['usePin']!;
      void client()
        .useDeliveryPin(id)
        .then((r) => {
          pinLat = String(r.pin.lat);
          pinLng = String(r.pin.lng);
          pinLabel = r.pin.label ? String(r.pin.label) : '';
          setStatus(
            `Using ${r.pin.label || `${r.pin.lat},${r.pin.lng}`} as primary pin`,
          );
          render();
        })
        .catch((e) => setStatus(String(e)));
    });
  });
  document.querySelectorAll('[data-rm-pin]').forEach((btn) => {
    on(btn, 'click', () => {
      const id = (btn as HTMLElement).dataset['rmPin']!;
      void client()
        .removeDeliveryPin(id)
        .then((book) => {
          addressBook = book.items ?? [];
          setStatus(`Address removed · ${addressBook.length} left`);
          render();
        })
        .catch((e) => setStatus(String(e)));
    });
  });
  document.querySelectorAll('[data-rate]').forEach((btn) => {
    on(btn, 'click', () => {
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
            setStatus(`Cannot rate ${short(id)} · ${tl.status}`);
          }
          render();
        })
        .catch((e) => setStatus(String(e)));
    });
  });
  document.querySelectorAll('[data-rate-stars]').forEach((btn) => {
    on(btn, 'click', () => {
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
        .catch((e) => setStatus(String(e)));
    });
  });
  document.querySelectorAll('[data-edit-rate-stars]').forEach((btn) => {
    on(btn, 'click', () => {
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
        .catch((e) => setStatus(String(e)));
    });
  });
  document.querySelectorAll('[data-return]').forEach((btn) => {
    on(btn, 'click', () => {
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
              `Return requested ${short(ret.orderId)} · ${ret.status} · #${short(ret.id)}${ret.evidenceUrls.length ? ' · photo attached' : ''}`,
            );
            return loadOrders();
          })
          .then(() => render())
          .catch((e) => setStatus(String(e), 'error'));
      }).catch(() => undefined);
    });
  });
  document.querySelectorAll('[data-cancel]').forEach((btn) => {
    on(btn, 'click', () => {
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
            setStatus(`Cancelled ${short(id)} · ${o.status}${refundNote}${reasonNote}`);
            return loadOrders();
          })
          .then(() => render())
          .catch((e) => setStatus(String(e), 'error'));
      }).catch(() => undefined);
    });
  });
on(document.querySelector('#aiReorder'), 'click', () => {
    void client()
      .reorderBest()
      .then((r) => {
        cart = r.cart;
        setStatus(
          `AI reorder from ${short(r.sourceOrderId)} (${r.candidate.status}) · ${r.cart.items.length} line(s)`,
        );
        render();
        void loadCart();
      })
      .catch((e) => setStatus(String(e)));
  });
  on(document.querySelector('#checkoutCart'), 'click', () => {
    promoCode =
      (document.querySelector('#promoCode') as HTMLInputElement | null)?.value.trim() ??
      promoCode;
    deliveryNote =
      (document.querySelector('#deliveryNote') as HTMLInputElement | null)?.value.trim() ??
      deliveryNote;
    void checkoutCartAndPay();
  });
  document.querySelectorAll('[data-tip]').forEach((btn) => {
    on(btn, 'click', () => {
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
  document.querySelectorAll('[data-note-code]').forEach((btn) => {
    on(btn, 'click', () => {
      deliveryNoteCode = (btn as HTMLElement).dataset['noteCode'] ?? '';
      render();
    });
  });
  document.querySelectorAll('[data-promo]').forEach((btn) => {
    on(btn, 'click', () => {
      promoCode = (btn as HTMLElement).dataset['promo'] ?? '';
      render();
    });
  });
on(document.querySelector('#reloadNotifs'), 'click', () => {
    void loadNotifications()
      .then(() => {
        render();
        setStatus(`Inbox refreshed · ${notifUnread} unread`);
      })
      .catch((e) => setStatus(String(e)));
  });
on(document.querySelector('#toggleUnreadOnly'), 'click', () => {
    notifUnreadOnly = !notifUnreadOnly;
    void loadNotifications()
      .then(() => {
        render();
        setStatus(notifUnreadOnly ? 'Inbox · unread only' : 'Inbox · all');
      })
      .catch((e) => setStatus(String(e)));
  });
on(document.querySelector('#toggleNotifType'), 'click', () => {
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
      .catch((e) => setStatus(String(e)));
  });
on(document.querySelector('#markAllNotifs'), 'click', () => {
    void client()
      .markAllNotificationsRead()
      .then((r) => {
        setStatus(`Marked ${r.updated} notification(s) read`);
        return loadNotifications();
      })
      .then(() => render())
      .catch((e) => setStatus(String(e)));
  });
on(document.querySelector('#clearAllNotifs'), 'click', () => {
    if (!window.confirm('Delete all notifications?')) return;
    void client()
      .clearAllNotifications()
      .then((r) => {
        setStatus(`Cleared ${r.deleted} notification(s)`);
        return loadNotifications();
      })
      .then(() => render())
      .catch((e) => setStatus(String(e)));
  });
  document.querySelectorAll('[data-plan-retry]').forEach((btn) => {
    on(btn, 'click', () => {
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
    on(btn, 'click', () => {
      const id = (btn as HTMLElement).dataset['read']!;
      void client()
        .markNotificationRead(id)
        .then(() => loadNotifications())
        .then(() => setStatus(`Read ${short(id)}`))
        .catch((e) => setStatus(String(e)));
    });
  });
  document.querySelectorAll('[data-unread]').forEach((btn) => {
    on(btn, 'click', () => {
      const id = (btn as HTMLElement).dataset['unread']!;
      void client()
        .markNotificationUnread(id)
        .then(() => loadNotifications())
        .then(() => setStatus(`Unread ${short(id)}`))
        .catch((e) => setStatus(String(e)));
    });
  });
  document.querySelectorAll('[data-del-notif]').forEach((btn) => {
    on(btn, 'click', () => {
      const id = (btn as HTMLElement).dataset['delNotif']!;
      void client()
        .deleteNotification(id)
        .then(() => loadNotifications())
        .then(() => setStatus(`Deleted ${short(id)}`))
        .catch((e) => setStatus(String(e)));
    });
  });
  document.querySelectorAll('[data-scroll-to]').forEach((btn) => {
    on(btn, 'click', () => {
      const targetId = (btn as HTMLElement).dataset['scroll-to'];
      if (!targetId) return;
      const target = document.getElementById(targetId);
      if (target) {
        target.scrollIntoView({ behavior: 'smooth', block: 'start' });
        document.querySelectorAll('.mobile-nav-item').forEach((item) => {
          item.classList.toggle('mobile-nav-item--active', item === btn);
        });
      }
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
    if (savedToast) {
      const tc = document.querySelector('#toast-container');
      if (tc && !tc.firstElementChild) tc.appendChild(savedToast);
    }
  });
}

const LOW_STOCK_NUDGE = 3;

/**
 * Show item detail modal — displays full product information including
 * description, category, price, and dietary indicators.
 */
function showItemDetail(productId: string) {
  const product = products.find((p) => p.id === productId);
  if (!product) return;

  const isVeg = (product as any).veg === true || (product as any).veg === 'true';
  const overlay = document.createElement('div');
  overlay.style.cssText = 'position:fixed;inset:0;z-index:var(--z-modal,500);background:var(--color-scrim);display:flex;align-items:center;justify-content:center';
  overlay.innerHTML = `
    <div class="card" style="max-width:24rem;width:calc(100% - 2rem);margin:0;max-height:80vh;overflow-y:auto">
      <div style="display:flex;justify-content:space-between;align-items:start;margin-bottom:1rem">
        <h2 style="margin:0;font-size:1.125rem">${escapeHtml(product.name)}</h2>
        <button type="button" class="ghost" id="closeItemDetail" aria-label="Close">×</button>
      </div>
      ${product.imageUrl ? `<img src="${escapeHtml(API_BASE + product.imageUrl)}" alt="${escapeHtml(product.name)}" style="width:100%;height:12rem;object-fit:cover;border-radius:var(--radius-md);margin-bottom:1rem" />` : ''}
      <div style="display:flex;align-items:center;gap:0.5rem;margin-bottom:0.75rem">
        <span style="font-size:1.25rem;font-weight:800;color:var(--color-text-strong)">${fmtPaisa(product.pricePaisa)}</span>
        ${isVeg ? '<span class="veg-badge" title="Vegetarian">🟢 Vegetarian</span>' : '<span class="veg-badge" title="Non-vegetarian">🔴 Non-vegetarian</span>'}
      </div>
      ${product.category ? `<div style="margin-bottom:0.75rem"><span class="badge">${escapeHtml(String(product.category))}</span></div>` : ''}
      ${product.description ? `<p style="margin:0 0 0.75rem;color:var(--color-text-secondary);font-size:0.875rem;line-height:1.5">${escapeHtml(product.description)}</p>` : ''}
      ${product.available != null ? `<div style="margin-bottom:0.75rem;font-size:0.8125rem;color:${product.available > 0 ? 'var(--color-status-success)' : 'var(--color-danger)'}">${product.available > 0 ? `${product.available} in stock` : 'Out of stock'}</div>` : ''}
      <div style="display:flex;gap:0.5rem;margin-top:1rem">
        ${cartControl(product)}
        <button type="button" data-buy="${product.id}" ${product.available === 0 ? 'disabled' : ''} title="Pay now for this item">⚡ Buy now</button>
      </div>
    </div>
  `;
  document.body.appendChild(overlay);
  overlay.addEventListener('click', (e) => { if (e.target === overlay) overlay.remove(); });
  overlay.querySelector('#closeItemDetail')?.addEventListener('click', () => overlay.remove());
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

function fmtWindow(ms: number): string {
  if (ms <= 0) return 'closed';
  const h = Math.floor(ms / 3_600_000);
  const m = Math.ceil((ms % 3_600_000) / 60_000);
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

function escapeHtml(s: string) {
  return s
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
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

void refreshHealth().then(() => {
  render();
  connectSocket(jwtSub(token));
  if (token) {
    const boot = loadStores().catch((e) => setStatus(String(e)));
    if (prototypesOn) {
      void client()
        .listPharmacies()
        .then((p) => {
          pharmacies = p;
        })
        .catch(() => undefined);
    }
    // LEE: skeletons render until the full boot chain (stores → cart/orders → products) settles.
    void boot.finally(() => {
      bootLoading = false;
      render();
    });
  } else {
    bootLoading = false;
  }
});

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

/** Live order-status pushes via ws-gateway (Redis pub/sub fan-out on the server side). */
let wsRetries = 0;
let wsHeartbeat: ReturnType<typeof setInterval> | undefined;
function connectSocket(userId: string | null) {
  ws?.close();
  ws = null;
  clearInterval(wsHeartbeat);
  wsRetries = 0;
  if (!userId || !token) return;
  function attempt() {
    const s = new WebSocket(`${WS_URL}?token=${encodeURIComponent(token)}`);
    ws = s;
    s.addEventListener('open', () => {
      wsRetries = 0;
      s.send(JSON.stringify({ type: 'subscribe', channel: `user:${userId}` }));
      wsHeartbeat = setInterval(() => {
        if (s.readyState === WebSocket.OPEN) s.send(JSON.stringify({ type: 'ping' }));
      }, 30_000);
    });
    s.addEventListener('message', (ev) => {
      let msg: unknown;
      try { msg = JSON.parse(String(ev.data)); } catch { return; }
      const m = msg as { event?: string };
      if (m.event === 'order.status' || m.event === 'order.substituted') {
        setStatus('Live order update pushed — refreshing');
        void loadOrders().then(() => loadNotifications()).then(() => render()).catch(() => undefined);
      }
    });
    s.addEventListener('close', () => {
      clearInterval(wsHeartbeat);
      if (ws === s) {
        ws = null;
        wsRetries++;
        // ponytail: exponential backoff, max 30s reconnect
        setTimeout(attempt, Math.min(1000 * 2 ** wsRetries, 30_000));
      }
    });
  }
  attempt();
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
