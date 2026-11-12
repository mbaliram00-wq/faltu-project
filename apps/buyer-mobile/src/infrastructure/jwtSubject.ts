const BASE64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

function decodeBase64Url(value: string): string | null {
  let buffer = 0;
  let bits = 0;
  let output = '';
  const normalized = value.replace(/-/g, '+').replace(/_/g, '/').replace(/=+$/, '');

  for (const char of normalized) {
    const index = BASE64.indexOf(char);
    if (index < 0) return null;
    buffer = (buffer << 6) | index;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      output += String.fromCharCode((buffer >> bits) & 0xff);
      buffer &= (1 << bits) - 1;
    }
  }
  return output;
}

/** Read the stable buyer subject from a server-issued JWT; never use token text as a storage key. */
export function jwtSubject(token: string | null | undefined): string | null {
  if (!token) return null;
  const parts = token.split('.');
  if (parts.length !== 3 || !parts[1]) return null;

  try {
    const decoded = decodeBase64Url(parts[1]);
    if (!decoded) return null;
    const payload = JSON.parse(decoded) as { sub?: unknown };
    if (typeof payload.sub !== 'string') return null;
    const subject = payload.sub.trim();
    return /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(subject)
      ? subject
      : null;
  } catch {
    return null;
  }
}
