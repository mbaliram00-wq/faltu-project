/**
 * Local-only sign-in: mint a seed-support JWT from POST /auth/dev-login.
 * 404s unless AUTH_DEV_LOGIN=1; always dead in production.
 *
 * OkHttp shares Android's WebView cookie jar. A leftover faltu_session makes
 * the anonymous logout/dev-login POSTs fail csrfGuard, so cookies never clear.
 * A dummy Bearer skips the guard; logout then expires the real cookies.
 */

const SEED_SUPPORT_ID = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';

export async function devLogin(apiBase: string): Promise<string> {
  await fetch(`${apiBase}/auth/logout`, {
    method: 'POST',
    headers: { Authorization: 'Bearer cookie-clear' },
  }).catch(() => undefined);

  const res = await fetch(`${apiBase}/auth/dev-login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ userId: SEED_SUPPORT_ID, role: 'support' }),
  });
  const body = (await res.json().catch(() => null)) as
    | { token?: string; error?: { message?: string } }
    | null;
  if (!res.ok || !body?.token) throw new Error(body?.error?.message ?? `HTTP ${res.status}`);
  return body.token;
}
