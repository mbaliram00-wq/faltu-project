/**
 * Observe 401 responses for cookie-authenticated browser sessions.
 *
 * The shared API client intentionally calls onUnauthorized only when a
 * bearer token was sent. Admin Web uses HttpOnly cookies instead, so this
 * fetch wrapper is the correct boundary for detecting an expired cookie.
 */
export function createCookieSessionFetch(
  fetchImpl: typeof fetch,
  hasSession: () => boolean,
  onSessionExpired: () => void,
): typeof fetch {
  return async (input, init) => {
    const response = await fetchImpl(input, init);
    if (response.status === 401 && hasSession()) onSessionExpired();
    return response;
  };
}
