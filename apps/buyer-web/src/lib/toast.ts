/**
 * Lightweight toast system: ephemeral feedback for cart actions, errors, retry.
 * ARIA: role="status" for success/info, role="alert" for error.
 * Auto-dismiss: 4s default; pause on hover; max 3 visible (oldest evicted).
 * ponytail: 1 DOM node, 1 timer, 1 Map. Replaces window.alert() for non-blocking feedback.
 */

import { escapeHtml } from '@faltu/utils/ui';

type ToastKind = 'success' | 'error' | 'info';
interface Toast {
  id: number;
  message: string;
  kind: ToastKind;
  action?: { label: string; fn: () => void };
}

const TOAST_TTL = 4000;
const MAX_VISIBLE = 3;
const toasts = new Map<number, Toast>();
let nextId = 1;
let container: HTMLElement | null = null;
let renderQueued = false;

function ensureContainer(): HTMLElement {
  if (container && document.body.contains(container)) return container;
  container = document.createElement('div');
  container.className = 'toast-container';
  container.setAttribute('aria-live', 'polite');
  container.setAttribute('aria-atomic', 'false');
  document.body.appendChild(container);
  return container;
}

function renderToasts(): void {
  if (renderQueued) return;
  renderQueued = true;
  requestAnimationFrame(() => {
    renderQueued = false;
    if (!container) return;
    const visible = Array.from(toasts.values()).slice(-MAX_VISIBLE);
    container.innerHTML = visible.map((t) => {
      const role = t.kind === 'error' ? 'alert' : 'status';
      return `
        <div class="toast toast--${t.kind}" role="${role}" data-toast-id="${t.id}">
          <span class="toast-msg">${escapeHtml(t.message)}</span>
          ${t.action ? `<button type="button" class="toast-action">${escapeHtml(t.action.label)}</button>` : ''}
          <button type="button" class="toast-close" aria-label="Dismiss notification">×</button>
        </div>`;
    }).join('');
    container.querySelectorAll<HTMLElement>('[data-toast-id]').forEach((el) => {
      const id = Number(el.dataset.toastId);
      const t = toasts.get(id);
      if (!t) return;
      const close = () => dismiss(id);
      el.querySelector('.toast-close')?.addEventListener('click', close);
      el.querySelector('.toast-action')?.addEventListener('click', () => { t.action?.fn(); close(); });
      el.addEventListener('mouseenter', () => pause(id));
      el.addEventListener('mouseleave', () => resume(id));
    });
  });
}

const timers = new Map<number, { remaining: number; started: number }>();

function dismiss(id: number): void {
  toasts.delete(id);
  timers.delete(id);
  renderToasts();
}

function pause(id: number): void {
  const t = timers.get(id);
  if (t) {
    t.remaining = Math.max(0, t.remaining - (Date.now() - t.started));
    timers.set(id, t);
  }
}

function resume(id: number): void {
  const t = timers.get(id);
  if (!t || t.remaining <= 0) return;
  t.started = Date.now();
  setTimeout(() => dismiss(id), t.remaining);
}

export function toast(message: string, kind: ToastKind = 'info', action?: { label: string; fn: () => void }): number {
  ensureContainer();
  const id = nextId++;
  toasts.set(id, { id, message, kind, action });
  // ponytail: errors persist until dismiss; success/info auto-dismiss
  if (kind !== 'error') {
    timers.set(id, { remaining: TOAST_TTL, started: Date.now() });
    setTimeout(() => dismiss(id), TOAST_TTL);
  }
  renderToasts();
  return id;
}

export function toastSuccess(message: string, action?: { label: string; fn: () => void }): number {
  return toast(message, 'success', action);
}

export function toastError(message: string, action?: { label: string; fn: () => void }): number {
  return toast(message, 'error', action);
}
