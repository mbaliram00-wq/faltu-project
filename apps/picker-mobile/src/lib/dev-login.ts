/**
 * Local-only sign-in: mint a seed-picker JWT from the monolith's
 * POST /auth/dev-login. The endpoint 404s unless AUTH_DEV_LOGIN=1 (the
 * docker-compose default) and is always dead in production, so a failure here
 * is a real error the picker must see — never a silent retry.
 *
 * `apiBase` is passed in rather than read from env so the caller owns one
 * copy of the API origin and this stays trivially testable.
 */

/** Seed ids from packages/db/prisma/seed-ids.ts. */
const SEED_PICKER_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const SEED_STORE_ID = '22222222-2222-4222-8222-222222222222';

export async function devLogin(apiBase: string): Promise<string> {
  const res = await fetch(`${apiBase}/auth/dev-login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ userId: SEED_PICKER_ID, role: 'picker', storeId: SEED_STORE_ID }),
  });
  const body = (await res.json().catch(() => null)) as
    | { token?: string; error?: { message?: string } }
    | null;
  if (!res.ok || !body?.token) throw new Error(body?.error?.message ?? `HTTP ${res.status}`);
  return body.token;
}
