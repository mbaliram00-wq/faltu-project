import { isIP } from 'node:net';
import { badRequest } from '@faltu/utils/error';

/**
 * SSRF guard for partner webhook URLs (audit H3). Registration-time checks:
 * protocol + hostname (IP literals must not be private/loopback/link-local,
 * no localhost/.local/.internal). Delivery-time re-check resolves the
 * hostname and rejects private addresses (DNS-rebinding guard).
 */

const PRIVATE_V4: Array<[number, number]> = [
  [0x00000000, 0x00ffffff], // 0.0.0.0/8
  [0x0a000000, 0x0affffff], // 10/8
  [0x7f000000, 0x7fffffff], // 127/8
  [0xa9fe0000, 0xa9feffff], // 169.254/16
  [0xac100000, 0xac1fffff], // 172.16/12
  [0xc0a80000, 0xc0a8ffff], // 192.168/16
];

function ipv4ToInt(ip: string): number | null {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((p) => !Number.isInteger(p) || p < 0 || p > 255)) return null;
  return (((parts[0]! << 24) | (parts[1]! << 16) | (parts[2]! << 8) | parts[3]!) >>> 0);
}

export function isBlockedIp(ip: string): boolean {
  if (isIP(ip) === 4) {
    const n = ipv4ToInt(ip);
    if (n === null) return true;
    return PRIVATE_V4.some(([lo, hi]) => n >= lo && n <= hi);
  }
  if (isIP(ip) === 6) {
    const lower = ip.toLowerCase();
    if (lower === '::1') return true;
    if (lower.startsWith('::ffff:')) return isBlockedIp(lower.slice(7));
    return /^(f[cd]|fe[89ab]|::|0:)/.test(lower); // fc00::/7, fe80::/10, unspecified
  }
  return false;
}

const BLOCKED_HOST_SUFFIXES = ['.localhost', '.local', '.internal'];

export function isBlockedHostname(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (host === 'localhost') return true;
  if (BLOCKED_HOST_SUFFIXES.some((s) => host.endsWith(s))) return true;
  return isBlockedIp(host);
}

export function assertPublicWebhookUrl(raw: string, allowPrivateHosts = false): void {
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw badRequest('url must be a valid http(s) URL');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw badRequest('url must be a valid http(s) URL');
  }
  if (allowPrivateHosts) return;
  if (isBlockedHostname(parsed.hostname)) {
    throw badRequest('webhook url host must be a public address (no localhost/private/link-local ranges)');
  }
}

export type LookupHost = (hostname: string) => Promise<Array<{ address: string; family: number }>>;

export async function assertPublicResolvedHost(
  hostname: string,
  lookupHost: LookupHost = defaultLookup,
  allowPrivateHosts = false,
): Promise<void> {
  if (allowPrivateHosts) return;
  if (isIP(hostname)) {
    if (isBlockedIp(hostname)) throw badRequest('webhook url host resolves to a blocked address');
    return;
  }
  const addresses = await lookupHost(hostname);
  if (addresses.length === 0 || addresses.some((a) => isBlockedIp(a.address))) {
    throw badRequest('webhook url host resolves to a blocked address');
  }
}

async function defaultLookup(hostname: string): Promise<Array<{ address: string; family: number }>> {
  const { lookup } = await import('node:dns/promises');
  return lookup(hostname, { all: true });
}