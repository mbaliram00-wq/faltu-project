/**
 * Read the subject from the signed access token payload.
 *
 * This is used only as a local storage namespace. Authorization remains the
 * server's responsibility; never trust this value for access control.
 */
export function buyerIdFromAccessToken(token: string | null | undefined): string | null {
  if (!token) return null;
  const payload = token.split('.')[1];
  if (!payload) return null;

  try {
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
    const input = payload.replace(/-/g, '+').replace(/_/g, '/');
    let bits = 0;
    let accumulator = 0;
    let encoded = '';

    for (const character of input) {
      if (character === '=') break;
      const value = alphabet.indexOf(character);
      if (value < 0) return null;
      accumulator = (accumulator << 6) | value;
      bits += 6;
      if (bits >= 8) {
        bits -= 8;
        const byte = (accumulator >> bits) & 0xff;
        encoded += `%${byte.toString(16).padStart(2, '0')}`;
      }
    }

    const claims = JSON.parse(decodeURIComponent(encoded)) as { sub?: unknown };
    return typeof claims.sub === 'string' && claims.sub.trim() ? claims.sub : null;
  } catch {
    return null;
  }
}


/** Stable AsyncStorage namespace for a buyer-owned cart cache. */
export function cartCacheKeyForBuyer(buyerId: string): string {
  return `faltu:cart:cache:${encodeURIComponent(buyerId)}`;
}

/** Stable AsyncStorage namespace for a buyer-owned pending checkout. */
export function pendingOrderKeyForBuyer(buyerId: string): string {
  return `faltu:cart:pending-order:${encodeURIComponent(buyerId)}`;
}

/** Buyer-scoped durable checkout intent written BEFORE dispatch. */
export function pendingIntentKeyForBuyer(buyerId: string): string {
  return `faltu:cart:pending-order:${encodeURIComponent(buyerId)}:intent`;
}
