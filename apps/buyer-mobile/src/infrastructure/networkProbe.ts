import { apiBaseUrl } from '../config/apiBaseUrl';

export type NetworkState = 'online' | 'slow' | 'api_unreachable';

const SLOW_RESPONSE_MS = 3_000;
const PROBE_TIMEOUT_MS = 5_000;

/**
 * Checks whether the Faltu API health endpoint is reachable.
 *
 * This intentionally describes API reachability, not device internet status:
 * a backend outage and a device network outage look identical to this probe.
 */
export type NetworkProbeFetcher = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

export async function probeApiHealth(
  fetcher: NetworkProbeFetcher = fetch,
  baseUrl?: string,
  timeoutMs = PROBE_TIMEOUT_MS,
): Promise<NetworkState> {
  const controller = new AbortController();
  const startedAt = Date.now();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const resolvedBaseUrl = baseUrl ?? apiBaseUrl();
    const response = await fetcher(`${resolvedBaseUrl}/health`, {
      method: 'GET',
      signal: controller.signal,
    });

    if (!response.ok) return 'api_unreachable';
    return Date.now() - startedAt > SLOW_RESPONSE_MS ? 'slow' : 'online';
  } catch {
    return 'api_unreachable';
  } finally {
    clearTimeout(timeoutId);
  }
}
