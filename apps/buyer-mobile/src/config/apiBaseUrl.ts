const API_BASE =
  (typeof process !== 'undefined' && process.env?.EXPO_PUBLIC_API_URL) ||
  'http://localhost:3000';

export function apiBaseUrl(): string {
  return API_BASE;
}

export { API_BASE };
