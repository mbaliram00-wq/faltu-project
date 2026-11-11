// Direct member access: Expo inlines `process.env.EXPO_PUBLIC_*` at build time.
// Optional chaining is NOT matched by that transform, so it would silently fall
// back to localhost in a production bundle.
const API_BASE =
  (typeof process !== 'undefined' && process.env.EXPO_PUBLIC_API_URL) ||
  'http://localhost:3000';

export function apiBaseUrl(): string {
  return API_BASE;
}

export { API_BASE };
