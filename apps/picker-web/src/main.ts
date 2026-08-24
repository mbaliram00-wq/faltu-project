/**
 * Picker/packer floor UI — Stage 1.
 * JWT: pnpm mint-token picker
 */
import { createApiClient, type AuthUser, type Order, type StoreProduct } from '@faltu/api-client';
import '../../../packages/modules/web-tokens/tokens.css';
import '../../../packages/modules/web-tokens/components.css';
import './style.css';
import { darkModeDefault } from '@faltu/utils/ui';
import { connectOpsSocket } from '@faltu/utils/ws';

const API_BASE = (import.meta.env.VITE_API_URL as string | undefined) ?? 'http://localhost:3000';
const root = document.querySelector('#app');
if (!root) throw new Error('#app missing');

let token = (() => { try { return localStorage.getItem('faltu_picker_token') ?? ''; } catch { return ''; } })();
let me: AuthUser | null = null;
let orders: Order[] = [];
let products: StoreProduct[] = [];
let statusMsg = '';

function client() {
  return createApiClient({ baseUrl: API_BASE, getToken: () => token || null });
}

function __boundHandlers() {
  return new WeakMap<EventTarget, Map<string, () => void>>();
}
const _bound = __boundHandlers();
/** Re-render rebinds listeners — dedupe per node+type so 30s polls don't stack handlers. */
function on(el: EventTarget | null, type: string, fn: () => void) {
  if (!el) return;
  const m = _bound.get(el) ?? new Map();
  const prev = m.get(type);
  if (prev) el.removeEventListener(type, prev);
  el.addEventListener(type, fn);
  m.set(type, fn);
  _bound.set(el, m);
}

function setStatus(msg: string) {
  statusMsg = msg;
  render();
}

function short(id: string) {
  return id.slice(0, 8);
}

function escapeHtml(s: string) {
  return s
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

async function refresh() {
  const api = client();
  me = await api.me();
  orders = await api.listOrders();
  products = await api.listStoreProducts(me?.storeId ?? '').catch(() => []);
  render();
}

function render() {
  const actionable = orders.filter((o) =>
    ['STORE_ACCEPTED', 'PICKING', 'PACKED', 'PAYMENT_CONFIRMED'].includes(String(o.status)),
  );
  root!.innerHTML = `
    <main class="wrap">
      <h1>Faltu Picker</h1>
      <p class="muted">Floor ops · ${escapeHtml(API_BASE)} · <code>pnpm mint-token picker</code></p>

      <section class="card">
        <label>Picker JWT</label>
        <textarea id="token" rows="2">${escapeHtml(token)}</textarea>
        <div class="row">
          <button type="button" id="save">Save & load</button>
          <button type="button" id="reload" class="ghost">Reload</button>
        </div>
        ${
          me
            ? `<p class="muted">role <span class="badge">${escapeHtml(me.role)}</span>
               store <code>${escapeHtml(String(me.storeId ?? '—'))}</code></p>`
            : ''
        }
      </section>

      <section class="card">
        <h2 style="margin:0 0 .6rem;font-size:1rem">Queue (${actionable.length} actionable / ${orders.length} total)</h2>
        <style>
      .swap-row { display: flex; gap: .35rem; align-items: center; margin-top: .35rem; font-size: .8rem; }
      .swap-row select { max-width: 14rem; }
    </style>
    <table>
          <thead><tr><th>Id</th><th>Status</th><th>Items</th><th></th></tr></thead>
          <tbody>
            ${
              orders.length
                ? orders
                    .map((o) => {
                      const st = String(o.status);
                      const items = Array.isArray(o.items)
                        ? o.items
                            .map((it) => {
                              const p = products.find((x) => x.id === it.productId);
                              return `${it.quantity}× ${escapeHtml(String(p?.name ?? short(it.productId)))}`;
                            })
                            .join(' · ')
                        : '—';
                      let actions = '';
                      if (st === 'STORE_ACCEPTED' || st === 'PAYMENT_CONFIRMED') {
                        // picker cannot accept from PAYMENT_CONFIRMED — only PICKING from STORE_ACCEPTED
                        if (st === 'STORE_ACCEPTED') {
                          actions = `<button type="button" data-pick="${o.id}">Start picking</button>`;
                        }
                      } else if (st === 'PICKING') {
                        const swapLines = (Array.isArray(o.items) ? o.items : [])
                          .map((it) => {
                            const from = String(it.productId);
                            const cur = products.find((p) => p.id === from);
                            const opts = products
                              .filter(
                                (p) =>
                                  p.id !== from &&
                                  p.category === (cur?.category ?? '') &&
                                  p.available !== 0,
                              )
                              .sort(
                                (a, b) =>
                                  (Number(a.score) || 0) - (Number(b.score) || 0) !== 0
                                    ? (Number(b.score) || 0) - (Number(a.score) || 0)
                                    : Math.abs((a.pricePaisa ?? 0) - (cur?.pricePaisa ?? 0)) -
                                      Math.abs((b.pricePaisa ?? 0) - (cur?.pricePaisa ?? 0)),
                              );
                            if (opts.length === 0) return '';
                            return `<div class="swap-row">
                              <span class="muted">${escapeHtml(String(cur?.name ?? short(from)))} ×${it.quantity}</span>
                              <select data-sub-from="${from}" data-order="${o.id}">
                                ${opts
                                  .map(
                                    (p, i) =>
                                      `<option value="${escapeHtml(p.id)}"${i === 0 ? ' selected' : ''}>${escapeHtml(String(p.name ?? short(p.id)))} · ₹${((p.pricePaisa ?? 0) / 100).toFixed(2)} · ${p.available ?? 0} left${(p.available ?? 0) <= 5 ? ' · LOW' : ''}</option>`,
                                  )
                                  .join('')}
                              </select>
                              <button type="button" data-sub="${from}" data-order="${o.id}">Swap</button>
                            </div>`;
                          })
                          .join('');
                        actions = `<button type="button" data-pack="${o.id}">Mark packed</button>${swapLines}`;
                      } else if (st === 'PACKED') {
                        actions = `<span class="badge">ready</span>`;
                      }
                      return `
              <tr>
                <td><code title="${o.id}">${short(String(o.id))}</code></td>
                <td><span class="badge">${escapeHtml(st)}</span></td>
                <td>${items}</td>
                <td>${actions}</td>
              </tr>`;
                    })
                    .join('')
                : '<tr><td colspan="4" class="muted">No store orders</td></tr>'
            }
          </tbody>
        </table>
      </section>

      <p class="status" role="status">${escapeHtml(statusMsg)}</p>
    </main>
  `;

on(document.querySelector('#save'), 'click', () => {
    token = (document.querySelector('#token') as HTMLTextAreaElement).value.trim();
    localStorage.setItem('faltu_picker_token', token);
    void refresh()
      .then(() => setStatus('Loaded'))
      .catch((e) => setStatus(String(e)));
  });
on(document.querySelector('#reload'), 'click', () => {
    void refresh()
      .then(() => setStatus('Reloaded'))
      .catch((e) => setStatus(String(e)));
  });
  document.querySelectorAll('[data-pick]').forEach((btn) => {
    on(btn, 'click', () => {
      const id = (btn as HTMLElement).dataset['pick']!;
      void client()
        .transitionOrderStatus(id, 'PICKING')
        .then(() => refresh())
        .then(() => setStatus(`Picking ${short(id)}`))
        .catch((e) => setStatus(String(e)));
    });
  });
  document.querySelectorAll('[data-pack]').forEach((btn) => {
    on(btn, 'click', () => {
      const id = (btn as HTMLElement).dataset['pack']!;
      void client()
        .transitionOrderStatus(id, 'PACKED')
        .then(() => refresh())
        .then(() => setStatus(`Packed ${short(id)}`))
        .catch((e) => setStatus(String(e)));
    });
  });
  document.querySelectorAll('[data-sub]').forEach((btn) => {
    on(btn, 'click', () => {
      const from = (btn as HTMLElement).dataset['sub']!;
      const orderId = (btn as HTMLElement).dataset['order']!;
      const sel = document.querySelector(
        `[data-sub-from="${from}"][data-order="${orderId}"]`,
      ) as HTMLSelectElement | null;
      const to = sel?.value ?? '';
      if (!to) {
        setStatus('Choose a substitute product');
        return;
      }
      void client()
        .substituteOrderItem(orderId, { productId: from, substituteProductId: to })
        .then((r) => refresh().then(() => setStatus(`Swapped ${short(from)} → ${short(to)} (delta ${r.substitutionDeltaPaisa}p)`)))
        .catch((e) => setStatus(String(e)));
    });
  });
}

// S1.10 — dark mode default (ops app); stored 'light' override wins.
document.documentElement.classList.toggle(
  'dark',
  darkModeDefault({ load: () => { try { return localStorage.getItem('faltu_picker_theme'); } catch { return null; } } }) === 'dark',
);

render();
if (token) void refresh().catch((e) => setStatus(String(e)));
// Live push via ws-gateway (ops:orders); 120s poll stays as reconciliation.
const WS_URL = (import.meta.env.VITE_WS_URL as string | undefined) ?? 'ws://localhost:3001';
connectOpsSocket({
  url: WS_URL,
  getToken: () => token || null,
  onEvent: () => {
    if (token) void refresh().catch(() => undefined);
  },
});
setInterval(() => {
  if (token) void refresh().catch(() => undefined);
}, 120_000);
