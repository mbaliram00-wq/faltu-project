/**
 * ApiClient — module-level lazy singleton.
 * All code paths share ONE api-client instance.
 * getToken is called at request time, not at creation time,
 * so the current JWT is always picked up without recreating the client.
 *
 * **Status:** Implemented (P0)
 */
import { createApiClient, type FaltuApiClient } from '@faltu/api-client';
import { apiBaseUrl } from '../config/apiBaseUrl';
import { withRetry } from './retryingFetch';

let _client: FaltuApiClient | null = null;
let _getToken: (() => string | null) = () => null;
let _getSessionGeneration: (() => number) | null = null;
let _onUnauthorized: (() => void | Promise<void>) | null = null;
// Bumped only when the signed-in buyer identity changes, not when the same
// buyer's credential rotates. The client uses it to tell a legitimate refresh
// apart from an account switch or logout during a 401 retry.
let _sessionGeneration = 0;
let _sessionIdentity: string | null = null;

// Identity is supplied by verified server data (/me, login/refresh), never by
// decoding the opaque access credential.
export function noteSessionIdentity(identity: string | null): void {
  if (identity === _sessionIdentity) return;
  _sessionIdentity = identity;
  _sessionGeneration += 1;
}

export function bumpSessionGeneration(): void {
  _sessionGeneration += 1;
}

// Backward-compatible no-op: opaque access tokens cannot identify a buyer.
export function noteSessionToken(_token: string | null): void {
  return;
}

export function initApiClient(
  getToken: () => string | null,
  getSessionGeneration?: () => number,
): FaltuApiClient {
  _getToken = getToken;
  if (getSessionGeneration) _getSessionGeneration = getSessionGeneration;
  if (!_client) {
    _client = createApiClient({
      baseUrl: apiBaseUrl(),
      getToken: () => _getToken(),
      // Resolved per call: a child effect can create this singleton before
      // SecureAuthProvider registers the real generation source, and the
      // client would then never see a generation at all.
      getSessionGeneration: () => _getSessionGeneration?.() ?? _sessionGeneration,
      getSupportActor: () => _sessionIdentity,
      supportRetryStore: () => import('expo-secure-store'),
      fetchImpl: withRetry(fetch, { maxRetries: 1 }),
      get onUnauthorized() { return _onUnauthorized ?? undefined; },
    });
  }
  return _client;
}

export function setOnUnauthorized(cb: (() => void | Promise<void>) | null): void {
  _onUnauthorized = cb;
}

export function getApiClient(): FaltuApiClient {
  if (!_client) {
    return initApiClient(_getToken);
  }
  return _client;
}
