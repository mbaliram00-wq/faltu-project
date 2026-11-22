/**
 * Supplier receiving console — browser cookie session with role-bound OTP sign-in.
 * Retail stock changes only through server-authorized replenishment receipts.
 */
import {
  createApiClient,
  type AuthUser,
  type InventoryLevel,
  type Notification,
  type Store,
  type StoreProduct,
} from '@faltu/api-client';
import '@faltu/web-tokens/tokens.css';
import '@faltu/web-tokens/components.css';
import './style.css';
import { darkModeDefault, escapeHtml, short, bindEvent } from '@faltu/utils/ui';
import { clearLegacyAuthStorage, readCsrfHeader, restoreBrowserSession, sendLoginOtp, verifyLoginOtp, type OtpPolicy } from '@faltu/utils/login-otp';
import { connectOpsSocket, type OpsSocket } from '@faltu/utils/ws';
import { canConfirmReceipt } from './replenishment-guards';

const API_BASE = (import.meta.env.VITE_API_URL as string | undefined) ?? 'http://localhost:3000';
const root = document.querySelector('#app');
if (!root) throw new Error('#app missing');

type Tab = 'stock' | 'replenish' | 'orders' | 'pricing' | 'settlements' | 'notifications';
const TABS: Tab[] = ['stock', 'replenish', 'orders', 'pricing', 'settlements', 'notifications'];
const TAB_LABELS: Record<Tab, string> = {
  stock: 'Stock',
  replenish: 'Replenish',
  orders: 'Orders',
  pricing: 'Pricing',
  settlements: 'Settlements',
  notifications: 'Notifications',
};

let token = ''; // Ephemeral WebSocket token; the HTTP API uses HttpOnly cookies.
clearLegacyAuthStorage();
const STAFF_ROLES = ['supplier', 'manager', 'partner', 'admin'] as const;
type StaffRole = (typeof STAFF_ROLES)[number];
let authRole: StaffRole = 'supplier';
let authPhone = '';
let authCode = '';
let authStage: 'phone' | 'otp' = 'phone';
let otpPolicy: OtpPolicy | null = null;
let me: AuthUser | null = null;
let store: Store | null = null;
let products: StoreProduct[] = [];
let inventory: InventoryLevel[] = [];
let q = '';
let supplyOrders: { id: string; storeId: string; status: string; grossPaisa: number; commissionPaisa: number; netPaisa: number; createdAt: string }[] = [];
let statements: { id: string; cycleStart: string; cycleEnd: string; grossPaisa: number; commissionPaisa: number; deductionsPaisa: number; netPaisa: number; status: string }[] = [];
let notifications: Notification[] = [];
let supplyUnavailable = false;
let replenishmentsUnavailable = false;
let replenishments: { id: string; storeId: string; productId: string; quantity: number; receivedQuantity: number; pendingQuantity: number; remainingQuantity: number; pendingReceipts: { id: string; quantity: number; coldChain: boolean }[]; status: string; createdAt: string }[] = [];
let replenishProductId = '';
let replenishQty = 10;
let statusMsg = '';
let activeTab: Tab = 'stock';
let loading = false;
let authEpoch = 0;
let refreshSequence = 0;
let replenishmentSequence = 0;
let supplySequence = 0;
let opsSocket: OpsSocket | null = null;

function scopeOf(user: AuthUser): string {
  return [user.sub, user.role, user.storeId ?? ''].join(':');
}

function clearOperationalData(): void {
  replenishmentSequence += 1;
  supplySequence += 1;
  store = null;
  products = [];
  inventory = [];
  replenishments = [];
  supplyOrders = [];
  statements = [];
  notifications = [];
  replenishProductId = '';
  replenishQty = 10;
  q = '';
  replenishmentsUnavailable = true;
  supplyUnavailable = true;
}

/** Session changes invalidate both account and store reads, including /me in flight. */
function clearSession(): void {
  authEpoch += 1;
  refreshSequence += 1;
  token = '';
  me = null;
  authStage = 'phone';
  authCode = '';
  otpPolicy = null;
  clearOperationalData();
  opsSocket?.reconnect(); // Close the old authenticated channel; no reconnect without a token.
}

function client() {
  return createApiClient({ baseUrl: API_BASE, getToken: () => null });
}



function storeId(): string {
  return (me?.storeId as string | undefined) || '';
}

function canRequestReplenishment(): boolean {
  return me?.role === 'partner' || me?.role === 'admin';
}

function setStatus(msg: string) {
  statusMsg = msg;
  render();
}





async function refresh(): Promise<boolean> {
  const sequence = ++refreshSequence;
  const startingEpoch = authEpoch;
  const api = client();
  let session: AuthUser;
  try {
    session = await api.me();
  } catch (error) {
    if (sequence !== refreshSequence || startingEpoch !== authEpoch) return false;
    // A revoked session or unavailable identity service must never leave
    // previously viewed tenant data on screen.
    clearSession();
    render();
    throw error;
  }
  // Check the FIRST asynchronous boundary. An older /me response cannot
  // supersede a newer account or successful logout.
  if (sequence !== refreshSequence || startingEpoch !== authEpoch) return false;
  if (!STAFF_ROLES.some((role) => role === session.role)) {
    clearSession();
    render();
    throw new Error('This account does not have access to supplier operations.');
  }
  if (me && scopeOf(me) !== scopeOf(session)) {
    // Cookie identity changed in another tab. The old in-memory WS bearer
    // cannot safely be used for the new account; force an explicit OTP login.
    clearSession();
    statusMsg = 'Your staff account or store changed. Sign in again.';
    render();
    throw new Error('Staff account or store scope changed.');
  }
  if (!me) {
    authEpoch += 1;
    clearOperationalData();
  }
  me = session;
  const sid = storeId();
  if (!sid) {
    clearOperationalData();
    render();
    throw new Error('No store is assigned to this account. Contact an administrator before using supplier operations.');
  }
  const expectedEpoch = authEpoch;
  try {
    const [nextStore, nextProducts, nextInventory] = await Promise.all([
      api.getStore(sid),
      api.listStoreProducts(sid, q ? { q } : undefined),
      api.listStoreInventory(sid),
    ]);
    if (sequence !== refreshSequence || expectedEpoch !== authEpoch || storeId() !== sid) return false;
    store = nextStore;
    products = nextProducts;
    inventory = nextInventory;
    render();
    return true;
  } catch (error) {
    if (sequence !== refreshSequence || expectedEpoch !== authEpoch) return false;
    clearOperationalData();
    render();
    throw error;
  }
}

async function refreshAll(): Promise<boolean> {
  const fresh = await refresh();
  if (!fresh) return false;
  await Promise.all([loadSupply(), loadReplenishments()]);
  return true;
}

function invFor(productId: string) {
  return inventory.find((i) => i.productId === productId);
}

function productName(productId: string): string {
  return products.find((p) => String(p.id) === productId)?.name ?? productId;
}

function render() {
  root!.innerHTML = `
    <main class="wrap">
      <h1>Faltu Supplier</h1>
      <p class="muted">Store-scoped replenishment and inventory receiving</p>

      <section class="card">
        ${
          me
            ? `<p class="muted">Signed in: <span class="badge">${escapeHtml(me.role)}</span>
               Store <code>${escapeHtml(storeId())}</code>
               ${store ? `· ${escapeHtml(store.name)}` : ''}</p>
               <div class="row">
                 <button type="button" id="reload" class="ghost" ${loading ? 'disabled' : ''}>Reload</button>
                 <button type="button" id="logout" class="ghost" ${loading ? 'disabled' : ''}>Sign out</button>
               </div>`
            : `<h2>Staff sign-in</h2>
                <p class="muted">Use the phone number registered for your staff role. No tokens are entered or stored in this page.</p>
                ${authStage === 'phone'
                  ? `<label for="auth-phone">Registered mobile number</label>
                      <input id="auth-phone" type="tel" inputmode="tel" autocomplete="tel" placeholder="10-digit phone" value="${escapeHtml(authPhone)}" />
                      <label for="auth-role">Staff role</label>
                      <select id="auth-role">
                        ${STAFF_ROLES.map((role) => `<option value="${role}" ${role === authRole ? 'selected' : ''}>${role}</option>`).join('')}
                      </select>
                      <button type="button" id="send-otp" ${loading ? 'disabled' : ''}>Send verification code</button>`
                  : `<p class="muted">Code sent to your registered mobile number. ${otpPolicy ? `Expires in ${Math.max(0, otpPolicy.expiresIn)} seconds; ${Math.max(0, otpPolicy.remainingAttempts)} attempt(s) remain.` : ""}</p>
                      <label for="auth-code">Verification code</label>
                      <input id="auth-code" type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="${otpPolicy?.otpLength ?? 6}" value="${escapeHtml(authCode)}" />
                      <button type="button" id="verify-otp" ${loading ? 'disabled' : ''}>Verify and sign in</button>
                      <button type="button" id="auth-back" class="ghost" ${loading ? 'disabled' : ''}>Change phone number</button>`}
                `
        }
      </section>
      ${me && !storeId() ? '<p class="card" role="alert">No store is assigned to this account. Supplier operations are unavailable.</p>' : ''}

      ${me && storeId() ? `
        <nav class="tabs" aria-label="Supplier operations" style="display:flex;gap:.5rem;margin:1rem 0;flex-wrap:wrap">
          ${TABS.map((t) => `<button type="button" data-tab="${t}" class="${t === activeTab ? '' : 'ghost'}" style="padding:.4rem .8rem">${TAB_LABELS[t]}</button>`).join('')}
        </nav>
        ${activeTab === 'stock' ? renderStock() : ''}
        ${activeTab === 'replenish' ? renderReplenish() : ''}
        ${activeTab === 'orders' ? renderOrders() : ''}
        ${activeTab === 'pricing' ? renderPricing() : ''}
        ${activeTab === 'settlements' ? renderSettlements() : ''}
        ${activeTab === 'notifications' ? renderNotifications() : ''}
      ` : ''}

      <p class="status" role="status">${escapeHtml(statusMsg)}</p>
    </main>
  `;

  bindEvent(document.querySelector('#send-otp'), 'click', () => {
    if (loading) return;
    const phone = (document.querySelector('#auth-phone') as HTMLInputElement).value.trim();
    const role = (document.querySelector('#auth-role') as HTMLSelectElement).value as StaffRole;
    if (!STAFF_ROLES.some((allowed) => allowed === role)) {
      setStatus('Select a valid staff role.');
      return;
    }
    authPhone = phone;
    authRole = role;
    // An in-flight startup cookie restoration must not replace a manual login.
    authEpoch += 1;
    refreshSequence += 1;
    loading = true;
    render();
    void sendLoginOtp(API_BASE, authPhone, { role: authRole })
      .then((policy) => {
        otpPolicy = policy;
        authStage = 'otp';
        authCode = '';
        statusMsg = 'Verification code requested. Enter the code sent to your registered phone.';
      })
      .catch((error) => { statusMsg = String(error); })
      .finally(() => { loading = false; render(); });
  });
  bindEvent(document.querySelector('#verify-otp'), 'click', () => {
    if (loading) return;
    authCode = (document.querySelector('#auth-code') as HTMLInputElement).value.trim();
    loading = true;
    render();
    const pendingEpoch = authEpoch;
    void verifyLoginOtp(API_BASE, authPhone, authCode, { role: authRole, acceptRoles: [authRole] })
      .then(async (session) => {
        if (pendingEpoch !== authEpoch) return;
        if (session.role !== authRole || !session.token) throw new Error('Staff role mismatch or missing session.');
        token = session.token; // Memory only; HTTP still requires the server cookie.
        const fresh = await refreshAll(); // Current DB role/store and cookie must be valid.
        if (!fresh || !me) return;
        opsSocket?.reconnect();
        authCode = '';
        statusMsg = 'Signed in.';
      })
      .catch((error) => {
        if (pendingEpoch !== authEpoch) return;
        // An invalid OTP must not force another paid SMS; only a session
        // that was already issued and then failed validation is discarded.
        if (token) clearSession();
        else authCode = '';
        statusMsg = String(error);
      })
      .finally(() => { loading = false; render(); });
  });
  bindEvent(document.querySelector('#auth-back'), 'click', () => {
    if (loading) return;
    authStage = 'phone';
    authCode = '';
    otpPolicy = null;
    statusMsg = '';
    render();
  });
  bindEvent(document.querySelector('#logout'), 'click', () => {
    if (loading) return;
    // Prevent outstanding /me and store responses from racing the logout.
    refreshSequence += 1;
    loading = true;
    render();
    void fetch(`${API_BASE}/auth/logout`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json', ...readCsrfHeader() },
      body: '{}',
    })
      .then((response) => {
        if (!response.ok) throw new Error('Sign out failed; retry while connected.');
        clearSession();
        authStage = 'phone';
        authCode = '';
        otpPolicy = null;
        statusMsg = 'Signed out.';
      })
      .catch((error) => { statusMsg = String(error); })
      .finally(() => { loading = false; render(); });
  });
  bindEvent(document.querySelector('#reload'), 'click', () => {
    if (loading) return;
    loading = true; render();
    void refreshAll()
      .then((fresh) => { if (fresh) setStatus(replenishmentsUnavailable ? 'Receipt status unavailable. Retry reload.' : 'Reloaded'); })
      .catch((e) => setStatus(String(e)))
      .finally(() => { loading = false; render(); });
  });
  document.querySelectorAll('[data-tab]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      activeTab = (btn as HTMLElement).dataset['tab'] as Tab;
      render();
    });
  });
  document.querySelectorAll('[data-so]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      if (loading || supplyUnavailable || !me) return;
      const id = (btn as HTMLElement).dataset['so']!;
      const to = (btn as HTMLElement).dataset['soTo'] as 'ACCEPTED' | 'REJECTED' | 'FULFILLED';
      loading = true; render();
      void client()
        .transitionSupplyOrder(id, to)
        .then(() => refreshAll())
        .then((fresh) => { if (fresh) setStatus(`Supply order ${to}`); })
        .catch((e) => setStatus(String(e)))
        .finally(() => { loading = false; render(); });
    });
  });
  bindEvent(document.querySelector('#replen-product'), 'change', () => {
    replenishProductId = (document.querySelector('#replen-product') as HTMLSelectElement).value;
    render();
  });
  bindEvent(document.querySelector('#replen-qty'), 'input', () => {
    replenishQty = Number((document.querySelector('#replen-qty') as HTMLInputElement).value);
  });
  document.querySelectorAll('[data-receive]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      if (loading || replenishmentsUnavailable || !storeId() || !STAFF_ROLES.some((role) => role === me?.role)) return;
      const requestId = (btn as HTMLElement).dataset['receive']!;
      const qty = Number((btn as HTMLElement).dataset['qty'] ?? '0');
      if (!Number.isSafeInteger(qty) || qty <= 0) { setStatus('Invalid receipt quantity. Refresh the request.'); return; }
      // A pending server claim already has its own retry button/id. Keep a
      // separate local key only for a new attempt whose response may be lost
      // before the server claim becomes visible.
      const retryReceiptId = (btn as HTMLElement).dataset['receiptId'];
      const request = replenishments.find((row) => row.id === requestId);
      if (!request || !canConfirmReceipt(request, storeId(), qty, retryReceiptId)) {
        setStatus('This receipt is no longer available. Reload the queue before receiving stock.');
        return;
      }
      if (!window.confirm(`Confirm physical receipt of ${qty} unit(s) for ${productName(request.productId)}? This updates store stock.`)) {
        return;
      }
      const receiptStorageKey = retryReceiptId
        ? null
        : `faltu:supplier:receipt:new:${storeId()}:${requestId}:${qty}`;
      let storedReceiptId: string | null = null;
      try {
        storedReceiptId = receiptStorageKey ? localStorage.getItem(receiptStorageKey) : null;
      } catch {
        setStatus('Browser storage is unavailable. Receiving paused to preserve safe retry IDs.');
        return;
      }
      const storedClaimIsVisible = storedReceiptId
        ? replenishments.some((request) =>
            request.id === requestId && request.pendingReceipts.some((receipt) => receipt.id === storedReceiptId),
          )
        : false;
      const receiptId = retryReceiptId ?? (
        storedReceiptId && !storedClaimIsVisible ? storedReceiptId : crypto.randomUUID()
      );
      try {
        if (receiptStorageKey) localStorage.setItem(receiptStorageKey, receiptId);
      } catch {
        setStatus('Could not persist the receipt retry ID. No inventory write was sent.');
        return;
      }
      loading = true;
      render();
      void client()
        .receiveReplenishment({ requestId, quantity: qty, receiptId })
        .then(() => loadReplenishments())
        .then(() => {
          if (receiptStorageKey) {
            try { localStorage.removeItem(receiptStorageKey); } catch { /* Server already confirmed receipt. */ }
          }
          setStatus(`Received ${qty} × ${short(requestId)}`);
        })
        .catch((e) => setStatus(String(e)))
        .finally(() => { loading = false; render(); });
    });
  });
  bindEvent(document.querySelector('#raise-replenishment'), 'click', () => {
    if (loading || replenishmentsUnavailable || !canRequestReplenishment() || !storeId()) return;
    const productId = replenishProductId;
    const quantity = replenishQty;
    const sid = storeId();
    if (!productId || !Number.isSafeInteger(quantity) || quantity <= 0) {
      setStatus('Select a product and a positive whole-number quantity.');
      return;
    }
    loading = true;
    render();
    void client()
      .createReplenishment({
        storeId: sid,
        productId,
        quantity,
      })
      .then(() => loadReplenishments())
      .then(() => setStatus(`Requested ${quantity} × ${productName(productId)}`))
      .catch((e) => setStatus(String(e)))
      .finally(() => { loading = false; render(); });
  });
  bindEvent(document.querySelector('#search'), 'click', () => {
    if (loading) return;
    q = (document.querySelector('#q') as HTMLInputElement).value.trim();
    loading = true; render();
    void refreshAll()
      .then((fresh) => { if (fresh) setStatus(q ? `Filter "${q}"` : 'All products'); })
      .catch((e) => setStatus(String(e)))
      .finally(() => { loading = false; render(); });
  });
  document.querySelectorAll('[data-markread]').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      if (loading) return;
      const id = (btn as HTMLElement).dataset['markread']!;
      loading = true; render();
      void client()
        .markNotificationRead(id)
        .then(() => loadSupply())
        .then(() => { loading = false; render(); setStatus('Marked read'); })
        .catch((e) => { loading = false; render(); setStatus(String(e)); });
    });
  });
  document.querySelectorAll('#markall').forEach((btn) => {
    bindEvent(btn, 'click', () => {
      if (loading) return;
      loading = true; render();
      void client()
        .markAllNotificationsRead()
        .then(() => loadSupply())
        .then(() => { loading = false; render(); setStatus('All marked read'); })
        .catch((e) => { loading = false; render(); setStatus(String(e)); });
    });
  });
  
  
}

function renderStock() {
  return `
    <section class="card">
      <label>Search products</label>
      <div class="row">
        <input id="q" value="${escapeHtml(q)}" placeholder="name contains…" style="flex:1" />
        <button type="button" id="search" class="ghost" ${loading ? 'disabled' : ''}>Search</button>
      </div>
    </section>
    <section class="card">
      <h2 style="margin:0 0 .6rem;font-size:1rem">Catalog / stock (${products.length})</h2>
      <table>
        <thead><tr><th>Product</th><th>Price</th><th>Avail</th><th>Rsvd</th></tr></thead>
        <tbody>
          ${
            products.length
              ? products
                  .map((p) => {
                    const inv = invFor(String(p.id));
                    return `<tr>
              <td>${escapeHtml(p.name)}<br/><code class="muted">${short(String(p.id))}</code></td>
              <td>${p.pricePaisa}</td>
              <td>${inv?.available ?? 0}</td>
              <td>${inv?.reserved ?? 0}</td>
            </tr>`;
                  })
                  .join('')
              : '<tr><td colspan="4" class="muted">No products</td></tr>'
          }
        </tbody>
      </table>
    </section>
  `;
}

function renderOrders() {
  return `
    <section class="card">
      <h2 style="margin:0 0 .6rem;font-size:1rem">Supply orders (${supplyOrders.length})</h2>
      ${supplyUnavailable ? '<p role="alert">Supply order status could not be refreshed. Changes are disabled until reload succeeds.</p>' : ''}
      <table>
        <thead><tr><th>Order</th><th>Store</th><th>Gross</th><th>Commission</th><th>Net</th><th>Status</th><th></th></tr></thead>
        <tbody>
          ${
            supplyOrders.length
              ? supplyOrders
                  .map(
                    (o) => `<tr>
              <td><code>${short(o.id)}</code></td>
              <td><code>${short(o.storeId)}</code></td>
              <td>₹${(o.grossPaisa / 100).toFixed(2)}</td>
              <td>₹${(o.commissionPaisa / 100).toFixed(2)}</td>
              <td>₹${(o.netPaisa / 100).toFixed(2)}</td>
              <td><span class="badge">${o.status}</span></td>
              <td class="row">${
                o.status === 'CREATED'
                  ? `<button type="button" data-so="${o.id}" data-so-to="ACCEPTED" ${loading || supplyUnavailable ? 'disabled' : ''}>Accept</button><button type="button" class="ghost" data-so="${o.id}" data-so-to="REJECTED" ${loading || supplyUnavailable ? 'disabled' : ''}>Reject</button>`
                  : o.status === 'ACCEPTED'
                    ? `<button type="button" data-so="${o.id}" data-so-to="FULFILLED" ${loading || supplyUnavailable ? 'disabled' : ''}>Fulfil</button>`
                    : '<span class="muted">—</span>'
              }</td>
            </tr>`,
                  )
                  .join('')
              : '<tr><td colspan="7" class="muted">No supply orders</td></tr>'
          }
        </tbody>
      </table>
    </section>
  `;
}

function renderPricing() {
  return `
    <section class="card">
      <h2 style="margin:0 0 .6rem;font-size:1rem">Pricing (${products.length})</h2>
      <table>
        <thead><tr><th>Product</th><th>Price (Paisa)</th><th>₹</th></tr></thead>
        <tbody>
          ${
            products.length
              ? products.map((p) => `<tr>
              <td>${escapeHtml(p.name)}<br/><code class="muted">${short(String(p.id))}</code></td>
              <td>${p.pricePaisa}</td>
              <td>₹${(p.pricePaisa / 100).toFixed(2)}</td>
            </tr>`).join('')
              : '<tr><td colspan="3" class="muted">No products</td></tr>'
          }
        </tbody>
      </table>
    </section>
  `;
}

function renderSettlements() {
  return `
    <section class="card">
      <h2 style="margin:0 0 .6rem;font-size:1rem">Settlements (${statements.length})</h2>
      <table>
        <thead><tr><th>Cycle</th><th>Gross</th><th>Commission</th><th>Deductions</th><th>Net</th><th>Status</th></tr></thead>
        <tbody>
          ${
            statements.length
              ? statements
                  .map(
                    (st) => `<tr>
              <td class="muted">${new Date(st.cycleStart).toLocaleDateString()} → ${new Date(st.cycleEnd).toLocaleDateString()}</td>
              <td>₹${(st.grossPaisa / 100).toFixed(2)}</td>
              <td>₹${(st.commissionPaisa / 100).toFixed(2)}</td>
              <td>₹${(st.deductionsPaisa / 100).toFixed(2)}</td>
              <td><strong>₹${(st.netPaisa / 100).toFixed(2)}</strong></td>
              <td><span class="badge">${st.status}</span></td>
            </tr>`,
                  )
                  .join('')
              : '<tr><td colspan="6" class="muted">No statements yet</td></tr>'
          }
        </tbody>
      </table>
    </section>
  `;
}

function renderNotifications() {
  return `
    <section class="card">
      <div class="row" style="justify-content:space-between;align-items:center;margin-bottom:.4rem">
        <h2 style="margin:0;font-size:1rem">Notifications (${notifications.length})</h2>
        <button type="button" class="ghost" id="markall">Mark all read</button>
      </div>
      ${
        notifications.length
          ? notifications.map((n) => `<div class="card" style="margin-bottom:.5rem;padding:.6rem;${n.read ? '' : 'border-left:3px solid var(--color-accent)'}">
              <strong>${escapeHtml(n.title)}</strong> <span class="badge">${escapeHtml(n.type)}</span>
              ${n.read ? '' : ' <span class="badge status-info">unread</span>'}
              <p class="muted" style="margin:.3rem 0 0">${escapeHtml(n.body)}</p>
              <div class="row" style="justify-content:space-between;align-items:center;margin-top:.3rem">
                <p class="muted" style="margin:0;font-size:.8rem">${new Date(n.createdAt).toLocaleString()}</p>
                ${n.read ? '' : `<button type="button" class="ghost" data-markread="${n.id}">Mark read</button>`}
              </div>
            </div>`).join('')
          : '<p class="muted">No notifications</p>'
      }
    </section>
  `;
}

/** Receiving is the only writer of retail stock (ETERNAL_SPLIT supply). */
async function loadReplenishments() {
  const sid = storeId();
  const epoch = authEpoch;
  const sequence = ++replenishmentSequence;
  if (!me || !sid) {
    replenishments = [];
    replenishmentsUnavailable = true;
    render();
    return;
  }
  try {
    const next = await client().listReplenishments({ storeId: sid });
    if (epoch !== authEpoch || sequence !== replenishmentSequence || storeId() !== sid) return;
    replenishments = next;
    replenishmentsUnavailable = false;
  } catch {
    if (epoch !== authEpoch || sequence !== replenishmentSequence || storeId() !== sid) return;
    // Do not mislabel stale records as an empty queue or allow an unsafe receipt.
    replenishmentsUnavailable = true;
    statusMsg = 'Receipt status unavailable. Reload before attempting inventory writes.';
  }
  render();
}

function renderReplenish() {
  return `
    <section class="card">
      <h2 style="margin:0 0 .6rem;font-size:1rem">Raise a replenishment request</h2>
      <div class="row">
        <select id="replen-product" style="flex:1">
          <option value="">Choose a product…</option>
          ${products.map((p) => `<option value="${p.id}" ${String(p.id) === replenishProductId ? 'selected' : ''}>${escapeHtml(p.name)}</option>`).join('')}
        </select>
        <input id="replen-qty" type="number" min="1" value="${replenishQty}" style="width:5rem" />
        <button type="button" id="raise-replenishment" ${loading || replenishmentsUnavailable || !replenishProductId || !Number.isSafeInteger(replenishQty) || replenishQty <= 0 || !canRequestReplenishment() || !storeId() ? 'disabled' : ''}>Request</button>
      </div>
      <p class="muted" style="margin:.4rem 0 0">Receiving is the only supported supplier flow for adding retail stock. Only partner/admin users can raise a request; authorized supplier operators can receive existing requests.</p>
    </section>
    <section class="card">
      <h2 style="margin:0 0 .6rem;font-size:1rem">Requests (${replenishments.length})</h2>
      ${replenishmentsUnavailable ? '<p role="alert">Unable to refresh receipt status. Receiving and requests are paused until data can be reloaded.</p>' : ''}
      <table>
        <thead><tr><th>Product</th><th>Qty</th><th>Status</th><th></th></tr></thead>
        <tbody>
          ${
            replenishments.length
              ? replenishments
                  .map((r) => `<tr>
              <td>${escapeHtml(productName(r.productId))}<br/><code class="muted">${short(r.productId)}</code></td>
              <td><strong>${r.receivedQuantity}/${r.quantity}</strong><br/><small class="muted">${r.remainingQuantity} remaining · ${r.pendingQuantity} pending</small></td>
              <td><span class="badge">${r.status}</span></td>
              <td class="row">${
                r.status === 'OPEN'
                  ? r.pendingReceipts.map((receipt) => `<button type="button" data-receive="${r.id}" data-qty="${receipt.quantity}" data-receipt-id="${escapeHtml(receipt.id)}" ${loading || replenishmentsUnavailable ? 'disabled' : ''}>Retry ${receipt.quantity}</button>`).join('') + (r.remainingQuantity > 0 ? `<button type="button" data-receive="${r.id}" data-qty="${r.remainingQuantity}" ${loading || replenishmentsUnavailable ? 'disabled' : ''}>Receive ${r.remainingQuantity}</button>` : '')
                  : '<span class="muted">—</span>'
              }</td>
            </tr>`)
                  .join('')
              : '<tr><td colspan="4" class="muted">No requests</td></tr>'
          }
        </tbody>
      </table>
    </section>
  `;
}

async function loadSupply() {
  const epoch = authEpoch;
  const sid = storeId();
  const sequence = ++supplySequence;
  if (!me || !sid) {
    supplyUnavailable = true;
    return;
  }
  try {
    const [orders, stmts, notifs] = await Promise.all([
      client().listSupplyOrders(),
      client().listSupplierStatements(),
      client().listNotifications(),
    ]);
    if (epoch !== authEpoch || sequence !== supplySequence || storeId() !== sid) return;
    supplyOrders = orders;
    statements = stmts;
    notifications = notifs;
    supplyUnavailable = false;
    render();
  } catch {
    if (epoch !== authEpoch || sequence !== supplySequence || storeId() !== sid) return;
    supplyUnavailable = true;
    render();
  }
}

const restoreEpoch = authEpoch;
void restoreBrowserSession(API_BASE)
  .then(async (restored) => {
    if (restoreEpoch !== authEpoch) return; // Manual sign-in superseded this cookie rotation.
    if (!restored) { render(); return; }
    token = restored;
    try {
      const fresh = await refreshAll();
      if (fresh && me) opsSocket?.reconnect();
    } catch {
      clearSession();
      statusMsg = 'Your staff session has expired or its store is unavailable. Sign in to continue.';
      render();
    }
  })
  .catch(() => { if (restoreEpoch === authEpoch) { clearSession(); render(); } });

// Dark mode default (ops app)
document.documentElement.classList.toggle(
  'dark',
  darkModeDefault({ load: () => { try { return localStorage.getItem('faltu_supplier_theme'); } catch { return null; } } }) === 'dark',
);

// WebSocket push + auto-poll
const WS_URL = (import.meta.env.VITE_WS_URL as string | undefined) ?? 'ws://localhost:3001';
opsSocket = connectOpsSocket({
  url: WS_URL,
  getToken: () => token || null,
  onEvent: () => {
    if (token && me && !loading) {
      void refreshAll().catch(() => { replenishmentsUnavailable = true; supplyUnavailable = true; render(); });
    }
  },
});
setInterval(() => {
  if (token && me && !loading) {
    void refreshAll().catch(() => { replenishmentsUnavailable = true; supplyUnavailable = true; render(); });
  }
}, 120_000);
