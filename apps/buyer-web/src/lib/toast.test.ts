// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest';
import { toast, toastSuccess, toastError } from './toast';

const flush = () => new Promise<void>((r) => requestAnimationFrame(() => r()));

describe('toast', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  it('creates a container on first call', async () => {
    toast('hello', 'info');
    await flush();
    const container = document.querySelector('.toast-container');
    expect(container).toBeTruthy();
  });

  it('renders success toast with role=status', async () => {
    toastSuccess('Added to cart');
    await flush();
    const t = document.querySelector('.toast--success');
    expect(t).toBeTruthy();
    expect(t?.getAttribute('role')).toBe('status');
  });

  it('renders error toast with role=alert', async () => {
    toastError('Failed');
    await flush();
    const t = document.querySelector('.toast--error');
    expect(t?.getAttribute('role')).toBe('alert');
  });

  it('includes action button when provided', async () => {
    let clicked = false;
    toast('Undo?', 'info', { label: 'Undo', fn: () => { clicked = true; } });
    await flush();
    const btn = document.querySelector('.toast-action') as HTMLButtonElement;
    expect(btn).toBeTruthy();
    btn.click();
    expect(clicked).toBe(true);
  });

  it('caps at MAX_VISIBLE toasts', async () => {
    for (let i = 0; i < 5; i++) toast(`msg ${i}`, 'info');
    await flush();
    expect(document.querySelectorAll('.toast').length).toBeLessThanOrEqual(3);
  });

  it('has dismiss button', async () => {
    toast('test', 'info');
    await flush();
    const close = document.querySelector('.toast-close');
    expect(close).toBeTruthy();
    expect(close?.getAttribute('aria-label')).toMatch(/dismiss/i);
  });
});
