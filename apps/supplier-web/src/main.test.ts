// @vitest-environment jsdom
import { describe, it, expect, vi, beforeAll } from 'vitest';

beforeAll(() => {
  document.body.innerHTML = '<div id="app"></div>';
  globalThis.fetch = vi.fn(async () => new Response('{}', { status: 200 })) as never;
});

describe('supplier-web boot', () => {
  it('renders the Faltu Supplier shell', async () => {
    await import('./main');
    await new Promise((r) => setTimeout(r, 50));
    const html = document.querySelector('#app')?.innerHTML ?? '';
    expect(html).toContain('Faltu Supplier');
    expect(html.length).toBeGreaterThan(100);
  });

  it('does not expose direct stock-adjustment shortcuts', () => {
    expect(document.querySelectorAll('[data-restock]')).toHaveLength(0);
  });

  it('requires staff OTP sign-in before displaying inventory or receiving actions', () => {
    expect(document.querySelector('#auth-phone')).not.toBeNull();
    expect(document.querySelector('#send-otp')).not.toBeNull();
    expect(document.querySelector('#token')).toBeNull();
    expect(document.querySelector('[data-tab="replenish"]')).toBeNull();
    expect(document.querySelector('#raise-replenishment')).toBeNull();
    expect(document.querySelector('[data-receive]')).toBeNull();
    expect(document.querySelector('#app')?.textContent).not.toContain('Supplier JWT');
  });

  it('sends the OTP with the selected existing staff role, using cookie credentials', async () => {
    const mockFetch = vi.fn(async (input: string, init?: RequestInit) => {
      if (String(input).endsWith('/auth/otp/send')) {
        return new Response(JSON.stringify({
          otpLength: 6, expiresIn: 300, resendAfter: 60, remainingAttempts: 5,
        }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      return new Response('{}', { status: 200 });
    });
    globalThis.fetch = mockFetch as never;
    const phone = document.querySelector<HTMLInputElement>('#auth-phone');
    const role = document.querySelector<HTMLSelectElement>('#auth-role');
    expect(phone).not.toBeNull();
    expect(role).not.toBeNull();
    phone!.value = '9876543210';
    role!.value = 'supplier';
    document.querySelector<HTMLButtonElement>('#send-otp')?.click();
    await vi.waitFor(() => expect(document.querySelector('#verify-otp')).not.toBeNull());
    expect(mockFetch).toHaveBeenCalledWith(
      expect.stringContaining('/auth/otp/send'),
      expect.objectContaining({ credentials: 'include', body: expect.stringContaining('"role":"supplier"') }),
    );
  });
});
