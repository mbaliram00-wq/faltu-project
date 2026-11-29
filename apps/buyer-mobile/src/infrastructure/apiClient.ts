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
let _getSessionGeneration: (() => string | number | null) = () => null;
let _onUnauthorized: (() => void | Promise<void>) | null = null;

export function initApiClient(getToken: () => string | null, getSessionGeneration?: () => string | number | null): FaltuApiClient {
  _getToken = getToken;
  if (getSessionGeneration) _getSessionGeneration = getSessionGeneration;
  if (!_client) {
    _client = createApiClient({
      baseUrl: apiBaseUrl(),
      getToken: () => _getToken(),
      getSessionGeneration: () => _getSessionGeneration(),
      fetchImpl: withRetry(fetch, { maxRetries: 1 }),
      get onUnauthorized() { return _onUnauthorized ?? undefined; },
    });
  }
  return _client;
}

export function setOnUnauthorized(cb: (() => void | Promise<void>) | null): void {
  _onUnauthorized = cb;
}

export function setSessionGenerationGetter(cb: (() => string | number | null) | null): void {
  _getSessionGeneration = cb ?? (() => null);
}

export function getApiClient(): FaltuApiClient {
  if (!_client) {
    return initApiClient(_getToken);
  }
  return _client;
}
