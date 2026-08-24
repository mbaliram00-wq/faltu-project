/**
 * Kitchen prep UI — Stage 1.
 * JWT: pnpm mint-token kitchen
 */
import { createApiClient, type AuthUser, type Order } from '@faltu/api-client';
import '../../../packages/modules/web-tokens/tokens.css';
import '../../../packages/modules/web-tokens/components.css';
import './style.css';

const API_BASE = (import.meta.env.VITE_API_URL as string | undefined) ?? 'http://localhost:3000';
const root = document.querySelector('#app');
if (!root) throw new Error('#app missing');

let token = (() => { try { return localStorage.getItem('faltu_kitchen_token') ?? ''; } catch { return ''; } })();
let me: AuthUser | null = null;
let orders: Order[] = [];
let filterPaidOnly = true;
let statusMsg = '';

function client() {
  return createApiClient({ baseUrl: API_BASE, getToken: () => token || null });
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
  orders = filterPaidOnly
    ? await api.listOrders({ status: 'PAYMENT_CONFIRMED' }).catch(async () => api.listOrders())
    : await api.listOrders();
  // if filter returned empty but we want open kitchen board, merge active prep statuses
  if (filterPaidOnly) {
    const extra = await api.listOrders();
    const ids = new Set(orders.map((o) => o.id));
    for (const o of extra) {
      if (['STORE_ACCEPTED', 'PICKING', 'PACKED'].includes(String(o.status)) && !ids.has(o.id)) {
        orders.push(o);
      }
    }
  }
  render();
}

function render() {
  root!.innerHTML = `
    <main class="wrap">
      <h1>Faltu Kitchen</h1>
      <p class="muted">Prep board · ${escapeHtml(API_BASE)} · <code>pnpm mint-token kitchen</code></p>

      <section class="card">
        <label>Kitchen JWT</label>
        <textarea id="token" rows="2">${escapeHtml(token)}</textarea>
        <div class="row">
          <button type="button" id="save">Save & load</button>
          <button type="button" id="reload" class="ghost">Reload</button>
          <button type="button" id="toggle" class="ghost">${filterPaidOnly ? 'Show all' : 'Focus open'}</button>
        </div>
        ${
          me
            ? `<p class="muted">role <span class="badge">${escapeHtml(me.role)}</span>
               store <code>${escapeHtml(String(me.storeId ?? '—'))}</code></p>`
            : ''
        }
      </section>

      <section class="card">
        <h2 style="margin:0 0 .6rem;font-size:1rem">Board (${orders.length})</h2>
        <table>
          <thead><tr><th>Id</th><th>Status</th><th>Total</th><th></th></tr></thead>
          <tbody>
            ${
              orders.length
                ? orders
                    .map((o) => {
                      const st = String(o.status);
                      let actions = '';
                      if (st === 'PAYMENT_CONFIRMED') {
                        actions = `<button type="button" data-accept="${o.id}">Accept</button>`;
                      } else if (st === 'STORE_ACCEPTED') {
                        actions = `<button type="button" data-prep="${o.id}">Start prep</button>`;
                      } else if (st === 'PICKING') {
                        actions = `<button type="button" data-ready="${o.id}">Ready / packed</button>`;
                      } else if (st === 'PACKED') {
                        actions = `<span class="badge">ready</span>`;
                      }
                      return `
              <tr>
                <td><code title="${o.id}">${short(String(o.id))}</code></td>
                <td><span class="badge">${escapeHtml(st)}</span></td>
                <td>${o.totalPaisa ?? '—'}</td>
                <td>${actions}</td>
              </tr>`;
                    })
                    .join('')
                : '<tr><td colspan="4" class="muted">No orders</td></tr>'
            }
          </tbody>
        </table>
      </section>

      <p class="status" role="status">${escapeHtml(statusMsg)}</p>
    </main>
  `;

on(document.querySelector('#save'), 'click', () => {
    token = (document.querySelector('#token') as HTMLTextAreaElement).value.trim();
    localStorage.setItem('faltu_kitchen_token', token);
    void refresh()
      .then(() => setStatus('Loaded'))
      .catch((e) => setStatus(String(e)));
  });
on(document.querySelector('#reload'), 'click', () => {
    void refresh()
      .then(() => setStatus('Reloaded'))
      .catch((e) => setStatus(String(e)));
  });
on(document.querySelector('#toggle'), 'click', () => {
    filterPaidOnly = !filterPaidOnly;
    void refresh().catch((e) => setStatus(String(e)));
  });
  document.querySelectorAll('[data-accept]').forEach((btn) => {
    on(btn, 'click', () => {
      const id = (btn as HTMLElement).dataset['accept']!;
      void client()
        .transitionOrderStatus(id, 'STORE_ACCEPTED')
        .then(() => refresh())
        .then(() => setStatus(`Accepted ${short(id)}`))
        .catch((e) => setStatus(String(e)));
    });
  });
  document.querySelectorAll('[data-prep]').forEach((btn) => {
    on(btn, 'click', () => {
      const id = (btn as HTMLElement).dataset['prep']!;
      void client()
        .transitionOrderStatus(id, 'PICKING')
        .then(() => refresh())
        .then(() => setStatus(`Prep ${short(id)}`))
        .catch((e) => setStatus(String(e)));
    });
  });
  document.querySelectorAll('[data-ready]').forEach((btn) => {
    on(btn, 'click', () => {
      const id = (btn as HTMLElement).dataset['ready']!;
      void client()
        .transitionOrderStatus(id, 'PACKED')
        .then(() => refresh())
        .then(() => setStatus(`Ready ${short(id)}`))
        .catch((e) => setStatus(String(e)));
    });
  });
}

render();
if (token) void refresh().catch((e) => setStatus(String(e)));
