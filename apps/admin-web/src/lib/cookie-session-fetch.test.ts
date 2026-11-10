import { describe, expect, it, vi } from 'vitest';
import { createCookieSessionFetch } from './cookie-session-fetch';

describe('createCookieSessionFetch', () => {
  it('notifies the admin shell when an authenticated cookie request returns 401', async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status: 401 }));
    const onExpired = vi.fn();
    const wrapped = createCookieSessionFetch(fetchImpl, () => true, onExpired);

    const response = await wrapped('/orders');

    expect(response.status).toBe(401);
    expect(onExpired).toHaveBeenCalledOnce();
  });

  it('does not treat an anonymous 401 as an expired admin session', async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status: 401 }));
    const onExpired = vi.fn();
    const wrapped = createCookieSessionFetch(fetchImpl, () => false, onExpired);

    await wrapped('/public');

    expect(onExpired).not.toHaveBeenCalled();
  });

  it('does not notify on successful requests', async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(new Response('{}', { status: 200 }));
    const onExpired = vi.fn();
    const wrapped = createCookieSessionFetch(fetchImpl, () => true, onExpired);

    await wrapped('/orders');

    expect(onExpired).not.toHaveBeenCalled();
  });
});
