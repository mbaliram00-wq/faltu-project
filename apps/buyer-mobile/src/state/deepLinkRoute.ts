/**
 * Deep link URL → route resolver (pure, no RN imports — unit tested).
 *
 * Two shapes reach the app (see AndroidManifest intent filters):
 *   custom scheme:  faltu://<route>/<param>   → route lives in the authority
 *   app link:       https://faltu.com/<route>/<param>
 *
 * PG-37 host allowlist applies to https links only; applying it to the custom
 * scheme made every documented `faltu://order/<id>` link fall back to Home.
 */
export const ALLOWED_ROUTES = new Set([
  'order',
  'orders',
  'product',
  'cart',
  'promo',
  'restaurant',
  'store',
  'category',
  'search',
]);

// PG-37: hostname allowlist — https:// deep links must match
const ALLOWED_HOSTS = new Set(['faltu.com', 'www.faltu.com']);

// Task 15: validate ID params — must be UUID or slug
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SLUG_RE = /^[a-z0-9]([a-z0-9-]{0,62}[a-z0-9])?$/i;

export function isValidId(id: string): boolean {
  return UUID_RE.test(id) || SLUG_RE.test(id);
}

export interface DeepLinkTarget {
  route: string;
  param?: string;
}

/** Returns null for malformed URLs, non-whitelisted hosts and unknown routes. */
export function parseDeepLink(rawUrl: string): DeepLinkTarget | null {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return null;
  }

  const isCustom = parsed.protocol === 'faltu:';
  if (!isCustom && !ALLOWED_HOSTS.has(parsed.hostname)) return null;

  const segments = parsed.pathname.split('/').filter(Boolean);
  let route = segments[0] ?? '';
  let param = segments[1];

  // Custom scheme carries the route as the authority: faltu://order/<id>
  if (isCustom && parsed.hostname && !ALLOWED_ROUTES.has(route)) {
    route = parsed.hostname;
    param = segments[0];
  }

  if (!route || !ALLOWED_ROUTES.has(route)) return null;
  return param !== undefined ? { route, param } : { route };
}
