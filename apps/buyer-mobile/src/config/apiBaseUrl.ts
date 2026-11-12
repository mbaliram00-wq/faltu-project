const LOCAL_DEVELOPMENT_API = 'http://localhost:3000';

// Direct member access: Expo inlines EXPO_PUBLIC_* values at bundle time.
export function resolveApiBaseUrl(configuredApiUrl: string | undefined, isDevelopment: boolean): string {
  const candidate = configuredApiUrl?.trim();
  if (!candidate) {
    if (isDevelopment) return LOCAL_DEVELOPMENT_API;
    throw new Error('EXPO_PUBLIC_API_URL is required for non-development buyer builds.');
  }

  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    throw new Error('EXPO_PUBLIC_API_URL must be an absolute HTTP(S) URL.');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('EXPO_PUBLIC_API_URL must use HTTP or HTTPS.');
  }
  if (parsed.username || parsed.password || parsed.search || parsed.hash) {
    throw new Error('EXPO_PUBLIC_API_URL must not contain credentials, a query string or a fragment.');
  }

  const hostname = parsed.hostname.toLowerCase();
  const localHost = hostname === 'localhost'
    || hostname === '127.0.0.1'
    || hostname.startsWith('127.')
    || hostname === '[::1]'
    || hostname === '::1';

  if (!isDevelopment && (parsed.protocol !== 'https:' || localHost)) {
    throw new Error('Non-development buyer builds require a public HTTPS API URL.');
  }

  return candidate.replace(/\/+$/, '');
}

const IS_DEVELOPMENT = typeof __DEV__ === 'boolean'
  ? __DEV__
  : process.env.NODE_ENV !== 'production';

const API_BASE = resolveApiBaseUrl(process.env.EXPO_PUBLIC_API_URL, IS_DEVELOPMENT);

export function apiBaseUrl(): string {
  return API_BASE;
}

export { API_BASE };
