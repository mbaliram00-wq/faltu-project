// Expo inlines EXPO_PUBLIC_* members at build time. Missing configuration is
// tolerated only in a development build; a release must never target localhost.
export const API_BASE =
  typeof process !== 'undefined' ? process.env.EXPO_PUBLIC_API_URL : undefined;

const IS_DEV_BUILD = typeof __DEV__ !== 'undefined' && __DEV__;

export function resolveApiBaseUrl(configuredUrl: string | undefined, isDevBuild: boolean): string {
  if (!configuredUrl || !configuredUrl.trim()) {
    if (isDevBuild) return 'http://localhost:3000';
    throw new Error('EXPO_PUBLIC_API_URL is required for buyer release builds.');
  }

  let parsed: URL;
  try {
    parsed = new URL(configuredUrl);
  } catch {
    throw new Error('EXPO_PUBLIC_API_URL must be an absolute HTTP(S) URL.');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('EXPO_PUBLIC_API_URL must use HTTP or HTTPS.');
  }

  if (!isDevBuild && parsed.protocol !== 'https:') {
    throw new Error('Buyer release builds require an HTTPS API URL.');
  }

  if (!isDevBuild && ['localhost', '127.0.0.1', '[::1]', '::1'].includes(parsed.hostname.toLowerCase())) {
    throw new Error('Buyer release builds cannot target a loopback API host.');
  }

  return configuredUrl.endsWith('/') ? configuredUrl.slice(0, -1) : configuredUrl;
}

export function apiBaseUrl(): string {
  return resolveApiBaseUrl(API_BASE, IS_DEV_BUILD);
}
